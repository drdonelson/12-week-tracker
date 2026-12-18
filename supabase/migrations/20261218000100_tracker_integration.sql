-- The external adapter authenticates an owner-scoped credential before using the
-- service role. Browser sessions retain the original owner check and CAS function.
create or replace function public.save_tracker_workspace(p_owner uuid, p_revision bigint, p_state jsonb)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare saved_revision bigint;
begin
  if auth.role() is distinct from 'service_role'
    and (auth.uid() is null or auth.uid() is distinct from p_owner) then
    raise exception 'Workspace access denied' using errcode = '42501';
  end if;

  if p_revision = 0 then
    insert into public.tracker_workspaces (user_id, revision, state)
      values (p_owner, 1, p_state)
      on conflict (user_id) do nothing
      returning revision into saved_revision;
  else
    update public.tracker_workspaces
      set revision = revision + 1, state = p_state
      where user_id = p_owner and revision = p_revision
      returning revision into saved_revision;
  end if;

  return saved_revision;
end;
$$;

revoke all on function public.save_tracker_workspace(uuid, bigint, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.save_tracker_workspace(uuid, bigint, jsonb) to authenticated, service_role;
grant select on public.tracker_workspaces to service_role;
