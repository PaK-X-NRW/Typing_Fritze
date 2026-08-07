/* Service Worker fuer die App-Shell.
 *
 * Strategie, bewusst schlicht gehalten:
 *  - Navigationsanfragen: erst Netz, dann Cache. So kommen Aktualisierungen an,
 *    ohne dass die App offline unbrauchbar wird.
 *  - Alles andere (Module, Stile, Symbole): erst Cache, im Hintergrund
 *    auffrischen. Der Start bleibt schnell, die naechste Sitzung ist aktuell.
 *  - Alles ausser gleicher Herkunft und GET wird durchgereicht.
 *
 * Nutzerdaten beruehrt der Service Worker nicht -- die liegen in IndexedDB und
 * werden nie ueber das Netz angefragt.
 *
 * Beim Aendern von Dateien die CACHE_VERSION erhoehen.
 */

const CACHE_VERSION = 'v4';
const CACHE_NAME = `typing-fritze-${CACHE_VERSION}`;

/* Pfade relativ zum Ort des Service Workers -- damit funktioniert die App
   sowohl unter der Domainwurzel als auch unter /<repo>/ auf GitHub Pages. */
const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',

  './styles/base.css',
  './styles/layout.css',
  './styles/components.css',
  './styles/typing.css',

  './src/core/ids.js',
  './src/core/text.js',
  './src/core/keyboard-de.js',
  './src/core/metrics.js',
  './src/core/typing-engine.js',
  './src/core/weakness.js',

  './src/data/schema.js',
  './src/data/db.js',
  './src/data/repositories.js',
  './src/data/transfer.js',

  './src/content/markdown.js',
  './src/content/json-import.js',
  './src/content/generator.js',
  './src/content/segments.js',

  './src/ui/app.js',
  './src/ui/dom.js',
  './src/ui/format.js',
  './src/ui/store.js',
  './src/ui/router.js',
  './src/ui/toast.js',
  './src/ui/file-utils.js',
  './src/ui/input-capture.js',
  './src/ui/pwa.js',
  './src/ui/chunk-fields.js',
  './src/ui/views/dashboard.js',
  './src/ui/views/profiles.js',
  './src/ui/views/import.js',
  './src/ui/views/exercises.js',
  './src/ui/views/typing.js',
  './src/ui/views/progress.js',
  './src/ui/views/data.js',
  './src/ui/views/settings.js',

  './assets/icons/icon.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './assets/icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Einzeln statt addAll: eine fehlende Datei darf die Installation nicht
    // komplett scheitern lassen.
    await Promise.all(PRECACHE.map(async (path) => {
      try {
        await cache.add(new Request(path, { cache: 'reload' }));
      } catch (error) {
        console.warn('[sw] nicht vorab zwischengespeichert:', path, error);
      }
    }));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => name.startsWith('typing-fritze-') && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

/* Die App fragt ausdruecklich nach der Uebernahme, wenn die Nutzerin auf
   "Jetzt neu laden" tippt. Ohne diese Nachricht bleibt die alte Version aktiv,
   solange noch ein Tab geoeffnet ist. */
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstForNavigation(request));
    return;
  }

  event.respondWith(cacheFirst(request));
});

async function networkFirstForNavigation(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response && response.ok) cache.put('./index.html', response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match('./index.html') || await cache.match('./');
    if (cached) return cached;
    return new Response(
      '<!doctype html><meta charset="utf-8"><title>Offline</title>'
      + '<p style="font-family:sans-serif;padding:2rem">Die App ist offline und wurde noch nicht vollstaendig '
      + 'zwischengespeichert. Bitte einmal mit Netzverbindung oeffnen.</p>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
    );
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);

  const network = fetch(request)
    .then((response) => {
      if (response && response.ok && response.type === 'basic') cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);

  if (cached) {
    // Auffrischen im Hintergrund, das Ergebnis wird erst beim naechsten Mal genutzt.
    network.catch(() => null);
    return cached;
  }

  const response = await network;
  if (response) return response;
  return new Response('', { status: 504, statusText: 'Offline und nicht zwischengespeichert' });
}
