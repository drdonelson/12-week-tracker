import { copy, equal, id, mergeStates, validateState } from './model.mjs';

const PREFIX = 'execution-tracker-v2-draft-';
const CACHE = 'execution-tracker-v2-cache';
const API = './api/state';

function readLocal(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

function localDrafts(prefix) {
  try {
    return Object.keys(localStorage).filter((key) => key.startsWith(prefix)).map((key) => [key, readLocal(key)])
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

export function connect({ changed, status, scope, transport = request }) {
  const prefix = scope ? 'execution-tracker-cloud-draft-' + scope + ':' : PREFIX;
  const cache = scope ? 'execution-tracker-cloud-cache-' + scope : CACHE;
  const key = prefix + id();
  const savedLabel = scope ? 'Synced to private workspace' : 'Saved to private server';
  const stored = localDrafts(prefix)[0];
  let recovered = stored;
  let current = stored?.[1] ?? readLocal(cache);
  let pending = Boolean(stored);
  let inFlight;
  let retrySoon = false;
  let conflict;
  let localOK = true;
  let timer;
  let stopped = false;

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
    saveLocal(cache, { revision, base: state, draft: state });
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

  async function exchange() {
    try {
      if (stopped) return;
      if (scope && !pending) {
        recovered = localDrafts(prefix)[0];
        if (recovered) {
          validateState(recovered[1].draft);
          validateState(recovered[1].base);
          current = recovered[1];
          pending = true;
          changed(current.draft);
        }
      }
      if (pending) {
        const submitted = current.draft;
        const remote = await transport({ method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Tracker-Write': '1' },
          body: JSON.stringify({ revision: current.revision, state: submitted }) });
        if (stopped) return;
        if (remote.conflict) {
          validateState(remote.state);
          const merged = mergeStates(current.base, current.draft, remote.state);
          let wholeCopy = false;
          try { validateState(merged.state); } catch { wholeCopy = true; }
          if (wholeCopy || merged.conflicts.length) {
            conflict = { remote, labels: merged.conflicts, wholeCopy };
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
          if (scope && localDrafts(prefix).length) retrySoon = true;
        }
      } else {
        const remote = await transport(undefined, current?.revision);
        if (stopped) return;
        if (pending) {
          retrySoon = true;
          return;
        }
        if (remote.unchanged) { status(savedLabel); return; }
        validateState(remote.state);
        const before = current?.draft;
        current = { revision: remote.revision, base: remote.state, draft: remote.state };
        confirm(remote.revision, remote.state);
        if (!equal(before, remote.state)) changed(current.draft);
        if (pending) retrySoon = true;
      }
      status(pending ? 'Saved on device · syncing…' : savedLabel);
    } catch (error) {
      if (stopped) return;
      status(pending
        ? localOK ? 'Saved on device · ' + (navigator.onLine ? error.message : 'offline, sync pending') : 'Unsaved · keep this page open and export a backup'
        : current ? 'Offline · using saved copy' : error.message);
      if (!current) changed(null);
    } finally {
      inFlight = null;
      if (retrySoon && !stopped) { retrySoon = false; setTimeout(sync, 0); }
    }
  }

  function sync() {
    if (conflict || stopped) return Promise.resolve();
    if (inFlight) return inFlight;
    inFlight = Promise.resolve().then(exchange);
    return inFlight;
  }

  const check = () => { if (!document.hidden) void sync(); };
  window.addEventListener('online', check);
  window.addEventListener('pageshow', check);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('focus', check);
  const poll = setInterval(check, 20000);
  window.addEventListener('beforeunload', (event) => {
    if (stopped || !pending || localOK) return;
    event.preventDefault();
    event.returnValue = '';
  });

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
      const problem = conflict;
      const local = current.draft;
      conflict = null;
      try {
        if (!problem.wholeCopy) applySaved(problem.remote, preferLocal);
        else {
          const { revision, state } = problem.remote;
          current = { revision, base: state, draft: state };
          pending = false;
          if (preferLocal) setDraft(local);
          else confirm(revision, state);
        }
      } catch (error) {
        conflict = problem;
        throw error;
      }
      changed(current.draft);
      void sync();
    },
    backups() { return localDrafts(prefix).map(([, entry]) => entry); },
    pending() { return pending || Boolean(localDrafts(prefix).length); },
    stop({ eraseDrafts = false } = {}) {
      stopped = true;
      clearTimeout(timer);
      clearInterval(poll);
      try {
        localStorage.removeItem(cache);
        if (eraseDrafts) for (const [draftKey] of localDrafts(prefix)) localStorage.removeItem(draftKey);
      } catch { /* Site storage may be unavailable. */ }
    },
  };
}
