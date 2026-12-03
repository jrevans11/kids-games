// Service worker: lets the games open with no internet.
// - Pages, scripts and JSON: ask the internet first (so updates show up), fall back to the saved copy.
// - Big files (assets/, vendor/, fonts/): use the saved copy first, fetch + save it if we don't have it yet.
// Saved copies live in Cache Storage under CACHE. The home page's "Save for offline" buttons (offline.js)
// fill the same cache on purpose. Bump the number below only to throw everything away and start over.
const CACHE = 'kg-v1';          // keep in sync with offline.js
const NET_WAIT = 4000;          // slow connection? after this long, use the saved copy if there is one

// Small stuff saved the first time the site is opened, so the home page always works.
const SHELL = [
  '/', '/index.html', '/games.json', '/manifest.webmanifest', '/offline.json', '/offline.js',
  '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png',
  '/fonts/fonts.css', '/fonts/lilita-one-latin-400-normal.woff2',
  '/fonts/nunito-latin-600-normal.woff2', '/fonts/nunito-latin-700-normal.woff2',
  '/fonts/nunito-latin-800-normal.woff2', '/fonts/nunito-latin-900-normal.woff2',
];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => {})))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('kg-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

const BIG = /^\/(vendor|fonts)\/|\/assets\//;            // files that never change under the same name
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Safari refuses to show a saved page that came from a redirect, so save a plain copy instead.
async function clean(res) {
  return res.redirected ? new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers: res.headers }) : res;
}
async function findCached(cache, req) {
  const url = new URL(req.url);
  const nav = req.mode === 'navigate';
  let hit = await cache.match(url.pathname + (nav ? '' : url.search), { ignoreSearch: nav });
  if (!hit && url.pathname.endsWith('/')) hit = await cache.match(url.pathname + 'index.html');
  if (!hit && url.pathname.endsWith('/index.html')) hit = await cache.match(url.pathname.slice(0, -10));
  return hit;
}

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  const p = fetch(req).then(async (r) => {
    const c = await clean(r);
    if (c.ok) cache.put(new URL(req.url).pathname + (req.mode === 'navigate' ? '' : new URL(req.url).search), c.clone()).catch(() => {});
    return c;
  });
  p.catch(() => {});
  try {
    return await Promise.race([p, sleep(NET_WAIT).then(async () => (await findCached(cache, req)) || p)]);
  } catch (err) {
    const hit = await findCached(cache, req);
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(new URL(req.url).pathname);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.status === 200) cache.put(new URL(req.url).pathname, res.clone()).catch(() => {});
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;           // let video-style range requests go straight out
  const url = new URL(req.url);
  if (url.origin !== location.origin || url.pathname === '/sw.js') return;
  if (req.cache === 'only-if-cached' && req.mode !== 'same-origin') return;
  e.respondWith(BIG.test(url.pathname) ? cacheFirst(req) : networkFirst(req));
});
