-- Reconcile schema Andy applied to PRODUCTION by hand (12/09 to 12/16) with no
-- migration file: customers secondary phone + mailing address, and the
-- household_contacts table. Definitions read from live prod on 2026-12-18.
-- Idempotent: a no-op on production, creates the objects on development.

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS phone_secondary       text,
  ADD COLUMN IF NOT EXISTS phone_secondary_label text,
  ADD COLUMN IF NOT EXISTS mailing_street        text,
  ADD COLUMN IF NOT EXISTS mailing_city          text,
  ADD COLUMN IF NOT EXISTS mailing_state         text,
  ADD COLUMN IF NOT EXISTS mailing_zip           text;

CREATE TABLE IF NOT EXISTS public.household_contacts (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_group_id uuid NOT NULL REFERENCES public.customer_groups(id) ON DELETE CASCADE,
  first_name        text NOT NULL,
  last_name         text,
  relationship      text,
  date_of_birth     date,
  phone             text,
  email             text,
  notes             text,
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS household_contacts_customer_group_id_idx
  ON public.household_contacts (customer_group_id);

-- Production has RLS on and no policies (service-role access only).
ALTER TABLE public.household_contacts ENABLE ROW LEVEL SECURITY;
