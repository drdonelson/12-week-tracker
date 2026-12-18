-- ChatGPT can register public or confidential OAuth clients. Both must use
-- the exact ChatGPT redirect patterns and the same read-only resource claim.
create or replace function public.tracker_mcp_token_hook(event jsonb)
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
