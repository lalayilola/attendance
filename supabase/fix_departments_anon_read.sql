-- ============================================================
-- Targeted fix: make the departments list readable by the
-- anonymous (pre-login) signup page.
-- Symptom: anon REST call to /rest/v1/departments returns 200 []
-- while admins see departments — RLS lacks an anon SELECT policy.
-- Safe to re-run.
-- ============================================================

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT ON public.departments TO anon, authenticated;

ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can view departments" ON public.departments;
DROP POLICY IF EXISTS "Public can view departments" ON public.departments;
CREATE POLICY "Public can view departments"
  ON public.departments FOR SELECT
  TO anon, authenticated
  USING (true);
