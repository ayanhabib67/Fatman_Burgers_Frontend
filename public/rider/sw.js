/* The riders' page opens without a connection: this keeps the page's own files, and nothing else. Orders, names, phone
   numbers and places come from /api/, which is never touched or kept here. Its scope is /rider/ only, so the till, the
   menu and the rest of the site never go through it. */
const CACHE = 'fatman-rider-2';
const SHELL = ['/rider/', '/rider/rider.css', '/rider/rider.js', '/rider/manifest.webmanifest', '/till/map.js', '/till/map.css', '/fonts/anton.woff2', '/fonts/bricolage-grotesque.woff2', '/img/icon-192.png', '/img/favicon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('fatman-rider-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
/* the newest file when there is a connection, the kept one when there is not */
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || !SHELL.includes(url.pathname)) return;
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (r.ok) {
          const copy = r.clone();
          caches.open(CACHE).then((c) => c.put(url.pathname, copy));
        }
        return r;
      })
      .catch(() => caches.match(url.pathname))
  );
});
