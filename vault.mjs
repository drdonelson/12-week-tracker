import { copy, createState, equal, mergeStates, validateState } from './model.mjs';

const STORAGE = 'execution-tracker-v2-encrypted-vault';
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const SALT_BYTES = 16;
const IV_BYTES = 12;
const VERSION = 1;
const ITERATIONS = 600000;

function bytesToBase64(bytes) {
  let binary = '';
  for (let start = 0; start < bytes.length; start += 4096) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 4096));
  }
  return btoa(binary);
}

function base64ToBytes(encoded) {
  return Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
}

async function deriveKey(passphrase, salt) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

async function encode(state, key, salt) {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const contents = encoder.encode(JSON.stringify(state));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, contents);
  return JSON.stringify({ version: VERSION, salt: bytesToBase64(salt), iv: bytesToBase64(iv),
    contents: bytesToBase64(new Uint8Array(encrypted)) });
}

function parseEnvelope(raw) {
  const envelope = JSON.parse(raw);
  if (envelope?.version !== VERSION || typeof envelope.salt !== 'string'
      || typeof envelope.iv !== 'string' || typeof envelope.contents !== 'string') {
    throw Error('This encrypted vault format is unsupported.');
  }
  return envelope;
}

async function decode(envelope, key) {
  const opened = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: base64ToBytes(envelope.iv) }, key, base64ToBytes(envelope.contents));
  return validateState(JSON.parse(decoder.decode(opened)));
}

export async function readExistingVault(passphrase) {
  const raw = localStorage.getItem(STORAGE);
  if (!raw) return null;
  const envelope = parseEnvelope(raw);
  const key = await deriveKey(passphrase, base64ToBytes(envelope.salt));
  return decode(envelope, key).catch(() => { throw Error('The vault could not be unlocked with that passphrase.'); });
}

export const vaultExists = () => Boolean(localStorage.getItem(STORAGE));

const withLock = (apply) => navigator.locks ? navigator.locks.request(STORAGE, apply) : apply();

export function connectBrowser({ changed, status }) {
  let key;
  let salt;
  let lastRaw;
  let base;
  let draft;
  let pendingConflict;
  let queue = Promise.resolve();
  let prompting = false;
  const lockedText = 'Vault locked';
  const savedText = 'Saved on this device';
  const edited = () => !equal(base, draft);

  function stored() {
    return localStorage.getItem(STORAGE);
  }

  async function unlock(passphrase, confirmation) {
    if (prompting) throw Error('Opening vault…');
    if (!crypto.subtle) throw Error('Encrypted storage requires a secure browser connection.');
    prompting = true;
    try {
      await withLock(async () => {
        const raw = stored();
        if (raw && confirmation !== undefined) throw Error('A vault already exists. Close this page and reopen to unlock it.');
        const existing = raw ? parseEnvelope(raw) : null;
        if (!existing && (passphrase.length < 12 || passphrase !== confirmation)) {
          throw Error(passphrase.length < 12 ? 'Use a passphrase of at least 12 characters.' : 'The passphrases must match.');
        }
        salt = existing ? base64ToBytes(existing.salt) : crypto.getRandomValues(new Uint8Array(SALT_BYTES));
        const derived = await deriveKey(passphrase, salt);
        const unlocked = existing ? await decode(existing, derived).catch(() => {
          throw Error('The vault could not be unlocked with that passphrase.');
        }) : createState();
        lastRaw = raw;
        if (!existing) {
          const encrypted = await encode(unlocked, derived, salt);
          if (stored() !== raw) throw Error('A vault was created in another tab. Reload to unlock it.');
          localStorage.setItem(STORAGE, encrypted);
          lastRaw = encrypted;
        }
        key = derived;
        base = unlocked;
        draft = unlocked;
      });
      status(savedText);
      changed(draft);
    } finally {
      prompting = false;
    }
  }

  async function flush() {
    if (!key || pendingConflict) return;
    await withLock(async () => {
      const raw = stored();
      if (!raw) throw Error('Vault storage was cleared.');
      if (raw !== lastRaw) {
        const envelope = parseEnvelope(raw);
        if (envelope.salt !== bytesToBase64(salt)) throw Error('The vault was replaced in another tab.');
        const remote = await decode(envelope, key);
        const result = mergeStates(base, draft, remote);
        try { validateState(result.state); } catch { result.conflicts.push('Interdependent plan records'); }
        if (result.conflicts.length) {
          pendingConflict = { remote, labels: result.conflicts, raw };
          status('Conflicting browser changes');
          changed(draft);
          return;
        }
        base = remote;
        lastRaw = raw;
        if (!equal(draft, result.state)) {
          draft = result.state;
          changed(draft);
        }
      }
      if (edited()) {
        const submitted = draft;
        const encrypted = await encode(submitted, key, salt);
        if (stored() !== raw) throw Error('The vault changed during the save. Retry saving.');
        localStorage.setItem(STORAGE, encrypted);
        base = submitted;
        lastRaw = encrypted;
      }
      status(edited() ? 'Encrypting changes…' : savedText);
    });
  }

  function sync() {
    queue = queue.then(flush).catch(() => {
      status('Save incomplete · retry or export a backup');
    });
    return queue;
  }

  window.addEventListener('storage', (event) => { if (event.key === STORAGE && key) void sync(); });
  window.addEventListener('beforeunload', (event) => {
    if (key && edited()) {
      event.preventDefault();
      event.returnValue = '';
    }
  });

  return {
    start() { status(lockedText); changed(null); },
    exists() { return Boolean(stored()); },
    unlock,
    edit(apply) {
      const next = copy(draft);
      apply(next);
      validateState(next);
      if (!equal(draft, next)) {
        draft = next;
        status('Encrypting changes…');
        void sync();
      }
      return draft;
    },
    sync,
    backups() { return []; },
    conflict() { return pendingConflict; },
    resolve(preferLocal) {
      if (!pendingConflict) return;
      const result = mergeStates(base, draft, pendingConflict.remote, preferLocal);
      validateState(result.state);
      base = pendingConflict.remote;
      lastRaw = pendingConflict.raw;
      draft = result.state;
      pendingConflict = null;
      changed(draft);
      void sync();
    },
  };
}
