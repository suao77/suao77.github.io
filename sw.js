/* suao77.github.io service worker — instant navigation on slow networks */
'use strict';

const VERSION = 'suao77-v3';
const CACHE = VERSION;
const ORIGIN = self.location.origin;
const SCOPE = self.registration.scope;
const PAGES = [
  'index.html', 'notes.html', 'note.html', 'resources.html',
  'about.html', 'games.html', 'minesweeper.html', '404.html'
];
const CORE_ASSETS = [
  'assets/style.css?v=8',
  'assets/script.js?v=3',
  'assets/admin-config.js',
  'assets/admin.js?v=3',
  'assets/icons.svg',
  'assets/favicon.png',
  'assets/avatar.webp',
  'assets/data/notes.js',
  'assets/data/resources.js',
  'assets/notes.js?v=6',
  'assets/note.js?v=5',
  'assets/resources.js?v=6',
  'assets/about.js?v=3',
  'assets/minesweeper.js',
  'assets/vendor/marked.min.js',
  'assets/markdown.js?v=2',
  'about.md'
];
const PREFETCH_ASSETS = [
  'assets/vendor/katex/katex.min.js',
  'assets/vendor/katex/katex.min.css',
  'assets/covers/minesweeper.svg',
  'assets/covers/buckshot.svg',
  'assets/covers/drunken.svg',
  'assets/covers/more.svg'
];
const CONTENT_PATHS = {
  '/about.md': true,
  '/assets/data/notes.js': true,
  '/assets/data/resources.js': true,
  '/assets/admin-config.js': true
};

function abs(rel) {
  return new URL(rel, SCOPE).href;
}
function pageKey(url) {
  const u = new URL(url, ORIGIN);
  let path = u.pathname || '/';
  if (path === '/') path = '/index.html';
  return ORIGIN + path;
}
function fetchFresh(url) {
  return fetch(new Request(url, { cache: 'reload' }));
}
async function store(cache, key, url) {
  try {
    const resp = await fetchFresh(url);
    if (resp && resp.ok) {
      await cache.put(key, resp.clone());
      return true;
    }
  } catch (e) {}
  return false;
}

self.addEventListener('install', function (event) {
  event.waitUntil((async function () {
    const cache = await caches.open(CACHE);
    const jobs = [];
    PAGES.forEach(function (p) {
      const url = abs(p);
      jobs.push(store(cache, pageKey(url), url));
    });
    CORE_ASSETS.forEach(function (a) {
      const url = abs(a);
      jobs.push(store(cache, url, url));
    });
    await Promise.allSettled(jobs);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    const keys = await caches.keys();
    await Promise.all(keys.map(function (k) {
      return k === CACHE ? null : caches.delete(k);
    }));
    await self.clients.claim();
  })());
});

async function prefetchExtras() {
  const cache = await caches.open(CACHE);
  await Promise.allSettled(PREFETCH_ASSETS.map(function (a) {
    const url = abs(a);
    return cache.match(url).then(function (hit) {
      return hit ? null : store(cache, url, url);
    });
  }));
}

self.addEventListener('message', function (event) {
  const data = event.data || {};
  if (data.type === 'prefetch') {
    event.waitUntil(prefetchExtras());
  }
});

self.addEventListener('fetch', function (event) {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== ORIGIN) return;
  if (url.pathname === '/sw.js') return;

  const cachePromise = caches.open(CACHE);

  if (req.mode === 'navigate') {
    // Only cache real HTML pages; resource downloads etc. pass through.
    if (!(url.pathname === '/' || /\.html$/i.test(url.pathname))) return;
    const key = pageKey(req.url);
    const cachedPromise = cachePromise.then(function (cache) { return cache.match(key); });
    // Background revalidation keeps cached HTML fresh for the next visit.
    const netPromise = fetch(new Request(key, { cache: 'no-cache' })).then(async function (resp) {
      if (resp && resp.ok) {
        const cache = await cachePromise;
        await cache.put(key, resp.clone());
      }
      return resp;
    }).catch(function () { return null; });
    event.waitUntil(cachedPromise.then(function (cached) { return cached ? netPromise : null; }));
    event.respondWith((async function () {
      const cached = await cachedPromise;
      if (cached) return cached;
      const resp = await netPromise;
      if (resp) return resp;
      const cache = await cachePromise;
      return (await cache.match(ORIGIN + '/404.html')) || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    })());
    return;
  }

  if (CONTENT_PATHS[url.pathname]) {
    // Stale-while-revalidate for content edited via the admin panel.
    const cachedPromise = cachePromise.then(function (cache) { return cache.match(req); });
    const netPromise = fetch(new Request(req, { cache: 'no-cache' })).then(async function (resp) {
      if (resp && resp.ok) {
        const cache = await cachePromise;
        await cache.put(req, resp.clone());
      }
      return resp;
    }).catch(function () { return null; });
    event.waitUntil(netPromise);
    event.respondWith((async function () {
      const cached = await cachedPromise;
      if (cached) return cached;
      const resp = await netPromise;
      return resp || new Response('', { status: 504 });
    })());
    return;
  }

  // Other static assets: cache-first, fill cache on demand.
  event.respondWith((async function () {
    const cache = await cachePromise;
    const cached = await cache.match(req);
    if (cached) return cached;
    try {
      const resp = await fetch(req);
      if (resp && resp.ok) await cache.put(req, resp.clone());
      return resp;
    } catch (e) {
      return new Response('', { status: 504 });
    }
  })());
});
