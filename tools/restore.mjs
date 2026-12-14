import { copyFile, mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateState } from '../model.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const path = resolve(process.env.TRACKER_DATA ?? root + '/private/state.json');
const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== '--server-is-stopped') {
  throw Error('Usage: node tools/restore.mjs --server-is-stopped <backup-or-server-state.json>');
}
const source = resolve(args[1]);
if (source === path) throw Error('Select a backup file that differs from the live state path.');
const input = JSON.parse(await readFile(source, 'utf8'));
if (input.format !== 'execution-tracker-backup' && !Number.isSafeInteger(input.revision)) {
  throw Error('Choose a full tracker backup or a server state snapshot.');
}
validateState(input.state);

let previous;
try {
  previous = JSON.parse(await readFile(path, 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const revision = Math.max(Date.now(), previous?.revision ?? 0, input.revision ?? 0) + 1;
const temp = path + '.' + randomUUID() + '.tmp';
await mkdir(dirname(path), { recursive: true, mode: 0o700 });
try {
  if (previous) await copyFile(path, path + '.before-restore-' + revision);
  const handle = await open(temp, 'wx', 0o600);
  try {
    await handle.writeFile(JSON.stringify({ revision, state: input.state }) + '\n');
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(temp, path);
  console.log('Restored tracker state at revision ' + revision + '.');
} catch (error) {
  await unlink(temp).catch(() => {});
  throw error;
}
