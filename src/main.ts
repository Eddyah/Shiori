import './style.css'
import { hasKanji, splitFurigana } from './kana'
import { knownKanji } from './jlpt'
import { journalText, lastCrash, log, startJournal } from './journal'
import { MIN_RUBY, fitRuby, layoutRuby, maxRubySize, type Glyph, type Seg } from './ruby'
import { bendPoint, makeBend, unbendPoint, type Bend } from './bend'
import { grabThumb, estimateMotion, pyramid, THUMB_W, type Pyramid } from './track'
import type { Backend, LangResponse, ModelId, OcrItem, OcrResponse, Token } from './protocol'
import { dictDate, lookupWords, type Word } from './dict'
import { measureSkew, rotateBitmap } from './deskew'

// Avant tout : rapport du plantage précédent, s'il y en a eu un.
const crash = startJournal()

// ---------- Éléments ----------
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const video = $<HTMLVideoElement>('video')
const still = $<HTMLCanvasElement>('still')
const overlay = $<HTMLCanvasElement>('overlay')
const statusEl = $('status')
const panel = $('panel')
const bar = $('bar')
const sheet = $('sheet')
const sheetText = $('sheet-text')
const freezeBtn = $<HTMLButtonElement>('freeze')
const rotateBtn = $('rotate') as HTMLButtonElement
// Safari ignore user-scalable=no : on bloque le zoom de la page au pincement
// (l'écran de scan ne doit pas bouger ; le double appui est réglé en CSS).
document.addEventListener('gesturestart', (e) => e.preventDefault())
const sel = {
  model: $<HTMLSelectElement>('set-model'),
  res: $<HTMLSelectElement>('set-res'),
  interval: $<HTMLSelectElement>('set-interval'),
  backend: $<HTMLSelectElement>('set-backend'),
  boxes: $<HTMLInputElement>('set-boxes'),
  known: $<HTMLSelectElement>('set-known'),
  lens: $<HTMLSelectElement>('set-lens'),
}

// ---------- Réglages, gardés sur le téléphone ----------
// known : kanji connus, dont on masque les furigana (5 = N5, 4 = N5 et N4… ; 0 = aucun).
// lens : « macro » = caméra virtuelle (bascule seule en macro de près), « main » =
// objectif principal seul (pas de bascule macro, image nette sur une grande page).
type Settings = { model: ModelId; res: number; interval: number; backend: Backend; boxes: boolean; known: number; lens: 'macro' | 'main' }
const DEFAULTS: Settings = { model: 'v6-small', res: 1280, interval: -1, backend: 'auto', boxes: false, known: 0, lens: 'macro' }
let settings: Settings = { ...DEFAULTS }
try {
  settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('toumei-proto') ?? '{}') }
} catch {
  // réglages par défaut
}
// Avec WebGPU, 1280 px devient le réglage conseillé : on y passe une fois les anciens réglages.
// Lecture économe (seulement quand la caméra a bougé) par défaut, pour ne pas chauffer.
if (localStorage.getItem('shiori-eco') !== '1') {
  settings.interval = -1
  try {
    localStorage.setItem('shiori-eco', '1')
  } catch {
    // stockage indisponible
  }
}
if (localStorage.getItem('shiori-res-1280') !== '1') {
  if (settings.res < 1280) settings.res = 1280
  try {
    localStorage.setItem('shiori-res-1280', '1')
  } catch {
    // stockage indisponible
  }
}
const saveSettings = () => {
  try {
    localStorage.setItem('toumei-proto', JSON.stringify(settings))
  } catch {
    // stockage indisponible : tant pis
  }
}
sel.model.value = settings.model
sel.res.value = String(settings.res)
sel.interval.value = String(settings.interval)
sel.backend.value = settings.backend
sel.boxes.checked = settings.boxes
sel.known.value = String(settings.known)
sel.lens.value = settings.lens
let known = knownKanji(settings.known)

// ---------- Mise à jour ----------
// GitHub Pages laisse le navigateur garder la page 10 minutes en cache : l'app
// pourrait tourner sur une ancienne version. On compare avec version.json et,
// si une autre version est en ligne, on recharge une fois avec une adresse neuve.
async function checkForUpdate() {
  if (import.meta.env.DEV) return
  try {
    const res = await fetch('./version.json', { cache: 'no-store' })
    if (!res.ok) return
    const { version } = (await res.json()) as { version: string }
    if (version === __APP_VERSION__) return
    // Pas de rechargement pendant une photo ou une image figée : on attendra.
    if (mode === 'photo' || mode === 'picking' || mode === 'frozen') return
    const key = 'shiori-reloaded-for'
    if (sessionStorage.getItem(key) === version) return
    sessionStorage.setItem(key, version)
    const url = new URL(location.href)
    url.searchParams.set('v', version.slice(0, 7))
    note(PICKING_KEY, false)
    note(PHOTO_KEY, false)
    location.replace(url.href)
  } catch {
    // hors ligne : on garde la version actuelle
  }
}
void checkForUpdate()
// Service worker : l'app de l'écran d'accueil s'ouvre aussi sans réseau.
if ('serviceWorker' in navigator && !import.meta.env.DEV) {
  navigator.serviceWorker.register('./sw.js').catch(() => {
    // pas de mode hors ligne : tant pis
  })
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void checkForUpdate()
})

// ---------- Mesures ----------
type Run = { key: string; at: number; capture: number; ocr: number; lang: number; total: number; chars: number; items: number; size: string; detect: string }
const runs: Run[] = []
const env = {
  ocrInitMs: 0,
  dictMs: 0,
  webgpu: false,
  providers: '',
  fallback: null as string | null,
  localModels: false,
  isolated: false,
  camera: '',
  standalone:
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    matchMedia('(display-mode: standalone)').matches,
}
let lastText = ''
let lastError = ''
const settingsKey = () => `${settings.model} · ${settings.res}px · ${settings.backend}`

const median = (xs: number[]) => {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return Math.round(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2)
}
const p90 = (xs: number[]) => {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  return Math.round(s[Math.min(s.length - 1, Math.floor(s.length * 0.9))])
}

function setStatus(text: string) {
  statusEl.innerHTML = ''
  if (!text) return
  const span = document.createElement('span')
  span.textContent = text
  statusEl.append(span)
}

function renderMetrics() {
  const cur = runs.filter((r) => r.key === settingsKey())
  const last = cur[cur.length - 1]
  const ms = (n: number) => `${n} ms`
  const rows: [string, string][] = [
    ['Version de l\u2019app', __APP_VERSION__],
    ['Réglage en cours', settingsKey()],
    ['Lectures mesurées', String(cur.length)],
    ['Lectures sur la dernière minute', String(runs.filter((r) => performance.now() - r.at < 60000).length)],
    ['OCR, médiane (90 % sous)', cur.length ? `${ms(median(cur.map((r) => r.ocr)))} (${ms(p90(cur.map((r) => r.ocr)))})` : '—'],
    ['Mots et lectures, médiane', cur.length ? ms(median(cur.map((r) => r.lang))) : '—'],
    ['Capture de l\u2019image, médiane', cur.length ? ms(median(cur.map((r) => r.capture))) : '—'],
    ['Total par lecture, médiane', cur.length ? ms(median(cur.map((r) => r.total))) : '—'],
    ['Dernière lecture', last ? `${ms(last.total)}, ${last.items} zones, ${last.chars} caractères, image ${last.size}${last.detect && last.detect !== last.size ? `, texte repéré en ${last.detect}` : ''}` : '—'],
    ['Chargement de l\u2019OCR', env.ocrInitMs ? ms(env.ocrInitMs) : '…'],
    ['Chargement du dictionnaire', env.dictMs ? ms(env.dictMs) : '…'],
    ['Calcul utilisé', env.providers || '…'],
    ['WebGPU disponible', env.webgpu ? 'oui' : 'non'],
    ['Modèles servis par l\u2019app', env.localModels ? 'oui' : 'non (Hugging Face)'],
    ['Isolation (WebAssembly multi-cœur)', env.isolated ? 'oui' : 'non'],
    ['Ouverte depuis l\u2019écran d\u2019accueil', env.standalone ? 'oui' : 'non'],
    ['Caméra', env.camera || '—'],
  ]
  if (env.fallback) rows.push(['Repli WebGPU', env.fallback])
  if (lastError) rows.push(['Dernière erreur', lastError])
  const table = $('metrics')
  table.innerHTML = ''
  for (const [k, v] of rows) {
    const tr = document.createElement('tr')
    const a = document.createElement('td')
    const b = document.createElement('td')
    a.textContent = k
    b.textContent = v
    tr.append(a, b)
    table.append(tr)
  }
  $('last-text').textContent = lastText || '—'
}

function report() {
  const groups = new Map<string, Run[]>()
  for (const r of runs) groups.set(r.key, [...(groups.get(r.key) ?? []), r])
  const lines = [
    'Shiori, mesures du prototype',
    `Version : ${__APP_VERSION__}`,
    `Date : ${new Date().toLocaleString('fr-FR')}`,
    `Appareil : ${navigator.userAgent}`,
    `Écran : ${screen.width}×${screen.height} @${devicePixelRatio}x`,
    `Écran d'accueil : ${env.standalone ? 'oui' : 'non'} · WebGPU : ${env.webgpu ? 'oui' : 'non'} · Calcul : ${env.providers} · Isolation : ${env.isolated ? 'oui' : 'non'}`,
    `Modèles servis par l'app : ${env.localModels ? 'oui' : 'non'} · Caméra : ${env.camera}`,
    `Chargement OCR : ${env.ocrInitMs} ms · Dictionnaire : ${env.dictMs} ms`,
    env.fallback ? `Repli WebGPU : ${env.fallback}` : '',
    '',
    'Par réglage (médianes, en ms) : lectures · OCR (p90) · mots · capture · total',
  ]
  for (const [key, rs] of groups) {
    lines.push(
      `${key} : ${rs.length} · ${median(rs.map((r) => r.ocr))} (${p90(rs.map((r) => r.ocr))}) · ${median(rs.map((r) => r.lang))} · ${median(rs.map((r) => r.capture))} · ${median(rs.map((r) => r.total))}`,
    )
  }
  const last = runs[runs.length - 1]
  if (last) lines.push(`Dernière lecture : ${last.total} ms, image ${last.size}${last.detect && last.detect !== last.size ? `, texte repéré en ${last.detect}` : ''}`)
  if (lastError) lines.push('', `Dernière erreur : ${lastError}`)
  lines.push('', 'Dernier texte lu :', lastText)
  lines.push('', 'Journal :', journalText())
  const c = lastCrash()
  if (c) lines.push('', '---', c.report)
  return lines.filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n')
}

// ---------- Workers ----------
// Résultat d'une lecture. `aborted` : le worker a été relancé ou a planté
// pendant la lecture ; on garde alors les furigana déjà affichés.
type OcrResult = { ms: number; items: OcrItem[]; detect?: string; aborted?: boolean }
let ocrWorker: Worker
let ocrReady: Promise<void>
let ocrFailed: string | null = null // modèles impossibles à charger
let pendingOcr = new Map<number, (r: OcrResult) => void>()
let ocrErrorsInRow = 0

const timeout = <T,>(p: Promise<T>, ms: number, message: string) =>
  Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(message)), ms))])

function abortPendingOcr() {
  pendingOcr.forEach((resolve) => resolve({ ms: 0, items: [], aborted: true }))
  pendingOcr = new Map()
}

// Filet de sécurité mémoire (plantage du 2026-12-20, demande : lire 100 pages
// d'affilée) : le worker OCR est remplacé toutes les RECYCLE_READS lectures.
// L'ancien rend d'abord sa mémoire GPU (sessions et appareil détruits), puis
// le nouveau charge les modèles depuis le cache (environ 1 s) ; la lecture
// suivante l'attend. Rien ne se voit à l'écran.
const RECYCLE_READS = 10
let ocrReads = 0
let gpuCacheMb = 0 // mémoire gardée en réserve par ONNX Runtime après la dernière lecture
let recycling = false
function recycleOcrWorker() {
  if (recycling) return
  recycling = true
  const old = ocrWorker
  log(`OCR : relance préventive après ${ocrReads} lectures`)
  const disposed = new Promise<void>((resolve) => {
    const t = setTimeout(resolve, 3000)
    old.onmessage = (e: MessageEvent<OcrResponse>) => {
      if (e.data.type !== 'disposed') return
      clearTimeout(t)
      resolve()
    }
    old.onerror = () => {
      clearTimeout(t)
      resolve()
    }
  })
  old.postMessage({ type: 'dispose' })
  const next = disposed.then(() => {
    recycling = false
    startOcrWorker()
    return ocrReady
  })
  next.catch(() => {})
  ocrReady = next
}

function startOcrWorker() {
  ocrWorker?.terminate()
  abortPendingOcr()
  ocrReads = 0
  ocrFailed = null
  ocrErrorsInRow = 0
  env.ocrInitMs = 0
  env.providers = ''
  ocrWorker = new Worker(new URL('./ocr.worker.ts', import.meta.url), { type: 'module' })
  const ready = new Promise<void>((resolve, reject) => {
    // Worker qui ne démarre pas ou qui est tué par iOS.
    ocrWorker.onerror = (e) => {
      e.preventDefault()
      abortPendingOcr()
      reject(new Error(e.message || 'le worker de lecture s\u2019est arrêté'))
      ocrReady = Promise.reject(new Error('worker arrêté'))
      ocrReady.catch(() => {})
      ocrFailed ??= 'le worker de lecture s\u2019est arrêté'
    }
    ocrWorker.onmessage = (e: MessageEvent<OcrResponse>) => {
      const m = e.data
      if (m.type === 'ready') {
        Object.assign(env, {
          ocrInitMs: m.initMs,
          webgpu: m.webgpuAvailable,
          providers: m.providers,
          fallback: m.fallback,
          localModels: m.localModels,
          isolated: m.crossOriginIsolated,
        })
        log(`OCR prêt (${m.providers})`)
        renderMetrics()
        resolve()
      } else if (m.type === 'result') {
        ocrErrorsInRow = 0
        ocrReads++
        gpuCacheMb = Math.round((m.gpuCache ?? 0) / 1048576)
        pendingOcr.get(m.id)?.({ ms: m.ms, items: m.items, detect: m.detect })
        pendingOcr.delete(m.id)
      } else if (m.type === 'error') {
        lastError = `OCR : ${m.message}`
        renderMetrics()
        if (m.id === undefined) reject(new Error(m.message))
        else {
          ocrErrorsInRow++
          pendingOcr.get(m.id)?.({ ms: 0, items: [], aborted: true })
          pendingOcr.delete(m.id)
        }
      }
    }
  })
  // Premier lancement : jusqu'à 30 Mo de modèles à télécharger.
  ocrReady = timeout(ready, 120_000, 'chargement des modèles trop long')
  ocrReady.catch((e) => {
    ocrFailed = e instanceof Error ? e.message : String(e)
  })
  log(`OCR : chargement (${settings.model}, ${settings.backend})`)
  const dev = import.meta.env.DEV
    ? { detThresh: Number(localStorage.getItem('dev.detThresh') ?? NaN), detPixels: Number(localStorage.getItem('dev.detPixels') ?? NaN) }
    : {}
  ocrWorker.postMessage({ type: 'init', model: settings.model, backend: settings.backend, ...dev })
}

const langWorker = new Worker(new URL('./lang.worker.ts', import.meta.url), { type: 'module' })
const pendingLang = new Map<number, (r: { ms: number; tokens: Token[][] }) => void>()
let langFailed: string | null = null
const langReady = timeout(
  new Promise<void>((resolve, reject) => {
    langWorker.onerror = (e) => {
      e.preventDefault()
      reject(new Error(e.message || 'le worker du dictionnaire s\u2019est arrêté'))
    }
    langWorker.onmessage = (e: MessageEvent<LangResponse>) => {
      const m = e.data
      if (m.type === 'ready') {
        env.dictMs = m.loadMs
        renderMetrics()
        resolve()
      } else if (m.type === 'result') {
        pendingLang.get(m.id)?.({ ms: m.ms, tokens: m.tokens })
        pendingLang.delete(m.id)
      } else {
        lastError = m.message
        renderMetrics()
        // Erreur sans numéro : le dictionnaire n'a pas pu se charger.
        if (m.id === undefined) reject(new Error(m.message))
        else {
          pendingLang.get(m.id)?.({ ms: 0, tokens: [] })
          pendingLang.delete(m.id)
        }
      }
    }
  }),
  60_000,
  'chargement du dictionnaire trop long',
)
langReady.catch((e) => {
  langFailed = e instanceof Error ? e.message : String(e)
})

let seq = 0
// Une lecture qui ne répond pas en 20 s (GPU perdu, worker bloqué) est abandonnée
// et le worker relancé.
const runOcr = (bitmap: ImageBitmap) =>
  new Promise<OcrResult>((resolve) => {
    const id = ++seq
    // Sans WebGPU (WebAssembly, un seul cœur), une page dense prend plus de 20 s.
    const limit = env.providers.startsWith('webgpu') ? 20_000 : 120_000
    const timer = setTimeout(() => {
      if (!pendingOcr.has(id)) return
      lastError = `OCR : pas de réponse en ${limit / 1000} s, relance du worker`
      startOcrWorker()
    }, limit)
    pendingOcr.set(id, (r) => {
      clearTimeout(timer)
      resolve(r)
    })
    log(`lecture ${bitmap.width}×${bitmap.height}${env.providers.startsWith('webgpu') ? ` · réserve GPU ${gpuCacheMb} Mo` : ''}`)
    ocrWorker.postMessage({ type: 'run', id, bitmap }, [bitmap])
  })
const runLang = (texts: string[]) =>
  new Promise<{ ms: number; tokens: Token[][] }>((resolve) => {
    const id = ++seq
    const timer = setTimeout(() => {
      pendingLang.delete(id)
      resolve({ ms: 0, tokens: [] })
    }, 10_000)
    pendingLang.set(id, (r) => {
      clearTimeout(timer)
      resolve(r)
    })
    langWorker.postMessage({ type: 'tokenize', id, texts })
  })

// ---------- Source de l'image et correspondance avec l'écran ----------
type Source = { el: CanvasImageSource; w: number; h: number; fit: 'cover' | 'contain' }
// intro : écran d'accueil ; live : caméra en direct ; frozen : image figée
// (caméra coupée) ; photo ; picking : sélecteur de photo d'iOS ouvert ;
// off : caméra coupée après une erreur.
type Mode = 'intro' | 'live' | 'frozen' | 'photo' | 'picking' | 'off'
let mode: Mode = 'intro'
let photoBitmap: ImageBitmap | null = null
let frozenBitmap: ImageBitmap | null = null

function currentSource(): Source | null {
  if (mode === 'photo') return photoBitmap ? { el: photoBitmap, w: photoBitmap.width, h: photoBitmap.height, fit: 'contain' } : null
  if (mode === 'frozen') return frozenBitmap ? { el: frozenBitmap, w: frozenBitmap.width, h: frozenBitmap.height, fit: 'cover' } : null
  if (mode === 'live' && hold) return { el: hold.bitmap, w: hold.bitmap.width, h: hold.bitmap.height, fit: 'cover' }
  if (mode === 'live' && video.videoWidth) return { el: video, w: video.videoWidth, h: video.videoHeight, fit: 'cover' }
  return null
}

// Passe des coordonnées de l'image source aux coordonnées de l'écran.
// Zoom au pincement sur une photo ou une image figée (pas en direct).
let still_ = { s: 1, x: 0, y: 0 }
function mapper(src: Source) {
  const dw = overlay.clientWidth
  const dh = overlay.clientHeight
  const zoomed = mode === 'photo' || mode === 'frozen'
  const z = zoomed ? still_ : { s: 1, x: 0, y: 0 }
  const scale = (src.fit === 'cover' ? Math.max(dw / src.w, dh / src.h) : Math.min(dw / src.w, dh / src.h)) * z.s
  const ox = (dw - src.w * scale) / 2 + z.x
  const oy = (dh - src.h * scale) / 2 + z.y
  return { scale, x: (x: number) => ox + x * scale, y: (y: number) => oy + y * scale }
}

function sizeCanvas(c: HTMLCanvasElement) {
  const dpr = devicePixelRatio || 1
  const w = Math.round(c.clientWidth * dpr)
  const h = Math.round(c.clientHeight * dpr)
  if (c.width !== w || c.height !== h) {
    c.width = w
    c.height = h
  }
  const ctx = c.getContext('2d')!
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  return ctx
}

// Photo ou image figée, dessinée à la place de la vidéo.
function drawStill() {
  if (mode !== 'photo' && mode !== 'frozen' && !(mode === 'live' && hold)) return
  const src = currentSource()
  if (!src) return
  const ctx = sizeCanvas(still)
  const m = mapper(src)
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, still.clientWidth, still.clientHeight)
  ctx.drawImage(src.el, m.x(0), m.y(0), src.w * m.scale, src.h * m.scale)
}

function releaseStill() {
  stillFade++
  photoBitmap?.close()
  photoBitmap = null
  rotateBtn.hidden = true
  frozenBitmap?.close()
  frozenBitmap = null
  still.width = 0
  still.height = 0
  still.hidden = true
}

// ---------- Dessin des furigana ----------
// ref : vignette de l'image lue, pour suivre ensuite le mouvement de la caméra.
// prev : où étaient affichées les zones de la lecture précédente, pour éviter les sauts.
type Scene = {
  src: Source
  ratio: number
  items: OcrItem[]
  tokens: Token[][]
  ref?: Pyramid
  prev?: { text: string; r: Rect }[]
}
let scene: Scene | null = null
// Passage de l'image lue à l'image affichée maintenant, en points d'écran :
// point affiché = centre + s × (point lu − centre) + (x, y).
// s change quand on s'approche ou s'éloigne du texte.
type View = { s: number; x: number; y: number }
let view: View = { s: 1, x: 0, y: 0 }
let trackingLost = false
// Image de référence du suivi. Quand la caméra s'en éloigne trop, on en prend
// une nouvelle (base = mouvement cumulé depuis l'image lue, en pixels de vignette).
type Motion = { s: number; dx: number; dy: number }
let anchor: { pyr: Pyramid; base: Motion; last: Motion } | null = null

// Centre de l'image source à l'écran (centre du zoom).
function viewCenter() {
  if (!scene) return { x: 0, y: 0 }
  const m = mapper(scene.src)
  return { x: m.x(scene.src.w / 2), y: m.y(scene.src.h / 2) }
}
// Point de la mise en page (image lue) vers l'écran, et l'inverse.
function toScreen(r: Rect): Rect {
  const c = viewCenter()
  return { x: c.x + view.s * (r.x - c.x) + view.x, y: c.y + view.s * (r.y - c.y) + view.y, w: r.w * view.s, h: r.h * view.s }
}
function fromScreen(r: Rect): Rect {
  const c = viewCenter()
  return { x: c.x + (r.x - view.x - c.x) / view.s, y: c.y + (r.y - view.y - c.y) / view.s, w: r.w / view.s, h: r.h / view.s }
}

// Zones de texte à l'écran et regroupement en bulles.
type Rect = { x: number; y: number; w: number; h: number }
// r : texte lui-même, pour poser les furigana. g : cadre pour regrouper les
// zones en bulles (celui d'avant la mesure de l'encre, qui regroupait mieux).
// bend : ligne penchée ou courbée, posée droite dans r et g ; sa vraie place
// sur l'image pour dessiner les furigana et toucher un mot (src/bend.ts).
type Placed = { i: number; r: Rect; g: Rect; n: number; orient: 'v' | 'h' | '?'; bend?: Bend }
// tight : bulle trop serrée pour ses furigana, montrée dans le panneau du bas
// (num : son numéro sur la page). size : taille commune de ses furigana.
type Bubble = {
  r: Rect; members: Placed[]; vertical: boolean; tight: boolean; num: number; size: number; text: string
  // Bloc de texte suivi (roman, résumé) : ses phrases, et les lignes qui
  // finissent un paragraphe (la phrase s'arrête là même sans 。).
  sentences?: Bubble[]; breaks?: Set<Placed>
  // Phrase d'un bloc : morceaux de lignes qu'elle couvre, et à l'écran.
  range?: { p: Placed; from: number; to: number }[]; spans?: Rect[]
  // Bord gauche du bloc (texte horizontal) : le numéro d'une phrase va dans la marge.
  edge?: number
}
let bubbles: Bubble[] = []
let tightBubbles: Bubble[] = []
const glyphs = new Map<Placed, Glyph[]>()
let placed: Placed[] = []
let layoutKey: { scene: Scene; w: number; h: number; z: typeof still_ } | null = null
let selectedPoint: { x: number; y: number } | null = null

function placeItems(sc: Scene): Placed[] {
  const m = mapper(sc.src)
  const k = sc.ratio // de l'image envoyée à l'OCR vers l'image source
  const screen = (b: OcrItem['box']) => ({ x: m.x(b.x * k), y: m.y(b.y * k), w: b.width * k * m.scale, h: b.height * k * m.scale })
  return sc.items.map((item, i) => {
    const r = screen(item.box)
    const n = [...item.text].length
    // Un seul caractère : impossible de savoir s'il est écrit en colonne ou en ligne.
    const orient = n < 2 ? '?' : r.h > r.w * 1.4 ? 'v' : 'h'
    // Boîte de l'encre mesurée dans l'image quand elle est plausible, sinon estimation.
    const ink = item.ink ? screen(item.ink) : null
    const ok = ink && ink.w > 2 && ink.h > 2 && (orient === 'v' ? ink.h > ink.w * (n / 3) : orient === 'h' ? ink.w > ink.h * (n / 3) : true)
    const bend = item.path ? makeBend(item.path.map((v, j) => (j % 2 ? m.y(v * k) : m.x(v * k))), orient === 'v', r) : undefined
    return { i, r: ok ? ink! : tighten(r, n, orient), g: groupRect(r, n, orient), n, orient, bend }
  })
}

// Ce qui n'est pas du texte à lire (2026-12-20, page de manga) : lignes sans
// kana ni kanji (« 000 », « 46V », numéro de page), caractère isolé peu sûr,
// petits morceaux bien plus petits que le texte autour (trames, motifs lus
// « 工 », « 王 »), et fragments coupés par le bord de l'image (« あ器 »).
const JAPANESE = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uff66-\uff9f]/
const KANA_ONLY = /^[\u3040-\u30ff…・ー。、！？!?]+$/
function keepText(ps: Placed[], sc: Scene): Placed[] {
  const charSize = (p: Placed) => (p.orient === 'v' ? p.r.w : p.orient === 'h' ? p.r.h : Math.min(p.r.w, p.r.h))
  const sizes = ps.filter((p) => p.n >= 2).map(charSize).sort((a, b) => a - b)
  const median = sizes.length ? sizes[sizes.length >> 1] : 0
  // Pas des caractères le long de la ligne.
  const pitch = (p: Placed) => (p.orient === 'h' ? p.r.w : p.r.h) / p.n
  const pitches = ps.filter((p) => p.n >= 4 && p.orient !== '?').map(pitch).sort((a, b) => a - b)
  const medianPitch = pitches.length ? pitches[pitches.length >> 1] : 0
  const k = sc.ratio
  const W = sc.src.w
  const H = sc.src.h
  const edge = Math.max(W, H) * 0.01
  // Furigana imprimés plus longs (« ちちおや ははおや » au-dessus de 父親と母親,
  // « けっこんあいて » : pages d'exercices, 2026-12-20) : kana seuls, moins de
  // 0,72 fois la taille de la ligne à kanji qu'ils surmontent (ou bordent à
  // droite, pour une colonne), collés à elle ou posés dans son cadre.
  const KANJI = /[\u3400-\u9fff\uf900-\ufaff]/
  const big = ps.filter((q) => q.n >= 2 && KANJI.test(sc.items[q.i].text))
  const printedRuby = (p: Placed, text: string) => {
    if (p.n < 2 || !KANA_ONLY.test(text.replace(/[\s,，.．]+/g, ''))) return false
    const hit = big.some((q) => {
      if (q === p || (q.orient === 'v' ? p.orient === 'h' : p.orient === 'v')) return false
      // Taille des caractères de la ligne : son épaisseur, ou son pas si elle
      // est plus petite (le cadre d'une colonne penchée relue est plus large).
      const cs = Math.min(charSize(q), pitch(q))
      if (charSize(p) >= cs * 0.72) return false
      // Petits signes aussi le long de la ligne (sauf groupes séparés par des
      // blancs) : une colonne de kana étroite (« れてるし。 ») n'en est pas.
      if (!/\s/.test(text.trim()) && pitch(p) >= cs * 0.75) return false
      if (q.orient === 'v') {
        const gap = p.r.x - (q.r.x + q.r.w)
        return gap > -cs && gap < 0.6 * cs && p.r.x + p.r.w / 2 > q.r.x + q.r.w / 2 && overlap(p.r.y, p.r.y + p.r.h, q.r.y, q.r.y + q.r.h) >= 0.6 * p.r.h
      }
      const gap = q.r.y - (p.r.y + p.r.h)
      return gap > -cs && gap < 0.6 * cs && p.r.y + p.r.h / 2 < q.r.y + q.r.h / 2 && overlap(p.r.x, p.r.x + p.r.w, q.r.x, q.r.x + q.r.w) >= 0.6 * p.r.w
    })
    return !!hit
  }
  return ps.filter((p) => {
    const it = sc.items[p.i]
    if (p.n === 0 || !JAPANESE.test(it.text)) return false
    if (p.n === 1 && it.confidence < 0.7) return false
    if (p.n <= 2 && median > 0 && charSize(p) < median * 0.45) return false
    // Furigana imprimés dans la page (ひんぱん à côté de 頻繁) : quelques kana
    // deux fois plus petits que le texte.
    if (p.n <= 4 && p.n >= 2 && KANA_ONLY.test(it.text) && medianPitch > 0 && pitch(p) < medianPitch * 0.7) return false
    if (printedRuby(p, it.text)) return false
    // Court et peu sûr : motif ou dessin pris pour du texte (fleurs → « 次衣。 »).
    if (p.n <= 3 && it.confidence < 0.65) return false
    const b = it.box
    const cut = b.x * k <= edge || b.y * k <= edge || (b.x + b.width) * k >= W - edge || (b.y + b.height) * k >= H - edge
    if (cut && p.n <= 3) return false
    return true
  })
}

// L'OCR élargit ses cadres pour bien lire les bords des caractères : de 40 %
// de l'épaisseur du texte sur les côtés, de 60 % aux deux bouts (cadre =
// texte + 1,8 × épaisseur en travers). Pour placer les furigana, on revient
// au texte lui-même : sinon une colonne semble toucher sa voisine, et les
// lectures glissent vers le kanji d'à côté. Le pas des caractères compte aussi
// l'interlettre, d'où le 0,82 pour l'épaisseur des caractères.
function tighten(r: Rect, n: number, orient: 'v' | 'h' | '?'): Rect {
  const cx = r.x + r.w / 2
  const cy = r.y + r.h / 2
  if (orient === 'v') {
    const pad = Math.min(r.w / 3, (r.h - n * r.w * 0.4) / 2) // bouts ajoutés par l'OCR
    const h = r.h - 2 * Math.max(0, pad)
    const w = Math.min(r.w * 0.78, (h / n) * 0.82)
    return { x: cx - w / 2, y: r.y + Math.max(0, pad), w, h }
  }
  if (orient === 'h') {
    const pad = Math.min(r.h / 3, (r.w - n * r.h * 0.4) / 2)
    const w = r.w - 2 * Math.max(0, pad)
    const h = Math.min(r.h * 0.78, (w / n) * 0.82)
    return { x: r.x + Math.max(0, pad), y: cy - h / 2, w, h }
  }
  const side = Math.min(r.w, r.h) * 0.78
  return { x: cx - side / 2, y: cy - side / 2, w: side, h: side }
}

// Cadre de regroupement : épaisseur ramenée à un caractère environ.
function groupRect(r: Rect, n: number, orient: 'v' | 'h' | '?'): Rect {
  const cx = r.x + r.w / 2
  const cy = r.y + r.h / 2
  if (orient === 'v') {
    const w = Math.min(r.w, (r.h / n) * 1.05)
    return { x: cx - w / 2, y: r.y, w, h: r.h }
  }
  if (orient === 'h') {
    const h = Math.min(r.h, (r.w / n) * 1.05)
    return { x: r.x, y: cy - h / 2, w: r.w, h }
  }
  const side = Math.min(r.w, r.h)
  return { x: cx - side / 2, y: cy - side / 2, w: side, h: side }
}

const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0)

// Deux zones vont dans la même bulle si elles sont voisines, de même sens et de taille proche.
// Écart maximal entre deux colonnes d'une même bulle, en largeurs de colonne.
// Dans une bulle, les colonnes se touchent presque (écart ≈ 0,1) ; entre deux
// bulles voisines, l'écart était de 0,9 sur la page 91 testée (2026-12-20).
let VGAP = 0.55
function sameBubble(a: Placed, b: Placed, items: OcrItem[]) {
  if (items[a.i].walls?.includes(b.i)) return false
  if (a.orient !== '?' && b.orient !== '?' && a.orient !== b.orient) return false
  // Deux caractères isolés : on suppose des colonnes, le cas le plus courant dans un manga.
  const vertical = a.orient !== 'h' && b.orient !== 'h'
  const A = a.g
  const B = b.g
  if (vertical) {
    const wa = Math.min(A.w, A.h)
    const wb = Math.min(B.w, B.h)
    if (Math.max(wa, wb) > 1.8 * Math.min(wa, wb)) return false
    // Une même colonne coupée en deux par le repérage : morceaux l'un sous
    // l'autre, presque collés (2026-12-20, « それでね » / « 今度一緒に »).
    const vgap = Math.max(B.y - (A.y + A.h), A.y - (B.y + B.h))
    if (overlap(A.x, A.x + A.w, B.x, B.x + B.w) >= 0.6 * Math.min(A.w, B.w) && vgap <= 0.6 * Math.max(wa, wb)) return true
    const gap = Math.max(B.x - (A.x + A.w), A.x - (B.x + B.w))
    // Les colonnes d'une bulle partent presque du même haut : la plus courte
    // est en bonne partie à côté de l'autre. Deux bulles l'une sous l'autre ne
    // se touchent que par un coin (2026-12-20, bulles collées en une).
    return gap <= VGAP * Math.max(wa, wb) && overlap(A.y, A.y + A.h, B.y, B.y + B.h) >= 0.5 * Math.min(A.h, B.h)
  }
  if (Math.max(A.h, B.h) > 1.8 * Math.min(A.h, B.h)) return false
  const gap = Math.max(B.y - (A.y + A.h), A.y - (B.y + B.h))
  return gap <= 0.9 * Math.max(A.h, B.h) && overlap(A.x, A.x + A.w, B.x, B.x + B.w) >= 0.3 * Math.min(A.w, B.w)
}

function sortColumns(members: Placed[]) {
  members.sort((a, b) => b.g.x + b.g.w / 2 - (a.g.x + a.g.w / 2))
  const cols: Placed[][] = []
  for (const p of members) {
    const c = cols.find((col) => col.some((q) => overlap(p.g.x, p.g.x + p.g.w, q.g.x, q.g.x + q.g.w) >= 0.6 * Math.min(p.g.w, q.g.w)))
    if (c) c.push(p)
    else cols.push([p])
  }
  members.splice(0, members.length, ...cols.flatMap((c) => c.sort((a, b) => a.g.y - b.g.y)))
}

function groupBubbles(ps: Placed[], items: OcrItem[]): Bubble[] {
  const parent = ps.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  for (let a = 0; a < ps.length; a++)
    for (let b = a + 1; b < ps.length; b++) if (sameBubble(ps[a], ps[b], items)) parent[find(a)] = find(b)
  const groups = new Map<number, Placed[]>()
  ps.forEach((p, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), p]))
  return [...groups.values()].map((members) => {
    const v = members.filter((p) => p.orient === 'v').length
    const h = members.filter((p) => p.orient === 'h').length
    const vertical = v > h || (v === h && members.every((p) => p.orient === '?'))
    // Ordre de lecture : colonnes de droite à gauche, lignes de haut en bas.
    // Les morceaux d'une même colonne se lisent de haut en bas.
    if (vertical) sortColumns(members)
    else members.sort((a, b) => a.g.y - b.g.y)
    const x0 = Math.min(...members.map((p) => p.g.x))
    const y0 = Math.min(...members.map((p) => p.g.y))
    const x1 = Math.max(...members.map((p) => p.g.x + p.g.w))
    const y1 = Math.max(...members.map((p) => p.g.y + p.g.h))
    return { r: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, members, vertical, tight: false, num: 0, size: 0, text: '' }
  })
}

// ---------- Mode texte : roman, résumé, texte suivi (2026-12-20) ----------
// Un bloc de texte suivi : au moins 4 colonnes (ou lignes) parallèles, de
// même taille de caractères, qui partent du même bord et se suivent à
// intervalle régulier. On les lit d'un trait, puis on découpe en phrases.
// « Manga » ou « Texte » forcé par le bouton du panneau, pour la lecture en cours.
type TextMode = 'auto' | 'manga' | 'texte'
let textMode: TextMode = 'auto'
const lineLen = (p: Placed) => (p.orient === 'v' ? p.r.h : p.r.w)
const linePitch = (p: Placed) => lineLen(p) / Math.max(1, p.n)
const lineStart = (p: Placed) => (p.orient === 'v' ? p.r.y : p.r.x)
const lineAcross = (p: Placed) => (p.orient === 'v' ? p.r.x + p.r.w / 2 : p.r.y + p.r.h / 2)
const median_ = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1] ?? 0

function proseBlocks(ps: Placed[], items: OcrItem[], force: boolean): Placed[][] {
  const lines = ps.filter((p) => p.orient !== '?')
  const link = (a: Placed, b: Placed) => {
    if (a.orient !== b.orient) return false
    if (items[a.i].walls?.includes(b.i) || items[b.i].walls?.includes(a.i)) return false
    const pa = linePitch(a)
    const pb = linePitch(b)
    const long = a.n >= 6 && b.n >= 6
    if (long && Math.max(pa, pb) > 1.5 * Math.min(pa, pb)) return false
    // Une ligne courte (fin de paragraphe) a un pas mal mesuré : on prend celui de l'autre.
    const k = long ? (pa + pb) / 2 : Math.max(pa, pb)
    const v = a.orient === 'v'
    // Une même colonne coupée en deux par le repérage : morceaux bout à bout.
    const ov = v ? overlap(a.r.x, a.r.x + a.r.w, b.r.x, b.r.x + b.r.w) / Math.min(a.r.w, b.r.w)
      : overlap(a.r.y, a.r.y + a.r.h, b.r.y, b.r.y + b.r.h) / Math.min(a.r.h, b.r.h)
    const gapAlong = Math.max(lineStart(b) - (lineStart(a) + lineLen(a)), lineStart(a) - (lineStart(b) + lineLen(b)))
    if (ov >= 0.5 && gapAlong >= -0.3 * k && gapAlong <= 1.5 * k) return true
    // Colonnes voisines : l'encre mesurée englobe parfois les furigana imprimés
    // (colonne plus large) et l'OCR peut sauter une colonne : écart de 3 caractères au plus.
    const gap = v ? Math.max(b.r.x - (a.r.x + a.r.w), a.r.x - (b.r.x + b.r.w)) : Math.max(b.r.y - (a.r.y + a.r.h), a.r.y - (b.r.y + b.r.h))
    if (gap > 3 * k) return false
    return Math.abs(lineStart(a) - lineStart(b)) <= 2.5 * k
  }
  const exercise = !force && lines.filter((p) => EXERCISE_MARK.test(items[p.i].text.trim()) || EXERCISE_BOX.test(items[p.i].text)).length >= 3
  const parent = lines.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  for (let a = 0; a < lines.length; a++)
    for (let b = a + 1; b < lines.length; b++) if (link(lines[a], lines[b])) parent[find(a)] = find(b)
  const groups = new Map<number, Placed[]>()
  lines.forEach((p, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), p]))
  return [...groups.values()].filter((g) => {
    if (g.length < (force ? 2 : 4)) return false
    if (force) return true
    // Page d'exercices (questions ①②, choix, cases □) : des blocs séparés, lus
    // comme des bulles (demandé le 2026-12-20, le texte suivi les hachait).
    // Compté sur toute la page : une question peut tomber dans un autre bloc.
    if (exercise) return false
    // Des lignes longues : une grande bulle de manga a des colonnes de quelques caractères.
    return g.filter((p) => p.n >= 8).length >= 3 && median_(g.map((p) => p.n)) >= 10
  })
}

// Ordre de lecture d'un bloc : colonnes de droite à gauche (lignes de haut en
// bas), morceaux d'une même colonne bout à bout. Rend les colonnes.
function proseColumns(members: Placed[], vertical: boolean): Placed[][] {
  const sorted = [...members].sort((a, b) => (vertical ? lineAcross(b) - lineAcross(a) : lineAcross(a) - lineAcross(b)))
  const cols: Placed[][] = []
  for (const p of sorted) {
    const c = cols.find((col) =>
      col.every((q) => {
        const k = Math.max(linePitch(p), linePitch(q))
        const ov = vertical ? overlap(p.r.x, p.r.x + p.r.w, q.r.x, q.r.x + q.r.w) / Math.min(p.r.w, q.r.w)
          : overlap(p.r.y, p.r.y + p.r.h, q.r.y, q.r.y + q.r.h) / Math.min(p.r.h, q.r.h)
        const along = overlap(lineStart(p), lineStart(p) + lineLen(p), lineStart(q), lineStart(q) + lineLen(q))
        return ov >= 0.5 && along <= 0.3 * k
      }),
    )
    if (c) c.push(p)
    else cols.push([p])
  }
  for (const c of cols) c.sort((a, b) => lineStart(a) - lineStart(b))
  return cols
}

function proseBubble(members: Placed[], vertical: boolean): Bubble {
  const cols = proseColumns(members, vertical)
  // Fin de paragraphe : colonne qui s'arrête nettement avant ses voisines
  // (1,5 caractère au moins ; une ligne justifiée finit à 1 près, et l'OCR
  // perd parfois le « ——。 » qui termine un paragraphe).
  const pitch = median_(members.filter((p) => p.n >= 6).map(linePitch)) || median_(members.map(linePitch))
  const ends = cols.map((c) => Math.max(...c.map((p) => lineStart(p) + lineLen(p))))
  const breaks = new Set<Placed>()
  cols.forEach((c, i) => {
    const near = ends.slice(Math.max(0, i - 3), i + 4)
    if (Math.max(...near) - ends[i] >= 1.5 * pitch) breaks.add(c[c.length - 1])
  })
  const ordered = cols.flat()
  const x0 = Math.min(...ordered.map((p) => p.g.x))
  const y0 = Math.min(...ordered.map((p) => p.g.y))
  const x1 = Math.max(...ordered.map((p) => p.g.x + p.g.w))
  const y1 = Math.max(...ordered.map((p) => p.g.y + p.g.h))
  return { r: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, members: ordered, vertical, tight: false, num: 0, size: 0, text: '', sentences: [], breaks }
}

// Lignes de la page en bulles et blocs de texte suivi.
// Livre ouvert : les colonnes de la page voisine, de l'autre côté de la
// reliure (un trait les sépare des colonnes du texte), ne sont pas lues ; on
// ne garde que la page du bloc de texte (demandé le 2026-12-20, en mode texte
// comme en mode manga).
function otherPage(ps: Placed[], items: OcrItem[]): Set<Placed> {
  const out = new Set<Placed>()
  const blocks = proseBlocks(ps, items, false).filter((g) => g.filter((p) => p.orient === 'v').length * 2 >= g.length)
  if (!blocks.length) return out
  const inBlock = new Set(blocks.flat())
  for (const g of blocks) {
    const x0 = Math.min(...g.map((q) => q.r.x))
    const x1 = Math.max(...g.map((q) => q.r.x + q.r.w))
    const idx = new Set(g.map((q) => q.i))
    for (const p of ps) {
      if (inBlock.has(p) || p.orient !== 'v') continue
      const cx = p.r.x + p.r.w / 2
      if (cx >= x0 && cx <= x1) continue
      if (items[p.i].walls?.some((j) => idx.has(j))) out.add(p)
    }
  }
  // Ce qui est encore plus loin de l'autre côté suit la même page voisine.
  const all = blocks.flat()
  const left = Math.min(...all.map((q) => q.r.x))
  const mid = (q: Placed) => q.r.x + q.r.w / 2
  for (const p of [...out]) {
    const side = mid(p) < left ? -1 : 1
    for (const q of ps) if (!inBlock.has(q) && q.orient === 'v' && (mid(q) - mid(p)) * side >= 0) out.add(q)
  }
  return out
}

// Livre ouvert, texte horizontal (cahier d'exercices, 2026-12-20) : la page
// voisine n'apparaît qu'en bande étroite au bord de la photo, ses lignes
// coupées par ce bord. On cherche, de chaque côté, au moins 2 lignes coupées
// par le bord, une limite qu'aucune ligne de la page principale ne traverse
// juste avant elles, une bande de moins de 35 % de la largeur, et en face au
// moins 4 longues lignes (8 signes) : tout ce qui est dans la bande est écarté.
function otherPageH(ps: Placed[], items: OcrItem[]): Set<Placed> {
  const out = new Set<Placed>()
  if (!scene) return out
  const W = scene.src.w / scene.ratio // largeur de l'image lue par l'OCR
  const edge = W * 0.015
  const lines = ps.filter((p) => p.orient === 'h' && p.n >= 3)
  if (lines.filter((p) => p.n >= 8).length < 4) return out
  const box = (p: Placed) => items[p.i].box
  const char = (p: Placed) => box(p).height
  for (const side of [1, -1]) {
    const cut = lines.filter((p) => (side > 0 ? box(p).x + box(p).width >= W - edge : box(p).x <= edge))
    if (cut.length < 2) continue
    // Limite : le début (côté page principale) des lignes coupées. La reliure
    // n'est pas toujours droite dans la photo : droite x = a + b·y ajustée sur
    // ces débuts, puis poussée pour les laisser tous du côté de la bande.
    const pts = cut.map((p) => ({ x: side > 0 ? box(p).x : box(p).x + box(p).width, y: box(p).y + box(p).height / 2 }))
    const my = pts.reduce((s, q) => s + q.y, 0) / pts.length
    const mx = pts.reduce((s, q) => s + q.x, 0) / pts.length
    const vy = pts.reduce((s, q) => s + (q.y - my) ** 2, 0)
    let slope = vy > 0 ? pts.reduce((s, q) => s + (q.y - my) * (q.x - mx), 0) / vy : 0
    if (Math.abs(slope) > 0.3) slope = 0
    const shift = side > 0 ? Math.min(...pts.map((q) => q.x - (mx + slope * (q.y - my)))) : Math.max(...pts.map((q) => q.x - (mx + slope * (q.y - my))))
    const g = (y: number) => mx + slope * (y - my) + shift
    const width = Math.max(...pts.map((q) => (side > 0 ? W - g(q.y) : g(q.y))))
    if (width > W * 0.35) continue
    const inStrip = (p: Placed) => {
      const b = box(p)
      const cx = b.x + b.width / 2
      const gy = g(b.y + b.height / 2)
      return side > 0 ? cx > gy : cx < gy
    }
    const c = 0.5 * Math.min(...cut.map(char))
    const crossing = lines.filter((p) => {
      if (inStrip(p)) return false
      const gy = g(box(p).y + box(p).height / 2)
      return side > 0 ? box(p).x + box(p).width > gy + c : box(p).x < gy - c
    })
    if (crossing.length) continue
    const main = lines.filter((p) => !inStrip(p) && p.n >= 8)
    if (main.length < 4) continue
    for (const p of ps) if (inStrip(p)) out.add(p)
  }
  return out
}

function layoutBubbles(ps: Placed[], items: OcrItem[]): Bubble[] {
  const away = otherPage(ps, items)
  for (const p of otherPageH(ps, items)) away.add(p)
  if (away.size) ps = ps.filter((p) => !away.has(p))
  if (textMode === 'manga') return groupBubbles(ps, items)
  const force = textMode === 'texte'
  const blocks = proseBlocks(ps, items, force)
  const inBlock = new Set(blocks.flat())
  // Morceau resté hors du texte mais posé sur une ligne du texte (une ligne
  // penchée lue une deuxième fois, en morceau mal lu : « O多Dナ ») : c'est un
  // doublon, pas une bulle. On l'écarte, comme un bout court et peu sûr posé
  // dans le bloc (2026-12-20, les « phrases » 13 et 14 qui venaient de nulle part).
  const members = blocks.flat()
  const covered = (p: Placed) =>
    members.some((q) => {
      const a = p.r
      const b = q.r
      const ix = overlap(a.x, a.x + a.w, b.x, b.x + b.w)
      const iy = overlap(a.y, a.y + a.h, b.y, b.y + b.h)
      return (ix * iy) / Math.max(1, a.w * a.h) >= 0.4
    })
  const inArea = (p: Placed) =>
    blocks.some((g) => {
      const x0 = Math.min(...g.map((q) => q.r.x))
      const y0 = Math.min(...g.map((q) => q.r.y))
      const x1 = Math.max(...g.map((q) => q.r.x + q.r.w))
      const y1 = Math.max(...g.map((q) => q.r.y + q.r.h))
      const cx = p.r.x + p.r.w / 2
      const cy = p.r.y + p.r.h / 2
      return cx > x0 && cx < x1 && cy > y0 && cy < y1
    })
  const stray = (p: Placed) => covered(p) || (inArea(p) && p.n <= 8 && items[p.i].confidence < 0.8)
  const rest = groupBubbles(ps.filter((p) => !inBlock.has(p) && !(blocks.length && stray(p))), items)
  const prose = blocks.map((g) => proseBubble(g, g.filter((p) => p.orient === 'v').length * 2 >= g.length))
  // Texte forcé : chaque bulle se lit aussi phrase par phrase.
  if (force) for (const b of rest) Object.assign(b, { sentences: [], breaks: new Set() })
  return [...rest, ...prose]
}

// Fin de phrase : 。！？ (et les fermants qui suivent : 」』）…). Une fin de
// paragraphe coupe aussi. Une « phrase » sans japonais (« …… ») rejoint la précédente.
const SENTENCE_END = /[。！？!?｡．]/
const DASH_END = /[—―─]/
// Début de question (①, 1., (1), 例) et cases à remplir d'une page d'exercices.
const EXERCISE_MARK = /^(?:[①-⑳⑴-⒇❶-❿]|[0-9０-９]{1,2}(?![0-9０-９年月日時分秒歳才円%％.,])|[(（][0-9０-９]{1,2}[)）]|例)/
const EXERCISE_BOX = /[□■◻☐]|[(（]\s*[)）]|・\s*分からない|はい\s*・\s*いいえ|[ぁ-ゖ一-龯][ab][ぁ-ゖ一-龯□]/
const SENTENCE_TAIL = /[。！？!?｡．」』）)】〕〉》"”’'…‥\s]/
function splitSentences(sc: Scene, b: Bubble): Bubble[] {
  const chars: { p: Placed; idx: number; c: string }[] = []
  const cut = new Set<number>()
  for (const p of b.members) {
    ;[...sc.items[p.i].text].forEach((c, idx) => chars.push({ p, idx, c }))
    if (b.breaks?.has(p)) cut.add(chars.length - 1)
  }
  const pieces: (typeof chars)[] = []
  let from = 0
  for (let i = 0; i < chars.length; i++) {
    let end = -1
    if (SENTENCE_END.test(chars[i].c)) {
      let j = i + 1
      while (j < chars.length && SENTENCE_TAIL.test(chars[j].c) && !cut.has(j - 1)) j++
      end = j - 1
    } else if (cut.has(i)) end = i
    // « …真意は—— » en fin de ligne : l'OCR perd souvent le petit 。 qui suit
    // le tiret ; une ligne qui finit sur un tiret long finit la phrase.
    else if (DASH_END.test(chars[i].c) && (i + 1 >= chars.length || chars[i + 1].p !== chars[i].p)) end = i
    if (end < 0) continue
    pieces.push(chars.slice(from, end + 1))
    from = end + 1
    i = end
  }
  if (from < chars.length) pieces.push(chars.slice(from))
  // « ？」 » en bas de colonne : l'OCR lit souvent le 」 comme « こ » ou « J ».
  // Seul en fin de ligne juste après ？！, c'est le fermant de la phrase d'avant
  // (sinon le numéro de la phrase suivante tombe au bas de la colonne).
  for (let k = 1; k < pieces.length; k++) {
    const piece = pieces[k]
    const prev = pieces[k - 1]
    const lead = piece.filter((ch) => ch.p === piece[0].p).length
    if (lead === 1 && piece.length > 1 && /[こJ」]/.test(piece[0].c) && /[？！?!]/.test(prev[prev.length - 1]?.c ?? '') && prev[prev.length - 1].p === piece[0].p)
      prev.push(piece.shift()!)
  }
  const merged: (typeof chars)[] = []
  // Bout de moins de 2 signes japonais (« ② », « あ。 », lecture coupée) :
  // rattaché à la phrase d'avant, sinon deux numéros tombent au même endroit.
  const jpCount = (piece: typeof chars) => piece.filter((ch) => JAPANESE.test(ch.c)).length
  for (const piece of pieces) {
    if (jpCount(piece) < 2 && merged.length) merged[merged.length - 1].push(...piece)
    else if (merged.length && jpCount(merged[merged.length - 1]) < 2) merged[merged.length - 1].push(...piece)
    else merged.push([...piece])
  }
  return merged.map((piece) => {
    const range: { p: Placed; from: number; to: number }[] = []
    for (const ch of piece) {
      const last = range[range.length - 1]
      if (last && last.p === ch.p && last.to === ch.idx) last.to++
      else range.push({ p: ch.p, from: ch.idx, to: ch.idx + 1 })
    }
    const spans = range.map(({ p, from, to }) => {
      const cell = lineLen(p) / Math.max(1, p.n)
      const v = b.vertical && p.orient !== 'h'
      return v ? { x: p.r.x, y: p.r.y + from * cell, w: p.r.w, h: (to - from) * cell } : { x: p.r.x + from * cell, y: p.r.y, w: (to - from) * cell, h: p.r.h }
    })
    const x0 = Math.min(...spans.map((r) => r.x))
    const y0 = Math.min(...spans.map((r) => r.y))
    const x1 = Math.max(...spans.map((r) => r.x + r.w))
    const y1 = Math.max(...spans.map((r) => r.y + r.h))
    return {
      r: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 },
      members: [...new Set(range.map((q) => q.p))],
      vertical: b.vertical, tight: true, num: 0, size: 0,
      text: piece.map((ch) => ch.c).join('').trim(),
      range, spans,
      edge: Math.min(...b.members.map((q) => q.r.x)),
    }
  })
}

// Phrase d'un bloc la plus proche d'un point touché.
function sentenceNear(b: Bubble, x: number, y: number): Bubble | null {
  let best: Bubble | null = null
  let bestD = Infinity
  for (const s of b.sentences ?? [])
    for (const r of s.spans ?? []) {
      const d = Math.hypot(Math.max(r.x - x, 0, x - r.x - r.w), Math.max(r.y - y, 0, y - r.y - r.h))
      if (d < bestD) {
        bestD = d
        best = s
      }
    }
  return best
}

// Groupes de kanji d'une zone qui reçoivent des furigana (sauf kanji connus).
const isKnown = (text: string) => known.size > 0 && [...text].every((c) => !hasKanji(c) || known.has(c))
function rubySegs(sc: Scene, p: Placed): Seg[] {
  const segs: Seg[] = []
  for (const tk of sc.tokens[p.i] ?? []) {
    if (!hasKanji(tk.surface)) continue
    for (const seg of splitFurigana(tk.surface, tk.reading)) {
      if (!seg.ruby || isKnown(seg.text)) continue
      segs.push({ from: tk.start + seg.start, len: [...seg.text].length, ruby: seg.ruby })
    }
  }
  return segs
}

// Taille et place des furigana de chaque bulle, même taille dans toute la
// bulle. Une bulle où ils ne tiennent pas, même petits, est « serrée ».
function planBubbles(sc: Scene) {
  glyphs.clear()
  for (const b of bubbles) {
    // Colonnes d'une bulle verticale : une même phrase qui continue. Lignes d'un
    // bloc horizontal : on garde les retours à la ligne (listes, adresses…).
    b.text = b.members.map((p) => sc.items[p.i].text).join(b.vertical || b.sentences ? '' : '\n')
    if (b.sentences) b.sentences = splitSentences(sc, b)
    const parts = b.members.map((p) => {
      const vertical = b.vertical && p.orient !== 'h'
      const segs = rubySegs(sc, p)
      const max = maxRubySize(p.r, p.n, vertical, freeSpace(p, placed, vertical))
      return { p, vertical, segs, size: fitRuby(p.r, p.n, vertical, segs, max) }
    })
    // Un caractère seul (onomatopée, « 何 ») ne mérite pas une entrée du panneau.
    const chars = [...b.text].filter((c) => JAPANESE.test(c)).length
    b.tight = chars >= 2 && parts.some((q) => q.size === null)
    if (b.tight) continue
    b.size = Math.min(...parts.filter((q) => q.segs.length).map((q) => q.size ?? MIN_RUBY), 99)
    for (const q of parts) {
      if (!q.segs.length) continue
      const g =
        layoutRuby(q.p.r, q.p.n, q.vertical, q.segs, b.size) ??
        (q.size ? layoutRuby(q.p.r, q.p.n, q.vertical, q.segs, q.size) : null) ??
        layoutRuby(q.p.r, q.p.n, q.vertical, q.segs, b.size, false)
      if (g) glyphs.set(q.p, g)
    }
  }
  // Numéros des bulles serrées, dans l'ordre de lecture : manga (vertical) de
  // droite à gauche, texte horizontal de gauche à droite, toujours de haut en bas.
  // Un bloc de texte suivi compte comme une bulle, remplacée par ses phrases.
  const listed = bubbles.filter((b) => b.tight || b.sentences)
  const rtl = listed.filter((b) => b.vertical).length * 2 >= listed.length
  tightBubbles = readingOrder(listed, rtl).flatMap((b) => b.sentences ?? [b])
  tightBubbles.forEach((b, i) => (b.num = i + 1))
}

// Ordre de lecture des bulles serrées. Texte horizontal : découpes successives
// (« XY-cut ») : on coupe d'abord à une gouttière verticale qui traverse tout
// le morceau (colonne de gauche, puis de droite), sinon au plus grand espace
// entre deux paragraphes (haut puis bas), et on recommence dans chaque morceau. Deux colonnes de texte sont ainsi lues l'une après
// l'autre, et non ligne par ligne en sautant de l'une à l'autre.
function readingOrder(bs: Bubble[], rtl: boolean): Bubble[] {
  if (bs.length < 2) return bs
  // Épaisseur d'une ligne (ou largeur d'une colonne) : seuil des gouttières.
  const line = Math.min(...bs.map((b) => (b.vertical ? b.r.w : b.r.h) / Math.max(1, b.members.length)))
  // Plus grande gouttière verticale qui traverse tout le groupe.
  const gutter = (group: Bubble[]) => {
    const sorted = [...group].sort((a, b) => a.r.x - b.r.x)
    let best = { gap: 0, at: -1 }
    let end = sorted[0].r.x + sorted[0].r.w
    for (let i = 1; i < sorted.length; i++) {
      const gap = sorted[i].r.x - end
      if (gap > best.gap) best = { gap, at: i }
      end = Math.max(end, sorted[i].r.x + sorted[i].r.w)
    }
    return best.gap >= line ? { at: best.at, sorted } : null
  }
  // Manga : rangées de cases de haut en bas, puis de droite à gauche ; dans une
  // rangée sans découpe nette, la bulle la plus à droite d'abord (2026-12-20).
  if (rtl) {
    const byY = [...bs].sort((a, b) => a.r.y - b.r.y)
    const rows: Bubble[][] = [[byY[0]]]
    let bottom = byY[0].r.y + byY[0].r.h
    for (const b of byY.slice(1)) {
      if (b.r.y > bottom) rows.push([b])
      else rows[rows.length - 1].push(b)
      bottom = Math.max(bottom, b.r.y + b.r.h)
    }
    if (rows.length > 1) return rows.flatMap((row) => readingOrder(row, rtl))
    const g = gutter(bs)
    if (g) return [...readingOrder(g.sorted.slice(g.at), rtl), ...readingOrder(g.sorted.slice(0, g.at), rtl)]
    return [...bs].sort((a, b) => b.r.x + b.r.w - (a.r.x + a.r.w))
  }
  const g = gutter(bs)
  if (g) {
    const left = readingOrder(g.sorted.slice(0, g.at), rtl)
    const right = readingOrder(g.sorted.slice(g.at), rtl)
    return rtl ? [...right, ...left] : [...left, ...right]
  }
  // Bandes horizontales séparées par un espace vide sur toute la largeur…
  const byY = [...bs].sort((a, b) => a.r.y - b.r.y)
  const strips: Bubble[][] = [[byY[0]]]
  let end = byY[0].r.y + byY[0].r.h
  for (const b of byY.slice(1)) {
    if (b.r.y > end) strips.push([b])
    else strips[strips.length - 1].push(b)
    end = Math.max(end, b.r.y + b.r.h)
  }
  if (strips.length === 1) return byY.sort((a, b) => a.r.y - b.r.y || (rtl ? b.r.x - a.r.x : a.r.x - b.r.x))
  // … regroupées quand elles se suivent dans les mêmes colonnes : deux colonnes
  // dont les paragraphes tombent à la même hauteur restent deux colonnes.
  const groups: Bubble[][] = []
  for (const strip of strips) {
    const last = groups[groups.length - 1]
    if (last && gutter([...last, ...strip])) last.push(...strip)
    else groups.push([...strip])
  }
  return groups.flatMap((grp) => readingOrder(grp, rtl))
}

// Place libre à droite d'une colonne (ou au-dessus d'une ligne) avant la zone voisine.
function freeSpace(p: Placed, ps: Placed[], vertical: boolean) {
  let gap = Infinity
  for (const q of ps) {
    if (q === p) continue
    if (vertical) {
      if (q.r.x + q.r.w / 2 <= p.r.x + p.r.w) continue
      if (overlap(p.r.y, p.r.y + p.r.h, q.r.y, q.r.y + q.r.h) <= 0) continue
      gap = Math.min(gap, q.r.x - (p.r.x + p.r.w))
    } else {
      if (q.r.y + q.r.h / 2 >= p.r.y) continue
      if (overlap(p.r.x, p.r.x + p.r.w, q.r.x, q.r.x + q.r.w) <= 0) continue
      gap = Math.min(gap, p.r.y - (q.r.y + q.r.h))
    }
  }
  return gap
}

// Une nouvelle lecture redonne presque les mêmes cadres, à quelques points près :
// sans correction, les furigana sautent à chaque lecture. Pour chaque zone déjà
// affichée au même endroit avec le même texte, on garde l'ancienne position et
// on ne la corrige que de 40 % vers la nouvelle mesure.
const similarText = (a: string, b: string) => {
  const x = [...a]
  const y = [...b]
  if (x.length !== y.length) return false
  return x.filter((c, i) => c === y[i]).length * 2 >= x.length
}

function stabilize(ps: Placed[], sc: Scene, prev: { text: string; r: Rect }[]) {
  for (const p of ps) {
    const text = sc.items[p.i].text
    const shown = toScreen(p.r)
    const cx = shown.x + shown.w / 2
    const cy = shown.y + shown.h / 2
    const tol = Math.max(10, 0.8 * Math.min(p.r.w, p.r.h))
    let best: Rect | null = null
    let bestD = Infinity
    for (const q of prev) {
      if (!similarText(text, q.text)) continue
      const d = Math.hypot(q.r.x + q.r.w / 2 - cx, q.r.y + q.r.h / 2 - cy)
      if (d < tol && d < bestD) {
        best = q.r
        bestD = d
      }
    }
    if (!best) continue
    const k = 0.4 // part de la nouvelle mesure
    const old = fromScreen(best)
    p.r = {
      x: old.x + (p.r.x - old.x) * k,
      y: old.y + (p.r.y - old.y) * k,
      w: old.w + (p.r.w - old.w) * k,
      h: old.h + (p.r.h - old.h) * k,
    }
  }
}

function bubbleAt(x: number, y: number) {
  const pad = 14
  const hits = bubbles.filter(
    (b) => x >= b.r.x - pad && x <= b.r.x + b.r.w + pad && y >= b.r.y - pad && y <= b.r.y + b.r.h + pad,
  )
  return hits.sort((a, b) => a.r.w * a.r.h - b.r.w * b.r.h)[0] ?? null
}

function draw() {
  const ctx = sizeCanvas(overlay)
  const W = overlay.clientWidth
  const H = overlay.clientHeight
  ctx.clearRect(0, 0, W, H)
  if (!scene) {
    bubbles = []
    placed = []
    if (tightBubbles.length) {
      tightBubbles = []
      afterLayout()
    }
    return
  }
  const sc = scene
  // La mise en page ne change qu'avec une nouvelle lecture ; ensuite on la décale.
  if (!layoutKey || layoutKey.scene !== sc || layoutKey.w !== W || layoutKey.h !== H || layoutKey.z !== still_) {
    // Un caractère isolé lu sans assurance est presque toujours un motif de
    // l'image (gâteau, icône) pris pour un kanji : on l'ignore.
    placed = keepText(placeItems(sc), sc)
    if (sc.prev) {
      stabilize(placed, sc, sc.prev)
      sc.prev = undefined
    }
    bubbles = layoutBubbles(placed, sc.items)
    planBubbles(sc)
    layoutKey = { scene: sc, w: W, h: H, z: still_ }
    afterLayout()
  }
  // Mouvement trop grand pour être suivi : on n'affiche rien jusqu'à la lecture suivante.
  if (trackingLost) return
  const c = viewCenter()
  ctx.translate(c.x + view.x, c.y + view.y)
  ctx.scale(view.s, view.s)
  ctx.translate(-c.x, -c.y)

  const focus = sheet.hidden ? null : focusedBubble()
  for (const b of bubbles) {
    if (settings.boxes) {
      ctx.strokeStyle = 'rgba(232, 84, 58, 0.8)'
      ctx.lineWidth = 1
      for (const p of b.members) ctx.strokeRect(p.r.x, p.r.y, p.r.w, p.r.h)
    }
    if (!b.sentences && (b.tight || b === focus)) drawMark(ctx, b, b === focus)
    if (b.tight) continue
    ctx.font = `600 ${b.size}px "Hiragino Sans", system-ui, sans-serif`
    ctx.lineJoin = 'round'
    ctx.lineWidth = Math.max(2, b.size * 0.24)
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)'
    ctx.fillStyle = '#fff6c8'
    for (const p of b.members) {
      const vertical = b.vertical && p.orient !== 'h'
      ctx.textAlign = vertical ? 'left' : 'center'
      ctx.textBaseline = vertical ? 'top' : 'bottom'
      for (const g of glyphs.get(p) ?? []) {
        if (p.bend) {
          // Ligne penchée : chaque furigana suit la ligne à sa place.
          const q = bendPoint(p.bend, g.x, g.y)
          ctx.save()
          ctx.translate(q.x, q.y)
          ctx.rotate(q.rot)
          ctx.strokeText(g.c, 0, 0)
          ctx.fillText(g.c, 0, 0)
          ctx.restore()
          continue
        }
        ctx.strokeText(g.c, g.x, g.y)
        ctx.fillText(g.c, g.x, g.y)
      }
    }
  }
  const taken: { x: number; y: number }[] = []
  for (const s of tightBubbles) if (s.spans) drawSentence(ctx, s, s === focus && !peeking(), taken)
  updateShift()
}

// Bulle serrée : soulignée en vermillon avec son numéro (celui du panneau).
// La bulle en cours de lecture dans le panneau est entourée d'un trait plein.
// Bulle de lignes penchées (src/bend.ts) : son contour suit les lignes sur
// l'image, et le coin où va son numéro (en haut à droite).
function bentOutline(b: Bubble, pad: number) {
  if (!b.members.some((p) => p.bend)) return null
  const v = b.vertical
  // a : le long des lignes (x d'une ligne, y d'une colonne) ; c : en travers.
  const map = (p: Placed, a: number, c: number) => {
    const x = v ? c : a
    const y = v ? a : c
    return p.bend ? bendPoint(p.bend, x, y) : { x, y }
  }
  const a0 = (v ? b.r.y : b.r.x) - pad
  const a1 = (v ? b.r.y + b.r.h : b.r.x + b.r.w) + pad
  const lo = (p: Placed) => (v ? p.g.x : p.g.y) - pad
  const hi = (p: Placed) => (v ? p.g.x + p.g.w : p.g.y + p.g.h) + pad
  const ms = [...b.members].sort((p, q) => lo(p) - lo(q))
  const first = ms[0]
  const last = ms[ms.length - 1]
  const N = 8
  const outline: { x: number; y: number }[] = []
  for (let k = 0; k <= N; k++) outline.push(map(first, a0 + ((a1 - a0) * k) / N, lo(first)))
  for (const p of ms) outline.push(map(p, a1, lo(p)), map(p, a1, hi(p)))
  for (let k = N; k >= 0; k--) outline.push(map(last, a0 + ((a1 - a0) * k) / N, hi(last)))
  for (const p of [...ms].reverse()) outline.push(map(p, a0, hi(p)), map(p, a0, lo(p)))
  return { outline, corner: v ? map(last, a0, hi(last)) : map(first, a1, lo(first)) }
}

function drawMark(ctx: CanvasRenderingContext2D, b: Bubble, focused: boolean) {
  const pad = 5
  // Bulle hors de l'écran (image zoomée) : ni cadre ni numéro.
  const m = ctx.getTransform()
  const d = devicePixelRatio || 1
  const p0 = m.transformPoint({ x: b.r.x, y: b.r.y })
  const p1 = m.transformPoint({ x: b.r.x + b.r.w, y: b.r.y + b.r.h })
  if (p1.x / d < 0 || p1.y / d < 0 || p0.x / d > overlay.clientWidth || p0.y / d > overlay.clientHeight) return
  ctx.save()
  ctx.strokeStyle = '#e8543a'
  ctx.lineWidth = focused ? 2.5 : 1.5
  ctx.setLineDash(focused ? [] : [5, 4])
  const bent = bentOutline(b, pad)
  ctx.beginPath()
  if (bent) {
    bent.outline.forEach((q, k) => (k ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)))
    ctx.closePath()
  } else ctx.roundRect(b.r.x - pad, b.r.y - pad, b.r.w + 2 * pad, b.r.h + 2 * pad, 8)
  ctx.stroke()
  if (b.num) {
    const rad = 9
    // Numéro toujours à l'écran : une bulle coupée par le haut ou le bord
    // gardait son numéro hors champ (le « 10 » qui manquait, 2026-12-20).
    const dpr = devicePixelRatio || 1
    const at = ctx.getTransform().transformPoint(bent?.corner ?? { x: b.r.x + b.r.w + pad, y: b.r.y - pad })
    const top = Math.max(rad + 2, parseFloat(getComputedStyle(statusEl).top) + 22)
    const cx = Math.min(overlay.clientWidth - rad - 2, Math.max(rad + 2, at.x / dpr))
    const cy = Math.min(overlay.clientHeight - rad - 2, Math.max(top, at.y / dpr))
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.setLineDash([])
    ctx.fillStyle = '#e8543a'
    ctx.beginPath()
    ctx.arc(cx, cy, rad, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.font = '700 12px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(b.num), cx, cy + 0.5)
  }
  ctx.restore()
}

// Phrase d'un bloc de texte : son numéro hors du texte, contre le coin de son
// premier caractère (dans l'interligne au-dessus d'une ligne, dans l'espace à
// droite d'une colonne) ; posé sur le 。 d'avant, il cachait souvent un
// caractère (la position d'un caractère n'est qu'estimée). Quand on la lit
// dans le panneau, ses morceaux surlignés colonne par colonne.
// taken : numéros déjà posés ; un numéro qui en toucherait un autre est
// décalé à côté (page de manuel où deux phrases commencent au même endroit).
function drawSentence(ctx: CanvasRenderingContext2D, s: Bubble, focused: boolean, taken: { x: number; y: number }[]) {
  const spans = s.spans!
  if (focused) {
    ctx.save()
    ctx.fillStyle = 'rgba(232, 84, 58, 0.3)'
    for (const r of spans) {
      ctx.beginPath()
      ctx.roundRect(r.x - 2, r.y - 1, r.w + 4, r.h + 2, 3)
      ctx.fill()
    }
    ctx.restore()
  }
  const first = spans[0]
  const dpr = devicePixelRatio || 1
  const rad = 6.5
  // Le numéro se pose juste avant la phrase, dans le sens de la lecture : au-dessus
  // du premier caractère d'une colonne, à gauche du premier d'une ligne. Il ne
  // couvre ainsi que le blanc du haut de colonne ou le « 。 » de la phrase d'avant.
  // Colonne : au-dessus du premier caractère, dans le blanc d'avant. Ligne
  // (choix de l'utilisatrice, 2026-12-20) : dans la marge de gauche, à la hauteur
  // de la ligne où la phrase commence, avec un petit trait au début exact de la
  // phrase si elle commence en cours de ligne ; sans marge, dans l'interligne
  // au-dessus du premier caractère.
  const m = ctx.getTransform()
  const at = m.transformPoint(s.vertical ? { x: first.x + first.w / 2, y: first.y } : { x: first.x + Math.min(first.w, first.h) / 2, y: first.y })
  let x0 = at.x / dpr
  let y0 = at.y / dpr - (rad + 1)
  let tick: { x: number; y: number; h: number } | null = null
  let inMargin = false
  if (!s.vertical && s.edge !== undefined) {
    const left = m.transformPoint({ x: s.edge, y: first.y + first.h / 2 })
    const lx = left.x / dpr - rad - 3
    if (lx - rad >= 0) {
      inMargin = true
      x0 = lx
      y0 = left.y / dpr
      const startX = m.transformPoint({ x: first.x, y: first.y })
      const bottom = m.transformPoint({ x: first.x, y: first.y + first.h })
      if (startX.x / dpr - left.x / dpr > 4) tick = { x: startX.x / dpr - 1.5, y: startX.y / dpr, h: (bottom.y - startX.y) / dpr }
    }
  }
  const D = 2 * rad + 1
  const free = (x: number, y: number) => taken.every((t) => Math.hypot(t.x - x, t.y - y) >= D)
  const tries = s.vertical
    ? [[0, 0], [0, -D], [D * 0.75, -D / 2], [-D * 0.75, -D / 2], [0, -2 * D]]
    : inMargin
      ? [[0, 0], [-D, 0], [-2 * D, 0], [-3 * D, 0]]
      : [[0, 0], [-D, 0], [D, 0], [0, -D / 2], [-2 * D, 0]]
  const spot = tries.map(([dx, dy]) => ({ x: x0 + dx, y: y0 + dy })).find((p) => free(p.x, p.y)) ?? { x: x0, y: y0 }
  taken.push(spot)
  // Phrase qui commence au bord de l'image : le numéro reste entier à l'écran.
  if (spot.x < -2 * rad || spot.y < -2 * rad || spot.x > overlay.clientWidth + 2 * rad || spot.y > overlay.clientHeight + 2 * rad) return
  const cx = Math.min(overlay.clientWidth - rad - 1, Math.max(rad + 1, spot.x))
  const cy = Math.min(overlay.clientHeight - rad - 1, Math.max(rad + 1, spot.y))
  ctx.save()
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.fillStyle = focused ? '#e8543a' : 'rgba(232, 84, 58, 0.78)'
  if (tick) ctx.fillRect(tick.x - 1, tick.y, 2, tick.h)
  ctx.beginPath()
  ctx.arc(cx, cy, rad, 0, Math.PI * 2)
  ctx.fill()
  if (focused) {
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 1.5
    ctx.stroke()
  }
  ctx.fillStyle = '#fff'
  ctx.font = `700 ${s.num > 9 ? 8 : 9}px system-ui, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(String(s.num), cx, cy + 0.5)
  ctx.restore()
}

const sheetNote = $('sheet-note')
function note2(text: string) {
  sheetNote.hidden = !text
  sheetNote.textContent = text
}

void dictDate().then((d) => {
  if (d) $('jmdict-date').textContent = `Version du ${d}.`
})

// Ancien modèle de traduction (retiré le 2026-12-20) : on rend sa place sur le téléphone.
if ('caches' in window) {
  void caches
    .open('shiori-v1')
    .then(async (cache) => {
      for (const req of await cache.keys()) if (req.url.includes('/models/Xenova/')) await cache.delete(req)
    })
    .catch(() => {})
}

// ---------- Panneau du bas : texte des bulles, à l'horizontale ----------
// Deux façons de l'ouvrir :
// - tout seul (« auto ») quand des bulles sont trop serrées pour leurs
//   furigana : il liste ces bulles, numérotées comme sur la page ;
// - en touchant une bulle (« tap ») : il montre cette bulle.
// On le ferme en le faisant glisser vers le bas (ou avec Fermer). Fermé à la
// main, il ne se rouvre tout seul que pour de nouvelles bulles serrées.
type SheetMode = 'auto' | 'tap'
let sheetMode: SheetMode | null = null
let sheetSeq = 0
let sheetKey = '' // textes affichés, pour ne pas refaire le panneau pour rien
let focusText: string | null = null // bulle mise en avant (texte)
// Pendant le scan en direct, le panneau auto reste replié (une ligne) pour
// laisser voir la caméra ; on le déplie en le touchant.
let sheetExpanded = false
const peeking = () => sheetMode === 'auto' && mode === 'live' && !sheetExpanded
const dismissed = new Set<string>()
const sheetTitle = $('sheet-title')

function focusedBubble(): Bubble | null {
  if (sheetMode === 'tap') return selectedPoint ? bubbleAt(selectedPoint.x, selectedPoint.y) : null
  return tightBubbles.find((b) => b.text === focusText) ?? tightBubbles[0] ?? null
}

// Après chaque nouvelle mise en page : ouvrir, mettre à jour ou fermer le panneau auto.
// (Appelé pendant draw() : on attend la fin du dessin en cours.)
function afterLayout() {
  queueMicrotask(updateAutoSheet)
}
function updateAutoSheet() {
  if (sheetMode === 'tap') return
  // Une relecture peut changer un caractère : on compare les textes à peu près.
  const seen = (t: string) => dismissed.has(t) || [...dismissed].some((d) => similarText(d, t))
  const fresh = tightBubbles.some((b) => !seen(b.text))
  if (sheetMode === 'auto') {
    if (!tightBubbles.length) closeSheet(false)
    else refreshSheet()
  } else if (fresh && panel.hidden) {
    sheetMode = 'auto'
    focusText = null
    refreshSheet()
  }
}

function refreshSheet() {
  if (!sheetMode) return
  const list = sheetMode === 'auto' ? tightBubbles : [focusedBubble()].filter((b): b is Bubble => !!b)
  if (!list.length) return closeSheet(false)
  const key = list.map((b) => `${b.num}:${b.text}`).join('|') + `#${settings.known}`
  sheet.hidden = false
  sheet.classList.toggle('peek', peeking())
  sheetTitle.textContent = sheetMode !== 'auto' ? 'Texte de la bulle' : sheetLabel(list)
  updateModeButton()
  if (key === sheetKey) return
  sheetKey = key
  void fillSheet(list)
}

// Titre du panneau : phrases d'un texte suivi, bulles serrées, ou les deux.
function sheetLabel(list: Bubble[]) {
  const nS = list.filter((b) => b.spans).length
  const nB = list.length - nS
  const phrases = `${nS} ${nS > 1 ? 'phrases' : 'phrase'}`
  const bulles = `${nB} ${nB > 1 ? 'bulles serrées' : 'bulle serrée'}`
  if (peeking()) return `${nS && nB ? `${phrases}, ${bulles}` : nS ? phrases : bulles} : toucher pour lire`
  if (nS && nB) return 'Texte et bulles serrées'
  if (nS) return 'Texte'
  return nB > 1 ? 'Bulles serrées' : 'Bulle serrée'
}

// Bouton « Manga / Texte » : force la lecture en bulles ou en texte suivi
// quand la détection se trompe, pour l'image en cours.
const modeBtn = $<HTMLButtonElement>('sheet-mode')
const textShown = () => bubbles.some((b) => b.sentences)
function updateModeButton() {
  const t = textShown()
  modeBtn.querySelector('[data-m="manga"]')!.classList.toggle('on', !t)
  modeBtn.querySelector('[data-m="texte"]')!.classList.toggle('on', t)
  modeBtn.setAttribute('aria-label', t ? 'Lire comme un manga (bulles)' : 'Lire comme un texte suivi (phrases)')
}
modeBtn.addEventListener('click', (e) => {
  e.stopPropagation()
  if (!scene) return
  textMode = textShown() ? 'manga' : 'texte'
  layoutKey = null
  focusText = null
  dismissed.clear()
  sheetMode = 'auto'
  sheetExpanded = true
  sheetKey = ''
  draw()
  // Plus rien à lister (tout tient sur la page) : le panneau se ferme.
  if (tightBubbles.length) refreshSheet()
  else closeSheet(false)
})

async function fillSheet(list: Bubble[]) {
  const mine = ++sheetSeq
  const texts = list.map((b) => b.text)
  // Texte brut tout de suite, furigana dès que le découpage est prêt, puis les
  // mots en kanji de chaque bulle avec leur sens (JMdict, en anglais).
  const render = (tokens?: Token[][], words?: Word[][]) => {
    sheetText.textContent = ''
    list.forEach((b, i) => {
      const entry = document.createElement('div')
      entry.className = 'entry'
      const line = document.createElement('p')
      line.className = 'line'
      if (b.num && sheetMode === 'auto') {
        const badge = document.createElement('span')
        badge.className = 'num'
        badge.textContent = String(b.num)
        line.append(badge)
        entry.addEventListener('click', () => {
          focusText = b.text
          draw()
          markFocus()
        })
      }
      if (!tokens) line.append(texts[i])
      else appendRuby(line, tokens[i] ?? [])
      entry.append(line)
      const ws = words?.[i] ?? []
      if (ws.length) entry.append(wordList(ws))
      sheetText.append(entry)
    })
    markFocus(!!words)
  }
  render()
  // On redécoupe le texte entier de chaque bulle : un mot peut être coupé entre deux colonnes.
  let tokens: Token[][]
  try {
    tokens = (await runLang(texts)).tokens
  } catch {
    return // dictionnaire indisponible : le texte brut reste affiché
  }
  if (mine !== sheetSeq) return
  render(tokens)
  try {
    const words = await Promise.all(tokens.map((t) => wordsWithRuby(t)))
    if (mine === sheetSeq) render(tokens, words)
    note2('')
  } catch (e) {
    if (mine === sheetSeq) note2(`Sens des mots indisponibles (${e instanceof Error ? e.message : e}).`)
  }
}

// Mots qui ont reçu des furigana (au moins un kanji pas encore connu), une fois chacun.
async function wordsWithRuby(tokens: Token[]): Promise<Word[]> {
  const seen = new Set<string>()
  return (await lookupWords(tokens)).filter((w) => {
    if (isKnown(w.surface) || seen.has(w.lemma)) return false
    seen.add(w.lemma)
    return true
  })
}

// Liste « mot · lecture · sens court » sous le texte d'une bulle.
function wordList(ws: Word[]) {
  const ul = document.createElement('ul')
  ul.className = 'words'
  for (const w of ws) {
    const li = document.createElement('li')
    // 食べる (たべる) : to eat
    const head = document.createElement('span')
    head.className = 'w'
    head.lang = 'ja'
    head.textContent = w.lemma
    const rd = document.createElement('span')
    rd.className = 'rd'
    rd.lang = 'ja'
    rd.textContent = ` (${w.reading})`
    const sense = document.createElement('span')
    sense.className = 'sense'
    sense.lang = 'en'
    sense.textContent = w.senses[0] ?? ''
    li.append(head, rd, ' : ', sense)
    ul.append(li)
  }
  return ul
}

function appendRuby(el: HTMLElement, tokens: Token[]) {
  for (const tk of tokens) {
    if (!hasKanji(tk.surface)) {
      el.append(tk.surface)
      continue
    }
    for (const seg of splitFurigana(tk.surface, tk.reading)) {
      if (!seg.ruby || isKnown(seg.text)) {
        el.append(seg.text)
        continue
      }
      const ruby = document.createElement('ruby')
      const rt = document.createElement('rt')
      ruby.append(seg.text)
      rt.textContent = seg.ruby
      ruby.append(rt)
      el.append(ruby)
    }
  }
}

let scrollToFocus = false
// final : le panneau ne sera plus refait (mots chargés) ; avant, la hauteur
// des entrées change encore et il faudra défiler de nouveau.
function markFocus(final = true) {
  if (sheetMode !== 'auto') return
  const f = focusedBubble()
  sheetText.querySelectorAll<HTMLElement>('.entry').forEach((e, i) => {
    const on = tightBubbles[i] === f
    e.classList.toggle('focus', on)
    if (on && scrollToFocus) {
      if (final) scrollToFocus = false
      e.scrollIntoView({ block: 'nearest' })
    }
  })
}

function openSheet(b: Bubble, x: number, y: number) {
  if (!scene) return
  // Bloc de texte : on lit la phrase touchée.
  if (b.sentences) b = sentenceNear(b, x, y) ?? b
  // Liste déjà affichée : on met seulement l'entrée en avant (sans la refaire).
  const same = b.tight && sheetMode === 'auto' && !sheet.hidden && !peeking()
  panel.hidden = true
  // Bulle serrée déjà listée : on la met en avant dans la liste.
  if (b.tight) {
    sheetMode = 'auto'
    focusText = b.text
    scrollToFocus = true
    dismissed.delete(b.text)
  } else {
    sheetMode = 'tap'
    selectedPoint = { x, y }
  }
  sheetExpanded = true
  if (!same) sheetKey = ''
  refreshSheet()
  draw()
  if (same) markFocus()
}

// Toucher le panneau replié le déplie.
sheet.addEventListener('click', (e) => {
  if (!peeking() || (e.target as HTMLElement).closest('#sheet-close, #sheet-mode')) return
  sheetExpanded = true
  refreshSheet()
  draw()
})

function closeSheet(byUser = true) {
  if (byUser && sheetMode === 'auto') for (const b of tightBubbles) dismissed.add(b.text)
  sheetSeq++
  sheetMode = null
  sheetKey = ''
  sheetExpanded = false
  sheet.classList.remove('peek')
  sheet.hidden = true
  sheet.style.transform = ''
  selectedPoint = null
  draw()
}

// La bulle lue doit rester visible au-dessus du panneau : si elle est dessous,
// on remonte l'image (vidéo, image figée et furigana ensemble).
let shift = 0
function updateShift() {
  let want = 0
  const b = sheet.hidden || peeking() ? null : focusedBubble()
  if (b && !trackingLost) {
    const r = toScreen(b.r)
    const sheetTop = overlay.clientHeight - sheet.offsetHeight
    const top = 56 // garder le haut de la bulle sous la barre d'état
    want = Math.max(0, Math.min(r.y + r.h + 16 - sheetTop, r.y - top))
  }
  // En direct, la bulle bouge un peu à chaque image : on ne bouge qu'au-delà de 24 points.
  if (Math.abs(want - shift) < 24 && want !== 0) return
  if (want === shift) return
  shift = want
  for (const el of [video, still, overlay]) el.style.transform = shift ? `translateY(${-shift}px)` : ''
}

// Glisser le panneau vers le bas le ferme : depuis son haut (poignée, titre),
// ou depuis le texte quand il est déjà remonté tout en haut.
let dragY: number | null = null
let dragDy = 0
sheet.addEventListener('touchstart', (e) => {
  const onText = sheetText.contains(e.target as Node)
  dragY = !onText || sheetText.scrollTop <= 0 ? e.touches[0].clientY : null
  dragDy = 0
}, { passive: true })
sheet.addEventListener('touchmove', (e) => {
  if (dragY === null) return
  dragDy = e.touches[0].clientY - dragY
  if (dragDy <= 0) {
    sheet.style.transform = ''
    return
  }
  e.preventDefault()
  sheet.style.transform = `translateY(${dragDy}px)`
}, { passive: false })
sheet.addEventListener('touchend', () => {
  if (dragY === null) return
  dragY = null
  if (dragDy > 70) closeSheet()
  else sheet.style.transform = ''
})

// ---------- Suivi du mouvement ----------
// À chaque image de la caméra, on mesure de combien le texte a bougé depuis
// l'image lue, et on décale les furigana d'autant.
let lastMotionAt = performance.now()
let lastTarget: View | null = null
// Image précédente : quand le texte est perdu de vue, on la compare à l'image
// actuelle pour savoir si la caméra s'est arrêtée (et relancer une lecture).
let prevFrame: Pyramid | null = null

function trackStep(fresh = false) {
  const sc = scene
  if (!sc?.ref || video.readyState < 2) return
  if (fresh || !anchor) anchor = { pyr: sc.ref, base: { s: 1, dx: 0, dy: 0 }, last: { s: 1, dx: 0, dy: 0 } }
  const cur = pyramid(grabThumb(video, sc.src.w, sc.src.h))
  const before = prevFrame
  prevFrame = cur
  const d = estimateMotion(anchor.pyr, cur, anchor.last)
  if (d.lost) {
    trackingLost = true
    // Perdu de vue : on ne compte du mouvement que si l'image bouge encore
    // d'une image à l'autre. Sinon la caméra est stable et une lecture repart.
    const step = before ? estimateMotion(before, cur) : null
    if (!step || step.lost || Math.hypot(step.dx, step.dy) > 0.5 || Math.abs(step.s - 1) > 0.005) lastMotionAt = performance.now()
    return
  }
  trackingLost = false
  // Mouvement total depuis l'image lue = mouvement de la référence, puis depuis la référence.
  const b = anchor.base
  const total = { s: d.s * b.s, dx: d.s * b.dx + d.dx, dy: d.s * b.dy + d.dy }
  // Loin de la référence (décalage ou zoom) : l'image actuelle devient la
  // nouvelle référence, pour suivre de grands mouvements sans perdre le texte.
  if (Math.hypot(d.dx, d.dy) > 16 || Math.abs(d.s - 1) > 0.08) anchor = { pyr: cur, base: total, last: { s: 1, dx: 0, dy: 0 } }
  else anchor.last = { s: d.s, dx: d.dx, dy: d.dy }
  const m = mapper(sc.src)
  const k = (sc.src.w / THUMB_W) * m.scale // pixels de vignette vers points d'écran
  const next: View = { s: total.s, x: total.dx * k, y: total.dy * k }
  // Écart en points d'écran entre deux vues (le zoom compte au bord de l'écran).
  const gap = (a: View, z: View) => Math.hypot(a.x - z.x, a.y - z.y) + Math.abs(a.s - z.s) * 200
  // Plus de 1,5 point d'une image à l'autre : la caméra bouge (on ignore les
  // très petites variations de zoom, qui sont du bruit de mesure).
  const moved = (a: View, z: View) => Math.hypot(a.x - z.x, a.y - z.y) + Math.max(0, Math.abs(a.s - z.s) - 0.003) * 200
  if (!fresh && lastTarget && moved(next, lastTarget) > 1.5) lastMotionAt = performance.now()
  lastTarget = next
  // Lissage adaptatif : les petits écarts (bruit de mesure, main qui tremble)
  // sont fortement amortis ; les vrais mouvements sont suivis tout de suite.
  const dist = gap(next, view)
  const a = fresh ? 1 : dist < 3 ? 0.2 : dist < 10 ? 0.5 : 1
  view = { s: view.s + (next.s - view.s) * a, x: view.x + (next.x - view.x) * a, y: view.y + (next.y - view.y) * a }
}

type VideoWithFrameCallback = HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }
let frameCount = 0
// Une seule chaîne de rappels à la fois : on la relance à chaque nouveau flux
// caméra (iOS peut abandonner les rappels en attente quand le flux change).
let frameLoop = 0
function onVideoFrame(token: number) {
  if (token !== frameLoop) return
  // Caméra immobile depuis plus d'une seconde : on ne suit qu'une image sur trois.
  const calm = performance.now() - lastMotionAt > 1000
  if (mode === 'live' && settings.interval < 0) holdWatch()
  else if (mode === 'live' && scene?.ref && (!calm || ++frameCount % 3 === 0)) {
    trackStep()
    draw()
  }
  const v = video as VideoWithFrameCallback
  if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(() => onVideoFrame(token))
  else requestAnimationFrame(() => onVideoFrame(token))
}
function startFrameLoop() {
  onVideoFrame(++frameLoop)
}

// ---------- Boucle de lecture ----------
let busy = false
let running = false

// Les modèles ou le dictionnaire n'ont pas pu se charger : la lecture est impossible.
class Unavailable extends Error {}

// Page photographiée de biais : l'image (photo, figée ou tenue) est redressée
// avant sa première lecture, et c'est elle qui s'affiche (src/deskew.ts).
const straightened = new WeakSet<ImageBitmap>()
async function straighten() {
  const s = currentSource()
  if (!s || !(s.el instanceof ImageBitmap) || straightened.has(s.el)) return
  if (import.meta.env.DEV && localStorage.getItem('dev.noDeskew')) return
  const old = s.el
  straightened.add(old)
  const deg = measureSkew(old, s.w, s.h)
  if (!deg) return
  const b = await rotateBitmap(old, s.w, s.h, deg)
  straightened.add(b)
  if (currentSource()?.el !== old) return b.close()
  if (mode === 'photo') photoBitmap = b
  else if (mode === 'frozen') frozenBitmap = b
  else if (hold) hold.bitmap = b
  else return b.close()
  old.close()
  log(`page redressée de ${deg}°`)
  drawStill()
}

async function processOnce(maxSide: number) {
  let src = currentSource()
  if (!src || busy) return
  busy = true
  let bitmap: ImageBitmap | null = null
  try {
    await straighten()
    src = currentSource()
    if (!src) return
    if (ocrFailed) throw new Unavailable(`modèles de lecture : ${ocrFailed}`)
    if (langFailed) throw new Unavailable(`dictionnaire : ${langFailed}`)
    // On attend les modèles avant de préparer l'image (sinon une image par tour, jamais libérée).
    try {
      await ocrReady
    } catch (e) {
      throw new Unavailable(`modèles de lecture : ${e instanceof Error ? e.message : e}`)
    }
    try {
      await langReady
    } catch (e) {
      throw new Unavailable(`dictionnaire : ${e instanceof Error ? e.message : e}`)
    }
    if (src.el !== currentSource()?.el) return
    const t0 = performance.now()
    const s = Math.min(1, maxSide / Math.max(src.w, src.h))
    const w = Math.round(src.w * s)
    const h = Math.round(src.h * s)
    // Vignette de la même image, prise juste avant, pour suivre le mouvement ensuite.
    const ref = mode === 'live' && !hold ? pyramid(grabThumb(src.el, src.w, src.h)) : undefined
    bitmap = await createImageBitmap(src.el as ImageBitmapSource, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' })
    const capture = performance.now() - t0
    const sent = bitmap
    bitmap = null // transféré au worker
    const ocr = await runOcr(sent)
    // Plusieurs erreurs de suite (GPU perdu au retour d'arrière-plan…) : on relance le worker.
    if (ocrErrorsInRow >= 3) startOcrWorker()
    else if (ocrReads >= RECYCLE_READS) recycleOcrWorker()
    if (ocr.aborted) return
    const lang = await runLang(ocr.items.map((it) => it.text))
    if (src.el === currentSource()?.el) {
      // Positions affichées de la lecture précédente (avec le décalage actuel).
      const prev =
        mode === 'live' && scene?.ref && !trackingLost && layoutKey?.scene === scene
          ? placed.map((p) => ({
              text: scene!.items[p.i].text,
              r: toScreen(p.r),
            }))
          : undefined
      scene = { src, ratio: src.w / w, items: ocr.items, tokens: lang.tokens, ref, prev }
      textMode = 'auto' // « Manga / Texte » forcé ne vaut que pour la lecture corrigée
      view = { s: 1, x: 0, y: 0 }
      trackingLost = false
      if (ref && mode === 'live') trackStep(true)
      draw()
    }
    const total = performance.now() - t0
    lastText = ocr.items.map((it) => it.text).join('\n')
    runs.push({
      key: settingsKey(),
      at: performance.now(),
      capture: Math.round(capture),
      ocr: ocr.ms,
      lang: lang.ms,
      total: Math.round(total),
      chars: ocr.items.reduce((a, it) => a + [...it.text].length, 0),
      items: ocr.items.length,
      size: `${w}×${h}`,
      detect: ocr.detect ?? '',
    })
    if (runs.length > 500) runs.shift()
    renderMetrics()
    setStatus(`${Math.round(total)} ms · ${ocr.items.length} zones`)
  } catch (e) {
    lastError = e instanceof Error ? e.message : String(e)
    renderMetrics()
    if (e instanceof Unavailable) throw e
  } finally {
    bitmap?.close()
    busy = false
  }
}

// Lecture économe : l'OCR est ce qui fait chauffer le téléphone. Il ne
// tourne qu'une fois par immobilité (gel automatique ci-dessous). Sans
// mouvement pendant 90 s, l'app se met en veille (image figée, caméra
// coupée) jusqu'à ce qu'on touche Reprendre.
const SLEEP_MS = 90_000
let lastReadAt = 0

// ---------- Gel automatique (2026-12-20, choix de l'utilisatrice) ----------
// Pas de furigana sur la vidéo qui bouge : dès que le téléphone reste immobile
// une demi-seconde, l'image du moment est gardée (« tenue ») et lue en grand,
// et les furigana s'y posent. La caméra continue de tourner derrière : quand
// le téléphone bouge de nouveau, l'image tenue s'efface en fondu et on attend
// la prochaine immobilité. Pas de coupure de caméra, donc ni flou ni saut de
// zoom à chaque reprise. « Figer » garde l'image tenue et coupe la caméra.
type Hold = { bitmap: ImageBitmap; ref: Pyramid; lost: number }
let hold: Hold | null = null
const HOLD_MS = 500
const HOLD_SHIFT = 30 // points d'écran de décalage qui relâchent l'image tenue

// Mouvement de la caméra, image par image (sans image tenue), ou par rapport
// à l'image tenue (une image sur trois).
function holdWatch() {
  if (!video.videoWidth || video.readyState < 2) return
  if (hold) {
    if (++frameCount % 3) return
    const cur = pyramid(grabThumb(video, video.videoWidth, video.videoHeight))
    const d = estimateMotion(hold.ref, cur)
    if (d.lost) {
      if (++hold.lost >= 2) releaseHold()
      return
    }
    hold.lost = 0
    const m = mapper({ el: video, w: video.videoWidth, h: video.videoHeight, fit: 'cover' })
    const k = (video.videoWidth / THUMB_W) * m.scale
    if (Math.hypot(d.dx, d.dy) * k > HOLD_SHIFT || Math.abs(d.s - 1) > 0.08) releaseHold()
    return
  }
  if (++frameCount % 2) return
  const cur = pyramid(grabThumb(video, video.videoWidth, video.videoHeight))
  const before = prevFrame
  prevFrame = cur
  const step = before ? estimateMotion(before, cur) : null
  if (!step || step.lost || Math.hypot(step.dx, step.dy) > 0.5 || Math.abs(step.s - 1) > 0.005) lastMotionAt = performance.now()
}

async function holdFrame() {
  const t0 = lastMotionAt
  const vw = video.videoWidth
  const vh = video.videoHeight
  const ref = pyramid(grabThumb(video, vw, vh))
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(video)
  } catch {
    return
  }
  if (mode !== 'live' || hold || lastMotionAt !== t0) {
    bitmap.close()
    return
  }
  hold = { bitmap, ref, lost: 0 }
  frameCount = 0
  showStill()
  drawStill()
  while (busy) await new Promise((r) => setTimeout(r, 30))
  if (hold?.bitmap !== bitmap) return
  await processOnce(stillSide())
  lastReadAt = performance.now()
}

// Le téléphone a bougé : l'image tenue et ses furigana s'effacent.
function releaseHold() {
  const h = hold
  if (!h) return
  hold = null
  scene = null
  anchor = null
  prevFrame = null
  lastMotionAt = performance.now()
  hideCard()
  draw()
  const fade = ++stillFade
  still.style.transition = 'opacity 0.2s ease'
  still.style.opacity = '0'
  setTimeout(() => {
    h.bitmap.close()
    if (fade !== stillFade) return
    still.style.transition = ''
    still.style.opacity = ''
    still.hidden = true
  }, 220)
}

// Caméra coupée (photo, erreur) : l'image tenue n'a plus de sens.
function dropHold() {
  if (!hold) return
  hold.bitmap.close()
  hold = null
}

// Lecture impossible (modèles ou dictionnaire) : on arrête tout et on le dit.
function showUnavailable(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e)
  freezeFrame()
  setStatus(`Lecture impossible (${msg}). Vérifie la connexion puis touche Reprendre.`)
}

async function loop() {
  if (running) return
  running = true
  lastMotionAt = performance.now()
  try {
    while (mode === 'live') {
      const t = performance.now()
      if (settings.interval >= 0) {
        await processOnce(settings.res)
        lastReadAt = performance.now()
        const wait = settings.interval - (performance.now() - t)
        await new Promise((r) => setTimeout(r, Math.max(30, wait)))
        continue
      }
      if (t - lastMotionAt > SLEEP_MS) {
        freezeFrame()
        setStatus('En veille pour ne pas chauffer : touche Reprendre')
        break
      }
      if (!hold && t - lastMotionAt >= HOLD_MS && video.videoWidth && video.style.opacity !== '0') await holdFrame()
      await new Promise((r) => setTimeout(r, 100))
    }
  } catch (e) {
    if (e instanceof Unavailable) showUnavailable(e)
  } finally {
    running = false
  }
}

// ---------- Caméra et photo ----------
// Sur les iPhone Pro, l'objectif principal ne fait pas le point de près : le
// texte d'un livre reste flou. Les caméras « virtuelles » (triple, double
// grand-angle) passent toutes seules en mode macro, comme l'app Appareil photo.
// On les choisit quand elles existent, avec un zoom ×2 qui redonne le cadrage
// de l'objectif principal (×1 = ultra grand-angle sur ces caméras).
const SIZE = { width: { ideal: 1920 }, height: { ideal: 1080 } }

function pickVirtualCamera(devices: MediaDeviceInfo[]) {
  const cams = devices.filter((d) => d.kind === 'videoinput' && d.label)
  // Objectif principal seul (réglage « sans macro ») : « Back Camera » /
  // « Caméra arrière », sans ultra grand-angle, téléobjectif ni caméra virtuelle.
  if (settings.lens === 'main')
    return cams.find((d) => /back|arri[eè]re/i.test(d.label) && !/ultra|tele|t[ée]l[ée]|dual|double|triple|wide|grand|front|avant/i.test(d.label)) ?? null
  return (
    cams.find((d) => /triple/i.test(d.label)) ??
    cams.find((d) => /(dual|double).*(wide|grand)|(wide|grand).*(dual|double)/i.test(d.label)) ??
    null
  )
}

type ZoomCaps = MediaTrackCapabilities & { zoom?: { min: number; max: number }; focusMode?: string[] }

// Un seul démarrage de caméra à la fois. `cameraGen` change à chaque arrêt :
// un démarrage devenu inutile entre-temps (photo ouverte…) ferme son flux.
let cameraStarting: Promise<void> | null = null
let cameraGen = 0

function stopCamera() {
  dropHold()
  cameraGen++
  liveTrack = null
  const stream = video.srcObject as MediaStream | null
  stream?.getTracks().forEach((t) => t.stop())
  video.srcObject = null
}

const cameraLive = () => {
  const stream = video.srcObject as MediaStream | null
  return !!stream && stream.getVideoTracks().some((t) => t.readyState === 'live')
}

function startCamera(): Promise<void> {
  if (cameraLive()) return Promise.resolve()
  cameraStarting ??= openCamera().finally(() => {
    cameraStarting = null
  })
  return cameraStarting
}

// Caméra virtuelle retenue (identifiant stable pour ce site) : on l'ouvre
// directement aux démarrages suivants, sans passer par la caméra par défaut.
const CAMERA_KEY = 'shiori.camera'

async function openCamera() {
  const gen = cameraGen
  const stopAll = (st: MediaStream) => st.getTracks().forEach((t) => t.stop())
  const open = (video: MediaTrackConstraints) => navigator.mediaDevices.getUserMedia({ audio: false, video })
  let stream: MediaStream | null = null
  const saved = localStorage.getItem(CAMERA_KEY)
  if (saved && settings.lens === 'macro') stream = await open({ deviceId: { exact: saved }, ...SIZE }).catch(() => null)
  stream ??= await open({ facingMode: { ideal: 'environment' }, ...SIZE })
  let label = stream.getVideoTracks()[0]?.label ?? ''
  try {
    const virtual = pickVirtualCamera(await navigator.mediaDevices.enumerateDevices())
    if (virtual && virtual.label !== label && gen === cameraGen) {
      stopAll(stream)
      stream = await open({ deviceId: { exact: virtual.deviceId }, ...SIZE })
      label = virtual.label
    }
    if (virtual && virtual.label === label && settings.lens === 'macro') localStorage.setItem(CAMERA_KEY, virtual.deviceId)
  } catch {
    // on garde la caméra par défaut
    if (!stream.active) stream = await open({ facingMode: { ideal: 'environment' }, ...SIZE })
  }
  if (gen !== cameraGen) {
    stopAll(stream)
    return
  }
  const track = stream.getVideoTracks()[0]
  // Caméra coupée par iOS (appel, autre app) : on la relance si on est en direct.
  track?.addEventListener('ended', () => {
    if (mode === 'live' && document.visibilityState === 'visible') void backToLive()
  })
  // Vidéo cachée jusqu'au bon zoom : pas de saut de cadrage à l'ouverture.
  video.style.opacity = '0'
  video.srcObject = stream
  await video.play()
  // Le zoom et la mise au point se règlent une fois les images arrivées : sur
  // iPhone, un zoom réglé avant que la caméra tourne était annoncé (×2) mais
  // pas appliqué au premier démarrage (vue plus large qu'après « Reprendre »).
  await firstFrame()
  if (gen !== cameraGen) return
  const zoom = await tuneCamera(track, label)
  const settle = await settleCamera(gen)
  if (gen !== cameraGen) return
  video.style.opacity = ''
  liveTrack = track ?? null
  log(`caméra prête : ${label || 'par défaut'}${zoom} · nette en ${settle} ms`)
  startFrameLoop()
  const t = track?.getSettings()
  env.camera = t ? `${t.width}×${t.height} · ${label || 'caméra par défaut'}${zoom}` : ''
  renderMetrics()
}

// Après l'ouverture, l'iPhone change encore de zoom pendant quelques images
// (vue large puis serrée à « Reprendre ») et fait la mise au point (image
// floue au début). La vidéo reste cachée, et l'OCR attend, jusqu'à ce que la
// netteté du centre de l'image ne bouge plus : 0,35 s au moins, 1,5 s au plus.
async function settleCamera(gen: number) {
  const N = 96
  const c = document.createElement('canvas')
  c.width = c.height = N
  const ctx = c.getContext('2d', { willReadFrequently: true })
  const t0 = performance.now()
  const hist: number[] = []
  let best = 0
  while (ctx && performance.now() - t0 < 1500 && gen === cameraGen) {
    await firstFrame()
    const vw = video.videoWidth
    const vh = video.videoHeight
    if (!vw || !vh) continue
    const side = Math.min(vw, vh) * 0.5
    ctx.drawImage(video, (vw - side) / 2, (vh - side) / 2, side, side, 0, 0, N, N)
    const d = ctx.getImageData(0, 0, N, N).data
    let e = 0
    for (let y = 0; y < N - 1; y++) {
      for (let x = 0; x < N - 1; x++) {
        const i = (y * N + x) * 4
        const g = d[i + 1]
        const gx = d[i + 5] - g
        const gy = d[i + N * 4 + 1] - g
        e += gx * gx + gy * gy
      }
    }
    hist.push(e)
    best = Math.max(best, e)
    if (performance.now() - t0 >= 350 && hist.length >= 4) {
      const last = hist.slice(-3)
      if (Math.max(...last) <= Math.min(...last) * 1.15 && last[2] >= best * 0.85) break
    }
  }
  return Math.round(performance.now() - t0)
}

function firstFrame() {
  return new Promise<void>((resolve) => {
    const v = video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }
    const done = () => resolve()
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(done)
    else requestAnimationFrame(done)
    setTimeout(done, 500)
  })
}

// Zoom de la caméra. Sur les caméras virtuelles de l'iPhone, Safari compte le
// zoom à partir de l'objectif principal (min 0,5 = ultra grand-angle) : ×1
// donne le cadrage de l'app Appareil photo, ×2 était trop serré, ×1 rendait
// les caractères trop petits pour la détection (2026-12-20) : ×1,5. Un pincement sur l'image en direct change
// le zoom, et l'app le retient.
const ZOOM_KEY = 'shiori.zoom'
let liveTrack: MediaStreamTrack | null = null
let zoomRange: { min: number; max: number } | null = null

async function tuneCamera(track: MediaStreamTrack | undefined, label: string) {
  if (!track) return ''
  try {
    const caps = (track.getCapabilities?.() ?? {}) as ZoomCaps
    const advanced: Record<string, unknown>[] = []
    zoomRange = caps.zoom && caps.zoom.max > caps.zoom.min ? { min: caps.zoom.min, max: caps.zoom.max } : null
    if (zoomRange && /triple|dual|double/i.test(label)) {
      const saved = Number(localStorage.getItem(ZOOM_KEY))
      const wanted = saved > 0 ? saved : 1.5
      advanced.push({ zoom: Math.min(zoomRange.max, Math.max(zoomRange.min, wanted)) })
    }
    if (caps.focusMode?.includes('continuous')) advanced.push({ focusMode: 'continuous' })
    if (advanced.length) await track.applyConstraints({ advanced } as MediaTrackConstraints)
    const z = (track.getSettings() as MediaTrackSettings & { zoom?: number }).zoom
    return z ? ` · zoom ×${Math.round(z * 100) / 100}${zoomRange ? ` (${zoomRange.min} à ${zoomRange.max})` : ''}` : ''
  } catch {
    return '' // réglages non gérés : tant pis
  }
}

// Photo ou image figée : pincer pour zoomer (jusqu'à ×6), glisser pour se
// déplacer, toucher deux fois pour revenir à l'image entière. Les furigana
// sont recalculés à chaque fois : zoomé, ils ont plus de place.
let gesture: { d: number; mx: number; my: number; z: typeof still_; moved: boolean } | null = null
let suppressClick = false
let lastTap = 0
let zoomFrame = 0
function resetZoom() {
  still_ = { s: 1, x: 0, y: 0 }
  hideCard()
}
function applyZoom(z: typeof still_) {
  hideCard()
  const src = currentSource()
  if (!src) return
  const dw = overlay.clientWidth
  const dh = overlay.clientHeight
  const base = src.fit === 'cover' ? Math.max(dw / src.w, dh / src.h) : Math.min(dw / src.w, dh / src.h)
  const s = Math.min(6, Math.max(1, z.s))
  // L'image ne quitte pas l'écran : décalage borné par ce qui dépasse.
  const limX = Math.max(0, (src.w * base * s - dw) / 2)
  const limY = Math.max(0, (src.h * base * s - dh) / 2)
  still_ = { s, x: Math.min(limX, Math.max(-limX, z.x)), y: Math.min(limY, Math.max(-limY, z.y)) }
  if (!zoomFrame)
    zoomFrame = requestAnimationFrame(() => {
      zoomFrame = 0
      drawStill()
      draw()
    })
}
const midpoint = (t: TouchList) => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 })
$('stage').addEventListener('touchstart', (e) => {
  if (mode !== 'photo' && mode !== 'frozen') return
  const t = e.target as HTMLElement
  if (t !== still && t !== overlay && t !== video && t.id !== 'stage') return
  if (e.touches.length === 2) {
    const m = midpoint(e.touches)
    gesture = { d: Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY), mx: m.x, my: m.y, z: still_, moved: true }
  } else if (e.touches.length === 1) {
    gesture = { d: 0, mx: e.touches[0].clientX, my: e.touches[0].clientY, z: still_, moved: false }
  }
}, { passive: true })
$('stage').addEventListener('touchmove', (e) => {
  if (!gesture || (mode !== 'photo' && mode !== 'frozen')) return
  const dw = overlay.clientWidth
  const dh = overlay.clientHeight
  const z0 = gesture.z
  if (e.touches.length === 2 && gesture.d > 0) {
    const m = midpoint(e.touches)
    const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY)
    const s = Math.min(6, Math.max(1, (z0.s * d) / gesture.d))
    // Le point sous les doigts reste sous les doigts.
    const r = s / z0.s
    const cx = dw / 2 + z0.x
    const cy = dh / 2 + z0.y
    applyZoom({ s, x: m.x - (gesture.mx - cx) * r - dw / 2, y: m.y - (gesture.my - cy) * r - dh / 2 })
    gesture.moved = true
  } else if (e.touches.length === 1 && gesture.d === 0 && z0.s > 1) {
    const dx = e.touches[0].clientX - gesture.mx
    const dy = e.touches[0].clientY - gesture.my
    if (!gesture.moved && Math.hypot(dx, dy) < 8) return
    gesture.moved = true
    applyZoom({ s: z0.s, x: z0.x + dx, y: z0.y + dy })
  }
}, { passive: true })
$('stage').addEventListener('touchend', (e) => {
  if (!gesture || e.touches.length > 0) return
  const moved = gesture.moved
  gesture = null
  if (moved) {
    suppressClick = true
    setTimeout(() => (suppressClick = false), 400)
    return
  }
  const now = Date.now()
  if (now - lastTap < 300 && still_.s > 1) {
    applyZoom({ s: 1, x: 0, y: 0 })
    suppressClick = true
    setTimeout(() => (suppressClick = false), 400)
  }
  lastTap = now
})

// Pincement sur l'image en direct : zoom de la caméra.
let pinch: { d: number; z: number } | null = null
let zoomPending: number | null = null
const touchDist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
const stageEl = $('stage')
stageEl.addEventListener('touchstart', (e) => {
  if (e.touches.length !== 2 || mode !== 'live' || !liveTrack || !zoomRange) return
  const z = (liveTrack.getSettings() as MediaTrackSettings & { zoom?: number }).zoom ?? 1
  pinch = { d: touchDist(e.touches), z }
}, { passive: true })
stageEl.addEventListener('touchmove', (e) => {
  if (!pinch || e.touches.length !== 2 || !liveTrack || !zoomRange) return
  const z = Math.min(zoomRange.max, Math.max(zoomRange.min, (pinch.z * touchDist(e.touches)) / pinch.d))
  const first = zoomPending === null
  zoomPending = Math.round(z * 20) / 20
  setStatus(`Zoom ×${zoomPending.toLocaleString('fr-FR')}`)
  if (first) {
    requestAnimationFrame(async () => {
      const zz = zoomPending
      zoomPending = null
      if (zz === null || !liveTrack) return
      await liveTrack.applyConstraints({ advanced: [{ zoom: zz }] } as unknown as MediaTrackConstraints).catch(() => {})
    })
  }
}, { passive: true })
stageEl.addEventListener('touchend', (e) => {
  if (!pinch || e.touches.length > 0) return
  pinch = null
  const z = (liveTrack?.getSettings() as (MediaTrackSettings & { zoom?: number }) | undefined)?.zoom
  if (z) {
    localStorage.setItem(ZOOM_KEY, String(z))
    log(`zoom ×${z}`)
    const m = env.camera.match(/^(.*) · zoom ×[\d.]+(.*)$/)
    if (m) env.camera = `${m[1]} · zoom ×${Math.round(z * 100) / 100}${m[2]}`
  }
  setTimeout(() => statusEl.textContent?.startsWith('Zoom') && setStatus(''), 800)
})


// Retour d'arrière-plan : iOS a pu couper la caméra.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && mode === 'live' && !cameraLive()) void backToLive()
})

function showApp() {
  $('intro').hidden = true
  bar.hidden = false
  renderMetrics()
}

// Fige l'image : la dernière image de la caméra est gardée et la caméra coupée
// (plus de capteur allumé ni de lecture tant que l'image est figée).
function freezeFrame(): 'held' | 'new' | undefined {
  if (mode !== 'live') return
  log('figer')
  mode = 'frozen'
  resetZoom()
  freezeBtn.textContent = 'Reprendre'
  freezeBtn.classList.add('on')
  if (hold) {
    // L'image tenue (déjà lue, ou en cours de lecture) devient l'image figée.
    frozenBitmap?.close()
    frozenBitmap = hold.bitmap
    hold = null
    showStill()
    drawStill()
    stopCamera()
    return 'held'
  }
  if (video.videoWidth) {
    const c = document.createElement('canvas')
    c.width = video.videoWidth
    c.height = video.videoHeight
    c.getContext('2d')!.drawImage(video, 0, 0)
    const keep = c
    void createImageBitmap(keep).then((b) => {
      keep.width = 0
      keep.height = 0
      if (mode !== 'frozen') return b.close()
      frozenBitmap?.close()
      frozenBitmap = b
      resetZoom()
      showStill()
      drawStill()
    })
    // En attendant le bitmap, le canevas sert d'image figée.
    showStill()
    const ctx = sizeCanvas(still)
    const m = mapper({ el: keep, w: keep.width, h: keep.height, fit: 'cover' })
    ctx.drawImage(keep, m.x(0), m.y(0), keep.width * m.scale, keep.height * m.scale)
  }
  stopCamera()
  return 'new'
}

// Ouvre une photo prise ou choisie. On passe par une balise <img> : Safari y
// applique l'orientation de la photo, et on réduit l'image à 1920 px au plus
// (taille maximale lue par l'OCR), car les photos de l'iPhone (12 à 48 Mpx)
// dépassent ce que Safari accepte de garder en mémoire pour un canevas.
async function decodePhoto(file: File): Promise<ImageBitmap> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    // On attend seulement le chargement (taille connue), sans img.decode() :
    // decode() prépare l'image en pleine taille (jusqu'à 200 Mo pour 48 Mpx),
    // alors que Safari peut la décoder directement réduite au moment du dessin.
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('format d\u2019image illisible'))
      img.src = url
    })
    const s = Math.min(1, 1920 / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement('canvas')
    c.width = Math.round(img.naturalWidth * s)
    c.height = Math.round(img.naturalHeight * s)
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    img.src = ''
    const bitmap = await createImageBitmap(c)
    // Libère tout de suite la mémoire du canevas (Safari la garde sinon).
    c.width = 0
    c.height = 0
    return bitmap
  } finally {
    URL.revokeObjectURL(url)
  }
}

// Note posée pendant toute l'ouverture d'une photo : si l'iPhone ferme la page
// à ce moment-là, on l'explique à la réouverture.
const PHOTO_KEY = 'shiori-photo'
const PICKING_KEY = 'shiori-picking'
// Étape en cours de la photo (ouverture ou lecture), pour le message.
const STAGE_KEY = 'shiori-photo-stage'
const stage = (s: 'ouverture' | 'lecture') => {
  log(`photo : ${s}`)
  try {
    sessionStorage.setItem(STAGE_KEY, s)
  } catch {
    // stockage indisponible
  }
}

// Si l'iPhone a quand même fermé la page pendant une lecture, les photos et
// images figées suivantes sont lues en 1280 px au lieu de 1920 (jusqu'à la
// prochaine version de l'app).
const SAFE_KEY = 'shiori-safe-still'
let safeStill = false
try {
  safeStill = localStorage.getItem(SAFE_KEY) === __APP_VERSION__
} catch {
  // stockage indisponible
}
const stillSide = () => (safeStill ? 1280 : 1920)
const note = (key: string, on: boolean) => {
  try {
    if (on) sessionStorage.setItem(key, String(Date.now()))
    else sessionStorage.removeItem(key)
  } catch {
    // stockage indisponible
  }
}

// Change à chaque photo ouverte et à chaque retour à la caméra : une photo
// dont l'ouverture a été doublée s'arrête d'elle-même.
let photoGen = 0

async function openPhoto(file: File) {
  const gen = ++photoGen
  // Mode photo tout de suite : rien d'autre (retour caméra, annulation) ne doit
  // s'intercaler pendant le décodage.
  mode = 'photo'
  stopCamera()
  releaseStill()
  scene = null
  draw()
  freezeBtn.textContent = 'Caméra'
  freezeBtn.classList.add('on')
  note(PHOTO_KEY, true)
  stage('ouverture')
  showApp()
  setStatus('Ouverture de la photo…')
  let bitmap: ImageBitmap
  try {
    bitmap = await decodePhoto(file)
  } catch (e) {
    if (gen === photoGen) {
      note(PHOTO_KEY, false)
      lastError = `Photo : ${e instanceof Error ? e.message : e} (${file.type || 'type inconnu'}, ${Math.round(file.size / 1024)} Ko)`
      setStatus('Impossible d\u2019ouvrir cette photo')
      renderMetrics()
    }
    return
  }
  if (gen !== photoGen) return bitmap.close()
  photoBitmap = bitmap
  still_ = { s: 1, x: 0, y: 0 }
  rotateBtn.hidden = false
  showStill()
  drawStill()
  setStatus('Lecture de la photo…')
  stage('lecture')
  while (busy) await new Promise((r) => setTimeout(r, 50))
  try {
    if (gen === photoGen) await processOnce(stillSide())
  } catch (e) {
    setStatus(`Lecture impossible (${e instanceof Error ? e.message : e})`)
  } finally {
    if (gen === photoGen) note(PHOTO_KEY, false)
  }
}

// Tourne la photo d'un quart de tour (livre photographié à l'horizontale :
// le sélecteur d'iOS n'indique pas l'orientation) puis la relit.
rotateBtn.addEventListener('click', async () => {
  if (mode !== 'photo' || !photoBitmap || rotateBtn.disabled) return
  const gen = photoGen
  const src = photoBitmap
  rotateBtn.disabled = true
  try {
    const c = document.createElement('canvas')
    c.width = src.height
    c.height = src.width
    const ctx = c.getContext('2d')!
    ctx.translate(c.width, 0)
    ctx.rotate(Math.PI / 2)
    ctx.drawImage(src, 0, 0)
    const turned = await createImageBitmap(c)
    c.width = 0
    c.height = 0
    if (gen !== photoGen || mode !== 'photo') return turned.close()
    src.close()
    photoBitmap = turned
    still_ = { s: 1, x: 0, y: 0 }
    scene = null
    anchor = null
    closeSheet(false)
    drawStill()
    draw()
    setStatus('Lecture de la photo…')
    while (busy) await new Promise((r) => setTimeout(r, 50))
    if (gen === photoGen) await processOnce(stillSide())
  } catch (e) {
    setStatus(`Lecture impossible (${e instanceof Error ? e.message : e})`)
  } finally {
    rotateBtn.disabled = false
  }
})

async function backToLive() {
  log('retour à la caméra')
  photoGen++
  note(PHOTO_KEY, false)
  mode = 'live'
  // L'image figée reste affichée jusqu'à ce que la caméra soit prête (au bon
  // zoom) : pas de passage par le noir ni de saut de cadrage.
  rotateBtn.hidden = true
  photoBitmap?.close()
  photoBitmap = null
  frozenBitmap?.close()
  frozenBitmap = null
  // Les furigana de la photo ou de l'image figée ne valent plus pour la vidéo.
  scene = null
  anchor = null
  prevFrame = null
  draw()
  freezeBtn.textContent = 'Figer'
  freezeBtn.classList.remove('on')
  if (ocrFailed) startOcrWorker()
  setStatus('Ouverture de la caméra…')
  try {
    await startCamera()
    await video.play()
  } catch (e) {
    if (mode === 'live') releaseStill()
    if (mode !== 'live') return
    mode = 'off'
    freezeBtn.textContent = 'Caméra'
    freezeBtn.classList.add('on')
    lastError = `Caméra : ${e instanceof Error ? e.message : e}`
    setStatus('Impossible d\u2019ouvrir la caméra. Touche Caméra pour réessayer.')
    renderMetrics()
    return
  }
  if (mode !== 'live') return
  // Fondu de l'image figée vers la vidéo (déjà nette et au bon zoom).
  const fade = ++stillFade
  still.style.transition = 'opacity 0.25s ease'
  still.style.opacity = '0'
  setTimeout(() => {
    still.style.transition = ''
    still.style.opacity = ''
    if (fade === stillFade && mode === 'live') releaseStill()
  }, 260)
  setStatus('')
  void loop()
}
let stillFade = 0
function showStill() {
  stillFade++ // un fondu en cours ne doit pas retirer la nouvelle image
  still.style.transition = ''
  still.style.opacity = ''
  still.hidden = false
}

$('start').addEventListener('click', async () => {
  if (mode !== 'intro') return
  mode = 'live'
  try {
    await startCamera()
    showApp()
    setStatus('Chargement des modèles…')
    void loop()
  } catch (e) {
    mode = 'intro'
    const err = $('intro-error')
    err.hidden = false
    err.textContent = `Impossible d'ouvrir la caméra : ${e instanceof Error ? e.message : e}. Vérifie que Safari a le droit d'utiliser la caméra.`
  }
})

let lastFreezeClick = 0
freezeBtn.addEventListener('click', async () => {
  // Double appui rapide : on ne garde que le premier.
  const now = performance.now()
  if (now - lastFreezeClick < 500) return
  lastFreezeClick = now
  if (mode === 'live') {
    // Caméra pas encore ouverte : rien à figer.
    if (!cameraLive() || !video.videoWidth) return
    const how = freezeFrame()
    // Sur une image figée, on prend le temps de lire en meilleure résolution.
    while (busy) await new Promise((r) => setTimeout(r, 50))
    // Image tenue déjà lue : rien à relire.
    if (how === 'held' && scene && scene.src.el === frozenBitmap) return
    // Attendre le bitmap de l'image figée (quelques millisecondes).
    const frozen = () => (mode as Mode) === 'frozen'
    for (let i = 0; i < 40 && frozen() && !frozenBitmap; i++) await new Promise((r) => setTimeout(r, 25))
    if (!frozen()) return
    setStatus('Lecture de l\u2019image figée…')
    try {
      await processOnce(stillSide())
    } catch (e) {
      setStatus(`Lecture impossible (${e instanceof Error ? e.message : e})`)
    }
  } else if (mode !== 'picking') {
    await backToLive()
  }
})

// Prendre une photo ouvre l'appareil photo d'iOS par-dessus l'app. Avec la
// caméra en direct ouverte, il rendait un écran noir : on la coupe avant
// d'ouvrir le sélecteur (sauf depuis une photo, où elle l'est déjà), et on
// note que le sélecteur est ouvert pour expliquer un éventuel rechargement.
let modeBeforePicking: Mode = 'intro'

function startPicking() {
  note(PICKING_KEY, true)
  if (mode === 'picking') return
  modeBeforePicking = mode
  if (mode === 'live' || mode === 'frozen' || mode === 'off') {
    mode = 'picking'
    stopCamera()
    freezeBtn.textContent = 'Caméra'
    freezeBtn.classList.add('on')
  }
  // On libère l'image affichée. L'OCR reste chargé : le relancer à chaque
  // photo faisait grimper la mémoire (WebGPU) jusqu'à la fermeture de la page.
  releaseStill()
  scene = null
  draw()
}

function cancelPicking() {
  note(PICKING_KEY, false)
  // Depuis l'écran d'accueil : on y reste.
  if (modeBeforePicking === 'intro') {
    if (mode === 'picking') mode = 'intro'
    return
  }
  // Sinon retour à la caméra (l'image d'avant a été libérée).
  if (mode === 'picking' || (mode === 'photo' && !photoBitmap)) void backToLive()
}

for (const id of ['photo', 'photo-intro']) {
  const input = $<HTMLInputElement>(id)
  input.addEventListener('click', startPicking)
  input.addEventListener('change', () => {
    const file = input.files?.[0]
    input.value = ''
    if (file) {
      note(PICKING_KEY, false)
      void openPhoto(file)
    } else cancelPicking()
  })
  // Sélecteur fermé sans photo : on revient où on était.
  input.addEventListener('cancel', cancelPicking)
}

// La page a été rechargée pendant la prise ou la lecture d'une photo : on le dit.
try {
  const recent = (key: string) => {
    const t = Number(sessionStorage.getItem(key))
    sessionStorage.removeItem(key)
    return t > 0 && Date.now() - t < 5 * 60 * 1000
  }
  const duringPick = recent(PICKING_KEY)
  const duringPhoto = recent(PHOTO_KEY)
  const photoStage = sessionStorage.getItem(STAGE_KEY) ?? 'lecture'
  sessionStorage.removeItem(STAGE_KEY)
  if (duringPick || duringPhoto) {
    const what = duringPhoto ? `${photoStage === 'ouverture' ? 'l\u2019ouverture' : 'la lecture'} de la photo` : 'la prise de la photo'
    if (duringPhoto && photoStage === 'lecture' && !safeStill) {
      safeStill = true
      localStorage.setItem(SAFE_KEY, __APP_VERSION__)
    }
    const err = $('intro-error')
    err.hidden = false
    err.textContent =
      `L\u2019app a été fermée par l\u2019iPhone pendant ${what}, sans doute faute de mémoire. ` +
      (safeStill
        ? 'Les prochaines photos seront lues en 1280 px pour en demander moins. '
        : '') +
      'Tu peux réessayer, ou prendre la photo avec l\u2019app Appareil photo puis la choisir dans la Photothèque.'
    lastError = `Page rechargée pendant ${what}${safeStill ? ' (photos lues en 1280 px)' : ''}`
  }
} catch {
  // stockage indisponible
}

$('toggle-panel').addEventListener('click', () => {
  panel.hidden = !panel.hidden
  if (!panel.hidden && !sheet.hidden) closeSheet()
  renderMetrics()
})

$('copy').addEventListener('click', async () => {
  const btn = $<HTMLButtonElement>('copy')
  try {
    await navigator.clipboard.writeText(report())
    btn.textContent = 'Copié'
  } catch {
    btn.textContent = 'Copie impossible'
  }
  setTimeout(() => (btn.textContent = 'Copier les mesures'), 1800)
})

// Plantage à la dernière ouverture : on le dit dès l'écran d'accueil, avec un
// rapport à copier (le journal des dernières étapes, gardé sur le téléphone).
if (crash) {
  // Le message de photo plus ancien dirait la même chose, en moins précis.
  $('intro-error').hidden = true
  $('crash').hidden = false
  $('crash-text').textContent =
    `L\u2019app s\u2019est fermée d\u2019un coup la dernière fois, pendant : « ${crash.step} ». ` +
    'Copie le rapport et envoie-le-moi pour que je regarde.'
  const btn = $<HTMLButtonElement>('crash-copy')
  btn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(crash.report)
      btn.textContent = 'Rapport copié'
    } catch {
      btn.textContent = 'Copie impossible'
    }
  })
}

function onSettingsChange() {
  const prev = { ...settings }
  settings = {
    model: sel.model.value as ModelId,
    res: Number(sel.res.value),
    interval: Number(sel.interval.value),
    backend: sel.backend.value as Backend,
    boxes: sel.boxes.checked,
    known: Number(sel.known.value),
    lens: sel.lens.value === 'main' ? 'main' : 'macro',
  }
  saveSettings()
  // Autre objectif : on rouvre la caméra si elle tourne.
  if (prev.lens !== settings.lens && cameraLive()) {
    stopCamera()
    void startCamera()
  }
  if (prev.known !== settings.known) {
    known = knownKanji(settings.known)
    layoutKey = null // les furigana à afficher changent, donc la place qu'ils prennent
    refreshSheet()
  }
  // Changer de modèle oblige à relancer le worker OCR (les furigana affichés restent).
  if (prev.model !== settings.model || prev.backend !== settings.backend) {
    setStatus('Chargement du modèle…')
    startOcrWorker()
  }
  draw()
  renderMetrics()
}
Object.values(sel).forEach((el) => el.addEventListener('change', onSettingsChange))

// ---------- Fiche d'un mot touché sur la page ----------
// Toucher un kanji qui a des furigana (ou ses furigana) : lecture et sens du
// mot (JMdict, anglais) dans une petite fiche près du doigt.
const card = $('word-card')
let cardSeq = 0
let cardBubble: { b: Bubble; x: number; y: number } | null = null
function hideCard() {
  if (card.hidden) return
  card.hidden = true
  cardBubble = null
  cardSeq++
}
card.querySelector('.wc-bubble')!.addEventListener('click', (e) => {
  e.stopPropagation()
  const cb = cardBubble
  hideCard()
  if (cb) openSheet(cb.b, cb.x, cb.y)
})

// Caractère touché : zone de texte et position du caractère dans sa ligne.
function charAt(x0t: number, y0t: number): { p: Placed; b: Bubble; idx: number } | null {
  let x = x0t
  let y = y0t
  for (const b of bubbles) {
    for (const p of b.members) {
      const vertical = b.vertical && p.orient !== 'h'
      const r = p.r
      // Ligne penchée : le point touché, ramené dans son cadre droit.
      if (p.bend) ({ x, y } = unbendPoint(p.bend, x0t, y0t))
      else ({ x, y } = { x: x0t, y: y0t })
      // Les furigana sont à droite d'une colonne, au-dessus d'une ligne : les toucher compte aussi.
      const x0 = r.x - 4
      const x1 = r.x + r.w + (vertical ? r.w * 0.8 : 4)
      const y0 = r.y - (vertical ? 4 : r.h * 0.8)
      const y1 = r.y + r.h + 4
      if (x < x0 || x > x1 || y < y0 || y > y1) continue
      const n = Math.max(1, p.n)
      const at = vertical ? (y - r.y) / (r.h / n) : (x - r.x) / (r.w / n)
      return { p, b, idx: Math.min(n - 1, Math.max(0, Math.floor(at))) }
    }
  }
  return null
}

function fillCard(word: string, reading: string, senses: string[]) {
  card.querySelector('.w')!.textContent = word
  card.querySelector('.rd')!.textContent = reading
  const ol = card.querySelector('.wc-senses')!
  ol.textContent = ''
  for (const s of senses) {
    const li = document.createElement('li')
    li.textContent = s
    ol.append(li)
  }
}

function placeCard(cx: number, cy: number) {
  const w = card.offsetWidth
  const h = card.offsetHeight
  const left = Math.min(innerWidth - w - 12, Math.max(12, cx - w / 2))
  const below = cy + 24
  const top = below + h < innerHeight - 90 ? below : Math.max(12, cy - h - 24)
  card.style.left = `${left}px`
  card.style.top = `${top}px`
}

// Rend true si le toucher tombe sur un mot à furigana (la fiche s'ouvre).
function showWordAt(x: number, y: number, cx: number, cy: number): boolean {
  if (!scene) return false
  const hit = charAt(x, y)
  if (!hit || hit.b.tight) return false // bulle serrée : ses mots sont dans le panneau
  const tokens = scene.tokens[hit.p.i] ?? []
  const tk = tokens.find((t) => hit.idx >= t.start && hit.idx < t.start + [...t.surface].length)
  if (!tk || !hasKanji(tk.surface) || isKnown(tk.surface)) return false
  const mine = ++cardSeq
  cardBubble = { b: hit.b, x, y }
  fillCard(tk.surface, tk.reading, [])
  card.hidden = false
  placeCard(cx, cy)
  lookupWords(tokens)
    .then((words) => {
      if (mine !== cardSeq) return
      const w = words.find((w) => hit.idx >= w.start && hit.idx < w.start + w.len)
      if (w) fillCard(w.lemma, w.reading, w.senses)
      else fillCard(tk.surface, tk.reading, ['(pas dans le dictionnaire)'])
      placeCard(cx, cy)
    })
    .catch(() => {
      if (mine !== cardSeq) return
      fillCard(tk.surface, tk.reading, ['(dictionnaire indisponible)'])
    })
  return true
}

// Toucher un mot à furigana ouvre sa fiche ; toucher une bulle ouvre son
// texte en bas ; toucher ailleurs ferme.
$('stage').addEventListener('click', (e) => {
  if (suppressClick) return
  const t = e.target as HTMLElement
  if (t !== video && t !== still && t.id !== 'stage') return
  if (!panel.hidden) {
    panel.hidden = true
    return
  }
  if (!card.hidden) {
    hideCard()
    return
  }
  const rect = overlay.getBoundingClientRect()
  const x = e.clientX - rect.left
  const y = e.clientY - rect.top
  const p = fromScreen({ x, y, w: 0, h: 0 })
  if (!trackingLost && showWordAt(p.x, p.y, e.clientX, e.clientY)) return
  const hit = trackingLost ? null : charAt(p.x, p.y)
  const b = hit?.b.sentences ? hit.b : trackingLost ? null : bubbleAt(p.x, p.y)
  if (b) openSheet(b, p.x, p.y)
  else if (!sheet.hidden) closeSheet()
})
$('sheet-close').addEventListener('click', () => closeSheet())

// Rotation ou changement de taille : en direct, les dimensions de la vidéo
// changent et la lecture d'avant ne colle plus ; on l'oublie et on relit.
let lastVideoSize = ''
addEventListener('resize', () => {
  if (mode === 'live') {
    scene = null
    anchor = null
    prevFrame = null
    lastMotionAt = performance.now()
  }
  drawStill()
  draw()
})
video.addEventListener('resize', () => {
  const size = `${video.videoWidth}×${video.videoHeight}`
  if (size === lastVideoSize) return
  lastVideoSize = size
  if (mode === 'live') {
    scene = null
    anchor = null
    prevFrame = null
    draw()
  }
})

startOcrWorker()

// Outil de test (en développement, ou build de test : VITE_TEST=1 npm run build).
if (import.meta.env.DEV || import.meta.env.VITE_TEST) {
  Object.assign(window, {
    __bubbles: () =>
      bubbles.map((b) => ({
        tight: b.tight, size: b.size, vertical: b.vertical, text: b.text,
        members: b.members.map((p) => {
          const v = b.vertical && p.orient !== 'h'
          const room = freeSpace(p, placed, v)
          const segs = scene ? rubySegs(scene, p) : []
          const max = maxRubySize(p.r, p.n, v, room)
          return { r: p.r, n: p.n, orient: p.orient, room, max, segs, fit: fitRuby(p.r, p.n, v, segs, max), text: scene?.items[p.i].text, conf: scene?.items[p.i].confidence }
        }),
      })),
    __vgap: (v: number) => { VGAP = v; layoutKey = null; draw() },
    __sentences: () => tightBubbles.map((b) => ({ num: b.num, text: b.text, spans: b.spans?.map((r) => [r.x, r.y, r.w, r.h].map(Math.round)) })),
    __blocks: () => bubbles.filter((b) => b.sentences).map((b) => ({ vertical: b.vertical, lines: b.members.length, breaks: b.members.filter((p) => b.breaks?.has(p)).map((p) => scene?.items[p.i].text) })),
    __raw: () => scene?.items.map((it, i) => [i, it.text.slice(0, 12), Math.round(it.box.x), Math.round(it.box.y), Math.round(it.box.width), Math.round(it.box.height), +it.confidence.toFixed(2), it.walls ?? [], it.ink ? [it.ink.x, it.ink.y, it.ink.width, it.ink.height].map(Math.round) : null]),
    __shiori: () => ({ still: still_, mode, running, busy, trackingLost, view, hold: !!hold, sinceMotion: performance.now() - lastMotionAt, sinceRead: performance.now() - lastReadAt, scene: !!scene, ref: !!scene?.ref }),
  })
}
