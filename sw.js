const prefix = 'execution-tracker-shell-' + self.registration.scope + ':';
const name = prefix + 'BUILD_VERSION';
const files = ['./', './index.html', './legacy.html', './workspace.css', './styles.css', './app.js',
  './tracker.mjs', './workout.mjs', './workout-program.mjs', './workout-media.mjs', './model.mjs', './sync.mjs', './vault.mjs', './cloud.mjs', './auth-ui.mjs', './mcp-consent.mjs', './migration.mjs',
  './supabase-client.mjs', './manifest.webmanifest', './icon.png',
  './supabase/functions/_shared/model.mjs', './supabase/functions/_shared/task-transfer.mjs'];
const shell = new Set(files.map((file) => new URL(file, self.registration.scope).href));

self.addEventListener('install', (event) => event.waitUntil(caches.open(name).then((cache) => cache.addAll(files.map(file => new Request(new URL(file, self.registration.scope), { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (event) => event.waitUntil(caches.keys().then((keys) =>
  Promise.all(keys.filter((key) => key.startsWith(prefix) && key !== name).map((key) => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.search = '';
  url.hash = '';
  if (!shell.has(url.href)) return;
  event.respondWith(caches.open(name).then(async (cache) =>
    (await cache.match(url.href)) ?? fetch(event.request)));
});
