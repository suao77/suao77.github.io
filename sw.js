/* suao77.github.io service worker — cache-first pages/assets, fresh mutable data */
'use strict';

const VERSION = 'suao77-v28';
const CACHE = VERSION;
const ORIGIN = self.location.origin;
const MUTABLE_PATHS = {
  '/about.md': true,
  '/assets/data/notes.js': true,
  '/assets/data/resources.js': true,
  '/assets/admin-config.js': true
};
const ADMIN_TTL = 10 * 60 * 1000;
function isMutable(pathname) {
  return MUTABLE_PATHS[pathname] || pathname.indexOf('/resources/') === 0;
}

self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    const keys = await caches.keys();
    const fresh = await caches.open(CACHE);
    /* carry over recent admin-written mutable files into the new cache version */
    for (const key of keys) {
      if (key === CACHE) continue;
      const old = await caches.open(key);
      const requests = await old.keys();
      for (const req of requests) {
        const u = new URL(req.url);
        if (!isMutable(u.pathname)) continue;
        const res = await old.match(req);
        if (!res) continue;
        const ts = Number(res.headers.get('X-Admin-Local') || 0);
        if (ts && Date.now() - ts < ADMIN_TTL && !(await fresh.match(req))) {
          await fresh.put(req, res.clone());
        }
      }
    }
    await Promise.all(keys.map(function (k) {
      return k === CACHE ? null : caches.delete(k);
    }));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', function (event) {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== ORIGIN) return;
  if (url.pathname === '/sw.js') return;

  if (req.mode === 'navigate') {
    if (!(url.pathname === '/' || /\.html$/i.test(url.pathname))) return;
    const key = ORIGIN + (url.pathname === '/' ? '/index.html' : url.pathname);
    event.respondWith((async function () {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(key);
      if (hit) return hit;
      try {
        const resp = await fetch(req);
        if (resp && resp.ok) await cache.put(key, resp.clone());
        return resp;
      } catch (e) {
        return new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      }
    })());
    return;
  }

  if (isMutable(url.pathname)) {
    event.respondWith((async function () {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      const ts = hit ? Number(hit.headers.get('X-Admin-Local') || 0) : 0;
      if (hit && ts && Date.now() - ts < ADMIN_TTL) {
        event.waitUntil(fetch(req).then(async function (resp) {
          if (resp && resp.ok) await cache.put(req, resp.clone());
        }).catch(function () {}));
        return hit;
      }
      try {
        const resp = await fetch(req);
        if (resp && resp.ok) await cache.put(req, resp.clone());
        return resp;
      } catch (e) {
        if (hit) return hit;
        return new Response('', { status: 504 });
      }
    })());
    return;
  }

  /* everything else: cache-first, fetch+cache only on a miss. */
  event.respondWith((async function () {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req);
    if (hit) return hit;
    try {
      const resp = await fetch(req);
      if (resp && resp.ok) await cache.put(req, resp.clone());
      return resp;
    } catch (e) {
      return new Response('', { status: 504 });
    }
  })());
});
