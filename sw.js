// The offline copy. The server always comes first, so an update is never held
// back; a stored file is used only when the server does not answer.
const CACHE = 'eidolarium-offline-1';
const START = ['./', 'index.html', 'manifest.json', 'mark.svg', 'ui-boot.js', 'theme.css', 'studio.css', 'features.css'];

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(START)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('message', (e) => {
  // The page lists the files it loaded before this worker was there.
  if (Array.isArray(e.data?.keep)) e.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(e.data.keep.filter(own).map((u) => c.add(u)))));
});
function own(url) {
  const u = new URL(url, self.location.href);
  return u.origin === self.location.origin && !u.pathname.includes('/api/');
}
self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || !own(request.url) || request.headers.has('range')) return;
  e.respondWith(
    fetch(request).then(
      (r) => {
        if (r.ok && r.status === 200 && !r.redirected) {
          const copy = r.clone();
          e.waitUntil(caches.open(CACHE).then((c) => c.put(request, copy)).catch(() => {}));
        }
        return r;
      },
      async (error) => {
        const kept = await caches.match(request, { ignoreSearch: request.mode === 'navigate' });
        if (kept) return kept;
        throw error;
      },
    ),
  );
});
