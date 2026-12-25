/* Guarda la app en el iPad para que abra sin internet. Solo archivos de la app: tus páginas nunca pasan por aquí. */
const V = 'cuaderno-1.3.1';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/main.js', 'js/views.js', 'js/editor.js', 'js/surface.js', 'js/toolbar.js', 'js/ink.js', 'js/curvas.js', 'js/shapes.js',
  'js/store.js', 'js/model.js', 'js/crypto.js', 'js/lock.js', 'js/sync.js', 'js/thumbs.js', 'js/pdf.js', 'js/ui.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('cuaderno-') && k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin !== location.origin) return;
  if (r.mode === 'navigate') {
    e.respondWith(caches.open(V).then(c => c.match('index.html')).then(hit => hit || fetch(r)));
    return;
  }
  e.respondWith(caches.open(V).then(c => c.match(r, { ignoreSearch: true })).then(hit => hit || fetch(r)));
});
