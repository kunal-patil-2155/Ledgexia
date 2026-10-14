/**
 * Ledgexia Service Worker - PWA Network-First Caching Engine
 * Strategy: Network-First with Cache Fallback for dynamic local development safety.
 */

const CACHE_NAME = 'ledgexia-v1.0.2-dev';

// Install event - skip waiting immediately
self.addEventListener('install', () => {
  console.log(`[Ledgexia SW] Version: ${CACHE_NAME}`);
  self.skipWaiting();
});

// Activate event - purge all old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(keys.map(key => caches.delete(key)));
    }).then(() => self.clients.claim())
  );
});

// Fetch event - Network-First strategy
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const resClone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, resClone));
        }
        return networkResponse;
      })
      .catch(() => {
        return caches.match(event.request);
      })
  );
});
