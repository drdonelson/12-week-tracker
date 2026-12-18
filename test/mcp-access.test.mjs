import assert from 'node:assert/strict';
import test from 'node:test';
import { chatGPTCallback, chatGPTScopes } from '../mcp-consent.mjs';
import { trackerAccess } from '../supabase/functions/tracker-mcp/access.mjs';

test('MCP access requires the bound owner, OAuth client, resource and read scope', () => {
  const resource = 'https://tracker.example/functions/v1/tracker-mcp';
  const owner = 'owner';
  const context = { resource, owner };
  const claims = { sub: owner, role: 'authenticated', resource, client_id: 'oauth-client', tracker_access: 'read', scope: 'openid' };
  assert.equal(trackerAccess(claims, context), true);
  for (const change of [{ sub: 'another' }, { resource: '' }, { client_id: null }, { is_anonymous: true },
    { tracker_access: 'write' }, { role: 'service_role' }, { scope: 'email' }]) {
    assert.equal(trackerAccess({ ...claims, ...change }, context), false);
  }
  assert.equal(trackerAccess(claims, { resource }), false);
});

test('consent accepts the stable and connection-specific ChatGPT callbacks only', () => {
  assert.equal(chatGPTCallback('https://chatgpt.com/connector_platform_oauth_redirect'), true);
  assert.equal(chatGPTCallback('https://chatgpt.com/connector/oauth/callback-123'), true);
  assert.equal(chatGPTCallback('https://chatgpt.com/connector/oauth/callback-123?code=test', true), true);
  for (const uri of ['http://chatgpt.com/connector/oauth/123', 'https://chatgpt.com.evil.test/connector/oauth/123',
    'https://chatgpt.com/connector/oauth/123#x', 'https://chatgpt.com/connector/oauth/123?redirect=elsewhere',
    'https://x@chatgpt.com/connector/oauth/123', 'https://chatgpt.com/connector/oauth/123/other']) {
    assert.equal(chatGPTCallback(uri), false);
  }
});

test('consent accepts advertised identity scopes and rejects extra application privileges', () => {
  assert.deepEqual(chatGPTScopes('openid'), []);
  assert.deepEqual(chatGPTScopes('openid profile email phone offline_access'), ['Email address', 'Profile', 'Phone number']);
  assert.equal(chatGPTScopes('openid tracker:write'), null);
  assert.equal(chatGPTScopes('profile email'), null);
});
