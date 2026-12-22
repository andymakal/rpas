-- Quote requests, as a MY WORK activity for the producers who prepare quotes.
--
-- A quote request is a case at the 'quote_requested' stage (see
-- 20261222160000_triage_workbench.sql): triage gathered what the customer wants
-- and handed it to a producer (the case's producer_id) to reach out by the
-- case's follow_up_date and prepare the quote. This catalog entry makes those
-- requests show up on the producer's My Work. It reads the existing cases table
-- and adds no table or column.
--
-- Routing: primary Ashley, Tyler, Lucas, Andy, Bob (the people who quote).
-- "Dulce (TEST)" gets the same row so the dev test login can see the card (it
-- does not exist in production). Matched by exact first name among active
-- producers. Forward-only and idempotent.
insert into public.work_functions (canonical_key, label, description, required_qualification, sort_order)
values
  ('quote_request',
   'Quote requests',
   'Customers who asked for a quote, handed to you from triage with what they want. Reach out by the date shown, prepare the quote, and move the case to Quote provided.',
   null,
   26)
on conflict (lower(canonical_key)) do update
  set label = excluded.label,
      description = excluded.description,
      required_qualification = excluded.required_qualification,
      sort_order = excluded.sort_order;

insert into public.producer_work_functions (producer_id, work_function_id, assignment_type, project_id, source)
select p.id, wf.id, 'primary', null::uuid, 'manual'
from public.producers p
cross join public.work_functions wf
where wf.canonical_key = 'quote_request'
  and coalesce(p.is_active, true)
  and p.first_name in ('Ashley', 'Tyler', 'Lucas', 'Andy', 'Bob', 'Dulce (TEST)')
on conflict (producer_id, work_function_id) where (project_id is null) do nothing;