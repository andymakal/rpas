-- Move a merged-away customer's discovery records to the surviving customer.
--
-- case_discovery and person_health_observations reference each other (an
-- observation points at a discovery about the SAME person), so neither can be
-- re-pointed first on its own. Doing both in ONE statement lets the database
-- check the constraint after both have moved. Called by the customer merge route
-- before it deletes the loser. Server-only: executable by the service role.
--
-- The subject of a discovery row is normally locked (a trigger refuses to change
-- the person). A merge is the one legitimate change, so the function raises a
-- transaction-local flag that the trigger honors for the person column only.
-- Author, created and recorded times stay locked even during a merge.
--
-- Idempotent and forward-only.

create or replace function public.discovery_lock_columns()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  merging boolean := coalesce(current_setting('discovery.merging', true), '') = 'on';
begin
  if tg_table_name = 'case_discovery' then
    if (new.case_id is distinct from old.case_id and not merging)
       or (new.covered_customer_id is distinct from old.covered_customer_id and not merging)
       or new.author_id is distinct from old.author_id
       or new.created_at is distinct from old.created_at then
      raise exception 'case_discovery: case, covered person, author and created time cannot be changed';
    end if;
  elsif tg_table_name = 'person_health_observations' then
    if (new.customer_id is distinct from old.customer_id and not merging)
       or new.author_id is distinct from old.author_id
       or new.recorded_at is distinct from old.recorded_at then
      raise exception 'person_health_observations: person, author and recorded time cannot be changed';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.discovery_lock_columns() from public, anon, authenticated;

create or replace function public.discovery_merge_customer(p_loser uuid, p_winner uuid)
returns void
language plpgsql
set search_path = public
as $$
declare
  _done integer;
begin
  -- Transaction-local: reset automatically when this call's transaction ends.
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
end;
$$;

revoke all on function public.discovery_merge_customer(uuid, uuid) from public, anon, authenticated;
grant execute on function public.discovery_merge_customer(uuid, uuid) to service_role;

-- A merged case: its discovery moves to the surviving case. The case is not part
-- of the person key, so this needs the same flag only for the case column.
create or replace function public.discovery_merge_case(p_loser uuid, p_winner uuid)
returns void
language plpgsql
set search_path = public
as $$
begin
  perform set_config('discovery.merging', 'on', true);
  update public.case_discovery set case_id = p_winner where case_id = p_loser;
end;
$$;

revoke all on function public.discovery_merge_case(uuid, uuid) from public, anon, authenticated;
grant execute on function public.discovery_merge_case(uuid, uuid) to service_role;
