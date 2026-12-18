-- OAuth grants are for the MCP resource only. Browser sessions still use the
-- original owner read policy and workspace compare-and-swap.
alter policy read_own_workspace on public.tracker_workspaces
  using ((select auth.uid()) = user_id and (select auth.jwt() ->> 'client_id') is null);

create or replace function public.save_tracker_workspace(p_owner uuid, p_revision bigint, p_state jsonb)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare saved_revision bigint;
begin
  if auth.role() is distinct from 'service_role' and
    (auth.uid() is null or auth.uid() is distinct from p_owner or (auth.jwt() ->> 'client_id') is not null) then
    raise exception 'Workspace access denied' using errcode = '42501';
  end if;
  if p_revision = 0 then
    insert into public.tracker_workspaces (user_id, revision, state)
      values (p_owner, 1, p_state) on conflict (user_id) do nothing
      returning revision into saved_revision;
  else
    update public.tracker_workspaces set revision = revision + 1, state = p_state
      where user_id = p_owner and revision = p_revision returning revision into saved_revision;
  end if;
  return saved_revision;
end;
$$;

-- Auth retains its normal audience. Add a resource-specific signed claim only
-- for OpenID grants whose registered callbacks all belong to ChatGPT.
create function public.tracker_mcp_token_hook(event jsonb)
returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  claims jsonb := event->'claims';
  oauth_client text := claims->>'client_id';
  issuer text := claims->>'iss';
begin
  if oauth_client is not null and issuer ~ '^https?://[^/]+/auth/v1$'
      and 'openid' = any(string_to_array(claims->>'scope', ' '))
      and exists (
        select 1 from auth.oauth_clients as client
        where client.id::text = oauth_client and client.deleted_at is null
          and client.client_type = 'public'
          and client.redirect_uris <> ''
          and not exists (
            select 1 from unnest(string_to_array(client.redirect_uris, ',')) as callbacks(uri)
            where uri !~ '^https://chatgpt\.com/(connector_platform_oauth_redirect|connector/oauth/[A-Za-z0-9_-]+)$'
          )
      ) then
    claims := claims || jsonb_build_object(
      'resource', regexp_replace(issuer, '/auth/v1$', '/functions/v1/tracker-mcp'),
      'tracker_access', 'read'
    );
  end if;
  return jsonb_build_object('claims', claims);
end;
$$;

revoke all on function public.tracker_mcp_token_hook(jsonb) from public, anon, authenticated;
grant execute on function public.tracker_mcp_token_hook(jsonb) to supabase_auth_admin;
