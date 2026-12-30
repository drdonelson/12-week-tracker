import { createServer } from 'node:http';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, open, unlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createState, validateState } from './model.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const seedPath = resolve(process.env.TRACKER_SEED ?? root + '/private/strategic-plan.json');
const dataPath = resolve(process.env.TRACKER_DATA ?? root + '/private/state.json');
const password = process.env.TRACKER_PASSWORD;
const username = process.env.TRACKER_USER ?? 'tracker';
const port = Number(process.env.TRACKER_PORT ?? 8787);
const origin = process.env.TRACKER_ORIGIN;
const LIMIT = 16 * 1024 * 1024;

if (!password || password.length < 16) throw Error('Set TRACKER_PASSWORD to a private password of at least 16 characters.');
if (seedPath === dataPath) throw Error('Use separate seed and state paths.');
if (origin && new URL(origin).origin !== origin) throw Error('TRACKER_ORIGIN must be the exact origin with no trailing slash.');
const digest = (value) => createHash('sha256').update(value).digest();
const expectedAuth = digest('Basic ' + Buffer.from(username + ':' + password).toString('base64'));
const files = new Map([
  ['/', ['index.html', 'text/html']], ['/index.html', ['index.html', 'text/html']],
  ['/manifest.webmanifest', ['manifest.webmanifest', 'application/manifest+json']],
  ['/icon.png', ['icon.png', 'image/png']], ['/legacy.html', ['legacy.html', 'text/html']], ['/styles.css', ['styles.css', 'text/css']],
  ['/workspace.css', ['workspace.css', 'text/css']], ['/app.js', ['app.js', 'text/javascript']],
  ['/workout.mjs', ['workout.mjs', 'text/javascript']],
  ['/workout-program.mjs', ['workout-program.mjs', 'text/javascript']],
  ['/workout-media.mjs', ['workout-media.mjs', 'text/javascript']],
  ['/tracker.mjs', ['tracker.mjs', 'text/javascript']], ['/model.mjs', ['model.mjs', 'text/javascript']],
  ...['model.mjs', 'task-transfer.mjs'].map((file) => {
    const asset = 'supabase/functions/_shared/' + file;
    return ['/' + asset, [asset, 'text/javascript']];
  }),
  ['/migration.mjs', ['migration.mjs', 'text/javascript']], ['/sync.mjs', ['sync.mjs', 'text/javascript']], ['/vault.mjs', ['vault.mjs', 'text/javascript']],
]);

async function writeAtomically(path, value) {
  const temp = path + '.' + randomUUID() + '.tmp';
  try {
    const file = await open(temp, 'wx', 0o600);
    try {
      await file.writeFile(JSON.stringify(value) + '\n');
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temp, path);
  } catch (error) {
    await unlink(temp).catch(() => {});
    throw error;
  }
}

await mkdir(dirname(dataPath), { recursive: true, mode: 0o700 });
let saved;
try {
  saved = JSON.parse(await readFile(dataPath, 'utf8'));
  validateState(saved.state);
  if (!Number.isSafeInteger(saved.revision) || saved.revision < 0) throw Error('Invalid tracker revision.');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  const seed = JSON.parse(await readFile(seedPath, 'utf8'));
  saved = { revision: 0, state: validateState(createState(seed)) };
  await writeAtomically(dataPath, saved);
}

function send(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

async function readJSON(request) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes <= LIMIT) chunks.push(chunk);
  }
  if (bytes > LIMIT) throw Error('The tracker exceeds the storage limit.');
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

let writes = Promise.resolve();
const server = createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' https://i.ytimg.com; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
  if (!timingSafeEqual(digest(request.headers.authorization ?? ''), expectedAuth)) {
    response.setHeader('WWW-Authenticate', 'Basic realm="Private Execution Tracker", charset="UTF-8"');
    return send(response, 401, { error: 'Sign in to your tracker.' });
  }

  try {
    const path = new URL(request.url, 'http://localhost').pathname;
    if (path === '/api/state' && request.method === 'GET') return send(response, 200, saved);
    if (path === '/api/state' && request.method === 'PUT') {
      const requestOrigin = request.headers.origin;
      const expectedOrigin = origin ?? 'http://' + request.headers.host;
      if (request.headers['x-tracker-write'] !== '1' || (requestOrigin && requestOrigin !== expectedOrigin)
          || !request.headers['content-type']?.startsWith('application/json')) {
        return send(response, 403, { error: 'Open the tracker from its configured origin.' });
      }
      let incoming;
      try {
        incoming = await readJSON(request);
        validateState(incoming.state);
      } catch (error) {
        return send(response, 400, { error: error.message });
      }
      const operation = writes.then(async () => {
        if (incoming.revision !== saved.revision) {
          return send(response, 409, saved);
        }
        const next = { revision: saved.revision + 1, state: incoming.state };
        await writeAtomically(dataPath + '.previous', saved);
        await writeAtomically(dataPath, next);
        saved = next;
        send(response, 200, { revision: saved.revision });
      });
      writes = operation.catch(() => {});
      await operation;
      return;
    }
    const asset = files.get(path);
    if (!asset || !['GET', 'HEAD'].includes(request.method)) return send(response, 404, { error: 'Not found.' });
    const [file, contentType] = asset;
    const source = await readFile(resolve(root, file));
    const body = file === 'index.html' ? source.toString('utf8').replace('data-persistence="browser"', 'data-persistence="server"') : source;
    response.writeHead(200, { 'Content-Type': contentType + '; charset=utf-8' });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch {
    if (!response.headersSent) send(response, 500, { error: 'The tracker could not access its storage. Try again.' });
    else response.end();
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log('Private Execution Tracker listening on http://127.0.0.1:' + server.address().port);
});
