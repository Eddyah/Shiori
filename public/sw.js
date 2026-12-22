// Yomishiori's service worker: lets the app open without a network.
// - Page, version.json and model list: network first (for updates),
//   cached copy as a fallback.
// - The rest (code, models, dictionary, ONNX Runtime): cache first. These
//   files do not change without changing name, except the models, which are
//   replaced when their list changes.
// - Dictionary and kanji data (jmdict/…/N.json?v=<date>, kanji/N.json?v=…):
//   one cache per data version, « shiori-data-<set>-<date> », filled here and
//   by the page's background download (src/offline.ts). Offline, a file the
//   current version does not have yet comes from an older version's cache:
//   the old dictionary is kept until the new one is complete.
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

const DATA = /^(jmdict|kanji)\/(?:(?:ex|r|en|c)\/)?\d+\.json$/

// Marked so that the background download does not file it under the new
// version (src/offline.ts).
const stale = (res) => {
  const headers = new Headers(res.headers)
  headers.set('x-shiori-stale', '1')
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
}

const dataFile = async (request, url, set) => {
  const key = url.origin + url.pathname
  const version = url.searchParams.get('v') || '0'
  const cache = await caches.open(`shiori-data-${set}-${version}`)
  const hit = await cache.match(key)
  if (hit) return hit
  try {
    const res = await fetch(request)
    if (res.ok && res.status === 200) await cache.put(key, res.clone())
    return res
  } catch (e) {
    // Offline: the same file from an older version of the data.
    const names = (await caches.keys()).filter((n) => n.startsWith(`shiori-data-${set}-`)).sort().reverse()
    for (const n of names) {
      const old = await (await caches.open(n)).match(key)
      if (old) return stale(old)
    }
    const legacy = await (await caches.open(CACHE)).match(request, { ignoreSearch: true })
    if (legacy) return stale(legacy)
    throw e
  }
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
  const rel = url.pathname.slice(scope.pathname.length)
  const data = DATA.exec(rel)
  if (data) {
    event.respondWith(dataFile(request, url, data[1]))
    return
  }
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
