import { createState, equal, mergeStates, validateState } from './model.mjs';

export const LEGACY_KEYS = ['execution-tracker-v1', 'execution-tracker-items-v1'];

export async function legacyArchive(raw) {
  const values = Object.fromEntries(LEGACY_KEYS.map((key) => [key, raw[key] ?? null]));
  if (!Object.values(values).some((value) => value !== null)) return null;
  if (Object.values(values).some((value) => value !== null && typeof value !== 'string')) throw Error('Invalid legacy record export.');
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(values)));
  const id = [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return { id, capturedAt: new Date().toISOString(), raw: values };
}

export function mergeImport(current, incoming, choice) {
  const base = createState();
  // A matching legacy snapshot retains the archive date assigned on first import.
  incoming = { ...incoming, legacy: { ...incoming.legacy } };
  for (const [key, entry] of Object.entries(incoming.legacy)) {
    if (current.legacy[key] && equal(current.legacy[key].raw, entry.raw)) incoming.legacy[key] = current.legacy[key];
  }
  const result = mergeStates(base, incoming, current, choice === 'import');
  if (choice !== undefined) {
    try { validateState(result.state); }
    catch (error) {
      throw Error('These plans cannot be combined automatically. Both copies are available in their original backups. ' + error.message);
    }
  }
  return result;
}
