-- Keep the existing backup format and commit dependent records atomically.
create table public.tracker_workspaces (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null check (revision > 0),
  state jsonb not null check (
    jsonb_typeof(state) = 'object'
    and (state->'schema' = '2'::jsonb) is true
    and octet_length(state::text) <= 4194304
  )
);

alter table public.tracker_workspaces enable row level security;
revoke all on public.tracker_workspaces from public, anon, authenticated;
grant select on public.tracker_workspaces to authenticated;
create policy read_own_workspace on public.tracker_workspaces
  for select to authenticated using ((select auth.uid()) = user_id);

-- Writes go through compare-and-swap, including creation at revision zero.
create function public.save_tracker_workspace(p_owner uuid, p_revision bigint, p_state jsonb)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare saved_revision bigint;
begin
  if auth.uid() is null or auth.uid() is distinct from p_owner then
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

revoke all on function public.save_tracker_workspace(uuid, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.save_tracker_workspace(uuid, bigint, jsonb) to authenticated;
