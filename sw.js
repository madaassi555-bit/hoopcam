// Lets the app open without internet after the first use.
// Our own files: newest from the network, saved copy when offline.
// AI libraries: fixed versions, so the saved copy is always right.
const APP = 'hoopcam-app';
const LIBS = 'hoopcam-libs';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin === location.origin) {
    e.respondWith((async () => {
      const cache = await caches.open(APP);
      try {
        const res = await fetch(request);
        if (res.ok) e.waitUntil(cache.put(request, res.clone()));
        return res;
      } catch (err) {
        const saved = await cache.match(request, { ignoreSearch: true });
        if (saved) return saved;
        throw err;
      }
    })());
  } else if (url.host === 'unpkg.com') {
    e.respondWith((async () => {
      const cache = await caches.open(LIBS);
      const saved = await cache.match(url.href);
      if (saved) return saved;
      const res = await fetch(url.href);
      if (res.ok) e.waitUntil(cache.put(url.href, res.clone()).catch(() => {}));
      return res;
    })());
  }
});
