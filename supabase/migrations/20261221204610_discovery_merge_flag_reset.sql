-- The merge functions raise a transaction-local flag so the lock trigger lets the
-- person (or case) change during a merge. A transaction-local flag lasts to the
-- end of the TRANSACTION, not the function, so clear it explicitly the moment the
-- merge statement is done. Anything else in the same transaction is locked again.
--
-- Idempotent and forward-only.

create or replace function public.discovery_merge_customer(p_loser uuid, p_winner uuid)
returns void
language plpgsql
set search_path = public
as $$
declare
  _done integer;
begin
  perform set_config('discovery.merging', 'on', true);
  with moved_discoveries as (
    update public.case_discovery
       set covered_customer_id = p_winner
     where covered_customer_id = p_loser
    returning id
  ),
  moved_observations as (
    update public.person_health_observations
       set customer_id = p_winner
     where customer_id = p_loser
    returning id
  )
  select 1 into _done;
  perform set_config('discovery.merging', 'off', true);
end;
$$;

create or replace function public.discovery_merge_case(p_loser uuid, p_winner uuid)
returns void
language plpgsql
set search_path = public
as $$
begin
  perform set_config('discovery.merging', 'on', true);
  update public.case_discovery set case_id = p_winner where case_id = p_loser;
  perform set_config('discovery.merging', 'off', true);
end;
$$;

revoke all on function public.discovery_merge_customer(uuid, uuid) from public, anon, authenticated;
grant execute on function public.discovery_merge_customer(uuid, uuid) to service_role;
revoke all on function public.discovery_merge_case(uuid, uuid) from public, anon, authenticated;
grant execute on function public.discovery_merge_case(uuid, uuid) to service_role;
