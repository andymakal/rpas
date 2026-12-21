-- Add "excellent" to the overall-health answers: excellent, good, fair, poor
-- (shown as "Not good"), unsure. Replaces the CHECK constraint on the column with
-- a wider list; no existing value becomes invalid.
--
-- Idempotent and forward-only.

alter table public.person_health_observations
  drop constraint if exists person_health_observations_health_rating_check;

alter table public.person_health_observations
  add constraint person_health_observations_health_rating_check
  check (health_rating in ('excellent', 'good', 'fair', 'poor', 'unsure'));
