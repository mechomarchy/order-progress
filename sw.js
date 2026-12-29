const CACHE_NAME = 'order-progress-v10';
const ASSETS = [
  './',
  './index.html',
  './pallet-list.html',
  './styles.css?v=10',
  './pallet-list.css?v=10',
  './app.js?v=10',
  './data.js?v=10',
  './po-sort.js?v=10',
  './sync.js?v=10',
  './order-board-ui.js?v=10',
  './mixed-pallets-ui.js?v=10',
  './work-orders-ui.js?v=10',
  './snapshots-ui.js?v=10',
  './pallet-list.js?v=10',
  './manifest.json?v=3',
  './icons/icon.svg?v=3',
  './icons/icon-maskable.svg?v=3',
  './icons/icon-192.png?v=3',
  './icons/icon-512.png?v=3',
  './icons/icon-maskable-192.png?v=3',
  './icons/icon-maskable-512.png?v=3',
  './icons/apple-touch-icon.png?v=3',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network-first with offline cache fallback so new GitHub Pages deploys appear on the very first reload!
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
  );
});
