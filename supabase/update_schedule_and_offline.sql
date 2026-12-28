-- ============================================================
-- SQL Migration: Staff Work Schedules (AM/PM/Night) + Offline Sync Support
-- Run this entire script in Supabase -> SQL Editor -> Run
-- ============================================================

-- 1. Add work_schedule and gender columns to profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS work_schedule JSONB DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS gender TEXT DEFAULT NULL;

-- 2. Add session_type and is_offline_sync columns to attendance_records
ALTER TABLE public.attendance_records
  ADD COLUMN IF NOT EXISTS session_type TEXT,
  ADD COLUMN IF NOT EXISTS is_offline_sync BOOLEAN DEFAULT FALSE;

-- 2b. App settings table (e.g., Admin toggle for Scan PIN verification)
CREATE TABLE IF NOT EXISTS public.app_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO public.app_settings (key, value)
VALUES ('require_scan_pin', 'false'::jsonb)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone authenticated can read app_settings" ON public.app_settings;
CREATE POLICY "Anyone authenticated can read app_settings"
  ON public.app_settings FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins can manage app_settings" ON public.app_settings;
CREATE POLICY "Admins can manage app_settings"
  ON public.app_settings FOR ALL
  TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'));

-- 2c. Pending 4-digit PIN verifications table
CREATE TABLE IF NOT EXISTS public.pending_pin_verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  user_name TEXT,
  department TEXT,
  qr_token TEXT NOT NULL,
  action TEXT NOT NULL,
  pin_code TEXT NOT NULL,
  scanned_at TIMESTAMPTZ NOT NULL,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  location_name TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.pending_pin_verifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can view and manage all PIN verifications" ON public.pending_pin_verifications;
CREATE POLICY "Admins can view and manage all PIN verifications"
  ON public.pending_pin_verifications FOR ALL
  TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'));

-- 3. Drop previous record_attendance signatures cleanly
DROP FUNCTION IF EXISTS public.record_attendance(TEXT) CASCADE;
DROP FUNCTION IF EXISTS public.record_attendance(TEXT, DOUBLE PRECISION, DOUBLE PRECISION) CASCADE;
DROP FUNCTION IF EXISTS public.record_attendance(TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT) CASCADE;
DROP FUNCTION IF EXISTS public.record_attendance(TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT) CASCADE;
DROP FUNCTION IF EXISTS public.record_attendance(TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, TIMESTAMP WITH TIME ZONE) CASCADE;
DROP FUNCTION IF EXISTS public.record_attendance(TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, TIMESTAMP WITH TIME ZONE, BOOLEAN) CASCADE;

-- 4. Create updated record_attendance RPC function
CREATE OR REPLACE FUNCTION public.record_attendance(
  p_qr_token TEXT,
  p_latitude DOUBLE PRECISION DEFAULT NULL,
  p_longitude DOUBLE PRECISION DEFAULT NULL,
  p_action TEXT DEFAULT NULL,
  p_location_name TEXT DEFAULT NULL,
  p_scanned_at TIMESTAMP WITH TIME ZONE DEFAULT NULL,
  p_pin_bypass BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_user_id UUID;
  v_user_status TEXT;
  v_scanned_status TEXT;
  v_scanned_role TEXT;
  v_user_name TEXT;
  v_work_schedule JSONB;
  v_location_name TEXT;

  v_current_time TIMESTAMP WITH TIME ZONE;
  v_is_offline BOOLEAN := FALSE;
  v_ph_time TIMESTAMP;
  v_today DATE;
  v_hour INTEGER;
  v_minute INTEGER;
  v_time_mins INTEGER;
  v_cooldown_seconds INTEGER := 5;

  v_am_enabled BOOLEAN := TRUE;
  v_pm_enabled BOOLEAN := TRUE;
  v_nt_enabled BOOLEAN := FALSE;
  v_pm_end_mins INTEGER := 1020;   -- 17:00
  v_nt_start_mins INTEGER := 1080; -- 18:00
  v_cutoff_mins INTEGER := 1050;   -- 17:30

  v_open_id UUID;
  v_open_session TEXT;
  v_open_time_in TIMESTAMP WITH TIME ZONE;

  v_am_id UUID;
  v_am_out TIMESTAMP WITH TIME ZONE;
  v_pm_id UUID;
  v_pm_out TIMESTAMP WITH TIME ZONE;
  v_nt_id UUID;
  v_nt_out TIMESTAMP WITH TIME ZONE;

  v_last_scan_time TIMESTAMP WITH TIME ZONE;
  v_target_action TEXT;
  v_new_session TEXT;
  v_dup_id UUID;
  v_dup_action TEXT;
  v_dup_session TEXT;
  v_dup_time TIMESTAMP WITH TIME ZONE;
  v_require_pin BOOLEAN := FALSE;
  v_pin_code TEXT;
  v_user_dept TEXT;
BEGIN
  -- Resolve authoritative timestamp (preserve offline scan timestamp if valid & not future-skewed)
  IF p_scanned_at IS NOT NULL THEN
    v_is_offline := NOT p_pin_bypass;
    IF p_scanned_at > NOW() + INTERVAL '5 minutes' THEN
      v_current_time := NOW();
    ELSE
      v_current_time := p_scanned_at;
    END IF;
  ELSE
    v_current_time := NOW();
  END IF;

  SELECT COALESCE((value::text)::boolean, FALSE)
  INTO v_require_pin
  FROM public.app_settings
  WHERE key = 'require_scan_pin';

  -- Asia/Manila (UTC+8) local time
  v_ph_time := (v_current_time AT TIME ZONE 'Asia/Manila');
  v_today := v_ph_time::date;
  v_hour := EXTRACT(HOUR FROM v_ph_time)::integer;
  v_minute := EXTRACT(MINUTE FROM v_ph_time)::integer;
  v_time_mins := v_hour * 60 + v_minute;

  -- 1. Caller validation (if called by logged-in web user)
  IF auth.uid() IS NOT NULL THEN
    SELECT status INTO v_user_status
    FROM public.profiles
    WHERE id = auth.uid();

    IF v_user_status IS DISTINCT FROM 'approved' THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'Unauthorized: Only approved users can record attendance'
      );
    END IF;
  END IF;

  -- 2. Geofence verification & Location name resolution
  IF p_latitude IS NOT NULL AND p_longitude IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.scanner_locations) THEN
      SELECT name INTO v_location_name
      FROM public.scanner_locations sl
      WHERE 6371000 * 2 * ASIN(SQRT(
        POWER(SIN(RADIANS(p_latitude - sl.latitude) / 2), 2) +
        COS(RADIANS(sl.latitude)) * COS(RADIANS(p_latitude)) *
        POWER(SIN(RADIANS(p_longitude - sl.longitude) / 2), 2)
      )) <= sl.radius_meters
      LIMIT 1;

      IF v_location_name IS NULL THEN
        RETURN jsonb_build_object(
          'success', false,
          'error', 'Scan rejected: outside authorized attendance location'
        );
      END IF;
    ELSE
      IF p_location_name IS NOT NULL AND TRIM(p_location_name) <> '' THEN
        v_location_name := p_location_name;
      ELSE
        v_location_name := 'GPS (' || ROUND(p_latitude::numeric, 4) || ', ' || ROUND(p_longitude::numeric, 4) || ')';
      END IF;
    END IF;
  ELSE
    v_location_name := COALESCE(NULLIF(TRIM(p_location_name), ''), 'ESP32 Hardware Terminal');
  END IF;

  -- 3. Verify scanned user profile by QR token
  SELECT id, status, full_name, role, work_schedule
  INTO v_user_id, v_scanned_status, v_user_name, v_scanned_role, v_work_schedule
  FROM public.profiles
  WHERE qr_token = p_qr_token;

  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Invalid QR code'
    );
  END IF;

  IF v_scanned_role = 'admin' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Admin accounts do not log attendance'
    );
  END IF;

  IF v_scanned_status <> 'approved' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'This account is pending admin approval'
    );
  END IF;

  -- 4. Offline idempotency guard: if an identical scan within 10s already synced, return success
  IF v_is_offline THEN
    SELECT id, session_type, time_in INTO v_dup_id, v_dup_session, v_dup_time
    FROM public.attendance_records
    WHERE user_id = v_user_id
      AND (
        ABS(EXTRACT(EPOCH FROM (time_in - v_current_time))) < 10
        OR (time_out IS NOT NULL AND ABS(EXTRACT(EPOCH FROM (time_out - v_current_time))) < 10)
      )
    LIMIT 1;

    IF v_dup_id IS NOT NULL THEN
      v_dup_action := CASE WHEN ABS(EXTRACT(EPOCH FROM (v_dup_time - v_current_time))) < 10 THEN 'TIME IN' ELSE 'TIME OUT' END;
      RETURN jsonb_build_object(
        'success', true,
        'action', v_dup_action,
        'session', COALESCE(v_dup_session, 'REGULAR'),
        'name', v_user_name,
        'location', v_location_name,
        'timestamp', v_current_time,
        'user_id', v_user_id,
        'is_offline_sync', true,
        'message', 'Offline scan already synced'
      );
    END IF;
  END IF;

  -- 5. Cooldown check against event time (prevents rapid double-scan)
  SELECT GREATEST(time_in, COALESCE(time_out, time_in))
  INTO v_last_scan_time
  FROM public.attendance_records
  WHERE user_id = v_user_id
    AND time_in <= v_current_time
  ORDER BY time_in DESC
  LIMIT 1;

  IF v_last_scan_time IS NOT NULL AND ABS(EXTRACT(EPOCH FROM (v_current_time - v_last_scan_time))) < v_cooldown_seconds THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Please wait before scanning again'
    );
  END IF;

  -- 6. Parse employee schedule flags & shift boundaries
  IF v_work_schedule IS NOT NULL THEN
    v_am_enabled := COALESCE((v_work_schedule->'morning'->>'enabled')::boolean, TRUE);
    v_pm_enabled := COALESCE((v_work_schedule->'afternoon'->>'enabled')::boolean, TRUE);
    v_nt_enabled := COALESCE((v_work_schedule->'night'->>'enabled')::boolean, FALSE);

    IF COALESCE(v_work_schedule->'afternoon'->>'end', '') ~ '^\d{1,2}:\d{2}$' THEN
      v_pm_end_mins := SPLIT_PART(v_work_schedule->'afternoon'->>'end', ':', 1)::integer * 60
                     + SPLIT_PART(v_work_schedule->'afternoon'->>'end', ':', 2)::integer;
    END IF;

    IF COALESCE(v_work_schedule->'night'->>'start', '') ~ '^\d{1,2}:\d{2}$' THEN
      v_nt_start_mins := SPLIT_PART(v_work_schedule->'night'->>'start', ':', 1)::integer * 60
                       + SPLIT_PART(v_work_schedule->'night'->>'start', ':', 2)::integer;
    END IF;

    v_cutoff_mins := GREATEST(v_pm_end_mins, v_nt_start_mins - 45);
    IF v_nt_start_mins <= v_pm_end_mins THEN
      v_cutoff_mins := v_pm_end_mins + 15;
    END IF;
  END IF;

  -- Normalize explicit action if passed ('TIME IN' or 'TIME OUT')
  IF p_action IS NOT NULL AND TRIM(p_action) <> '' THEN
    v_target_action := UPPER(TRIM(p_action));
  ELSE
    v_target_action := NULL;
  END IF;

  -- 7. Check for an active unclosed session (supports overnight Night shifts up to 18h!)
  SELECT id, session_type, time_in
  INTO v_open_id, v_open_session, v_open_time_in
  FROM public.attendance_records
  WHERE user_id = v_user_id
    AND time_out IS NULL
    AND time_in <= v_current_time
    AND time_in >= v_current_time - INTERVAL '18 hours'
  ORDER BY time_in DESC
  LIMIT 1;

  IF v_open_id IS NOT NULL THEN
    IF v_open_session IS NULL THEN
      v_open_session := CASE
        WHEN EXTRACT(HOUR FROM (v_open_time_in AT TIME ZONE 'Asia/Manila')) < 12 THEN 'MORNING'
        WHEN v_nt_enabled AND NOT v_pm_enabled THEN 'NIGHT'
        WHEN v_nt_enabled AND (EXTRACT(HOUR FROM (v_open_time_in AT TIME ZONE 'Asia/Manila')) * 60
             + EXTRACT(MINUTE FROM (v_open_time_in AT TIME ZONE 'Asia/Manila'))) >= v_cutoff_mins THEN 'NIGHT'
        ELSE 'AFTERNOON'
      END;
    END IF;

    IF v_target_action = 'TIME IN' THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'You already have an open ' || INITCAP(v_open_session) || ' session. Please Time Out first.'
      );
    END IF;

    -- Require 4-digit PIN verification if enabled by Admin
    IF COALESCE(v_require_pin, FALSE) AND NOT p_pin_bypass THEN
      SELECT department INTO v_user_dept FROM public.profiles WHERE id = v_user_id;

      UPDATE public.pending_pin_verifications
      SET status = 'expired'
      WHERE user_id = v_user_id AND status = 'pending';

      -- Guarantee a unique 4-digit PIN not currently active for any other staff member
      LOOP
        v_pin_code := LPAD((FLOOR(RANDOM() * 10000))::INT::TEXT, 4, '0');
        EXIT WHEN NOT EXISTS (
          SELECT 1 FROM public.pending_pin_verifications
          WHERE status = 'pending' AND pin_code = v_pin_code
        );
      END LOOP;

      INSERT INTO public.pending_pin_verifications (
        user_id, user_name, department, qr_token, action, pin_code,
        scanned_at, latitude, longitude, location_name, status
      ) VALUES (
        v_user_id, v_user_name, COALESCE(v_user_dept, ''), p_qr_token, 'TIME OUT', v_pin_code,
        v_current_time, p_latitude, p_longitude, v_location_name, 'pending'
      );

      RETURN jsonb_build_object(
        'success', true,
        'pin_required', true,
        'status', 'pending_pin',
        'action', 'TIME OUT',
        'session', v_open_session,
        'name', v_user_name,
        'location', v_location_name,
        'timestamp', v_current_time,
        'user_id', v_user_id,
        'message', 'Scan successful! Ask Admin for your 4-digit PIN to record attendance on the website.'
      );
    END IF;

    UPDATE public.attendance_records
    SET time_out = v_current_time,
        time_out_latitude = p_latitude,
        time_out_longitude = p_longitude,
        time_out_location = v_location_name,
        session_type = COALESCE(session_type, v_open_session),
        is_offline_sync = COALESCE(is_offline_sync, FALSE) OR v_is_offline
    WHERE id = v_open_id;

    RETURN jsonb_build_object(
      'success', true,
      'action', 'TIME OUT',
      'session', v_open_session,
      'name', v_user_name,
      'location', v_location_name,
      'timestamp', v_current_time,
      'user_id', v_user_id,
      'is_offline_sync', v_is_offline,
      'message', INITCAP(v_open_session) || ' TIME OUT recorded successfully'
    );
  END IF;

  -- No open session found -> cannot TIME OUT
  IF v_target_action = 'TIME OUT' THEN
    IF EXISTS (
      SELECT 1 FROM public.attendance_records
      WHERE user_id = v_user_id
        AND (time_in AT TIME ZONE 'Asia/Manila')::date = v_today
        AND time_out IS NOT NULL
    ) THEN
      RETURN jsonb_build_object(
        'success', false,
        'name', v_user_name,
        'error', 'Attendance already timed out for this session today.'
      );
    END IF;
    RETURN jsonb_build_object(
      'success', false,
      'name', v_user_name,
      'error', 'Cannot Time Out: Please Time In first.'
    );
  END IF;

  -- 8. Fetch today's existing records per session
  SELECT id, time_out INTO v_am_id, v_am_out
  FROM public.attendance_records
  WHERE user_id = v_user_id
    AND (time_in AT TIME ZONE 'Asia/Manila')::date = v_today
    AND (session_type = 'MORNING' OR (session_type IS NULL AND EXTRACT(HOUR FROM (time_in AT TIME ZONE 'Asia/Manila')) < 12))
  ORDER BY time_in ASC
  LIMIT 1;

  SELECT id, time_out INTO v_pm_id, v_pm_out
  FROM public.attendance_records
  WHERE user_id = v_user_id
    AND (time_in AT TIME ZONE 'Asia/Manila')::date = v_today
    AND (session_type = 'AFTERNOON' OR (session_type IS NULL AND EXTRACT(HOUR FROM (time_in AT TIME ZONE 'Asia/Manila')) >= 12 AND (NOT v_nt_enabled OR EXTRACT(HOUR FROM (time_in AT TIME ZONE 'Asia/Manila')) * 60 + EXTRACT(MINUTE FROM (time_in AT TIME ZONE 'Asia/Manila')) < v_cutoff_mins)))
  ORDER BY time_in ASC
  LIMIT 1;

  SELECT id, time_out INTO v_nt_id, v_nt_out
  FROM public.attendance_records
  WHERE user_id = v_user_id
    AND (time_in AT TIME ZONE 'Asia/Manila')::date = v_today
    AND (session_type = 'NIGHT' OR (session_type IS NULL AND v_nt_enabled AND (NOT v_pm_enabled OR EXTRACT(HOUR FROM (time_in AT TIME ZONE 'Asia/Manila')) * 60 + EXTRACT(MINUTE FROM (time_in AT TIME ZONE 'Asia/Manila')) >= v_cutoff_mins)))
  ORDER BY time_in ASC
  LIMIT 1;

  -- 9. Assign shift session according to employee's work_schedule
  IF NOT v_am_enabled AND NOT v_pm_enabled AND v_nt_enabled THEN
    -- Night Only schedule
    v_new_session := 'NIGHT';
  ELSIF NOT v_am_enabled AND v_pm_enabled AND v_nt_enabled THEN
    -- Afternoon + Night schedule (no morning!)
    IF v_pm_id IS NULL AND v_time_mins < v_cutoff_mins THEN
      v_new_session := 'AFTERNOON';
    ELSE
      v_new_session := 'NIGHT';
    END IF;
  ELSIF v_am_enabled AND NOT v_pm_enabled AND v_nt_enabled THEN
    -- Morning + Night schedule
    IF v_am_id IS NULL AND v_time_mins < GREATEST(840, v_nt_start_mins - 60) THEN
      v_new_session := 'MORNING';
    ELSE
      v_new_session := 'NIGHT';
    END IF;
  ELSIF v_am_enabled AND NOT v_pm_enabled AND NOT v_nt_enabled THEN
    -- Morning Only
    v_new_session := 'MORNING';
  ELSIF NOT v_am_enabled AND v_pm_enabled AND NOT v_nt_enabled THEN
    -- Afternoon Only
    v_new_session := 'AFTERNOON';
  ELSIF v_am_enabled AND v_pm_enabled AND v_nt_enabled THEN
    -- All 3 shifts enabled
    IF v_time_mins < 720 THEN
      v_new_session := 'MORNING';
    ELSIF v_time_mins < v_cutoff_mins THEN
      v_new_session := 'AFTERNOON';
    ELSE
      v_new_session := 'NIGHT';
    END IF;
  ELSE
    -- Default Regular (Morning & Afternoon)
    IF v_hour < 12 THEN
      v_new_session := 'MORNING';
    ELSE
      v_new_session := 'AFTERNOON';
    END IF;
  END IF;

  -- Verify target session is not already completed today
  IF v_new_session = 'MORNING' AND v_am_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', CASE
        WHEN v_pm_enabled THEN 'Morning attendance is already completed for today. Next session is Afternoon.'
        WHEN v_nt_enabled THEN 'Morning attendance is already completed for today. Next session is Night.'
        ELSE 'Morning attendance is already completed for today.'
      END
    );
  ELSIF v_new_session = 'AFTERNOON' AND v_pm_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', CASE
        WHEN v_nt_enabled THEN 'Afternoon attendance is already completed for today. Next session is Night.'
        ELSE 'Afternoon attendance is already completed for today.'
      END
    );
  ELSIF v_new_session = 'NIGHT' AND v_nt_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Night attendance is already completed for today.'
    );
  END IF;

  -- Require 4-digit PIN verification if enabled by Admin
  IF COALESCE(v_require_pin, FALSE) AND NOT p_pin_bypass THEN
    SELECT department INTO v_user_dept FROM public.profiles WHERE id = v_user_id;

    UPDATE public.pending_pin_verifications
    SET status = 'expired'
    WHERE user_id = v_user_id AND status = 'pending';

    -- Guarantee a unique 4-digit PIN not currently active for any other staff member
    LOOP
      v_pin_code := LPAD((FLOOR(RANDOM() * 10000))::INT::TEXT, 4, '0');
      EXIT WHEN NOT EXISTS (
        SELECT 1 FROM public.pending_pin_verifications
        WHERE status = 'pending' AND pin_code = v_pin_code
      );
    END LOOP;

    INSERT INTO public.pending_pin_verifications (
      user_id, user_name, department, qr_token, action, pin_code,
      scanned_at, latitude, longitude, location_name, status
    ) VALUES (
      v_user_id, v_user_name, COALESCE(v_user_dept, ''), p_qr_token, 'TIME IN', v_pin_code,
      v_current_time, p_latitude, p_longitude, v_location_name, 'pending'
    );

    RETURN jsonb_build_object(
      'success', true,
      'pin_required', true,
      'status', 'pending_pin',
      'action', 'TIME IN',
      'session', v_new_session,
      'name', v_user_name,
      'location', v_location_name,
      'timestamp', v_current_time,
      'user_id', v_user_id,
      'message', 'Scan successful! Ask Admin for your 4-digit PIN to record attendance on the website.'
    );
  END IF;

  -- Insert new Time In record
  INSERT INTO public.attendance_records (
    user_id, time_in, time_in_latitude, time_in_longitude, time_in_location, session_type, is_offline_sync
  )
  VALUES (
    v_user_id, v_current_time, p_latitude, p_longitude, v_location_name, v_new_session, v_is_offline
  );

  RETURN jsonb_build_object(
    'success', true,
    'action', 'TIME IN',
    'session', v_new_session,
    'name', v_user_name,
    'location', v_location_name,
    'timestamp', v_current_time,
    'user_id', v_user_id,
    'is_offline_sync', v_is_offline,
    'message', INITCAP(v_new_session) || ' TIME IN recorded successfully'
  );
END;
$$;

-- 5. Safe RPC for Staff to check their pending PIN verifications (does NOT expose pin_code)
CREATE OR REPLACE FUNCTION public.get_my_pending_pin_verifications()
RETURNS TABLE (
  id UUID,
  action TEXT,
  scanned_at TIMESTAMPTZ,
  location_name TEXT,
  status TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  RETURN QUERY
  SELECT p.id, p.action, p.scanned_at, p.location_name, p.status
  FROM public.pending_pin_verifications p
  WHERE p.user_id = auth.uid()
    AND p.status = 'pending'
    AND p.created_at >= NOW() - INTERVAL '12 hours'
  ORDER BY p.created_at DESC
  LIMIT 1;
END;
$$;

-- 6. RPC for Staff to submit 4-digit PIN and commit attendance using exact scanned_at timestamp
CREATE OR REPLACE FUNCTION public.verify_attendance_pin(
  p_verification_id UUID,
  p_pin_code TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_row public.pending_pin_verifications%ROWTYPE;
  v_res JSONB;
BEGIN
  SELECT * INTO v_row
  FROM public.pending_pin_verifications
  WHERE id = p_verification_id
    AND user_id = auth.uid()
    AND status = 'pending';

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Verification request not found or already completed.'
    );
  END IF;

  IF TRIM(COALESCE(p_pin_code, '')) <> v_row.pin_code THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Incorrect 4-digit PIN. Please ask the Admin for your PIN and try again.'
    );
  END IF;

  v_res := public.record_attendance(
    v_row.qr_token,
    v_row.latitude,
    v_row.longitude,
    v_row.action,
    v_row.location_name,
    v_row.scanned_at,
    TRUE
  );

  IF COALESCE((v_res->>'success')::boolean, FALSE) THEN
    UPDATE public.pending_pin_verifications
    SET status = 'verified', verified_at = NOW()
    WHERE id = v_row.id;
  END IF;

  RETURN v_res;
END;
$$;

GRANT EXECUTE ON FUNCTION public.record_attendance(TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, TIMESTAMP WITH TIME ZONE, BOOLEAN) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_pending_pin_verifications() TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_attendance_pin(UUID, TEXT) TO authenticated;
