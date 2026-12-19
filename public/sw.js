// Vex service worker — auto-update, no reinstall needed.
// Network-first for everything same-origin (navigations, index, manifest,
// icons, og) so a new deploy is picked up on next load/refresh; cache is
// only an offline fallback. API is network-only, never cached.
// Bump CACHE_VERSION when this file changes; old caches are deleted.
const CACHE_VERSION = 'vex-v4';
const SHELL = ['/','/index.html','/manifest.webmanifest','/icon-192.png','/icon-512.png','/og.jpg','/privacy.html'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(SHELL).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Allow page to force activation if a worker is ever waiting.
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // cross-origin: network
  if (url.pathname.startsWith('/api/')) { event.respondWith(fetch(request)); return; }

  // Network-first for navigations AND shell assets; stale cache only offline.
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_VERSION).then((cache) => {
            cache.put(request, copy);
            if (request.mode === 'navigate') cache.put('/index.html', response.clone());
          }).catch(() => {});
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request, { ignoreSearch: true });
        if (cached) return cached;
        if (request.mode === 'navigate') return caches.match('/index.html');
        throw new Error('offline and not cached');
      })
  );
});
