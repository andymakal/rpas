-- Reconcile schema that was applied to PRODUCTION by hand (SQL editor) with no
-- migration file, so the files become the source of truth again and the
-- DEVELOPMENT database can be brought level with production.
--
-- Every statement here was read from the live production schema on 2026-12-04
-- (column types, defaults, constraint definitions, the sequence, RLS) and is
-- written to be a NO-OP where it already exists. On production this migration
-- therefore changes nothing; on development it adds what is missing.
--
-- Sources (commits on main that applied these by hand):
--   2a257ac  cases owner/insured distinction
--   da0d2ab  service_policies owner/insured + beneficiary customer links
--   b80de2f  carrier forms library (carrier_forms table)
--   245303a  quote_no_contact stage ("Quote: Following Up")
--   2da87c4  PIMCO carrier row
--   (customers.customer_number and the appointment_set label were found only
--    by comparing the two live schemas.)

-- ── cases: policy owner when the owner is not the insured ────────────────────
alter table public.cases
  add column if not exists owner_is_insured  boolean not null default true,
  add column if not exists owner_customer_id uuid references public.customers (id) on delete set null,
  add column if not exists owner_first_name  text,
  add column if not exists owner_last_name   text;

-- ── service_policies: owner/insured and beneficiary customer links ───────────
alter table public.service_policies
  add column if not exists owner_is_insured                   boolean not null default true,
  add column if not exists insured_customer_id                uuid references public.customers (id) on delete set null,
  add column if not exists primary_beneficiary_customer_id    uuid references public.customers (id) on delete set null,
  add column if not exists contingent_beneficiary_customer_id uuid references public.customers (id) on delete set null;

-- ── customers: human-readable customer number (C-1001, C-1002, ...) ─────────
create sequence if not exists public.customers_number_seq start with 1001 increment by 1;

alter table public.customers
  add column if not exists customer_number text default ('C-'::text || nextval('public.customers_number_seq'::regclass));

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'customers_customer_number_unique'
      and conrelid = 'public.customers'::regclass
  ) then
    alter table public.customers
      add constraint customers_customer_number_unique unique (customer_number);
  end if;
end $$;

-- ── carrier_forms: the carrier forms library ─────────────────────────────────
create table if not exists public.carrier_forms (
  id            uuid primary key default gen_random_uuid(),
  carrier_id    uuid references public.carriers (id) on delete set null,
  form_name     text not null,
  form_number   text,
  description   text,
  form_category text not null default 'carrier'::text,
  sr_types      text[],
  states        text[],
  file_url      text,
  is_fillable   boolean default false,
  fill_handler  text,
  is_current    boolean default true,
  superseded_by uuid references public.carrier_forms (id) on delete set null,
  notes         text,
  created_at    timestamptz default now()
);

-- Production has RLS on with no policies: only the service role (server
-- routes) can read or write it.
alter table public.carrier_forms enable row level security;

-- ── stage_translations ───────────────────────────────────────────────────────
insert into public.stage_translations
  (internal_status, agency_label, tier, stage_order, stale_threshold_days,
   is_active_case, is_won, is_lost, is_snoozed, is_prospect)
values
  ('quote_no_contact', 'Quote: Following Up', 1, 41, null, true, false, false, false, false)
on conflict (internal_status) do nothing;

-- Production relabeled the appointment stage; match it.
update public.stage_translations
set agency_label = 'Appointment Set'
where internal_status = 'appointment_set'
  and agency_label is distinct from 'Appointment Set';

-- ── carriers: PIMCO (added to the seed file; inserted on production by hand) ─
insert into public.carriers (name, short_name, is_active)
select 'PIMCO', 'PIMCO', true
where not exists (select 1 from public.carriers where name = 'PIMCO');
