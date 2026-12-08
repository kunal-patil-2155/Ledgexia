/**
 * Ledgexia Service Worker - PWA Network-First Caching Engine
 * Strategy: Network-First with Precache & Cache Fallback for offline navigation.
 */

const CACHE_NAME = 'ledgexia-v1.0.3';
const PRECACHE_ASSETS = [
  './dashboard.html',
  './accounts.html',
  './transactions.html',
  './budgets.html',
  './goals.html',
  './recurring.html',
  './liabilities.html',
  './emi.html',
  './repayment.html',
  './investments.html',
  './net-worth.html',
  './analytics.html',
  './reports.html',
  './intelligence.html',
  './settings.html',
  './manifest.json',
  './assets/icons/icon.svg',
  './js/core/app.js',
  './js/core/config.js'
];

// Install event - precache app shell and skip waiting
self.addEventListener('install', (event) => {
  console.log(`[Ledgexia SW] Version: ${CACHE_NAME}`);
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .catch((err) => console.warn('[Ledgexia SW] Precache warning:', err))
      .then(() => self.skipWaiting())
  );
});

// Activate event - purge only outdated ledgexia caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys
          .filter((key) => key.startsWith('ledgexia-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch event - Network-First strategy with graceful offline fallback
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
      .catch(() => caches.match(event.request))
  );
});
