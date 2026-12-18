export const OAUTH_SCOPE = 'openid';

export function trackerAccess(claims, { resource, owner }) {
  return Boolean(owner && claims?.sub === owner && claims.role === 'authenticated' && !claims.is_anonymous
    && typeof claims.client_id === 'string' && claims.client_id
    && claims.resource === resource && claims.tracker_access === 'read'
    && typeof claims.scope === 'string' && claims.scope.split(' ').includes(OAUTH_SCOPE));
}

export function resourceMetadata(resource, issuer) {
  return { resource, authorization_servers: [issuer], scopes_supported: [OAUTH_SCOPE],
    bearer_methods_supported: ['header'], resource_name: 'Execution Tracker' };
}
