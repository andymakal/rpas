-- Two changes for the discovery screen.
--
-- 1. Reasons are grouped for display (family, legacy and value, business and
--    other) so related reasons sit in one column. The group is DATA on the
--    reason row, not code, so the business can move a reason without a release.
--
-- 2. "Underage children" gets its follow-up question: the youngest child's age.
--    It follows the same pattern as the mortgage details: a small table that
--    can exist only while that reason is selected (composite key to the reasons
--    table), with the age limited to 0 through 17.
--
-- Idempotent and forward-only.

alter table public.discovery_reason_types add column if not exists display_group text;

update public.discovery_reason_types set display_group = 'family',   sort_order = 10 where code = 'income_replacement';
update public.discovery_reason_types set display_group = 'family',   sort_order = 20 where code = 'mortgage_protection';
update public.discovery_reason_types set display_group = 'family',   sort_order = 30 where code = 'underage_children';
update public.discovery_reason_types set display_group = 'family',   sort_order = 40 where code = 'family_protection';
update public.discovery_reason_types set display_group = 'family',   sort_order = 50 where code = 'college_funding';
update public.discovery_reason_types set display_group = 'family',   sort_order = 60 where code = 'other_debt';
update public.discovery_reason_types set display_group = 'value',    sort_order = 10 where code = 'cash_value_growth';
update public.discovery_reason_types set display_group = 'value',    sort_order = 20 where code = 'inheritance';
update public.discovery_reason_types set display_group = 'value',    sort_order = 30 where code = 'final_expenses';
update public.discovery_reason_types set display_group = 'value',    sort_order = 40 where code = 'retirement_income';
update public.discovery_reason_types set display_group = 'business', sort_order = 10 where code = 'business';
update public.discovery_reason_types set display_group = 'business', sort_order = 20 where code = 'collateral';
update public.discovery_reason_types set display_group = 'business', sort_order = 30 where code = 'wants_to_know_cost';
update public.discovery_reason_types set display_group = 'business', sort_order = 40 where code = 'not_sure';

-- Any reason added later must name its group.
update public.discovery_reason_types set display_group = 'business' where display_group is null;
alter table public.discovery_reason_types alter column display_group set not null;

alter table public.discovery_reason_types
  drop constraint if exists discovery_reason_types_display_group_check;
alter table public.discovery_reason_types
  add constraint discovery_reason_types_display_group_check
  check (display_group in ('family', 'value', 'business'));

create table if not exists public.case_discovery_children (
  discovery_id        uuid primary key,
  reason_code         text not null default 'underage_children'
    check (reason_code = 'underage_children'),
  youngest_child_age  smallint check (youngest_child_age between 0 and 17),
  constraint case_discovery_children_reason_fk
    foreign key (discovery_id, reason_code)
    references public.case_discovery_reasons (discovery_id, reason_code) on delete restrict
);

alter table public.case_discovery_children enable row level security;
revoke all on table public.case_discovery_children from public, anon, authenticated;
grant all on table public.case_discovery_children to service_role;
