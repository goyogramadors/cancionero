/* Levantamiento · service worker: abre sin señal dentro de la casa.
 * Stale-while-revalidate: sirve lo guardado y actualiza por detrás. Sube CACHE al cambiar archivos. */
const CACHE = 'levantamiento-v1';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icono.svg', 'css/levantamiento.css',
  'js/geometria.js', 'js/datos.js', 'js/plano.js', 'js/archiblocks.js', 'js/ar.js', 'js/app.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('levantamiento-') && k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const guardado = await c.match(e.request, { ignoreSearch: true });
    const red = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => guardado);
    return guardado || red;
  }));
});
