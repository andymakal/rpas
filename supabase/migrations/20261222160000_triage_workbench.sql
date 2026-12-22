-- Triage workbench: a My Work activity and one new stage.
--
-- 1. Work function 'triage': calling the referrals that arrived and are waiting
--    to be routed to a producer (cases at the 'triage' stage). It reads the
--    existing cases / case_touches tables and adds no table or column.
--    Routing: primary Gabe and Dulce (triage is Gabe's first work each day);
--    support Angie, Nikki, Eunice and Bob. Matched by exact first name among
--    active producers; "Dulce (TEST)" gets the same rows as Dulce so the dev
--    test login sees what Dulce sees (it does not exist in production).
--
-- 2. Stage 'quote_requested' ("Producer preparing quote"): the customer asked for
--    a quote, triage gathered what the producer needs, and a producer (the case's
--    producer_id) will reach out by the case's follow_up_date and prepare it. It
--    is a request to a producer like an appointment, but with no fixed time.
--    The producer's quote then moves the case to 'quoted' as it does today.
--    Triage never sends a quote.
--
-- Forward-only and idempotent, per the migration-deployment routine.
insert into public.work_functions (canonical_key, label, description, required_qualification, sort_order)
values
  ('triage',
   'Triage',
   'Call the referrals that just arrived and are waiting to be routed. Find out what the customer wants, gather what a producer needs, then set an appointment, hand a quote request to a producer, call back later, or close it out.',
   null,
   25)
on conflict (lower(canonical_key)) do update
  set label = excluded.label,
      description = excluded.description,
      required_qualification = excluded.required_qualification,
      sort_order = excluded.sort_order;

insert into public.producer_work_functions (producer_id, work_function_id, assignment_type, project_id, source)
select p.id,
       wf.id,
       case when p.first_name in ('Gabe', 'Dulce', 'Dulce (TEST)') then 'primary' else 'support' end,
       null::uuid,
       'manual'
from public.producers p
cross join public.work_functions wf
where wf.canonical_key = 'triage'
  and coalesce(p.is_active, true)
  and p.first_name in ('Gabe', 'Dulce', 'Dulce (TEST)', 'Angie', 'Nikki', 'Eunice', 'Bob')
on conflict (producer_id, work_function_id) where (project_id is null) do nothing;

insert into public.stage_translations
  (internal_status, agency_label, tier, stage_order, stale_threshold_days,
   is_active_case, is_won, is_lost, is_snoozed, is_prospect)
values
  ('quote_requested', 'Producer preparing quote', 1, 35, 7, true, false, false, false, false)
on conflict (internal_status) do update
  set agency_label = excluded.agency_label,
      tier = excluded.tier,
      stage_order = excluded.stage_order,
      stale_threshold_days = excluded.stale_threshold_days,
      is_active_case = excluded.is_active_case;