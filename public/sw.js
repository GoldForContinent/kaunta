const VERSION = 'v13';
const CACHE = 'kaunta-' + VERSION;
const ASSETS = [
  './kaunta.html',
  './owner.html',
  './admin.html',
  './ui.css',
  './manifest.webmanifest',
  './install.js',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './icon-512-maskable.png',
  './fonts/Inter-400.ttf',
  './fonts/Inter-600.ttf',
  './fonts/Inter-700.ttf',
  './fonts/Inter-800.ttf',
  './fonts/Fraunces-700.ttf',
  './fonts/Fraunces-900.ttf'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => Promise.all(ASSETS.map(a => c.add(a).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', e => {
  if (e.data === 'SKIP_WAITING' || (e.data && e.data.type === 'SKIP_WAITING')) self.skipWaiting();
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;

  // Only same-origin requests are handled; cross-origin (e.g. Google Fonts) skipped.
  if (!e.request.url.startsWith(self.location.origin)) return;

  // Navigations: cache-first with ~3s network timeout, then offline fallback.
  if (e.request.mode === 'navigate') {
    e.respondWith(
      caches.match(e.request).then(cached => {
        if (cached) return cached;
        const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('nav-timeout')), 3000));
        return Promise.race([fetch(e.request), timeout])
          .then(res => {
            if (res instanceof Response) {
              const copy = res.clone();
              caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
              return res;
            }
            throw res;
          })
          .catch(() => caches.match('./kaunta.html'));
      })
    );
    return;
  }

  // Other assets: stale-while-revalidate.
  e.respondWith(
    caches.match(e.request).then(cached => {
      const fresh = fetch(e.request).then(res => {
        if (res.ok && e.request.url.startsWith(self.location.origin)) {
          caches.open(CACHE).then(c => c.put(e.request, res.clone())).catch(() => {});
        }
        return res;
      }).catch(() => cached);
      return cached || fresh;
    })
  );
});
