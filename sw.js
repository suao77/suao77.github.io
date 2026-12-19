/* suao77.github.io service worker — low-traffic runtime cache (only what you actually visit) */
'use strict';

const VERSION = 'suao77-v13';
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
    await self.clients.claim();
  })());
});

function isDynamicContent(pathname) {
  return pathname === '/about.md' ||
    pathname === '/assets/data/notes.js' ||
    pathname === '/assets/data/resources.js' ||
    pathname === '/assets/admin-config.js' ||
    pathname.startsWith('/resources/') ||
    pathname.startsWith('/assets/notes-assets/');
}

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const resp = await fetch(req, { cache: 'no-cache' });
    if (resp && resp.ok) await cache.put(req, resp.clone());
    return resp;
  } catch (e) {
    const hit = await cache.match(req);
    if (hit) return hit;
    return new Response('', { status: 504 });
  }
}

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

  /* mutable content: network-first (fresh after GitHub Pages rebuild), cache fallback offline */
  if (isDynamicContent(url.pathname)) {
    event.respondWith(networkFirst(req));
    return;
  }

  /* static files: cache-first, fetch+cache only on a miss */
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
