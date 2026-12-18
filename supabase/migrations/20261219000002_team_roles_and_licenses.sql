-- Team roles and licenses.
--
-- WHY: deciding who can take a piece of work (for example, who a 1035 life
-- review can be booked with) must not be guessed from a license. Everyone at the
-- agency is becoming life licensed, including support staff who do not write
-- policies (Nikki, Angie). So two separate facts are recorded per person:
--
--   company_role  what the person DOES at the agency: 'producer', 'support' or
--                 'management'. One value. Null = not recorded yet. (Management
--                 AUTHORITY, used by Today's Focus, stays the existing
--                 is_management flag: Andy and Bob are producers who also hold
--                 management authority.)
--   licenses      what the person HOLDS, any combination. The existing
--                 is_life_licensed and is_securities_licensed flags (securities =
--                 investment), plus a new is_money_manager_licensed flag.
--
-- Who can take which appointment is decided from these facts by the
-- appointment-eligibility decision rule (src/rules/appointment-eligibility.json),
-- not by hardcoded names.
--
-- The roster below is the state Bob gave on 2026-12-18. It is matched by first
-- AND last name so it applies the same in production and development, and so a
-- test account ("Dulce (TEST)") is matched only where named. Names that do not
-- exist in an environment are simply skipped. Licenses are set only where Bob
-- stated them; everything else is left unknown (null), never guessed.
--
-- Forward-only and idempotent, per the migration-deployment routine.

alter table public.producers
  add column if not exists company_role text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'producers_company_role_check') then
    alter table public.producers
      add constraint producers_company_role_check
      check (company_role is null or company_role in ('producer', 'support', 'management'));
  end if;
end
$$;

comment on column public.producers.company_role is
  'What the person does at the agency: producer, support or management. Null = not recorded. '
  'Separate from licenses (a support person can be life licensed) and from is_management '
  '(management authority, held by some producers).';

alter table public.producers
  add column if not exists is_money_manager_licensed boolean;

comment on column public.producers.is_money_manager_licensed is
  'Holds a money manager license. NULL = unknown, true = held, false = not held. '
  'One of three license facts with is_life_licensed and is_securities_licensed (investment).';

-- Producers. Andy and Bob hold all three licenses; the others life only.
update public.producers set
  company_role = 'producer',
  is_life_licensed = true,
  is_securities_licensed = true,
  is_money_manager_licensed = true
where (first_name, last_name) in (('Andy', 'Makal'), ('Bob', 'Pfromm'));

update public.producers set
  company_role = 'producer',
  is_life_licensed = true,
  is_securities_licensed = false,
  is_money_manager_licensed = false
where (first_name, last_name) in (('Ashley', 'Brown'), ('Tyler', 'Gee'), ('Lucas', 'Pearson'));

-- Life-licensed support.
update public.producers set
  company_role = 'support',
  is_life_licensed = true,
  is_securities_licensed = false,
  is_money_manager_licensed = false
where (first_name, last_name) in (('Nikki', 'Fox'), ('Angie', 'Strem'));

-- Support, licenses not recorded yet.
update public.producers set
  company_role = 'support'
where (first_name, last_name) in (
  ('Dulce', 'Velazquez'), ('Dulce (TEST)', 'Velazquez'), ('Gabe', 'Aldridge'),
  ('Eunice', 'Velez'), ('Abigail', 'Brown'), ('Kevin', 'Dickey'), ('Don', 'Rose')
);
