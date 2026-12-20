/* suao77.github.io service worker 鈥?low-traffic runtime cache (only what you actually visit) */
'use strict';

const VERSION = 'suao77-v25';
const CACHE = VERSION;
const ORIGIN = self.location.origin;

self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    const keys = await caches.keys();
    await Promise.all(keys.map(function (k) {
      return k === CACHE ? null : caches.delete(k);
    }));
    await caches.open(CACHE);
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

  /* everything: cache-first, fetch+cache only on a miss.
     Admin saves write the fresh version straight into this cache from the page. */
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

