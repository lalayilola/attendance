-- ============================================================
-- Add Employment Status & optional Contract End Date to public.profiles
-- Values: Permanent, Casual, Job Order, Contract of Service, Co-terminus
-- Safe to re-run in the Supabase SQL Editor.
-- ============================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'employment_status'
  ) THEN
    ALTER TABLE public.profiles
      ADD COLUMN employment_status TEXT DEFAULT '';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'contract_end_date'
  ) THEN
    ALTER TABLE public.profiles
      ADD COLUMN contract_end_date DATE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_employment_status_check'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_employment_status_check
      CHECK (
        employment_status IS NULL OR employment_status IN (
          '',
          'Permanent',
          'Casual',
          'Job Order',
          'Contract of Service',
          'Co-terminus'
        )
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_profiles_employment_status
  ON public.profiles(employment_status);

CREATE INDEX IF NOT EXISTS idx_profiles_contract_end_date
  ON public.profiles(contract_end_date);
