// Sosimple Energy Portal – service worker (installable app support)
// Deliberately light: live data (Supabase) and pages always come from the network,
// so nobody sees stale figures. Only static build files and icons are cached,
// and an offline page is shown when there is no connection.
const VERSION = 'sos-v1'
const STATIC_CACHE = `${VERSION}-static`
const OFFLINE_URL = '/offline.html'
const PRECACHE = [OFFLINE_URL, '/icons/icon-192.png', '/icons/icon-512.png', '/sosimple-logo.png.png']

self.addEventListener('install', event => {
  // each file cached on its own, so one missing file can't stop the app from installing
  event.waitUntil(caches.open(STATIC_CACHE).then(c => Promise.all(PRECACHE.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting()))
})

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => !k.startsWith(VERSION)).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', event => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return // Supabase, CDNs etc. go straight to the network

  // Pages: always network; offline page if there is no connection
  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).catch(() => caches.match(OFFLINE_URL)))
    return
  }

  // Versioned build files and icons: cache first (file names change on every deploy)
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(
      caches.match(req).then(hit => hit || fetch(req).then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(STATIC_CACHE).then(c => c.put(req, copy)) }
        return res
      }))
    )
  }
  // everything else: browser default (network)
})
