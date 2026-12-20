// Luna & Ezra service worker — auto-update, no reinstall needed.
// Network-first for everything same-origin (navigations, index, manifest,
// icons, og) so a new deploy is picked up on next load/refresh; cache is
// only an offline fallback. API is network-only, never cached.
// Bump CACHE_VERSION when this file changes; old caches are deleted.
const CACHE_VERSION = 'vex-v8';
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


// Notification tap: focus an existing Luna & Ezra window (navigating it to the
// notification target when possible) or open Luna & Ezra fresh. Targets are
// same-origin paths only.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  let target = '/';
  try {
    const raw = event.notification.data && event.notification.data.url;
    if (typeof raw === 'string' && raw.startsWith('/') && !raw.startsWith('//')) target = raw;
  } catch (e) {}
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then(async (windowClients) => {
        for (const client of windowClients) {
          try {
            if (new URL(client.url).origin !== self.location.origin) continue;
          } catch (e) { continue; }
          try {
            if (client.navigate && new URL(client.url).pathname !== target)
              await client.navigate(target);
          } catch (e) {}
          return client.focus();
        }
        return clients.openWindow(target);
      })
      .catch(() => clients.openWindow(target))
  );
});

// True Web Push (RFC 8291 payload decrypted by the browser for us).
// Show the notification unless a Luna & Ezra window is visible+focused right now
// (the bubble is already on screen). Same tag as the local notification,
// so background local+push collapse into one instead of doubling.
self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch (e) {
    try { payload = { body: event.data ? event.data.text() : '' }; } catch (_) {}
  }
  const title = String(payload.title || 'Luna & Ezra').slice(0, 80);
  let url = '/';
  if (typeof payload.url === 'string' && payload.url.startsWith('/') && !payload.url.startsWith('//'))
    url = payload.url;
  const options = {
    body: String(payload.body || 'You have a new message.').slice(0, 220),
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: String(payload.tag || 'vex-push').slice(0, 80),
    renotify: false,
    data: { url },
  };
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then((windowClients) => {
        const onScreen = windowClients.some((c) =>
          c.visibilityState === 'visible' && c.focused);
        if (onScreen) {
          windowClients.forEach((c) => {
            try { c.postMessage({ type: 'vex-push-suppressed', tag: options.tag }); } catch (e) {}
          });
          return null;
        }
        return self.registration.showNotification(title, options);
      })
      .catch(() => self.registration.showNotification(title, options))
  );
});

// Subscription rotated/expired by the push service: tell open clients to
// re-subscribe + re-register with the server next time they're alive.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then((windowClients) => {
        windowClients.forEach((c) => {
          try { c.postMessage({ type: 'vex-push-resubscribe' }); } catch (e) {}
        });
      })
      .catch(() => {})
  );
});
