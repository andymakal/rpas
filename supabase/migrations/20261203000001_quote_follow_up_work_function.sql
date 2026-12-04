-- Quote Follow-Up, as a MY WORK activity.
--
-- Adds the work-function catalog entry 'quote_follow_up': following up on quotes
-- that were provided and have not moved (cases at the 'quoted' stage). It is
-- case-based and agency-wide, so it reads the existing cases / case_touches /
-- case_status_history tables and adds no table or column. This migration only
-- seeds the catalog row and who is routed to it.
--
-- Routing:
--   primary  Ashley, Tyler, Lucas, Andy. They quote, so their own quotes are
--            their work. They start on "My quotes".
--   support  Gabe, Dulce, Angie, Nikki, Eunice, Bob. They can help with anyone's
--            quote. They start on "All quotes".
-- Quotes with no owner are available to either group to take.
--
-- No license gate (required_qualification null). sort_order 35 places it just
-- after Outreach (30). Forward-only and idempotent, per the migration-deployment
-- routine.
insert into public.work_functions (canonical_key, label, description, required_qualification, sort_order)
values
  ('quote_follow_up',
   'Quote follow-up',
   'Follow up by phone on quotes that were provided and have not moved. Record whether the customer was reached, and decide whether to send an unreached quote back to the referring LSP.',
   null,
   35)
on conflict (lower(canonical_key)) do update
  set label = excluded.label,
      description = excluded.description,
      required_qualification = excluded.required_qualification,
      sort_order = excluded.sort_order;

-- Agency-wide assignments (project_id null), source 'manual' so a migration_seed
-- cleanup never sweeps them. Matched by exact first name among active producers
-- so "Dulce (TEST)" is never assigned.
insert into public.producer_work_functions (producer_id, work_function_id, assignment_type, project_id, source)
select p.id, wf.id,
       case when p.first_name in ('Ashley', 'Tyler', 'Lucas', 'Andy') then 'primary' else 'support' end,
       null::uuid,
       'manual'
from public.producers p
cross join public.work_functions wf
where wf.canonical_key = 'quote_follow_up'
  and coalesce(p.is_active, true)
  and p.first_name in ('Ashley', 'Tyler', 'Lucas', 'Andy', 'Gabe', 'Dulce', 'Angie', 'Nikki', 'Eunice', 'Bob')
on conflict (producer_id, work_function_id) where (project_id is null) do nothing;
