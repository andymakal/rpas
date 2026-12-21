-- Light discovery: a short, structured record of what a customer wants and the
-- health facts that go with it, taken at triage (or later by a producer) and
-- handed to whoever does the analysis. Design and rationale: DISCOVERY_DESIGN.md.
--
-- Principles in this migration:
--   * Every searchable fact is a typed, constrained column (no JSON).
--   * Corrections edit a row in place (edited_at / edited_by_id); new information
--     inserts a new dated row. Nothing cascades on delete.
--   * Every table is server-only: RLS on with no policies, and all grants revoked
--     from PUBLIC, anon and authenticated. Only the service role reaches them.
--
-- Idempotent and forward-only.

-- ---------------------------------------------------------------------------
-- Lookup: why someone wants life insurance
-- ---------------------------------------------------------------------------
create table if not exists public.discovery_reason_types (
  code        text primary key,
  label       text not null check (length(btrim(label)) > 0),
  sort_order  integer not null,
  is_active   boolean not null default true
);

insert into public.discovery_reason_types (code, label, sort_order) values
  ('mortgage_protection',  'Mortgage protection',               10),
  ('income_replacement',   'Income replacement',                20),
  ('family_protection',    'Family protection',                 30),
  ('underage_children',    'Underage children',                 40),
  ('business',             'Business',                          50),
  ('collateral',           'Collateral for a loan',             60),
  ('cash_value_growth',    'Cash value growth',                 70),
  ('final_expenses',       'Final expenses',                    80),
  ('college_funding',      'College funding',                   90),
  ('inheritance',          'Leaving an inheritance',           100),
  ('retirement_income',    'Supplemental retirement income',   110),
  ('other_debt',           'Other debt',                       120),
  ('wants_to_know_cost',   'Wants to know what it costs',      130),
  ('not_sure',             'Not sure',                         140)
on conflict (code) do nothing;

-- ---------------------------------------------------------------------------
-- One row per person covered, per case, per conversation
-- ---------------------------------------------------------------------------
create table if not exists public.case_discovery (
  id                          uuid primary key default gen_random_uuid(),
  -- Created by the screen when it opens; a double-click or retry cannot save twice.
  client_request_id           uuid not null unique,
  case_id                     uuid not null references public.cases (id) on delete restrict,
  covered_customer_id         uuid not null references public.customers (id) on delete restrict,
  relationship_to_referred    text not null
    check (relationship_to_referred in ('self', 'spouse', 'child', 'business', 'other')),
  -- Picks the question set only. It is not the product and not the purpose.
  kind                        text not null
    check (kind in ('general_life', 'policy_review_1035')),
  product_interest            text
    check (product_interest in ('term', 'permanent', 'either', 'unsure')),
  taken_at                    timestamptz not null default now(),
  created_at                  timestamptz not null default now(),
  author_id                   uuid not null references auth.users (id) on delete restrict,
  author_name                 text not null check (length(btrim(author_name)) > 0),
  source                      text not null
    check (source in ('triage_call', 'producer_call', 'intake', 'other')),
  has_employer_coverage       text check (has_employer_coverage in ('yes', 'no', 'unsure')),
  has_individual_coverage     text check (has_individual_coverage in ('yes', 'no', 'unsure')),
  working_with_other_advisor  boolean,
  deadline_date               date,
  deadline_note               text,
  in_own_words                text,
  notes                       text,
  coverage_amount_requested   numeric(12, 2)
    check (coverage_amount_requested > 0 and coverage_amount_requested <> 'NaN'),
  monthly_budget              numeric(12, 2)
    check (monthly_budget >= 0 and monthly_budget <> 'NaN'),
  term_years_requested        integer check (term_years_requested between 1 and 60),
  edited_at                   timestamptz,
  edited_by_id                uuid references auth.users (id) on delete restrict,
  constraint case_discovery_edit_pair check ((edited_at is null) = (edited_by_id is null)),
  -- Targets for the composite keys below.
  constraint case_discovery_id_customer_key unique (id, covered_customer_id),
  constraint case_discovery_id_kind_key unique (id, kind)
);

create index if not exists case_discovery_case_person_idx
  on public.case_discovery (case_id, covered_customer_id, taken_at desc);
create index if not exists case_discovery_person_idx
  on public.case_discovery (covered_customer_id, taken_at desc);

-- ---------------------------------------------------------------------------
-- Reasons (many per discovery)
-- ---------------------------------------------------------------------------
create table if not exists public.case_discovery_reasons (
  discovery_id  uuid not null references public.case_discovery (id) on delete restrict,
  reason_code   text not null references public.discovery_reason_types (code) on delete restrict,
  primary key (discovery_id, reason_code)
);

create index if not exists case_discovery_reasons_reason_idx
  on public.case_discovery_reasons (reason_code, discovery_id);

-- ---------------------------------------------------------------------------
-- Health observations about a person. New information inserts a row; a
-- correction edits that row in place.
-- ---------------------------------------------------------------------------
create table if not exists public.person_health_observations (
  id                  uuid primary key default gen_random_uuid(),
  client_request_id   uuid not null unique,
  customer_id         uuid not null references public.customers (id) on delete restrict,
  discovery_id        uuid,
  observed_on         date not null,
  recorded_at         timestamptz not null default now(),
  author_id           uuid not null references auth.users (id) on delete restrict,
  author_name         text not null check (length(btrim(author_name)) > 0),
  source              text not null
    check (source in ('triage_call', 'producer_call', 'intake', 'application', 'other')),
  edited_at           timestamptz,
  edited_by_id        uuid references auth.users (id) on delete restrict,
  tobacco_status      text check (tobacco_status in ('never', 'former', 'current', 'unsure')),
  tobacco_last_used   date,
  health_rating       text check (health_rating in ('good', 'fair', 'poor', 'unsure')),
  height_in           integer check (height_in between 12 and 96),
  weight_lb           integer check (weight_lb between 3 and 800),
  notes               text,
  -- An observation can only point at a discovery about the same person. When
  -- discovery_id is null (a producer recording later) the key is not enforced.
  constraint person_health_observations_discovery_fk
    foreign key (discovery_id, customer_id)
    references public.case_discovery (id, covered_customer_id) on delete restrict,
  constraint person_health_observations_edit_pair
    check ((edited_at is null) = (edited_by_id is null)),
  constraint person_health_observations_last_use_needs_status
    check (tobacco_last_used is null or tobacco_status is not null),
  constraint person_health_observations_never_no_last_use
    check (not (tobacco_status = 'never' and tobacco_last_used is not null)),
  constraint person_health_observations_last_use_not_future
    check (tobacco_last_used is null or tobacco_last_used <= observed_on),
  constraint person_health_observations_has_a_fact
    check (tobacco_status is not null or health_rating is not null
           or height_in is not null or weight_lb is not null or notes is not null)
);

create index if not exists person_health_observations_person_idx
  on public.person_health_observations (customer_id, observed_on desc, recorded_at desc);
create index if not exists person_health_observations_discovery_idx
  on public.person_health_observations (discovery_id);

-- ---------------------------------------------------------------------------
-- 1035 / policy review facts. The database refuses this row on any other kind.
-- Issue date and insured age are read from the policy and date of birth; the
-- cash value and its date are copied once, because the policy's value is
-- overwritten over time and we need what we relied on.
-- ---------------------------------------------------------------------------
create table if not exists public.case_discovery_1035 (
  discovery_id                 uuid primary key,
  kind                         text not null default 'policy_review_1035'
    check (kind = 'policy_review_1035'),
  policy_id                    uuid references public.service_policies (id) on delete restrict,
  why_reviewing                text,
  has_policy_loans             text check (has_policy_loans in ('yes', 'no', 'unsure')),
  health_since_issue           text check (health_since_issue in ('better', 'same', 'worse', 'unsure')),
  tobacco_changed_since_issue  text check (tobacco_changed_since_issue in ('yes', 'no', 'unsure')),
  cash_value_seen              numeric(12, 2)
    check (cash_value_seen >= 0 and cash_value_seen <> 'NaN'),
  cash_value_as_of             date,
  constraint case_discovery_1035_kind_fk
    foreign key (discovery_id, kind)
    references public.case_discovery (id, kind) on delete restrict,
  constraint case_discovery_1035_cash_value_dated
    check (cash_value_seen is null or cash_value_as_of is not null)
);

create index if not exists case_discovery_1035_policy_idx
  on public.case_discovery_1035 (policy_id);

-- ---------------------------------------------------------------------------
-- Mortgage protection facts. Exists only while that reason is selected.
-- ---------------------------------------------------------------------------
create table if not exists public.case_discovery_mortgage (
  discovery_id      uuid primary key,
  reason_code       text not null default 'mortgage_protection'
    check (reason_code = 'mortgage_protection'),
  mortgage_balance  numeric(12, 2)
    check (mortgage_balance >= 0 and mortgage_balance <> 'NaN'),
  years_remaining   integer check (years_remaining >= 0),
  closing_date      date,
  lender_required   boolean,
  constraint case_discovery_mortgage_reason_fk
    foreign key (discovery_id, reason_code)
    references public.case_discovery_reasons (discovery_id, reason_code) on delete restrict
);

-- ---------------------------------------------------------------------------
-- The subject of a row cannot be changed after it is written.
-- ---------------------------------------------------------------------------
create or replace function public.discovery_lock_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_table_name = 'case_discovery' then
    if new.case_id is distinct from old.case_id
       or new.covered_customer_id is distinct from old.covered_customer_id
       or new.author_id is distinct from old.author_id
       or new.created_at is distinct from old.created_at then
      raise exception 'case_discovery: case, covered person, author and created time cannot be changed';
    end if;
  elsif tg_table_name = 'person_health_observations' then
    if new.customer_id is distinct from old.customer_id
       or new.author_id is distinct from old.author_id
       or new.recorded_at is distinct from old.recorded_at then
      raise exception 'person_health_observations: person, author and recorded time cannot be changed';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists case_discovery_lock_columns on public.case_discovery;
create trigger case_discovery_lock_columns
  before update on public.case_discovery
  for each row execute function public.discovery_lock_columns();

drop trigger if exists person_health_observations_lock_columns on public.person_health_observations;
create trigger person_health_observations_lock_columns
  before update on public.person_health_observations
  for each row execute function public.discovery_lock_columns();

revoke all on function public.discovery_lock_columns() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Current health picture, computed per attribute (never from "the latest row").
-- A row that records only a new weight does not erase an earlier tobacco answer.
-- Newest answer wins by observed_on, then recorded_at, then id. Each current
-- value carries the date it was last reported. security_invoker so the caller's
-- own privileges apply to the underlying table.
-- ---------------------------------------------------------------------------
create or replace view public.person_current_health
with (security_invoker = true) as
select
  p.customer_id,
  t.tobacco_status,
  t.tobacco_last_used,
  t.observed_on as tobacco_reported_on,
  h.health_rating,
  h.observed_on as health_rating_reported_on,
  ht.height_in,
  ht.observed_on as height_reported_on,
  w.weight_lb,
  w.observed_on as weight_reported_on
from (select distinct customer_id from public.person_health_observations) p
left join (
  select distinct on (customer_id) customer_id, tobacco_status, tobacco_last_used, observed_on
  from public.person_health_observations
  where tobacco_status is not null
  order by customer_id, observed_on desc, recorded_at desc, id desc
) t on t.customer_id = p.customer_id
left join (
  select distinct on (customer_id) customer_id, health_rating, observed_on
  from public.person_health_observations
  where health_rating is not null
  order by customer_id, observed_on desc, recorded_at desc, id desc
) h on h.customer_id = p.customer_id
left join (
  select distinct on (customer_id) customer_id, height_in, observed_on
  from public.person_health_observations
  where height_in is not null
  order by customer_id, observed_on desc, recorded_at desc, id desc
) ht on ht.customer_id = p.customer_id
left join (
  select distinct on (customer_id) customer_id, weight_lb, observed_on
  from public.person_health_observations
  where weight_lb is not null
  order by customer_id, observed_on desc, recorded_at desc, id desc
) w on w.customer_id = p.customer_id;

-- ---------------------------------------------------------------------------
-- Security: server-only. RLS on, no policies, grants revoked from every
-- browser-facing role. Only the service role reaches these.
-- ---------------------------------------------------------------------------
alter table public.discovery_reason_types       enable row level security;
alter table public.case_discovery               enable row level security;
alter table public.case_discovery_reasons       enable row level security;
alter table public.person_health_observations   enable row level security;
alter table public.case_discovery_1035          enable row level security;
alter table public.case_discovery_mortgage      enable row level security;

revoke all on table
  public.discovery_reason_types,
  public.case_discovery,
  public.case_discovery_reasons,
  public.person_health_observations,
  public.case_discovery_1035,
  public.case_discovery_mortgage,
  public.person_current_health
from public, anon, authenticated;

grant all on table
  public.discovery_reason_types,
  public.case_discovery,
  public.case_discovery_reasons,
  public.person_health_observations,
  public.case_discovery_1035,
  public.case_discovery_mortgage,
  public.person_current_health
to service_role;
