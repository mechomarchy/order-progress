const CACHE_NAME = 'order-progress-v12';
const ASSETS = [
  './',
  './index.html',
  './pallet-list.html',
  './styles.css?v=12',
  './pallet-list.css?v=12',
  './utils.js?v=12',
  './app.js?v=12',
  './data.js?v=12',
  './po-sort.js?v=12',
  './sync.js?v=12',
  './order-board-ui.js?v=12',
  './mixed-pallets-ui.js?v=12',
  './work-orders-ui.js?v=12',
  './snapshots-ui.js?v=12',
  './pallet-list.js?v=12',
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
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

// Network-first with accurate offline cache fallback:
// - Navigation requests (including `?order=order1` / `?view=split`) match cached HTML by pathname
//   without polluting CacheStorage with `?sandbox=...` URLs.
// - Script/style/asset requests never receive HTML fallbacks (preventing ES module syntax errors).
// - `.zip` extension downloads bypass runtime CacheStorage.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('.zip')) return;

  const isNavigate = req.mode === 'navigate';
  const navCacheKey = url.pathname.endsWith('/pallet-list.html')
    ? './pallet-list.html'
    : './index.html';
  const hasSandboxParam = url.searchParams.has('sandbox');

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200 && !hasSandboxParam) {
          const copy = res.clone();
          const keyToStore = isNavigate ? navCacheKey : req;
          caches.open(CACHE_NAME).then((cache) => cache.put(keyToStore, copy));
        }
        return res;
      })
      .catch(async () => {
        if (isNavigate) {
          return (
            (await caches.match(navCacheKey)) ||
            (await caches.match(req, { ignoreSearch: true })) ||
            Response.error()
          );
        }
        return (await caches.match(req)) || Response.error();
      })
  );
});
