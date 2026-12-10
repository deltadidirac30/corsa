// Service worker di Corsa.
// Guscio dell'app in cache (funziona offline); i dati cifrati sono "rete prima":
// a ogni apertura si scarica l'ultima versione, offline si usa l'ultima vista.
const VERSION = '1.0.5'; // allineare con VERSION in js/app.js
const SHELL = 'corsa-shell-' + VERSION;
const DATA = 'corsa-data';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'css/app.css', 'js/app.js',
  'fonts/barlow-600.woff2', 'fonts/barlow-700.woff2',
  'icons/apple-touch-icon.png', 'icons/favicon-64.png', 'icons/icon-192.png', 'icons/icon-512.png'];

// cache: 'reload' scavalca la cache HTTP di GitHub Pages (10 minuti): senza, una versione
// nuova del service worker poteva salvare i file vecchi
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== SHELL && k !== DATA).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.endsWith('/data/dati.enc.json')) {
    e.respondWith(fetch(e.request).then((r) => {
      if (r.ok) { const cp = r.clone(); caches.open(DATA).then((c) => c.put('data/dati.enc.json', cp)); }
      return r;
    }).catch(() => caches.match('data/dati.enc.json')));
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request)));
});
