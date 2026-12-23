// Keeps the app itself on the device, so it opens without a connection. Notes are kept by github.js, never here.
const VERSION = 'bd2e69647066' // set by dev/stamp.mjs from the files' contents
const FILES = ['./', 'mode.js', 'style.css', 'editor-lib.js', 'sync.js', 'github.js', 'app.js', 'manifest.webmanifest', 'fonts/inter-latin-ext-opsz-italic.woff2', 'fonts/inter-latin-ext-opsz-normal.woff2', 'fonts/inter-latin-opsz-italic.woff2', 'fonts/inter-latin-opsz-normal.woff2', 'icons/apple-touch-icon.png', 'icons/favicon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png']
const NAME = 'my-notes-app-' + VERSION
self.addEventListener('install', e => e.waitUntil(caches.open(NAME).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())))
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(all => Promise.all(all.filter(n => n.startsWith('my-notes-app-') && n !== NAME).map(n => caches.delete(n)))).then(() => self.clients.claim())))
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(self.registration.scope)) return
  e.respondWith(caches.open(NAME).then(c => c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })).then(hit => hit || fetch(e.request)))
})
