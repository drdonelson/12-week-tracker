import { copy, equal, id, mergeStates, validateState } from './model.mjs';

const PREFIX = 'execution-tracker-v2-draft-';
const CACHE = 'execution-tracker-v2-cache';
const API = './api/state';

function readLocal(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

function localDrafts() {
  try {
    return Object.keys(localStorage).filter((key) => key.startsWith(PREFIX)).map((key) => [key, readLocal(key)])
      .filter(([, item]) => item?.draft && item?.base).sort((a, b) => b[1].at - a[1].at);
  } catch {
    return [];
  }
}

async function request(options) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  let response;
  try {
    response = await fetch(API, { credentials: 'same-origin', cache: 'no-store', signal: controller.signal, ...options });
  } finally {
    clearTimeout(timeout);
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok && response.status !== 409) {
    throw Error(result.error ?? (response.status === 401 ? 'Sign in again to synchronize.' : 'Private server unavailable.'));
  }
  return { ...result, conflict: response.status === 409 };
}

export function connect({ changed, status }) {
  const key = PREFIX + id();
  const stored = localDrafts()[0];
  let recovered = stored;
  let current = stored?.[1] ?? readLocal(CACHE);
  let pending = Boolean(stored);
  let syncing = false;
  let retrySoon = false;
  let conflict;
  let localOK = true;
  let timer;

  function saveLocal(storageKey, value) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(value));
      localOK = true;
    } catch {
      localOK = false;
    }
  }

  function clearSavedDrafts() {
    try {
      localStorage.removeItem(key);
      if (recovered && equal(readLocal(recovered[0]), recovered[1])) localStorage.removeItem(recovered[0]);
    } catch {
      // The confirmed server copy is still available.
    }
    recovered = null;
  }

  function journal() {
    current.at = Date.now();
    saveLocal(key, current);
  }

  function confirm(revision, state) {
    saveLocal(CACHE, { revision, base: state, draft: state });
    clearSavedDrafts();
  }

  function setDraft(state) {
    validateState(state);
    if (equal(current.draft, state)) return;
    current = { ...current, draft: state };
    pending = true;
    journal();
    status(localOK ? 'Saved on device · syncing…' : 'Saving to server…');
    clearTimeout(timer);
    timer = setTimeout(sync, 160);
  }

  function applySaved(remote, preferLocal) {
    const result = mergeStates(current.base, current.draft, remote.state, preferLocal);
    validateState(result.state);
    current = { revision: remote.revision, base: remote.state, draft: result.state };
    pending = !equal(result.state, remote.state);
    if (pending) journal();
    else confirm(remote.revision, remote.state);
    changed(current.draft);
  }

  async function sync() {
    if (syncing) { retrySoon = true; return; }
    if (conflict) return;
    syncing = true;
    try {
      if (pending) {
        const submitted = current.draft;
        const remote = await request({ method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Tracker-Write': '1' },
          body: JSON.stringify({ revision: current.revision, state: submitted }) });
        if (remote.conflict) {
          validateState(remote.state);
          const merged = mergeStates(current.base, current.draft, remote.state);
          try { validateState(merged.state); } catch { merged.conflicts.push('Interdependent plan records'); }
          if (merged.conflicts.length) {
            conflict = { remote, labels: merged.conflicts };
            status('Sync needs attention');
            changed(current.draft);
            return;
          }
          applySaved(remote, false);
          retrySoon = pending;
        } else {
          current = { ...current, revision: remote.revision, base: submitted };
          pending = !equal(current.draft, submitted);
          if (pending) { journal(); retrySoon = true; }
          else confirm(remote.revision, submitted);
        }
      } else {
        const remote = await request();
        validateState(remote.state);
        if (pending) {
          retrySoon = true;
          return;
        }
        const before = current?.draft;
        current = { revision: remote.revision, base: remote.state, draft: remote.state };
        confirm(remote.revision, remote.state);
        if (!equal(before, remote.state)) changed(current.draft);
        if (pending) retrySoon = true;
      }
      status(pending ? 'Saved on device · syncing…' : 'Saved to private server');
    } catch (error) {
      status(pending
        ? localOK ? 'Saved on device · sync pending' : 'Unsaved · keep this page open and export a backup'
        : current ? 'Offline · using saved copy' : error.message);
      if (!current) changed(null);
    } finally {
      syncing = false;
      if (retrySoon) { retrySoon = false; setTimeout(sync, 0); }
    }
  }

  const check = () => { if (!document.hidden) void sync(); };
  window.addEventListener('online', check);
  window.addEventListener('pageshow', check);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('focus', check);
  setInterval(check, 20000);

  return {
    start() {
      if (current) {
        try { validateState(current.draft); changed(current.draft); }
        catch { current = null; pending = false; }
      }
      void sync();
    },
    edit(apply) {
      const next = copy(current.draft);
      apply(next);
      setDraft(next);
      return current.draft;
    },
    sync,
    conflict() { return conflict; },
    resolve(preferLocal) {
      if (!conflict) return;
      applySaved(conflict.remote, preferLocal);
      conflict = null;
      changed(current.draft);
      void sync();
    },
    backups() { return localDrafts().map(([, entry]) => entry); },
  };
}
