/* global __HAVEN_PRECACHE_URLS__ */
// Haven service worker: precaches the full app shell so it opens with no signal.
// The two placeholders below are filled in at build time by vite.config.ts.
const PRECACHE_URLS = __HAVEN_PRECACHE_URLS__;
const CACHE_NAME = 'haven-shell-__HAVEN_CACHE_VERSION__';
// Cross-origin-attribute scripts send an Origin header; dev/preview servers reply
// with "Vary: Origin", which would otherwise stop cached copies from matching.
const MATCH = { ignoreVary: true };

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('haven-shell-') || k.startsWith('harvestsafe-'))
            .filter((k) => k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Firebase, Gemini and other cross-origin calls are never cached here.
  if (url.origin !== self.location.origin) return;

  // Page navigations: network first so new deploys show up, cached shell when offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put('/index.html', copy));
          }
          return res;
        })
        .catch(async () => (await caches.match('/index.html', MATCH)) || Response.error())
    );
    return;
  }

  // Hashed static assets: cache first (their names change whenever content changes).
  event.respondWith(
    caches.match(req, MATCH).then(
      (cached) =>
        cached ||
        fetch(req).then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        })
    )
  );
});

// Harvest-day reminders sent through Firebase Cloud Messaging. FCM delivers a JSON
// payload with a `notification` block; show it, and open Haven when it's tapped.
self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { notification: { title: 'Haven', body: event.data ? event.data.text() : '' } };
  }
  const n = payload.notification || {};
  const link = (payload.fcmOptions && payload.fcmOptions.link) || n.click_action || '/';
  event.waitUntil(
    self.registration.showNotification(n.title || 'Haven', {
      body: n.body || '',
      icon: '/icon.svg',
      badge: '/icon.svg',
      tag: 'harvest-day',
      data: { link },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const link = (event.notification.data && event.notification.data.link) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      const open = wins.find((w) => new URL(w.url).origin === self.location.origin);
      return open ? open.focus() : self.clients.openWindow(link);
    })
  );
});
