// Service worker de Shiori : permet d'ouvrir l'app sans réseau.
// - Page, version.json et liste des modèles : réseau d'abord (pour les mises à
//   jour), copie en cache en secours.
// - Le reste (code, modèles, dictionnaire, ONNX Runtime) : cache d'abord. Ces
//   fichiers ne changent pas sans changer de nom, sauf les modèles, qui sont
//   remplacés quand leur liste change.
// Rien ne part vers un serveur : seuls les fichiers de l'app sont mis en cache.
const CACHE = 'shiori-v1'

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
  if (request.mode === 'navigate') {
    // ?v=… sert seulement à contourner le cache HTTP : une seule copie de la page.
    event.respondWith(networkFirst(request, scope.href))
    return
  }
  if (url.pathname.endsWith('/version.json') || url.pathname.endsWith('/models/manifest.json') || url.pathname.endsWith('/jmdict/meta.json')) {
    event.respondWith(networkFirst(request, url.origin + url.pathname))
    return
  }
  event.respondWith(cacheFirst(request))
})
