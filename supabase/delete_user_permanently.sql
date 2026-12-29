-- ============================================================
-- Permanent Account Deletion (public.profiles + auth.users)
-- Allows an authenticated ADMIN to permanently delete any other
-- user or admin account from Supabase, including Auth credentials.
-- Safe to re-run in the Supabase SQL Editor.
-- ============================================================

-- 1. Single user permanent delete
CREATE OR REPLACE FUNCTION public.admin_delete_user(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_caller_id UUID;
  v_caller_role TEXT;
BEGIN
  v_caller_id := auth.uid();

  IF v_caller_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Authentication required.'
    );
  END IF;

  SELECT role INTO v_caller_role
  FROM public.profiles
  WHERE id = v_caller_id;

  IF v_caller_role IS DISTINCT FROM 'admin' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Only administrators can permanently delete accounts.'
    );
  END IF;

  IF p_user_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Missing user id.'
    );
  END IF;

  IF p_user_id = v_caller_id THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'You cannot delete your own currently signed-in administrator account.'
    );
  END IF;

  -- Clear reviewer references so deleting an admin never hits FK errors
  IF to_regclass('public.leave_requests') IS NOT NULL THEN
    UPDATE public.leave_requests SET decided_by = NULL WHERE decided_by = p_user_id;
  END IF;

  IF to_regclass('public.attendance_corrections') IS NOT NULL THEN
    UPDATE public.attendance_corrections SET decided_by = NULL WHERE decided_by = p_user_id;
  END IF;

  -- Delete profile (cascades attendance_records, leave_requests, corrections, notifications, pins)
  DELETE FROM public.profiles WHERE id = p_user_id;

  -- Delete Auth user permanently (invalidates login & frees the email address)
  DELETE FROM auth.users WHERE id = p_user_id;

  RETURN jsonb_build_object('success', true);
EXCEPTION
  WHEN OTHERS THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', SQLERRM
    );
END;
$$;

-- 2. Bulk permanent delete
CREATE OR REPLACE FUNCTION public.admin_delete_users(p_user_ids UUID[])
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_caller_id UUID;
  v_caller_role TEXT;
  v_id UUID;
  v_deleted INTEGER := 0;
  v_skipped_self BOOLEAN := false;
BEGIN
  v_caller_id := auth.uid();

  IF v_caller_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Authentication required.'
    );
  END IF;

  SELECT role INTO v_caller_role
  FROM public.profiles
  WHERE id = v_caller_id;

  IF v_caller_role IS DISTINCT FROM 'admin' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Only administrators can permanently delete accounts.'
    );
  END IF;

  IF p_user_ids IS NULL OR array_length(p_user_ids, 1) IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'No accounts selected.'
    );
  END IF;

  FOREACH v_id IN ARRAY p_user_ids LOOP
    IF v_id = v_caller_id THEN
      v_skipped_self := true;
      CONTINUE;
    END IF;

    IF to_regclass('public.leave_requests') IS NOT NULL THEN
      UPDATE public.leave_requests SET decided_by = NULL WHERE decided_by = v_id;
    END IF;

    IF to_regclass('public.attendance_corrections') IS NOT NULL THEN
      UPDATE public.attendance_corrections SET decided_by = NULL WHERE decided_by = v_id;
    END IF;

    DELETE FROM public.profiles WHERE id = v_id;
    DELETE FROM auth.users WHERE id = v_id;
    v_deleted := v_deleted + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'success', true,
    'deleted', v_deleted,
    'skipped_self', v_skipped_self
  );
EXCEPTION
  WHEN OTHERS THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', SQLERRM
    );
END;
$$;

-- Tighten permissions: only authenticated callers may invoke (admin role checked inside)
REVOKE ALL ON FUNCTION public.admin_delete_user(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_delete_users(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_users(UUID[]) TO authenticated;
