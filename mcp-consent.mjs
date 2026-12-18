export function chatGPTCallback(value, isResponse = false) {
  try {
    const url = new URL(value);
    return url.origin === 'https://chatgpt.com' && !url.username && !url.password && !url.hash
      && (isResponse || !url.search)
      && /^\/(?:connector_platform_oauth_redirect|connector\/oauth\/[A-Za-z0-9_-]+)$/.test(url.pathname);
  } catch { return false; }
}

const identityScopes = { email: 'Email address', profile: 'Profile', phone: 'Phone number' };
const allowedScopes = new Set(['openid', 'offline_access', ...Object.keys(identityScopes)]);

export function chatGPTScopes(value) {
  const scopes = new Set(typeof value === 'string' ? value.trim().split(/\s+/) : []);
  if (!scopes.has('openid') || [...scopes].some((scope) => !allowedScopes.has(scope))) return null;
  return Object.keys(identityScopes).filter((scope) => scopes.has(scope)).map((scope) => identityScopes[scope]);
}

export async function showMcpConsent(main, client, authorizationId) {
  main.innerHTML = '<h1>Connect Execution Tracker to ChatGPT</h1><p role="status">Checking the request…</p>';
  const status = main.querySelector('[role="status"]');
  const redirect = (value) => {
    if (!chatGPTCallback(value, true)) throw Error('This authorization request does not return to ChatGPT.');
    location.replace(value);
  };
  try {
    if (!/^[\w-]{1,256}$/.test(authorizationId)) throw Error('This authorization request is invalid.');
    const { data, error } = await client.auth.oauth.getAuthorizationDetails(authorizationId);
    if (error || !data) throw Error('This authorization request expired or could not be verified. Start again in ChatGPT.');
    if ('redirect_url' in data) return redirect(data.redirect_url);
    const identity = chatGPTScopes(data.scope);
    if (!chatGPTCallback(data.redirect_uri) || !identity) {
      throw Error('Start a read-only authorization from the Execution Tracker connection in ChatGPT.');
    }
    main.innerHTML = '<h1>Connect Execution Tracker to ChatGPT</h1>'
      + '<p>Allow ChatGPT to read your priorities, tasks, execution scores and task change history, including task notes.</p>'
      + (identity.length ? '<p>Identity information requested by ChatGPT · ' + identity.join(', ') + '</p>' : '')
      + '<p>Task updates require your review and confirmation in the tracker.</p>'
      + '<div class="flex gap"><button type="button" class="primary" data-consent="allow">Allow read-only access</button>'
      + '<button type="button" data-consent="deny">Deny</button></div><p role="status"></p>';
    const buttons = [...main.querySelectorAll('[data-consent]')];
    for (const button of buttons) button.onclick = async () => {
      for (const control of buttons) control.disabled = true;
      try {
        const decide = button.dataset.consent === 'allow' ? 'approveAuthorization' : 'denyAuthorization';
        const result = await client.auth.oauth[decide](authorizationId, { skipBrowserRedirect: true });
        if (result.error || !result.data?.redirect_url) throw Error('The request could not be completed. Try again.');
        redirect(result.data.redirect_url);
      } catch (problem) {
        main.querySelector('[role="status"]').textContent = problem.message;
        for (const control of buttons) control.disabled = false;
      }
    };
  } catch (problem) {
    status.textContent = problem.message;
  }
}
