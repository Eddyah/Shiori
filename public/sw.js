// Shiori's service worker: lets the app open without a network.
// - Page, version.json and model list: network first (for updates),
//   cached copy as a fallback.
// - The rest (code, models, dictionary, ONNX Runtime): cache first. These
//   files do not change without changing name, except the models, which are
//   replaced when their list changes.
// Nothing goes to a server: only the app's files are cached.
// Own cache name: the prototype, served on the same site, uses "shiori-v1".
const CACHE = 'shiori-app'

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

const networkFirst = async (request, key) => {
  const cache = await caches.open(CACHE)
  try {
    const res = await fetch(request, { cache: 'no-store' })
    if (res.ok) await cache.put(key, res.clone())
    return res
  } catch (e) {
    const hit = await cache.match(key)
    if (hit) return hit
    throw e
  }
}

const cacheFirst = async (request) => {
  const cache = await caches.open(CACHE)
  const hit = await cache.match(request)
  if (hit) return hit
  const res = await fetch(request)
  if (res.ok && res.status === 200) await cache.put(request, res.clone())
  return res
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  const scope = new URL(self.registration.scope)
  if (!url.pathname.startsWith(scope.pathname)) return
  // Apps published under this one (v1, prototype) have their own worker.
  if (/^(v1|prototype)(\/|$)/.test(url.pathname.slice(scope.pathname.length))) return
  if (request.mode === 'navigate') {
    // ?v=… only bypasses the HTTP cache: a single copy of the page.
    event.respondWith(networkFirst(request, scope.href))
    return
  }
  if (url.pathname.endsWith('/version.json') || url.pathname.endsWith('/models/manifest.json') || url.pathname.endsWith('/jmdict/meta.json') || url.pathname.endsWith('/kanji/meta.json')) {
    event.respondWith(networkFirst(request, url.origin + url.pathname))
    return
  }
  event.respondWith(cacheFirst(request))
})
