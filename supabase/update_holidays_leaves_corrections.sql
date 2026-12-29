-- ============================================================
-- SQL Migration: Holidays, Leave Requests & Attendance Corrections
-- Run this entire script in Supabase -> SQL Editor -> Run
-- Safe to re-run: uses IF NOT EXISTS / OR REPLACE / DROP IF EXISTS.
-- ============================================================

-- ------------------------------------------------------------
-- 1. holidays table (Philippine regular / special non-working days)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.holidays (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  holiday_date DATE NOT NULL,
  name TEXT NOT NULL,
  holiday_type TEXT NOT NULL DEFAULT 'regular'
    CHECK (holiday_type IN ('regular', 'special_non_working', 'local')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (holiday_date)
);

ALTER TABLE public.holidays ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can view holidays" ON public.holidays;
CREATE POLICY "Authenticated users can view holidays"
  ON public.holidays FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins can manage holidays" ON public.holidays;
CREATE POLICY "Admins can manage holidays"
  ON public.holidays FOR ALL
  TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'));

-- ------------------------------------------------------------
-- 2. leave_requests table (staff-filed, admin-approved)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.leave_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  leave_type TEXT NOT NULL
    CHECK (leave_type IN ('vacation', 'sick', 'official_business', 'cto',
                          'maternity', 'paternity', 'emergency', 'other')),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  decided_by UUID REFERENCES public.profiles(id),
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CHECK (end_date >= start_date)
);

CREATE INDEX IF NOT EXISTS idx_leave_requests_user_id ON public.leave_requests(user_id);
CREATE INDEX IF NOT EXISTS idx_leave_requests_status ON public.leave_requests(status);

ALTER TABLE public.leave_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own leave requests" ON public.leave_requests;
CREATE POLICY "Users can view own leave requests"
  ON public.leave_requests FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
  );

DROP POLICY IF EXISTS "Users can file their own leave requests" ON public.leave_requests;
CREATE POLICY "Users can file their own leave requests"
  ON public.leave_requests FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND status = 'pending'
  );

DROP POLICY IF EXISTS "Admins can decide leave requests" ON public.leave_requests;
CREATE POLICY "Admins can decide leave requests"
  ON public.leave_requests FOR UPDATE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'));

DROP POLICY IF EXISTS "Admins can delete leave requests" ON public.leave_requests;
CREATE POLICY "Admins can delete leave requests"
  ON public.leave_requests FOR DELETE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'));

-- ------------------------------------------------------------
-- 3. attendance_corrections table (audit-trailed time edits)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attendance_corrections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  record_id UUID REFERENCES public.attendance_records(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  date_key DATE,
  session_type TEXT CHECK (session_type IS NULL OR session_type IN ('MORNING', 'AFTERNOON', 'NIGHT')),
  requested_time_in TIMESTAMPTZ,
  requested_time_out TIMESTAMPTZ,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  old_time_in TIMESTAMPTZ,
  old_time_out TIMESTAMPTZ,
  applied_at TIMESTAMPTZ,
  decided_by UUID REFERENCES public.profiles(id),
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_attendance_corrections_user_id ON public.attendance_corrections(user_id);
CREATE INDEX IF NOT EXISTS idx_attendance_corrections_status ON public.attendance_corrections(status);
CREATE INDEX IF NOT EXISTS idx_attendance_corrections_record_id ON public.attendance_corrections(record_id);

-- Upgrade path for databases created before record_id became nullable and
-- before date_key / session_type existed (for no-scan corrections).
ALTER TABLE public.attendance_corrections ALTER COLUMN record_id DROP NOT NULL;
ALTER TABLE public.attendance_corrections ADD COLUMN IF NOT EXISTS date_key DATE;
ALTER TABLE public.attendance_corrections ADD COLUMN IF NOT EXISTS session_type TEXT;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'attendance_corrections_session_type_check'
  ) THEN
    ALTER TABLE public.attendance_corrections
      ADD CONSTRAINT attendance_corrections_session_type_check
      CHECK (session_type IS NULL OR session_type IN ('MORNING', 'AFTERNOON', 'NIGHT'));
  END IF;
END $$;

ALTER TABLE public.attendance_corrections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own corrections" ON public.attendance_corrections;
CREATE POLICY "Users can view own corrections"
  ON public.attendance_corrections FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
  );

DROP POLICY IF EXISTS "Users can request their own corrections" ON public.attendance_corrections;
CREATE POLICY "Users can request their own corrections"
  ON public.attendance_corrections FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND status = 'pending'
    AND (
      -- Edit of an existing scan: the record must belong to the requester
      (
        record_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM public.attendance_records r
          WHERE r.id = record_id AND r.user_id = auth.uid()
        )
      )
      OR
      -- Missing-session / no-scan correction for a date on their schedule
      (
        record_id IS NULL
        AND date_key IS NOT NULL
        AND session_type IN ('MORNING', 'AFTERNOON', 'NIGHT')
      )
    )
  );

DROP POLICY IF EXISTS "Admins can manage corrections" ON public.attendance_corrections;
CREATE POLICY "Admins can manage corrections"
  ON public.attendance_corrections FOR ALL
  TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'));

-- ------------------------------------------------------------
-- 4. Flag corrected attendance rows (visible in History/exports)
-- ------------------------------------------------------------
ALTER TABLE public.attendance_records
  ADD COLUMN IF NOT EXISTS is_corrected BOOLEAN DEFAULT FALSE;

-- ------------------------------------------------------------
-- 5. RPC: admin approve/reject a correction with full audit trail
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.decide_attendance_correction(
  p_correction_id UUID,
  p_approve BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_is_admin BOOLEAN;
  v_correction public.attendance_corrections%ROWTYPE;
  v_record public.attendance_records%ROWTYPE;
  v_new_record_id UUID;
  v_day DATE;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'
  ) INTO v_is_admin;

  IF NOT v_is_admin THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only admins can decide corrections');
  END IF;

  SELECT * INTO v_correction
  FROM public.attendance_corrections
  WHERE id = p_correction_id
  FOR UPDATE;

  IF v_correction.id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Correction request not found');
  END IF;

  IF v_correction.status <> 'pending' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Correction request was already ' || v_correction.status);
  END IF;

  IF NOT p_approve THEN
    UPDATE public.attendance_corrections
    SET status = 'rejected', decided_by = auth.uid(), decided_at = NOW()
    WHERE id = v_correction.id;
    RETURN jsonb_build_object('success', true, 'status', 'rejected');
  END IF;

  -- ----------------------------------------------------------------
  -- Branch 1: NO-SCAN correction -> create the missing session row
  -- ----------------------------------------------------------------
  IF v_correction.record_id IS NULL THEN
    IF v_correction.requested_time_in IS NULL THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'A correction for a day without scans must include a requested Time In'
      );
    END IF;

    IF COALESCE(v_correction.session_type, '') NOT IN ('MORNING', 'AFTERNOON', 'NIGHT') THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'A session (Morning / Afternoon / Night) is required for a missing-scan correction'
      );
    END IF;

    IF v_correction.requested_time_in > NOW() + INTERVAL '5 minutes' THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'Requested Time In cannot be in the future'
      );
    END IF;

    v_day := (v_correction.requested_time_in AT TIME ZONE 'Asia/Manila')::date;

    IF v_correction.date_key IS NOT NULL AND v_correction.date_key <> v_day THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'Requested Time In does not fall on the requested date'
      );
    END IF;

    -- Do not create a duplicate session for that day
    IF EXISTS (
      SELECT 1 FROM public.attendance_records
      WHERE user_id = v_correction.user_id
        AND session_type = v_correction.session_type
        AND (time_in AT TIME ZONE 'Asia/Manila')::date = v_day
    ) THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'A ' || INITCAP(v_correction.session_type) || ' session already exists for that date'
      );
    END IF;

    INSERT INTO public.attendance_records (
      user_id, time_in, time_out, session_type, is_corrected
    )
    VALUES (
      v_correction.user_id,
      v_correction.requested_time_in,
      v_correction.requested_time_out,
      v_correction.session_type,
      TRUE
    )
    RETURNING id INTO v_new_record_id;

    UPDATE public.attendance_corrections
    SET old_time_in = NULL,
        old_time_out = NULL,
        status = 'approved',
        decided_by = auth.uid(),
        decided_at = NOW(),
        applied_at = NOW()
    WHERE id = v_correction.id;

    RETURN jsonb_build_object(
      'success', true,
      'status', 'approved',
      'created_record_id', v_new_record_id,
      'message', 'Missing attendance session created from approved correction'
    );
  END IF;

  -- ----------------------------------------------------------------
  -- Branch 2: edit of an existing scan
  -- ----------------------------------------------------------------
  SELECT * INTO v_record
  FROM public.attendance_records
  WHERE id = v_correction.record_id;

  IF v_record.id IS NULL THEN
    UPDATE public.attendance_corrections
    SET status = 'rejected', decided_by = auth.uid(), decided_at = NOW()
    WHERE id = v_correction.id;
    RETURN jsonb_build_object('success', false, 'error', 'Original attendance record no longer exists');
  END IF;

  -- Keep corrections on the same Manila calendar day as the original scan
  IF v_correction.requested_time_in IS NOT NULL
     AND (v_correction.requested_time_in AT TIME ZONE 'Asia/Manila')::date
         <> (v_record.time_in AT TIME ZONE 'Asia/Manila')::date THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Requested Time In must stay on the same date as the original scan'
    );
  END IF;

  -- Audit snapshot of previous values before applying the edit
  UPDATE public.attendance_corrections
  SET old_time_in = v_record.time_in,
      old_time_out = v_record.time_out,
      status = 'approved',
      decided_by = auth.uid(),
      decided_at = NOW(),
      applied_at = NOW()
  WHERE id = v_correction.id;

  UPDATE public.attendance_records
  SET time_in = COALESCE(v_correction.requested_time_in, time_in),
      time_out = COALESCE(v_correction.requested_time_out, time_out),
      is_corrected = TRUE
  WHERE id = v_record.id;

  RETURN jsonb_build_object('success', true, 'status', 'approved');
END;
$$;

GRANT EXECUTE ON FUNCTION public.decide_attendance_correction(UUID, BOOLEAN) TO authenticated;

-- ------------------------------------------------------------
-- 6. Requester name snapshots (admin lists survive profiles-RLS gaps)
-- ------------------------------------------------------------
ALTER TABLE public.leave_requests ADD COLUMN IF NOT EXISTS user_name TEXT;
ALTER TABLE public.attendance_corrections ADD COLUMN IF NOT EXISTS user_name TEXT;

-- Ensure optional profile columns referenced by RPCs exist on legacy
-- databases. Without `department`, the scan-PIN branch of
-- record_attendance() fails with "column department does not exist",
-- which surfaces on the hardware scanner as a generic scan failure.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS department TEXT DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS position TEXT DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS gender TEXT DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone TEXT DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS address TEXT DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS profile_picture TEXT DEFAULT '';

-- ------------------------------------------------------------
-- 7. Admin-safe staff name lookup RPC (bypasses profiles policies)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_staff_directory_names()
RETURNS TABLE (
  id UUID,
  full_name TEXT,
  department TEXT,
  "position" TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'
  ) THEN
    RAISE EXCEPTION 'Only admins can list staff names';
  END IF;

  RETURN QUERY
  SELECT p.id, p.full_name, COALESCE(p.department, ''), COALESCE(p.position, '')
  FROM public.profiles p
  WHERE p.role = 'user';
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_staff_directory_names() TO authenticated;

-- ------------------------------------------------------------
-- 8. Notifications table (per-user in-app notification feed)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  link TEXT,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON public.notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_unread ON public.notifications(user_id, created_at DESC) WHERE read_at IS NULL;

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own notifications" ON public.notifications;
CREATE POLICY "Users can view own notifications"
  ON public.notifications FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- Users may only mark their own notifications read / dismiss them
DROP POLICY IF EXISTS "Users can update own notifications" ON public.notifications;
CREATE POLICY "Users can update own notifications"
  ON public.notifications FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Users can delete own notifications" ON public.notifications;
CREATE POLICY "Users can delete own notifications"
  ON public.notifications FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

-- No direct INSERT policy: rows are created only by the triggers below.

-- ------------------------------------------------------------
-- 9. Notification producers (triggers cover every lifecycle event)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_admin_users(
  p_type TEXT,
  p_title TEXT,
  p_message TEXT,
  p_link TEXT DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  INSERT INTO public.notifications (user_id, type, title, message, link)
  SELECT p.id, p_type, p_title, p_message, p_link
  FROM public.profiles p
  WHERE p.role = 'admin' AND p.status = 'approved';
END;
$$;

-- 9a. Staff filed a leave request -> notify admins
CREATE OR REPLACE FUNCTION public.handle_leave_request_inserted()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_name TEXT;
  v_type_label TEXT;
BEGIN
  v_name := COALESCE(NULLIF(TRIM(NEW.user_name), ''), 'A staff member');
  v_type_label := CASE NEW.leave_type
    WHEN 'vacation' THEN 'Vacation Leave'
    WHEN 'sick' THEN 'Sick Leave'
    WHEN 'official_business' THEN 'Official Business'
    WHEN 'cto' THEN 'Compensatory Time Off'
    WHEN 'maternity' THEN 'Maternity Leave'
    WHEN 'paternity' THEN 'Paternity Leave'
    WHEN 'emergency' THEN 'Emergency Leave'
    ELSE 'Leave'
  END;

  PERFORM public.notify_admin_users(
    'leave_request',
    'New Leave Request',
    v_name || ' filed ' || v_type_label || ' for ' || NEW.start_date::text || ' to ' || NEW.end_date::text
      || COALESCE('. Reason: ' || LEFT(NEW.reason, 120), ''),
    '/admin-operations'
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_leave_requests_notify_insert ON public.leave_requests;
CREATE TRIGGER trg_leave_requests_notify_insert
  AFTER INSERT ON public.leave_requests
  FOR EACH ROW EXECUTE FUNCTION public.handle_leave_request_inserted();

-- 9b. Leave approved/rejected -> notify the requester
CREATE OR REPLACE FUNCTION public.handle_leave_request_updated()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('approved', 'rejected') THEN
    INSERT INTO public.notifications (user_id, type, title, message, link)
    VALUES (
      NEW.user_id,
      'leave_decision',
      CASE NEW.status WHEN 'approved' THEN 'Leave Request Approved' ELSE 'Leave Request Rejected' END,
      'Your leave request (' || NEW.start_date::text || ' to ' || NEW.end_date::text || ') was '
        || NEW.status || '. Approved leave days no longer count as absences.',
      '/profile'
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_leave_requests_notify_update ON public.leave_requests;
CREATE TRIGGER trg_leave_requests_notify_update
  AFTER UPDATE ON public.leave_requests
  FOR EACH ROW WHEN (NEW.status IS DISTINCT FROM OLD.status)
  EXECUTE FUNCTION public.handle_leave_request_updated();

-- 9c. Staff requested an attendance correction -> notify admins
CREATE OR REPLACE FUNCTION public.handle_correction_inserted()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_name TEXT;
  v_when TEXT;
BEGIN
  v_name := COALESCE(NULLIF(TRIM(NEW.user_name), ''), 'A staff member');
  v_when := COALESCE(
    CASE WHEN NEW.record_id IS NULL THEN ' (no scan that day — will create a session)' END,
    ''
  );

  PERFORM public.notify_admin_users(
    'correction_request',
    'New Correction Request',
    v_name || ' requested a time correction'
      || COALESCE(' for ' || NEW.date_key::text, '')
      || COALESCE(' (' || NEW.session_type || ')', '')
      || v_when
      || COALESCE('. Reason: ' || LEFT(NEW.reason, 120), ''),
    '/admin-operations'
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_attendance_corrections_notify_insert ON public.attendance_corrections;
CREATE TRIGGER trg_attendance_corrections_notify_insert
  AFTER INSERT ON public.attendance_corrections
  FOR EACH ROW EXECUTE FUNCTION public.handle_correction_inserted();

-- 9d. Correction approved/rejected -> notify the requester
CREATE OR REPLACE FUNCTION public.handle_correction_updated()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('approved', 'rejected') THEN
    INSERT INTO public.notifications (user_id, type, title, message, link)
    VALUES (
      NEW.user_id,
      'correction_decision',
      CASE NEW.status WHEN 'approved' THEN 'Correction Applied' ELSE 'Correction Rejected' END,
      CASE NEW.status
        WHEN 'approved' THEN 'Your attendance correction was approved and applied to your records.'
        ELSE 'Your attendance correction request was rejected.'
      END,
      '/history'
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_attendance_corrections_notify_update ON public.attendance_corrections;
CREATE TRIGGER trg_attendance_corrections_notify_update
  AFTER UPDATE ON public.attendance_corrections
  FOR EACH ROW WHEN (NEW.status IS DISTINCT FROM OLD.status)
  EXECUTE FUNCTION public.handle_correction_updated();

-- 9e. Pending account approved -> notify the employee
CREATE OR REPLACE FUNCTION public.handle_profile_approved()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF OLD.status = 'pending' AND NEW.status = 'approved' THEN
    INSERT INTO public.notifications (user_id, type, title, message, link)
    VALUES (
      NEW.id,
      'account_approved',
      'Account Approved',
      'Your municipal attendance account is approved. You can now record TIME IN / TIME OUT with your QR code.',
      '/dashboard'
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_notify_approved ON public.profiles;
CREATE TRIGGER trg_profiles_notify_approved
  AFTER UPDATE ON public.profiles
  FOR EACH ROW WHEN (NEW.status = 'approved' AND OLD.status = 'pending')
  EXECUTE FUNCTION public.handle_profile_approved();

-- ------------------------------------------------------------
-- 10. Scan-PIN lifecycle notifications
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_pin_verification_inserted()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF NEW.status = 'pending' THEN
    -- Staff: prompt to enter the PIN inline on their Dashboard
    INSERT INTO public.notifications (user_id, type, title, message, link)
    VALUES (
      NEW.user_id,
      'pin_required',
      'PIN Verification Required',
      'A ' || NEW.action || ' scan is waiting for your 4-digit PIN. Open your Dashboard to enter it — attendance will be recorded using the exact scan time ('
        || to_char(NEW.scanned_at AT TIME ZONE 'Asia/Manila', 'Mon DD, HH:MI AM')
        || ').',
      '/dashboard'
    );

    -- Admins: actionable alert containing the PIN to relay to the staff member
    PERFORM public.notify_admin_users(
      'pin_request',
      'New Scan PIN Pending',
      COALESCE(NULLIF(TRIM(NEW.user_name), ''), 'A staff member')
        || ' scanned ' || NEW.action || ' at '
        || to_char(NEW.scanned_at AT TIME ZONE 'Asia/Manila', 'Mon DD, HH:MI AM')
        || '. PIN: ' || NEW.pin_code
        || ' — share it so they can verify on their Dashboard (Operations -> Scan PINs).',
      '/admin-operations'
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_pending_pin_notify_insert ON public.pending_pin_verifications;
CREATE TRIGGER trg_pending_pin_notify_insert
  AFTER INSERT ON public.pending_pin_verifications
  FOR EACH ROW WHEN (NEW.status = 'pending')
  EXECUTE FUNCTION public.handle_pin_verification_inserted();

CREATE OR REPLACE FUNCTION public.handle_pin_verification_updated()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status = 'verified' THEN
      INSERT INTO public.notifications (user_id, type, title, message, link)
      VALUES (
        NEW.user_id,
        'pin_verified',
        'Attendance Confirmed',
        'Your ' || NEW.action || ' was verified with PIN and recorded using the exact scan time. Check your History for the entry.',
        '/history'
      );
    ELSIF NEW.status = 'expired' THEN
      INSERT INTO public.notifications (user_id, type, title, message, link)
      VALUES (
        NEW.user_id,
        'pin_expired',
        'PIN Verification Expired',
        'The 4-digit PIN for your ' || NEW.action || ' scan expired or was dismissed by the admin. Please scan again to record attendance.',
        '/dashboard'
      );
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_pending_pin_notify_update ON public.pending_pin_verifications;
CREATE TRIGGER trg_pending_pin_notify_update
  AFTER UPDATE ON public.pending_pin_verifications
  FOR EACH ROW WHEN (NEW.status IS DISTINCT FROM OLD.status)
  EXECUTE FUNCTION public.handle_pin_verification_updated();

-- ------------------------------------------------------------
-- 11. Departments directory (admin-managed signup choices)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  in_charge_name TEXT NOT NULL DEFAULT '',
  in_charge_position TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Upgrade path for department tables created before in-charge fields existed
ALTER TABLE public.departments ADD COLUMN IF NOT EXISTS in_charge_name TEXT NOT NULL DEFAULT '';
ALTER TABLE public.departments ADD COLUMN IF NOT EXISTS in_charge_position TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_departments_name ON public.departments(name);

ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can view departments" ON public.departments;
DROP POLICY IF EXISTS "Public can view departments" ON public.departments;
CREATE POLICY "Public can view departments"
  ON public.departments FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins can manage departments" ON public.departments;
CREATE POLICY "Admins can manage departments"
  ON public.departments FOR ALL
  TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'));
