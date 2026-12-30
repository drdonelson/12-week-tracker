import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';

const url = process.env.TRACKER_SUPABASE_URL ?? '';
const key = process.env.TRACKER_SUPABASE_KEY ?? '';
const isLocal = /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url);
const isHosted = /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url);
if (Boolean(url) !== Boolean(key) || (url && !(isLocal || isHosted)) ||
    (key && !/^sb_publishable_[\w-]+$/.test(key))) {
  throw Error('Set a Supabase project URL and a publishable key.');
}
const guestOnly = process.env.TRACKER_GUEST_ONLY === 'true';
if (guestOnly && url) throw Error('Guest-only builds require empty Supabase variables.');
if (process.env.CI && !guestOnly && (!isHosted || !key)) {
  throw Error('Set both Supabase repository variables or explicitly enable the guest-only release.');
}

const assets = ['index.html', 'legacy.html', 'styles.css', 'workspace.css', 'app.js', 'tracker.mjs', 'workout.mjs', 'workout-program.mjs', 'workout-media.mjs',
  'model.mjs', 'vault.mjs', 'sync.mjs', 'cloud.mjs', 'auth-ui.mjs', 'mcp-consent.mjs', 'migration.mjs', 'manifest.webmanifest', 'icon.png', '.nojekyll',
  'supabase/functions/_shared/model.mjs', 'supabase/functions/_shared/task-transfer.mjs'];
await rm('dist', { recursive: true, force: true });
await mkdir('dist/supabase/functions/_shared', { recursive: true });
await Promise.all(assets.map((file) => copyFile(file, 'dist/' + file)));
await build({ stdin: { contents: "export { createClient } from '@supabase/supabase-js';", resolveDir: process.cwd() },
  minify: true, bundle: true, format: 'esm', outfile: 'dist/supabase-client.mjs', target: 'safari16.4' });
const html = (await readFile('index.html', 'utf8')).replace('<body ', '<body data-built ');
await writeFile('dist/index.html', url
  ? html.replace("connect-src 'self'", "connect-src 'self' " + url)
    .replace('data-persistence="browser"', `data-persistence="cloud" data-cloud-url="${url}" data-cloud-key="${key}" data-public-signup="${process.env.TRACKER_PUBLIC_SIGNUP === 'true'}"`)
  : html);
const worker = await readFile('sw.js', 'utf8');
const contents = await Promise.all([...assets, 'supabase-client.mjs'].map((file) => readFile('dist/' + file)));
const fingerprint = createHash('sha256').update(worker);
for (const bytes of contents) fingerprint.update(bytes);
const version = fingerprint.digest('hex').slice(0, 16);
await writeFile('dist/sw.js', worker.replace('BUILD_VERSION', version));
