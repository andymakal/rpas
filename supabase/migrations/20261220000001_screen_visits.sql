-- Screen visit log: one row each time a signed-in employee opens an internal screen.
-- Answers "which screens does anyone actually use, and who?". The `screen` value is the
-- route pattern with record ids replaced by :id (for example
-- /projects/:id/contact-review), never a customer id or a query string.
-- Only the server (service role) writes or reads this table; RLS is on with no policies.

create table if not exists public.screen_visits (
  id          bigint generated always as identity primary key,
  user_id     uuid        not null,
  user_email  text,
  screen      text        not null,
  visited_at  timestamptz not null default now()
);

create index if not exists screen_visits_screen_visited_idx
  on public.screen_visits (screen, visited_at desc);
create index if not exists screen_visits_visited_idx
  on public.screen_visits (visited_at desc);

alter table public.screen_visits enable row level security;

-- Usage summary for the Screen Usage page: per screen, visits, the people who opened
-- it, and the last visit, over the last `p_days` days.
create or replace function public.screen_usage_summary(p_days integer default 30)
returns table (
  screen      text,
  visits      bigint,
  people      text[],
  last_visit  timestamptz
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    v.screen,
    count(*)                                     as visits,
    array_agg(distinct coalesce(v.user_email, v.user_id::text)) as people,
    max(v.visited_at)                            as last_visit
  from public.screen_visits v
  where v.visited_at >= now() - make_interval(days => greatest(p_days, 1))
  group by v.screen
  order by count(*) desc, v.screen
$$;

revoke all on function public.screen_usage_summary(integer) from public, anon, authenticated;
grant execute on function public.screen_usage_summary(integer) to service_role;
