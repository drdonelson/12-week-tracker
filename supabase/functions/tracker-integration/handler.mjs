import { createState, isDate, validateState } from '../_shared/model.mjs';
import { TaskError, applyTaskChanges, currentPriorities, outstandingTasks, taskHistory, taskRecord, taskView,
  weeklyScore } from '../_shared/task-transfer.mjs';

const MAX_BYTES = 128 * 1024;
const encoder = new TextEncoder();
const hex = (bytes) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const scopeList = ['read', 'write', 'clinical-summary:read'];

async function authenticate(request, credentials, now) {
  const match = /^Bearer (etr_[0-9a-f]{64})$/i.exec(request.headers.get('authorization') ?? '');
  if (!match) throw new TaskError('Tracker bearer credential required.', 401);
  const digest = hex(await crypto.subtle.digest('SHA-256', encoder.encode(match[1])));
  const matches = credentials.filter(({ sha256 }) => {
    // Compare fixed-length digests without an early exit.
    let difference = 0;
    for (let index = 0; index < digest.length; index++) difference |= digest.charCodeAt(index) ^ sha256.charCodeAt(index);
    return difference === 0;
  });
  if (matches.length !== 1 || Date.parse(matches[0].expiresAt) <= now.getTime()) {
    throw new TaskError('Invalid or expired tracker credential.', 401);
  }
  return matches[0];
}

export function credentialsFrom(raw) {
  const items = JSON.parse(raw ?? '[]');
  if (!Array.isArray(items) || items.some((item) => !item || !uuid.test(item.owner)
      || typeof item.name !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(item.name)
      || !/^[0-9a-f]{64}$/.test(item.sha256) || !Number.isFinite(Date.parse(item.expiresAt))
      || !Array.isArray(item.scopes) || item.scopes.some((scope) => !scopeList.includes(scope)))) {
    throw Error('Invalid tracker integration credentials configuration.');
  }
  return items;
}

function json(data, status = 200) {
  return Response.json(data, { status, headers: {
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    ...(status === 401 ? { 'WWW-Authenticate': 'Bearer realm="Execution Tracker"' } : {}),
  } });
}

async function readJSON(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') ?? '')) {
    throw new TaskError('Send application/json.', 415);
  }
  if (!request.body) throw new TaskError('Send a JSON request body.');
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let raw = '';
  let bytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > MAX_BYTES) {
      await reader.cancel();
      throw new TaskError('Request body exceeds 128 KB.', 413);
    }
    raw += decoder.decode(value, { stream: true });
  }
  try { return JSON.parse(raw + decoder.decode()); } catch { throw new TaskError('Invalid JSON.'); }
}

function dateInZone(now, zone) {
  const values = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone: zone,
  }).formatToParts(now).map(({ type, value }) => [type, value]));
  return [values.year, values.month, values.day].join('-');
}

function page(items, url) {
  const offset = Number(url.searchParams.get('offset') ?? 0);
  const limit = Number(url.searchParams.get('limit') ?? 25);
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new TaskError('Use offset >= 0 and limit between 1 and 100.');
  }
  const end = offset + limit;
  return { items: items.slice(offset, end), nextOffset: end < items.length ? end : null };
}

export function createIntegrationHandler({ credentials, storage, timeZone, clinicalSummary, clock = () => new Date() }) {
  return async (request) => {
    try {
      const now = clock();
      const caller = await authenticate(request, credentials, now);
      const url = new URL(request.url);
      const path = url.pathname.replace(/^(?:\/functions\/v1)?\/tracker-integration(?=\/|$)/, '');
      const get = request.method === 'GET';
      const write = request.method === 'POST' && ['/v1/preview', '/v1/changes'].includes(path);
      const taskPath = /^\/v1\/tasks\/([^/]+)(\/history)?$/.exec(path);
      const routes = ['/v1/priorities', '/v1/weekly-score', '/v1/tasks', '/v1/clinical-summary'];
      if (!write && !(get && (routes.includes(path) || taskPath))) throw new TaskError('Route not found.', 404);
      const scope = write ? 'write' : path === '/v1/clinical-summary' ? 'clinical-summary:read' : 'read';
      if (!caller.scopes.includes(scope)) throw new TaskError('This credential lacks the required scope.', 403);
      if (scope === 'clinical-summary:read') {
        if (!clinicalSummary) throw new TaskError('Hallmark OS summary is not configured.', 503);
        return json(await clinicalSummary(caller.owner));
      }
      const today = dateInZone(now, timeZone);
      const workspace = await storage.read(caller.owner);
      const state = validateState(workspace?.state ?? createState());
      if (path === '/v1/priorities') return json(currentPriorities(state, today));
      if (path === '/v1/weekly-score') {
        const date = url.searchParams.get('date') ?? today;
        if (!isDate(date)) throw new TaskError('Use a valid date in YYYY-MM-DD format.');
        return json(weeklyScore(state, date));
      }
      if (path === '/v1/tasks') return json(page(outstandingTasks(state, today), url));
      if (taskPath) {
        let taskId;
        try { taskId = decodeURIComponent(taskPath[1]); } catch { throw new TaskError('Invalid task identifier.'); }
        const row = taskRecord(state, taskId);
        if (!row) throw new TaskError('Task not found.', 404);
        return json(taskPath[2] ? page(taskHistory(row), url) : taskView(state, row));
      }

      const body = await readJSON(request);
      const apply = path === '/v1/changes';
      if (apply && (!body || body.approved !== true || Object.keys(body).some((key) => !['approved', 'changeSet'].includes(key)))) {
        throw new TaskError('Review the proposed changes and send approved: true with the change set.');
      }
      const result = applyTaskChanges(state, apply ? body.changeSet : body,
        { at: now.toISOString(), today, actor: caller.name, source: 'api' });
      if (apply && result.changed) {
        const revision = await storage.save(caller.owner, workspace?.revision ?? 0, result.state);
        if (revision === null) throw new TaskError('Workspace changed. Retrieve and review a fresh copy before retrying.', 409);
      }
      return json({ applied: apply, changed: result.changed,
        items: result.items.map((item) => apply ? item : { ...item, after: { ...item.after, version: item.before?.version ?? null } }) });
    } catch (error) {
      if (error instanceof TaskError) return json({ error: error.message }, error.status);
      return json({ error: 'Tracker data is temporarily unavailable.' }, 503);
    }
  };
}

// The upstream contract contains aggregate counts only, with one configured owner.
export function hallmarkReader({ owner, endpoint, token, fetcher = fetch }) {
  if (!endpoint && !owner && !token) return null;
  if (!uuid.test(owner) || !token || !endpoint) throw Error('Incomplete Hallmark OS configuration.');
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) throw Error('Use an HTTPS Hallmark OS summary URL.');
  return async (callerOwner) => {
    if (callerOwner !== owner) throw new TaskError('Hallmark OS summary is not configured for this owner.', 503);
    try {
      const response = await fetcher(url, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(5000),
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' } });
      if (!response.ok) throw Error('Upstream unavailable.');
      const data = await readJSON(response);
      const { asOf, total, reviewed, approved } = data;
      if (!isDate(asOf) || ![total, reviewed, approved].every((value) => Number.isSafeInteger(value) && value >= 0)
          || approved > reviewed || reviewed > total) throw Error('Unexpected summary.');
      return { source: 'Hallmark OS', asOf, total, reviewed, approved };
    } catch {
      throw new TaskError('Hallmark OS summary unavailable.', 502);
    }
  };
}
