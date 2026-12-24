/* Çevrimdışı açılış: önce ağ, ağ yoksa önbellek. */
const CACHE = 'skk-v6';
const FILES = ['./', 'index.html', 'css/app.css', 'manifest.webmanifest', 'vendor/xlsx.full.min.js',
  'js/core.js', 'js/sample.js', 'js/cosmetics.js', 'js/store.js', 'js/app.js', 'js/admin.js', 'js/wizard.js', 'js/report.js', 'js/compare.js', 'js/expiry.js', 'js/team.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !FILES.some(f => url.pathname === new URL(f, self.registration.scope).pathname)) return;
  e.respondWith(fetch(e.request).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
