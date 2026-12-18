-- Schedule appointments, as a MY WORK activity.
--
-- Adds the work-function catalog entry 'schedule_appointment': contact a
-- customer and put an appointment on a producer's calendar. It is deliberately
-- NOT 1035-specific. The 1035 candidate is its first source of work; a referral
-- the agency calls ("want to talk to a producer?") or a follow-up appointment can
-- feed the same activity later. The appointment itself is a calendar_blocks row
-- (the calendar is the spine); this migration adds no table.
--
-- Routing:
--   primary  Angie, Dulce. The operations team that makes the calls.
--   support  Gabe, Nikki, Eunice, Bob. They can help with any of it.
-- Matched by exact first name among active producers, so "Dulce (TEST)" is never
-- assigned. No license gate (required_qualification null).
--
-- 1035 scheduling state. A candidate on the Q4 1035 Review waits in the
-- scheduling queue until a calendar appointment exists for it. Whether it is
-- scheduled is DERIVED from calendar_blocks (source_type
-- 'project_customer_review', source_id = this row), so a cancelled or missed
-- appointment puts the customer back in the queue with nothing to reset. These
-- columns hold only what cannot be derived: how many times we have tried, when
-- to try again, and that the customer declined (which sends the decision back to
-- the producer; the system never closes it).
--
-- Forward-only and idempotent, per the migration-deployment routine.
insert into public.work_functions (canonical_key, label, description, required_qualification, sort_order)
values
  ('schedule_appointment',
   'Schedule appointments',
   'Contact a customer to set an appointment with a producer, and put it on the producer''s calendar. Record whether the customer was reached, and whether they set a time, asked to be called back, or do not want one.',
   null,
   36)
on conflict (lower(canonical_key)) do update
  set label = excluded.label,
      description = excluded.description,
      required_qualification = excluded.required_qualification,
      sort_order = excluded.sort_order;

insert into public.producer_work_functions (producer_id, work_function_id, assignment_type, project_id, source)
select p.id,
       wf.id,
       case when p.first_name in ('Angie', 'Dulce') then 'primary' else 'support' end,
       null::uuid,
       'manual'
from public.producers p
cross join public.work_functions wf
where wf.canonical_key = 'schedule_appointment'
  and coalesce(p.is_active, true)
  and p.first_name in ('Angie', 'Dulce', 'Gabe', 'Nikki', 'Eunice', 'Bob')
on conflict (producer_id, work_function_id) where (project_id is null) do nothing;

alter table public.project_customer_reviews
  add column if not exists schedule_attempts int not null default 0;
alter table public.project_customer_reviews
  add column if not exists schedule_last_attempt_at timestamptz;
alter table public.project_customer_reviews
  add column if not exists schedule_next_attempt_on date;
alter table public.project_customer_reviews
  add column if not exists schedule_declined_at timestamptz;

comment on column public.project_customer_reviews.schedule_attempts is
  'How many times operations has tried to schedule this candidate''s review.';
comment on column public.project_customer_reviews.schedule_next_attempt_on is
  'When to try scheduling again (set by a did-not-reach or a call-back-later). Null = due now.';
comment on column public.project_customer_reviews.schedule_declined_at is
  'Set when the customer said they do not want a review appointment. The candidate leaves the scheduling queue and the decision returns to the producer. Never closes the review by itself.';
