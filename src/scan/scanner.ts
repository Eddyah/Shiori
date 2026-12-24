import { hasKanji, kataToHira, splitFurigana } from '../kana'
import { knownKanji } from '../jlpt'
import { journalText, lastCrash, log, startJournal } from '../journal'
import { MIN_RUBY, fitRuby, layoutRuby, maxRubySize, type Glyph, type Seg } from '../ruby'
import { bendPoint, makeBend, unbendPoint, type Bend } from '../bend'
import { grabThumb, estimateMotion, pyramid, THUMB_W, type Pyramid } from '../track'
import type { Backend, LangResponse, ModelId, OcrItem, OcrResponse, Token } from '../protocol'
import { dictDate, lookupReadings, lookupWords, type Word } from '../dict'
import { pauseDownload } from '../offline'
import { measureSkew, rotateBitmap } from '../deskew'
import { get } from 'svelte/store'
import { copyText, say } from '../copy'
import { settings as settingsStore, type Settings } from '../lib/settings'
import { provideScanner, type FixApi, type FixDone, type FixGone, type FixView, type FixWord, type ModelLoad, type PageFind, type PageMark, type ScanMode } from './bridge'
import { altsFrom, applyCells, applyFixes, applyReadings, readingAs, readingFix, type CharRef, type Fix } from './fix'
import { findText } from '../find'
import { placesOf, type Passage } from '../occurrences'
import { quizSession } from '../lib/nav'
import { openWordSheet, sheets } from '../lib/sheets'
import { loadMyWords, myKanji, myWords, rewriteItems, wordId, type MyKanji, type MyWord } from '../mywords'
import { wordLevel } from '../jlptWords'
import { kanjiInfo, kanjiLevel } from '../kanji'
import { masteredFrom, masteredMask, rubyMastered, signature, type Mastered } from './mastered'
import { IMAGE_SIDE, THUMB_SIDE, japaneseCount, jpeg, loadScans, newScanId, putScan, readable, samePage, scans, type ScanEntry } from '../history'
import { bookPages, books, rightToLeft } from '../books'
import { CAMERA_OUT, HOME_IN, moving, ms, PAGE_IN, PAGE_OUT, release, RELEASE } from '../lib/motion'

// First of all: report of the previous crash, if there was one.
const crash = startJournal()

// ---------- Elements ----------
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const video = $<HTMLVideoElement>('video')
const still = $<HTMLCanvasElement>('still')
const overlay = $<HTMLCanvasElement>('overlay')
const statusEl = $('status')
const bar = $('bar')
const sheet = $('sheet')
const sheetText = $('sheet-text')
const freezeBtn = $<HTMLButtonElement>('freeze')
const rotateBtn = $('rotate') as HTMLButtonElement
const stopBtn = $('stop-camera') as HTMLButtonElement
// Safari ignores user-scalable=no: we block page zoom on pinch
// (the scan screen must not move; double tap is handled in CSS).
document.addEventListener('gesturestart', (e) => e.preventDefault())
// ---------- Settings, kept on the phone (screen « Réglages ») ----------
let settings: Settings = get(settingsStore)
let known = knownKanji(settings.known)

// ---------- Update ----------
// GitHub Pages lets the browser cache the page for 10 minutes: the app
// could run an old version. We compare with version.json and,
// if another version is live, reload once with a fresh URL.
async function checkForUpdate() {
  if (import.meta.env.DEV) return
  try {
    const res = await fetch('./version.json', { cache: 'no-store' })
    if (!res.ok) return
    const { version } = (await res.json()) as { version: string }
    if (version === __APP_VERSION__) return
    // No reload during a photo or a frozen image: we will wait.
    if (mode === 'photo' || mode === 'picking' || mode === 'frozen') return
    // Nor in the middle of a quiz, which would be lost without a word.
    if (quizSession.running) return
    const key = 'shiori1.reloaded-for'
    if (sessionStorage.getItem(key) === version) return
    sessionStorage.setItem(key, version)
    const url = new URL(location.href)
    url.searchParams.set('v', version.slice(0, 7))
    note(PICKING_KEY, false)
    note(PHOTO_KEY, false)
    location.replace(url.href)
  } catch {
    // offline: keep the current version
  }
}
void checkForUpdate()
// Service worker: the home-screen app also opens without a network.
if ('serviceWorker' in navigator && !import.meta.env.DEV) {
  navigator.serviceWorker.register('./sw.js').catch(() => {
    // no offline mode: never mind
  })
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void checkForUpdate()
})

// ---------- Measurements ----------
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

function metricsRows(): [string, string][] {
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
  return rows
}

function report() {
  const groups = new Map<string, Run[]>()
  for (const r of runs) groups.set(r.key, [...(groups.get(r.key) ?? []), r])
  const lines = [
    'Yomishiori, mesures du prototype',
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
// Result of a read. `aborted`: the worker was restarted or crashed
// during the read; the furigana already shown are kept.
type OcrResult = { ms: number; items: OcrItem[]; detect?: string; aborted?: boolean }
let ocrWorker: Worker
let ocrReady: Promise<void>
let ocrFailed: string | null = null // models that cannot be loaded
let pendingOcr = new Map<number, (r: OcrResult) => void>()
let ocrErrorsInRow = 0
// One line read again for its alternatives (« Correcting a misread character »).
type LineResult = { text: string; alts?: string[] } | null
let pendingLine = new Map<number, (r: LineResult) => void>()

const timeout = <T,>(p: Promise<T>, ms: number, message: string) =>
  Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(message)), ms))])

function abortPendingOcr() {
  pendingOcr.forEach((resolve) => resolve({ ms: 0, items: [], aborted: true }))
  pendingOcr = new Map()
  pendingLine.forEach((resolve) => resolve(null))
  pendingLine = new Map()
}

// Memory safety net (crash of 2026-12-20, request: read 100 pages
// in a row): the OCR worker is replaced every RECYCLE_READS reads.
// The old one first gives back its GPU memory (sessions and device destroyed), then
// the new one loads the models from the cache (about 1 s); the next read
// waits for it. Nothing shows on screen.
const RECYCLE_READS = 10
let ocrReads = 0
let gpuCacheMb = 0 // memory kept in reserve by ONNX Runtime after the last read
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

// Models being downloaded, shown on the home screen.
let loading: ModelLoad | null = null
const loadingListeners: ((p: ModelLoad | null) => void)[] = []
function setLoading(p: ModelLoad | null) {
  if (!p && !loading) return
  loading = p
  for (const f of loadingListeners) f(p)
}

function startOcrWorker() {
  ocrWorker?.terminate()
  abortPendingOcr()
  ocrReads = 0
  ocrFailed = null
  ocrErrorsInRow = 0
  env.ocrInitMs = 0
  env.providers = ''
  ocrWorker = new Worker(new URL('../ocr.worker.ts', import.meta.url), { type: 'module' })
  const ready = new Promise<void>((resolve, reject) => {
    // Worker that does not start or that iOS kills.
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
      if (m.type === 'progress') setLoading({ got: m.got, total: m.total })
      else if (m.type === 'ready') {
        setLoading(null)
        Object.assign(env, {
          ocrInitMs: m.initMs,
          webgpu: m.webgpuAvailable,
          providers: m.providers,
          fallback: m.fallback,
          localModels: m.localModels,
          isolated: m.crossOriginIsolated,
        })
        log(`OCR prêt (${m.providers})`)
        resolve()
      } else if (m.type === 'result') {
        ocrErrorsInRow = 0
        ocrReads++
        gpuCacheMb = Math.round((m.gpuCache ?? 0) / 1048576)
        pendingOcr.get(m.id)?.({ ms: m.ms, items: m.items, detect: m.detect })
        pendingOcr.delete(m.id)
      } else if (m.type === 'line') {
        pendingLine.get(m.id)?.({ text: m.text, alts: m.alts })
        pendingLine.delete(m.id)
      } else if (m.type === 'error') {
        lastError = `OCR : ${m.message}`
        if (m.id === undefined) reject(new Error(m.message))
        else if (pendingLine.has(m.id)) {
          pendingLine.get(m.id)?.(null)
          pendingLine.delete(m.id)
        }
        else {
          ocrErrorsInRow++
          pendingOcr.get(m.id)?.({ ms: 0, items: [], aborted: true })
          pendingOcr.delete(m.id)
        }
      }
    }
  })
  // First launch: up to 30 MB of models to download.
  ocrReady = timeout(ready, 120_000, 'chargement des modèles trop long')
  ocrReady.catch((e) => {
    setLoading(null)
    ocrFailed = e instanceof Error ? e.message : String(e)
  })
  log(`OCR : chargement (${settings.model}, ${settings.backend})`)
  const dev = import.meta.env.DEV
    ? { detThresh: Number(localStorage.getItem('dev.detThresh') ?? NaN), detPixels: Number(localStorage.getItem('dev.detPixels') ?? NaN) }
    : {}
  ocrWorker.postMessage({ type: 'init', model: settings.model, backend: settings.backend, ...dev })
}

const langWorker = new Worker(new URL('../lang.worker.ts', import.meta.url), { type: 'module' })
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
        resolve()
      } else if (m.type === 'result') {
        pendingLang.get(m.id)?.({ ms: m.ms, tokens: m.tokens })
        pendingLang.delete(m.id)
      } else {
        lastError = m.message
        // Error without an id: the dictionary could not load.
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
// A read that does not answer within 20 s (GPU lost, worker stuck) is abandoned
// and the worker restarted.
const runOcr = (bitmap: ImageBitmap) =>
  new Promise<OcrResult>((resolve) => {
    const id = ++seq
    // Without WebGPU (WebAssembly, single core), a dense page takes more than 20 s.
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
const runLine = (bitmap: ImageBitmap) =>
  new Promise<LineResult>((resolve) => {
    const id = ++seq
    const timer = setTimeout(() => {
      pendingLine.delete(id)
      resolve(null)
    }, 20_000)
    pendingLine.set(id, (r) => {
      clearTimeout(timer)
      resolve(r)
    })
    ocrWorker.postMessage({ type: 'line', id, bitmap }, [bitmap])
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

// Words and readings of texts of the page shown, with the readings the user
// chose there.
async function segment(texts: string[], fixes: Fix[] = scene?.fixes ?? []): Promise<Token[][]> {
  const { tokens } = await runLang(texts)
  return fixes.some((f) => f.kind === 'reading') ? tokens.map((t, i) => applyReadings(texts[i], t, fixes)) : tokens
}

// ---------- Image source and mapping to the screen ----------
type Source = { el: CanvasImageSource; w: number; h: number; fit: 'cover' | 'contain' }
// intro: home screen; live: live camera; frozen: frozen image
// (camera parked); photo; picking: iOS photo picker open;
// off: camera off (home screen), or parked while another tab is shown.
type Mode = ScanMode
let mode: Mode = 'intro'
// Every change of mode goes through here: the screen (tab bar, buttons) follows it.
const stageEl_ = $('stage')
function setMode(m: Mode) {
  mode = m
  if (m !== 'live') openingFromHome = false
  stageEl_.dataset.mode = m
  syncHome()
  syncStop()
  for (const f of modeListeners) f(m)
}
// Home screen (Home.svelte, mockup « Accueil v2 » chosen by the user on
// 2026-12-22): at launch, and whenever the camera is off (« Éteindre », stopped
// after 10 min parked, closed photo…), in place of a black screen. Only a tap
// on it opens the camera; it stays under iOS's permission request, until the
// image is there.
let openingFromHome = false
let pausedByTab = false // camera parked while another tab is shown
function syncHome() {
  const home = mode === 'intro' || (mode === 'off' && !pausedByTab) || (mode === 'live' && openingFromHome)
  // Fading out over a page that opens (`openScan`): hidden once that is done.
  if ($('intro').dataset.leaving === undefined) $('intro').hidden = !home
  bar.hidden = home
}
const modeListeners: ((m: ScanMode) => void)[] = []
stageEl_.dataset.mode = mode
let photoBitmap: ImageBitmap | null = null
let frozenBitmap: ImageBitmap | null = null

function currentSource(): Source | null {
  if (mode === 'photo') return photoBitmap ? { el: photoBitmap, w: photoBitmap.width, h: photoBitmap.height, fit: 'contain' } : null
  if (mode === 'frozen') return frozenBitmap ? { el: frozenBitmap, w: frozenBitmap.width, h: frozenBitmap.height, fit: 'cover' } : null
  if (mode === 'live' && hold) return { el: hold.bitmap, w: hold.bitmap.width, h: hold.bitmap.height, fit: 'cover' }
  if (mode === 'live' && video.videoWidth) return { el: video, w: video.videoWidth, h: video.videoHeight, fit: 'cover' }
  return null
}

// Maps coordinates of the source image to screen coordinates.
// Pinch zoom on a photo or a frozen image (not live).
let still_ = { s: 1, x: 0, y: 0 }
type Frame = Pick<Source, 'w' | 'h' | 'fit'>
function mapper(src: Frame, zoom = mode === 'photo' || mode === 'frozen') {
  const dw = overlay.clientWidth
  const dh = overlay.clientHeight
  const z = zoom ? still_ : { s: 1, x: 0, y: 0 }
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

// Photo or frozen image, drawn in place of the video.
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
  dropTurn()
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

// ---------- Drawing the furigana ----------
// ref: thumbnail of the image read, to then track the camera motion.
// prev: where the zones of the previous read were shown, to avoid jumps.
type Scene = {
  src: Source
  ratio: number
  items: OcrItem[]
  tokens: Token[][]
  fixes: Fix[] // corrected by hand, already in items and tokens
  ref?: Pyramid
  prev?: { text: string; r: Rect }[]
}
let scene: Scene | null = null
// From the image read to the image shown now, in screen points:
// shown point = centre + s × (read point − centre) + (x, y).
// s changes when moving closer to or away from the text.
type View = { s: number; x: number; y: number }
let view: View = { s: 1, x: 0, y: 0 }
let trackingLost = false
// Tracking reference image. When the camera moves too far from it, we take
// a new one (base = cumulative motion since the image read, in thumbnail pixels).
type Motion = { s: number; dx: number; dy: number }
let anchor: { pyr: Pyramid; base: Motion; last: Motion } | null = null

// Centre of the source image on screen (zoom centre).
function viewCenter() {
  if (!scene) return { x: 0, y: 0 }
  const m = mapper(scene.src)
  return { x: m.x(scene.src.w / 2), y: m.y(scene.src.h / 2) }
}
// Point of the layout (image read) to the screen, and the inverse.
function toScreen(r: Rect): Rect {
  const c = viewCenter()
  return { x: c.x + view.s * (r.x - c.x) + view.x, y: c.y + view.s * (r.y - c.y) + view.y, w: r.w * view.s, h: r.h * view.s }
}
function fromScreen(r: Rect): Rect {
  const c = viewCenter()
  return { x: c.x + (r.x - view.x - c.x) / view.s, y: c.y + (r.y - view.y - c.y) / view.s, w: r.w / view.s, h: r.h / view.s }
}

// Text zones on screen and grouping into bubbles.
type Rect = { x: number; y: number; w: number; h: number }
// r: the text itself, to place the furigana. g: box used to group the
// zones into bubbles (the one from before the ink measurement, which grouped better).
// bend: slanted or curved line, laid straight in r and g; its real place
// on the image to draw the furigana and tap a word (src/bend.ts).
type Placed = { i: number; r: Rect; g: Rect; n: number; orient: 'v' | 'h' | '?'; bend?: Bend }
// tight: bubble too tight for its furigana, shown in the bottom panel
// (num: its number on the page). size: common size of its furigana.
type Bubble = {
  r: Rect; members: Placed[]; vertical: boolean; tight: boolean; num: number; size: number; text: string
  // Running text block (novel, summary): its sentences, and the lines that
  // end a paragraph (the sentence stops there even without 。).
  sentences?: Bubble[]; breaks?: Set<Placed>
  // Sentence of a block: pieces of lines it covers, and on screen.
  range?: { p: Placed; from: number; to: number }[]; spans?: Rect[]
  // Left edge of the block (horizontal text): a sentence's number goes in the margin.
  edge?: number
}
let bubbles: Bubble[] = []
let tightBubbles: Bubble[] = []
const glyphs = new Map<Placed, Glyph[]>()
let placed: Placed[] = []
// Numbers drawn on the page at the last frame (screen points), for the tests.
let lastBadges: { x: number; y: number }[] = []
let lastBubbleBadges = 0
let layoutKey: { scene: Scene; w: number; h: number; z: typeof still_ } | null = null
let selectedPoint: { x: number; y: number } | null = null

// What the layout needs of a scene: a page not shown has no image (`passages`).
type Laid = { src: Frame; ratio: number; items: OcrItem[]; tokens: Token[][] }
function placeItems(sc: Laid, m = mapper(sc.src)): Placed[] {
  const k = sc.ratio // from the image sent to the OCR to the source image
  const screen = (b: OcrItem['box']) => ({ x: m.x(b.x * k), y: m.y(b.y * k), w: b.width * k * m.scale, h: b.height * k * m.scale })
  return sc.items.map((item, i) => {
    const r = screen(item.box)
    const n = [...item.text].length
    // A single character: no way to know whether it is in a column or a row.
    const orient = n < 2 ? '?' : r.h > r.w * 1.4 ? 'v' : 'h'
    // Ink box measured in the image when plausible, otherwise an estimate.
    const ink = item.ink ? screen(item.ink) : null
    const ok = ink && ink.w > 2 && ink.h > 2 && (orient === 'v' ? ink.h > ink.w * (n / 3) : orient === 'h' ? ink.w > ink.h * (n / 3) : true)
    const bend = item.path ? makeBend(item.path.map((v, j) => (j % 2 ? m.y(v * k) : m.x(v * k))), orient === 'v', r) : undefined
    return { i, r: ok ? ink! : tighten(r, n, orient), g: groupRect(r, n, orient), n, orient, bend }
  })
}

// What is not text to read (2026-12-20, manga page): lines with no
// kana or kanji (「000」, 「46V」, page number), unsure lone character,
// small pieces much smaller than the text around (screentones, patterns read
// 「工」, 「王」), and fragments cut by the image edge (「あ器」).
const JAPANESE = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uff66-\uff9f]/
const KANA_ONLY = /^[\u3040-\u30ff…・ー。、！？!?]+$/
function keepText(ps: Placed[], sc: Laid): Placed[] {
  const charSize = (p: Placed) => (p.orient === 'v' ? p.r.w : p.orient === 'h' ? p.r.h : Math.min(p.r.w, p.r.h))
  const sizes = ps.filter((p) => p.n >= 2).map(charSize).sort((a, b) => a - b)
  const median = sizes.length ? sizes[sizes.length >> 1] : 0
  // Character pitch along the line.
  const pitch = (p: Placed) => (p.orient === 'h' ? p.r.w : p.r.h) / p.n
  const pitches = ps.filter((p) => p.n >= 4 && p.orient !== '?').map(pitch).sort((a, b) => a - b)
  const medianPitch = pitches.length ? pitches[pitches.length >> 1] : 0
  const k = sc.ratio
  const W = sc.src.w
  const H = sc.src.h
  const edge = Math.max(W, H) * 0.01
  // Longer printed furigana (「ちちおや ははおや」 above 父親と母親,
  // 「けっこんあいて」: exercise pages, 2026-12-20): kana only, less than
  // 0.72 times the size of the kanji line they sit above (or beside, to
  // the right, for a column), touching it or lying inside its box.
  const KANJI = /[\u3400-\u9fff\uf900-\ufaff]/
  const big = ps.filter((q) => q.n >= 2 && KANJI.test(sc.items[q.i].text))
  const printedRuby = (p: Placed, text: string) => {
    if (p.n < 2 || !KANA_ONLY.test(text.replace(/[\s,，.．]+/g, ''))) return false
    const hit = big.some((q) => {
      if (q === p || (q.orient === 'v' ? p.orient === 'h' : p.orient === 'v')) return false
      // Character size of the line: its thickness, or its pitch if that
      // is smaller (the box of a reread slanted column is wider).
      const cs = Math.min(charSize(q), pitch(q))
      // Without blanks, the pitch along the line is the clearest sign: furigana
      // are about half the pitch of their line (a narrow kana column like
      // 「れてるし。」 has the same pitch). With blanks between groups, the pitch
      // is meaningless: compare thickness only.
      const small = /\s/.test(text.trim())
        ? charSize(p) < cs * 0.72
        : pitch(p) < pitch(q) * 0.65 && charSize(p) < charSize(q) * 0.95
      if (!small) return false
      // Slanted line reread straight (src/bend.ts): bring the furigana into its upright frame.
      let pr = p.r
      if (q.bend) {
        const c = unbendPoint(q.bend, p.r.x + p.r.w / 2, p.r.y + p.r.h / 2)
        pr = { x: c.x - p.r.w / 2, y: c.y - p.r.h / 2, w: p.r.w, h: p.r.h }
      }
      if (q.orient === 'v') {
        const gap = pr.x - (q.r.x + q.r.w)
        return gap > -cs && gap < 0.6 * cs && pr.x + pr.w / 2 > q.r.x + q.r.w / 2 && overlap(pr.y, pr.y + pr.h, q.r.y, q.r.y + q.r.h) >= 0.6 * pr.h
      }
      const gap = q.r.y - (pr.y + pr.h)
      return gap > -cs && gap < 0.6 * cs && pr.y + pr.h / 2 < q.r.y + q.r.h / 2 && overlap(pr.x, pr.x + pr.w, q.r.x, q.r.x + q.r.w) >= 0.6 * pr.w
    })
    return !!hit
  }
  return ps.filter((p) => {
    const it = sc.items[p.i]
    if (p.n === 0 || !JAPANESE.test(it.text)) return false
    if (it.fixed) return true // corrected by hand: real text, however short
    if (p.n === 1 && it.confidence < 0.7) return false
    if (p.n <= 2 && median > 0 && charSize(p) < median * 0.45) return false
    // Printed furigana in the page (ひんぱん next to 頻繁): a few kana
    // half the size of the text.
    if (p.n <= 4 && p.n >= 2 && KANA_ONLY.test(it.text) && medianPitch > 0 && pitch(p) < medianPitch * 0.7) return false
    if (printedRuby(p, it.text)) return false
    // Short and unsure: pattern or drawing taken for text (flowers → 「次衣。」).
    if (p.n <= 3 && it.confidence < 0.65) return false
    const b = it.box
    const cut = b.x * k <= edge || b.y * k <= edge || (b.x + b.width) * k >= W - edge || (b.y + b.height) * k >= H - edge
    if (cut && p.n <= 3) return false
    return true
  })
}

// The OCR widens its boxes to read the character edges well: by 40 %
// of the text thickness on the sides, by 60 % at both ends (box =
// text + 1.8 × thickness across). To place furigana, we go back
// to the text itself: otherwise a column seems to touch its neighbour, and the
// readings slide towards the next kanji. The character pitch also includes
// the letter spacing, hence the 0.82 for the character thickness.
function tighten(r: Rect, n: number, orient: 'v' | 'h' | '?'): Rect {
  const cx = r.x + r.w / 2
  const cy = r.y + r.h / 2
  if (orient === 'v') {
    const pad = Math.min(r.w / 3, (r.h - n * r.w * 0.4) / 2) // ends added by the OCR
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

// Grouping box: thickness brought down to about one character.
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

// Two zones go into the same bubble if they are neighbours, in the same direction and of similar size.
// Maximum gap between two columns of the same bubble, in column widths.
// Inside a bubble, columns almost touch (gap ≈ 0.1); between two
// neighbouring bubbles, the gap was 0.9 on page 91 tested (2026-12-20).
let VGAP = 0.55
function sameBubble(a: Placed, b: Placed, items: OcrItem[]) {
  if (items[a.i].walls?.includes(b.i)) return false
  if (a.orient !== '?' && b.orient !== '?' && a.orient !== b.orient) return false
  // Two lone characters: assume columns, the most common case in a manga.
  const vertical = a.orient !== 'h' && b.orient !== 'h'
  const A = a.g
  const B = b.g
  if (vertical) {
    const wa = Math.min(A.w, A.h)
    const wb = Math.min(B.w, B.h)
    if (Math.max(wa, wb) > 1.8 * Math.min(wa, wb)) return false
    // The same column split in two by detection: pieces one below
    // the other, almost touching (2026-12-20, 「それでね」 / 「今度一緒に」).
    const vgap = Math.max(B.y - (A.y + A.h), A.y - (B.y + B.h))
    if (overlap(A.x, A.x + A.w, B.x, B.x + B.w) >= 0.6 * Math.min(A.w, B.w) && vgap <= 0.6 * Math.max(wa, wb)) return true
    const gap = Math.max(B.x - (A.x + A.w), A.x - (B.x + B.w))
    // The columns of a bubble start at almost the same top: the shorter one
    // is largely beside the other. Two bubbles one above the other only
    // touch at a corner (2026-12-20, bubbles glued into one).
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
    // Reading order: columns right to left, rows top to bottom.
    // Pieces of the same column are read top to bottom.
    if (vertical) sortColumns(members)
    else members.sort((a, b) => a.g.y - b.g.y)
    const x0 = Math.min(...members.map((p) => p.g.x))
    const y0 = Math.min(...members.map((p) => p.g.y))
    const x1 = Math.max(...members.map((p) => p.g.x + p.g.w))
    const y1 = Math.max(...members.map((p) => p.g.y + p.g.h))
    return { r: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, members, vertical, tight: false, num: 0, size: 0, text: '' }
  })
}

// ---------- Text mode: novel, summary, running text (2026-12-20) ----------
// A running text block: at least 4 parallel columns (or rows), with the
// same character size, starting from the same edge and following each other at
// a regular interval. They are read in one go, then split into sentences.
// "Manga" or "Texte" forced by the panel button, for the current read.
type TextMode = 'auto' | 'manga' | 'texte'
let textMode: TextMode = 'auto'
const lineLen = (p: Placed) => (p.orient === 'v' ? p.r.h : p.r.w)
const linePitch = (p: Placed) => lineLen(p) / Math.max(1, p.n)
const lineStart = (p: Placed) => (p.orient === 'v' ? p.r.y : p.r.x)
const lineAcross = (p: Placed) => (p.orient === 'v' ? p.r.x + p.r.w / 2 : p.r.y + p.r.h / 2)
const median_ = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1] ?? 0

function proseBlocks(ps: Placed[], items: OcrItem[], force: boolean): Placed[][] {
  const lines = ps.filter((p) => p.orient !== '?')
  // A stroke is only looked for between neighbours, but a column may be linked
  // over the next one (below): on a slanted page, whose columns are wider, the
  // facing page was then joined over the binding.
  const strokes = lines.filter((p) => p.orient === 'v').flatMap((p) =>
    lines.filter((q) => q.orient === 'v' && lineAcross(p) < lineAcross(q) && items[p.i].walls?.includes(q.i)).map((q) => [p, q]),
  )
  const parted = (a: Placed, b: Placed) => {
    if (a.orient !== 'v' || !(a.bend || b.bend)) return false
    const [l, r] = lineAcross(a) < lineAcross(b) ? [a, b] : [b, a]
    return strokes.some(([p, q]) => lineAcross(l) <= lineAcross(p) && lineAcross(q) <= lineAcross(r))
  }
  const link = (a: Placed, b: Placed) => {
    if (a.orient !== b.orient) return false
    if (items[a.i].walls?.includes(b.i) || items[b.i].walls?.includes(a.i) || parted(a, b)) return false
    const pa = linePitch(a)
    const pb = linePitch(b)
    const long = a.n >= 6 && b.n >= 6
    if (long && Math.max(pa, pb) > 1.5 * Math.min(pa, pb)) return false
    // A short line (end of paragraph) has a badly measured pitch: take the other's.
    const k = long ? (pa + pb) / 2 : Math.max(pa, pb)
    const v = a.orient === 'v'
    // The same column split in two by detection: pieces end to end.
    const ov = v ? overlap(a.r.x, a.r.x + a.r.w, b.r.x, b.r.x + b.r.w) / Math.min(a.r.w, b.r.w)
      : overlap(a.r.y, a.r.y + a.r.h, b.r.y, b.r.y + b.r.h) / Math.min(a.r.h, b.r.h)
    const gapAlong = Math.max(lineStart(b) - (lineStart(a) + lineLen(a)), lineStart(a) - (lineStart(b) + lineLen(b)))
    if (ov >= 0.5 && gapAlong >= -0.3 * k && gapAlong <= 1.5 * k) return true
    // Neighbouring columns: the measured ink sometimes includes printed furigana
    // (wider column) and the OCR may skip a column: gap of 3 characters at most.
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
    // Exercise page (questions ①②, choices, boxes □): separate blocks, read
    // like bubbles (asked on 2026-12-20, running text chopped them up).
    // Counted over the whole page: a question may fall into another block.
    if (exercise) return false
    // Long lines: a large manga bubble has columns of a few characters.
    return g.filter((p) => p.n >= 8).length >= 3 && median_(g.map((p) => p.n)) >= 10
  })
}

// Reading order of a block: columns right to left (rows top to
// bottom), pieces of the same column end to end. Returns the columns.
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
  // End of paragraph: a column that stops clearly before its neighbours
  // (1.5 characters at least; a justified line ends within 1, and the OCR
  // sometimes drops the 「——。」 that ends a paragraph).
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

// Page lines into bubbles and running text blocks.
// Open book: the columns of the facing page, on the other side of the
// binding (a stroke separates them from the text columns), are not read; we
// only keep the page of the text block (asked on 2026-12-20, in text mode
// as in manga mode).
function otherPage(ps: Placed[], items: OcrItem[]): Set<Placed> {
  const out = new Set<Placed>()
  const prose = proseBlocks(ps, items, false)
  // Manga: no block of text to start from, the reader looked for the binding.
  if (!prose.length) return new Set(ps.filter((p) => items[p.i].facing))
  const blocks = prose.filter((g) => g.filter((p) => p.orient === 'v').length * 2 >= g.length)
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
  // Whatever is even further on the other side belongs to the same facing page.
  const all = blocks.flat()
  const left = Math.min(...all.map((q) => q.r.x))
  const mid = (q: Placed) => q.r.x + q.r.w / 2
  for (const p of [...out]) {
    const side = mid(p) < left ? -1 : 1
    for (const q of ps) if (!inBlock.has(q) && q.orient === 'v' && (mid(q) - mid(p)) * side >= 0) out.add(q)
  }
  return out
}

// Open book, horizontal text (exercise book, 2026-12-20): the facing
// page only shows as a narrow strip at the edge of the photo, its lines
// cut by that edge. On each side we look for at least 2 lines cut
// by the edge, a boundary that no line of the main page crosses
// just before them, a strip under 35 % of the width, and opposite at
// least 4 long lines (8 signs): everything in the strip is dropped.
function otherPageH(ps: Placed[], items: OcrItem[]): Set<Placed> {
  const out = new Set<Placed>()
  if (!scene) return out
  const W = scene.src.w / scene.ratio // width of the image read by the OCR
  const edge = W * 0.015
  const lines = ps.filter((p) => p.orient === 'h' && p.n >= 3)
  if (lines.filter((p) => p.n >= 8).length < 4) return out
  const box = (p: Placed) => items[p.i].box
  const char = (p: Placed) => box(p).height
  for (const side of [1, -1]) {
    const cut = lines.filter((p) => (side > 0 ? box(p).x + box(p).width >= W - edge : box(p).x <= edge))
    if (cut.length < 2) continue
    // Boundary: the start (main page side) of the cut lines. The binding
    // is not always straight in the photo: line x = a + b·y fitted on
    // these starts, then pushed so they all stay on the strip side.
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
  // Piece left outside the text but lying on a text line (a slanted line
  // read a second time, as a misread piece: 「O多Dナ」): it is a
  // duplicate, not a bubble. Drop it, like a short unsure bit lying
  // in the block (2026-12-20, "sentences" 13 and 14 that came from nowhere).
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
  // Forced text: each bubble is also read sentence by sentence.
  if (force) for (const b of rest) Object.assign(b, { sentences: [], breaks: new Set() })
  return [...rest, ...prose]
}

// End of sentence: 。！？ (and the closing marks that follow: 」』）…). A paragraph
// end cuts too. A "sentence" without Japanese (「……」) joins the previous one.
const SENTENCE_END = /[。！？!?｡．]/
const DASH_END = /[—―─]/
// Start of a question (①, 1., (1), 例) and boxes to fill in on an exercise page.
const EXERCISE_MARK = /^(?:[①-⑳⑴-⒇❶-❿]|[0-9０-９]{1,2}(?![0-9０-９年月日時分秒歳才円%％.,])|[(（][0-9０-９]{1,2}[)）]|例)/
const EXERCISE_BOX = /[□■◻☐]|[(（]\s*[)）]|・\s*分からない|はい\s*・\s*いいえ|[ぁ-ゖ一-龯][ab][ぁ-ゖ一-龯□]/
const SENTENCE_TAIL = /[。！？!?｡．」』）)】〕〉》"”’'…‥\s]/
function splitSentences(sc: Laid, b: Bubble): Bubble[] {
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
    // 「…真意は——」 at the end of a line: the OCR often drops the small 。 after
    // the dash; a line ending in a long dash ends the sentence.
    else if (DASH_END.test(chars[i].c) && (i + 1 >= chars.length || chars[i + 1].p !== chars[i].p)) end = i
    if (end < 0) continue
    pieces.push(chars.slice(from, end + 1))
    from = end + 1
    i = end
  }
  if (from < chars.length) pieces.push(chars.slice(from))
  // 「？」」 at the bottom of a column: the OCR often reads the 」 as 「こ」 or 「J」.
  // Alone at the end of a line right after ？！, it is the closing mark of the previous sentence
  // (otherwise the next sentence's number lands at the bottom of the column).
  for (let k = 1; k < pieces.length; k++) {
    const piece = pieces[k]
    const prev = pieces[k - 1]
    const lead = piece.filter((ch) => ch.p === piece[0].p).length
    if (lead === 1 && piece.length > 1 && /[こJ」]/.test(piece[0].c) && /[？！?!]/.test(prev[prev.length - 1]?.c ?? '') && prev[prev.length - 1].p === piece[0].p)
      prev.push(piece.shift()!)
  }
  const merged: (typeof chars)[] = []
  // Piece with fewer than 2 Japanese signs (「②」, 「あ。」, cut read):
  // attached to the previous sentence, otherwise two numbers land at the same place.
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

// Sentence of a block closest to a tapped point.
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

// Kanji groups of a zone that get furigana (except known kanji).
const isKnown = (text: string) => known.size > 0 && [...text].every((c) => !hasKanji(c) || known.has(c))
// Words and kanji of the Carnet mastered at the chosen threshold (setting
// « Pas de furigana pour ce que je maîtrise », src/scan/mastered.ts).
let mastered: Mastered = masteredFrom(new Map(), new Map())
const rubyOff = (tokens: Token[]) => {
  if (!settings.hideMasteredRuby) return () => false
  const min = settings.hideMasteredRubyAt
  const mask = masteredMask(tokens, mastered, min)
  return (ti: number, from: number, text: string) => rubyMastered(mask, ti, from, text, mastered, min)
}
function rubySegs(sc: Scene, p: Placed): Seg[] {
  const segs: Seg[] = []
  const tokens = sc.tokens[p.i] ?? []
  const off = rubyOff(tokens)
  tokens.forEach((tk, ti) => {
    if (!hasKanji(tk.surface)) return
    for (const seg of splitFurigana(tk.surface, tk.reading)) {
      if (!seg.ruby || isKnown(seg.text) || off(ti, seg.start, seg.text)) continue
      segs.push({ from: tk.start + seg.start, len: [...seg.text].length, ruby: seg.ruby })
    }
  })
  return segs
}

// Size and place of each bubble's furigana, same size across the whole
// bubble. A bubble where they do not fit, even small, is "tight".
function planBubbles(sc: Scene) {
  glyphs.clear()
  for (const b of bubbles) {
    // Columns of a vertical bubble: the same sentence continuing. Rows of a
    // horizontal block: line breaks are kept (lists, addresses…).
    b.text = b.members.map((p) => sc.items[p.i].text).join(b.vertical || b.sentences ? '' : '\n')
    if (b.sentences) b.sentences = splitSentences(sc, b)
    const parts = b.members.map((p) => {
      const vertical = b.vertical && p.orient !== 'h'
      const segs = rubySegs(sc, p)
      const max = maxRubySize(p.r, p.n, vertical, freeSpace(p, placed, vertical))
      return { p, vertical, segs, size: fitRuby(p.r, p.n, vertical, segs, max) }
    })
    // A single character (onomatopoeia, 「何」) does not deserve a panel entry.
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
  // Numbers of the tight bubbles, in reading order: manga (vertical) right
  // to left, horizontal text left to right, always top to bottom.
  // A running text block counts as one bubble, replaced by its sentences.
  const listed = bubbles.filter((b) => b.tight || b.sentences)
  const rtl = listed.filter((b) => b.vertical).length * 2 >= listed.length
  tightBubbles = readingOrder(listed, rtl).flatMap((b) => b.sentences ?? [b])
  tightBubbles.forEach((b, i) => (b.num = i + 1))
}

// Reading order of tight bubbles. Horizontal text: successive cuts
// ("XY-cut"): first cut at a vertical gutter that crosses the whole
// piece (left column, then right), otherwise at the largest space
// between two paragraphs (top then bottom), and repeat in each piece. Two text columns are thus read one after
// the other, and not line by line jumping from one to the other.
function readingOrder(bs: Bubble[], rtl: boolean): Bubble[] {
  if (bs.length < 2) return bs
  // Thickness of a line (or width of a column): gutter threshold.
  const line = Math.min(...bs.map((b) => (b.vertical ? b.r.w : b.r.h) / Math.max(1, b.members.length)))
  // Largest vertical gutter crossing the whole group.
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
  // Manga: rows of panels top to bottom, then right to left; in a
  // row without a clear cut, the rightmost bubble first (2026-12-20).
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
  // Horizontal bands separated by an empty space across the whole width…
  const byY = [...bs].sort((a, b) => a.r.y - b.r.y)
  const strips: Bubble[][] = [[byY[0]]]
  let end = byY[0].r.y + byY[0].r.h
  for (const b of byY.slice(1)) {
    if (b.r.y > end) strips.push([b])
    else strips[strips.length - 1].push(b)
    end = Math.max(end, b.r.y + b.r.h)
  }
  if (strips.length === 1) return byY.sort((a, b) => a.r.y - b.r.y || (rtl ? b.r.x - a.r.x : a.r.x - b.r.x))
  // … grouped when they follow each other in the same columns: two columns
  // whose paragraphs fall at the same height stay two columns.
  const groups: Bubble[][] = []
  for (const strip of strips) {
    const last = groups[groups.length - 1]
    if (last && gutter([...last, ...strip])) last.push(...strip)
    else groups.push([...strip])
  }
  return groups.flatMap((grp) => readingOrder(grp, rtl))
}

// Free space to the right of a column (or above a row) before the neighbouring zone.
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

// A new read gives almost the same boxes, within a few points:
// without correction, furigana jump at each read. For each zone already
// shown at the same place with the same text, keep the old position and
// only move it 40 % towards the new measurement.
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
    const k = 0.4 // share of the new measurement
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

// Micro-animations (asked by the user on 2026-12-21, all off with the
// « Animations » setting): after a new read of a still image, the furigana
// and the marks appear bubble by bubble, numbers popping (about 0.3 s in
// all). Only redraws of the overlay. (A pulse on the touched bubble was
// removed at the user's request on 2026-12-21.)
const REVEAL_FADE = 140
// Frames and numbers on the page: the red of the seal, as in the panel (--seal).
const RED = '#b83a2a'
let reveal: { t0: number; idx: Map<Bubble, number>; step: number } | null = null
let drawA = 1 // reveal of the bubble being drawn, 0 to 1
let animFrame = 0
function revealOf(b: Bubble, now: number) {
  const i = reveal?.idx.get(b)
  if (!reveal || i === undefined) return 1
  return Math.min(1, Math.max(0, (now - reveal.t0 - i * reveal.step) / REVEAL_FADE))
}
/** Scale of a number popping in: 0.4 → slightly over 1 → 1. */
function pop(a: number) {
  if (a >= 1) return 1
  const c = 1.70158
  const u = a - 1
  return 0.4 + 0.6 * (1 + (c + 1) * u * u * u + c * u * u)
}
function startReveal() {
  if (!moving()) return
  const list = [...bubbles, ...tightBubbles.filter((s) => s.spans)]
  const order = list.map((b, i) => ({ b, i })).sort((p, q) => (p.b.num ?? 1e9) - (q.b.num ?? 1e9) || p.i - q.i)
  const idx = new Map<Bubble, number>()
  order.forEach(({ b }, k) => idx.set(b, k))
  reveal = { t0: performance.now(), idx, step: Math.min(45, 180 / Math.max(1, list.length - 1)) }
}

function draw() {
  syncShown()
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
  // The layout only changes with a new read; afterwards it is shifted.
  if (!layoutKey || layoutKey.scene !== sc || layoutKey.w !== W || layoutKey.h !== H || layoutKey.z !== still_) {
    // A lone character read without confidence is almost always a pattern in
    // the image (cake, icon) taken for a kanji: ignore it.
    placed = keepText(placeItems(sc), sc)
    if (sc.prev) {
      stabilize(placed, sc, sc.prev)
      sc.prev = undefined
    }
    bubbles = layoutBubbles(placed, sc.items)
    planBubbles(sc)
    const fresh = layoutKey?.scene !== sc
    layoutKey = { scene: sc, w: W, h: H, z: still_ }
    // A new read of a still image (not a resize, not continuous reading).
    if (fresh && (mode !== 'live' || hold)) startReveal()
    else if (fresh) reveal = null
    if (touched && !placed.includes(touched.p)) touched = null
    if (searched) searched.found = searched.locate()
    afterLayout()
  }
  // Motion too large to track: show nothing until the next read.
  if (trackingLost) return
  const c = viewCenter()
  ctx.translate(c.x + view.x, c.y + view.y)
  ctx.scale(view.s, view.s)
  ctx.translate(-c.x, -c.y)

  const focus = sheet.hidden ? null : focusedBubble()
  const now = performance.now()
  drawTouched(ctx)
  // Numbers already drawn: bubbles and sentences keep away from each other.
  const taken: { x: number; y: number }[] = []
  for (const b of bubbles) {
    if (settings.boxes) {
      ctx.strokeStyle = RED
      ctx.lineWidth = 1
      for (const p of b.members) ctx.strokeRect(p.r.x, p.r.y, p.r.w, p.r.h)
    }
    drawA = revealOf(b, now)
    ctx.globalAlpha = drawA
    if (!b.sentences && (b.tight || b === focus)) drawMark(ctx, b, b === focus, taken)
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
          // Slanted line: each furigana follows the line at its place.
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
  lastBubbleBadges = taken.length
  for (const s of tightBubbles) {
    if (!s.spans) continue
    drawA = revealOf(s, now)
    ctx.globalAlpha = drawA
    drawSentence(ctx, s, s === focus && !peeking(), taken)
  }
  ctx.globalAlpha = 1
  drawA = 1
  lastBadges = taken
  updateShift()
  // Still appearing: draw again at the next frame.
  if (reveal && now - reveal.t0 > (reveal.idx.size - 1) * reveal.step + REVEAL_FADE) reveal = null
  if (reveal && !animFrame) animFrame = requestAnimationFrame(() => {
    animFrame = 0
    draw()
  })
}

// Tight bubble: underlined in vermilion with its number (the panel's).
// The bubble being read in the panel is outlined with a solid stroke.
// Bubble of slanted lines (src/bend.ts): its outline follows the lines on
// the image, and the corner where its number goes (top right).
function bentOutline(b: Bubble, pad: number) {
  if (!b.members.some((p) => p.bend)) return null
  const v = b.vertical
  // a: along the lines (x of a row, y of a column); c: across.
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

function drawMark(ctx: CanvasRenderingContext2D, b: Bubble, focused: boolean, taken: { x: number; y: number }[]) {
  const pad = 5
  // Bubble off screen (zoomed image): neither frame nor number.
  const m = ctx.getTransform()
  const d = devicePixelRatio || 1
  const p0 = m.transformPoint({ x: b.r.x, y: b.r.y })
  const p1 = m.transformPoint({ x: b.r.x + b.r.w, y: b.r.y + b.r.h })
  if (p1.x / d < 0 || p1.y / d < 0 || p0.x / d > overlay.clientWidth || p0.y / d > overlay.clientHeight) return
  ctx.save()
  ctx.strokeStyle = RED
  ctx.lineWidth = focused ? 2.5 : 1.5
  ctx.setLineDash(focused ? [] : [5, 4])
  const bent = bentOutline(b, pad)
  ctx.beginPath()
  if (bent) {
    bent.outline.forEach((q, k) => (k ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)))
    ctx.closePath()
  } else ctx.roundRect(b.r.x - pad, b.r.y - pad, b.r.w + 2 * pad, b.r.h + 2 * pad, 8)
  ctx.stroke()
  // Its number; hidden once the bubble is touched (its text is in the panel),
  // so that it never hides the text being read.
  if (b.num && !focused) {
    const dpr = devicePixelRatio || 1
    const { x: cx, y: cy, rad, alpha } = badgeSpot(ctx, b, bent, pad, taken)
    taken.push({ x: cx, y: cy })
    const k = pop(drawA)
    ctx.setTransform(dpr * k, 0, 0, dpr * k, cx * dpr * (1 - k), cy * dpr * (1 - k))
    ctx.setLineDash([])
    ctx.globalAlpha = alpha * drawA
    ctx.fillStyle = RED
    ctx.beginPath()
    ctx.arc(cx, cy, rad, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.font = `700 ${rad > 7 ? 12 : 9}px system-ui, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(b.num), cx, cy + 0.5)
  }
  ctx.restore()
}

// Where a bubble's number goes (screen points). Chosen with the user on
// 2026-12-20 (numbers hid characters of a neighbouring bubble, prototype
// too): at the top right corner of the bubble, just outside its text (where a
// vertical column starts), nudged up or right until it covers no text, no
// furigana and no other number; if there is no room, a smaller, half
// transparent number at the same corner. Always fully on screen.
function badgeSpot(
  ctx: CanvasRenderingContext2D, b: Bubble, bent: ReturnType<typeof bentOutline>, pad: number,
  taken: { x: number; y: number }[],
): { x: number; y: number; rad: number; alpha: number } {
  const dpr = devicePixelRatio || 1
  const m = ctx.getTransform()
  const scr = (x: number, y: number) => {
    const q = m.transformPoint({ x, y })
    return { x: q.x / dpr, y: q.y / dpr }
  }
  const box = (r: Rect) => {
    const a = scr(r.x, r.y)
    const c = scr(r.x + r.w, r.y + r.h)
    return { x0: Math.min(a.x, c.x), y0: Math.min(a.y, c.y), x1: Math.max(a.x, c.x), y1: Math.max(a.y, c.y) }
  }
  // Text on screen, slightly inset (an ink box has a little blank at its
  // corners), with room for furigana drawn on the page (right of a column,
  // above a row; not for tight bubbles, whose furigana are in the panel).
  const texts = bubbles.flatMap((b2) =>
    b2.members.map((p) => {
      const r = box(p.r)
      const v = b2.vertical && p.orient !== 'h'
      const w = r.x1 - r.x0
      const h = r.y1 - r.y0
      const ruby = b2.tight ? 0 : 0.6
      const k = 3
      return v ? { x0: r.x0 + k, y0: r.y0 + k, x1: r.x1 - k + w * ruby, y1: r.y1 - k } : { x0: r.x0 + k, y0: r.y0 + k - h * ruby, x1: r.x1 - k, y1: r.y1 - k }
    }),
  )
  const corner = bent ? scr(bent.corner.x, bent.corner.y) : (({ x1, y0 }) => ({ x: x1, y: y0 }))(box({ x: b.r.x - pad, y: b.r.y - pad, w: b.r.w + 2 * pad, h: b.r.h + 2 * pad }))
  const top = parseFloat(getComputedStyle(statusEl).top) + 22
  const clamp = (q: { x: number; y: number }, rad: number) => ({
    x: Math.min(overlay.clientWidth - rad - 2, Math.max(rad + 2, q.x)),
    y: Math.min(overlay.clientHeight - rad - 2, Math.max(Math.max(rad + 2, top), q.y)),
  })
  const cost = (q: { x: number; y: number }, rad: number) => {
    let c = 0
    for (const t of texts) {
      const w = Math.min(q.x + rad, t.x1) - Math.max(q.x - rad, t.x0)
      const h = Math.min(q.y + rad, t.y1) - Math.max(q.y - rad, t.y0)
      if (w > 0 && h > 0) c += w * h
    }
    for (const t of taken) if (Math.hypot(t.x - q.x, t.y - q.y) < 2 * rad + 2) c += 1e4
    return c
  }
  // From the corner, a little up, right, or both (up to 14 points).
  const steps: [number, number][] = [[0, 0]]
  for (const k of [4, 8, 14]) steps.push([0, -k], [k, 0], [k, -k], [-k, -k])
  let best = { ...clamp(corner, 6), rad: 6, alpha: 0.6 }
  let bestCost = Infinity
  for (const [rad, alpha] of [[9, 1], [6, 0.6]]) {
    for (const [dx, dy] of steps) {
      const q = clamp({ x: corner.x + dx, y: corner.y + dy }, rad)
      const c = cost(q, rad)
      if (c === 0) return { ...q, rad, alpha }
      if (rad === 6 && c < bestCost) {
        best = { ...q, rad, alpha }
        bestCost = c
      }
    }
  }
  return best
}

// Sentence of a text block: its number outside the text, against the corner of its
// first character (in the line spacing above a row, in the space to
// the right of a column); placed on the previous 。, it often hid a
// character (a character's position is only estimated). When it is read
// in the panel, its pieces are highlighted column by column.
// taken: numbers already placed; a number that would touch another one is
// shifted aside (textbook page where two sentences start at the same place).
function drawSentence(ctx: CanvasRenderingContext2D, s: Bubble, focused: boolean, taken: { x: number; y: number }[]) {
  const spans = s.spans!
  if (focused) {
    ctx.save()
    ctx.fillStyle = 'rgba(184, 58, 42, 0.3)'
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
  // The number goes just before the sentence, in reading direction: above
  // the first character of a column, left of the first of a row. That way it
  // only covers the blank at the top of the column or the 「。」 of the previous sentence.
  // Column: above the first character, in the blank before it. Row
  // (user's choice, 2026-12-20): in the left margin, at the height
  // of the line where the sentence starts, with a small tick at the exact start of the
  // sentence if it starts mid-line; without a margin, in the line spacing
  // above the first character.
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
  // Sentence starting at the image edge: the number stays fully on screen.
  if (spot.x < -2 * rad || spot.y < -2 * rad || spot.x > overlay.clientWidth + 2 * rad || spot.y > overlay.clientHeight + 2 * rad) return
  const cx = Math.min(overlay.clientWidth - rad - 1, Math.max(rad + 1, spot.x))
  const cy = Math.min(overlay.clientHeight - rad - 1, Math.max(rad + 1, spot.y))
  ctx.save()
  const k = pop(drawA)
  ctx.setTransform(dpr * k, 0, 0, dpr * k, cx * dpr * (1 - k), cy * dpr * (1 - k))
  ctx.globalAlpha = drawA
  ctx.fillStyle = RED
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


// ---------- Bottom panel: bubble text, set horizontally ----------
// Two ways to open it:
// - by itself ("auto") when bubbles are too tight for their
//   furigana: it lists those bubbles, numbered as on the page;
// - by tapping a bubble ("tap"): it shows that bubble.
// It is closed by swiping it down (or with Fermer). Closed by
// hand, it only reopens by itself for new tight bubbles.
type SheetMode = 'auto' | 'tap'
let sheetMode: SheetMode | null = null
let sheetSeq = 0
let sheetKey = '' // texts shown, so the panel is not rebuilt for nothing
let focusText: string | null = null // highlighted bubble (text)
// During the live scan, the auto panel stays collapsed (one line) to
// let the camera show; tapping it expands it.
let sheetExpanded = false
const peeking = () => sheetMode === 'auto' && mode === 'live' && !sheetExpanded
const dismissed = new Set<string>()
const sheetTitle = $('sheet-title')

function focusedBubble(): Bubble | null {
  if (sheetMode === 'tap') return selectedPoint ? bubbleAt(selectedPoint.x, selectedPoint.y) : null
  return tightBubbles.find((b) => b.text === focusText) ?? tightBubbles[0] ?? null
}

// After each new layout: open, update or close the auto panel.
// (Called during draw(): wait for the current drawing to finish.)
function afterLayout() {
  queueMicrotask(updateAutoSheet)
}
function updateAutoSheet() {
  if (sheetMode === 'tap') return
  // A reread may change a character: texts are compared roughly.
  const seen = (t: string) => dismissed.has(t) || [...dismissed].some((d) => similarText(d, t))
  const fresh = tightBubbles.some((b) => !seen(b.text))
  if (sheetMode === 'auto') {
    if (!tightBubbles.length) closeSheet(false)
    else refreshSheet()
  } else if (fresh) {
    sheetMode = 'auto'
    focusText = null
    refreshSheet()
  }
}

let panelIn: Animation | null = null // the panel coming up
function refreshSheet() {
  if (!sheetMode) return
  const list = sheetMode === 'auto' ? tightBubbles : [focusedBubble()].filter((b): b is Bubble => !!b)
  if (!list.length) return closeSheet(false)
  const key = list.map((b) => `${b.num}:${b.text}`).join('|') + `#${settings.known}#${masteredSig}`
  // Opening: slides up, without a bounce (removed at the user's request on
  // 2026-12-21).
  if (sheet.hidden && moving()) {
    panelIn = sheet.animate([{ transform: 'translateY(48px)', opacity: 0 }, { transform: 'translateY(0)', opacity: 1 }], {
      // With a page that opens: once it is nearly in place.
      ...(entering ? { duration: 300, delay: PAGE_IN * 0.5, fill: 'backwards' as const } : { duration: 190 }),
      easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)',
    })
    if (entering) panelIn.pause() // until the page starts to move, with it
  }
  stopLeaving()
  sheet.hidden = false
  sheet.classList.toggle('peek', peeking())
  sheetTitle.textContent = sheetMode !== 'auto' ? 'Bulle' : sheetLabel(list)
  updateModeButton()
  // They copy and correct the active bubble: not while the panel is collapsed,
  // nor on a moving image (continuous reading).
  copyBtn.hidden = fixBtn.hidden = peeking() || (mode === 'live' && !hold)
  const what = focusedBubble()?.range ? 'la phrase' : 'la bulle'
  copyBtn.setAttribute('aria-label', `Copier ${what}`)
  fixBtn.setAttribute('aria-label', `Corriger ${what}`)
  if (key === sheetKey) return
  sheetKey = key
  void fillSheet(list)
}

// Panel title: sentences of a running text, tight bubbles, or both. Short once
// the panel is open: the header also holds three round buttons.
function sheetLabel(list: Bubble[]) {
  const nS = list.filter((b) => b.spans).length
  const nB = list.length - nS
  const phrases = `${nS} ${nS > 1 ? 'phrases' : 'phrase'}`
  const bulles = `${nB} ${nB > 1 ? 'bulles serrées' : 'bulle serrée'}`
  if (peeking()) return `${nS && nB ? `${phrases}, ${bulles}` : nS ? phrases : bulles} : toucher pour lire`
  if (nS) return 'Texte'
  return nB > 1 ? 'Bulles' : 'Bulle'
}

// "Manga / Texte" button: forces reading as bubbles or as running text
// when detection gets it wrong, for the current image.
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
  // Nothing left to list (everything fits on the page): the panel closes.
  if (tightBubbles.length) refreshSheet()
  else closeSheet(false)
})

const fixBtn = $<HTMLButtonElement>('sheet-fix')

// « Copier v1 », option A (chosen by the user on 2026-12-22): the active bubble
// or sentence, as the panel shows it, corrections included, without furigana.
const copyBtn = $<HTMLButtonElement>('sheet-copy')
copyBtn.addEventListener('click', (e) => {
  e.stopPropagation()
  const b = focusedBubble()
  if (b) void copyText(b.text)
})

// What is marked on the page (`searched`), in the text of each entry: it may
// start in a sentence and end in the next one.
function hitsIn(list: Bubble[]): [number, number][][] {
  if (!searched) return list.map(() => [])
  const pieces = searched.found.flatMap((f) => f.pieces)
  return list.map((b) => {
    const out: [number, number][] = []
    const breaks = !b.range && !b.vertical && !b.sentences // a line break between rows (planBubbles)
    // A sentence is listed without the blanks around it.
    const first = b.range?.[0]
    const start = first ? [...(scene?.items[first.p.i].text ?? '')].slice(first.from) : []
    let at = first ? -Math.max(0, start.findIndex((c) => c.trim())) : 0
    for (const { p, from, to } of rangesOf(b)) {
      for (const q of pieces) if (q.p === p && q.from < to && q.to > from) out.push([at + Math.max(from, q.from) - from, at + Math.min(to, q.to) - from])
      at += to - from + (breaks ? 1 : 0)
    }
    return out
  })
}

let sheetFilled = 0 // last panel complete, meanings included
async function fillSheet(list: Bubble[]) {
  const mine = ++sheetSeq
  const texts = list.map((b) => b.text)
  const hits = hitsIn(list)
  // Raw text right away, furigana as soon as segmentation is ready, then the
  // kanji words of each bubble with their meaning (JMdict, in English).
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
      else appendRuby(line, tokens[i] ?? [], hits[i])
      entry.append(line)
      const ws = words?.[i] ?? []
      if (ws.length) entry.append(wordList(ws, texts[i], hits[i]))
      sheetText.append(entry)
    })
    // The word lines come in one after the other (micro-animation).
    if (words && moving()) {
      let k = 0
      for (const li of sheetText.querySelectorAll<HTMLElement>('.words li')) {
        li.style.animationDelay = `${Math.min(k++, 6) * 22}ms`
        li.classList.add('rise')
      }
    }
    markFocus(!!words)
    if (sheetMode !== 'auto') markTouched()
  }
  render()
  // The whole text of each bubble is segmented again: a word may be split across two columns.
  let tokens: Token[][]
  try {
    tokens = await segment(texts)
  } catch {
    return // dictionary unavailable: the raw text stays shown
  }
  if (mine !== sheetSeq) return
  render(tokens)
  // A bubble whose dictionary part cannot be read (offline, not downloaded
  // yet) loses only its own missing words; the rest are listed.
  let missing = false
  let error = ''
  const words = await Promise.all(
    tokens.map((t) =>
      wordsWithRuby(t, () => (missing = true)).catch((e) => {
        missing = true
        error = e instanceof Error ? e.message : String(e)
        return [] as Word[]
      }),
    ),
  )
  if (mine !== sheetSeq) return
  render(tokens, words)
  sheetFilled = mine
  updateShift() // the panel grew with its words
  note2(!missing ? '' : !navigator.onLine ? 'Sens indisponibles hors ligne pour certains mots : le dictionnaire n’est pas encore téléchargé en entier.' : `Sens de certains mots indisponibles${error ? ` (${error})` : ''}.`)
}

// Words that got furigana (at least one kanji not known yet), once each;
// without the Carnet's mastered ones if the user asked so.
async function wordsWithRuby(tokens: Token[], onMissing?: () => void): Promise<Word[]> {
  const seen = new Set<string>()
  const min = settings.hideMasteredWords ? settings.hideMasteredWordsAt : Infinity
  return (await lookupWords(tokens, onMissing)).filter((w) => {
    if (isKnown(w.surface) || seen.has(w.lemma)) return false
    if ((mastered.byId.get(wordId(w.lemma, w.reading)) ?? -1) >= min) return false
    seen.add(w.lemma)
    return true
  })
}

// Panel lines of words already in the Carnet end with a small vermilion
// bookmark instead of ›.
const BOOKMARK = '<svg width="13" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4z"/></svg>'
let savedIds = new Set<string>()
function markSaved(li: HTMLElement) {
  const saved = savedIds.has(li.dataset.id ?? '')
  li.classList.toggle('saved', saved)
  const more = li.querySelector('.more')
  if (more) more.innerHTML = saved ? BOOKMARK : '›'
}
void loadMyWords()
myWords.subscribe((m) => {
  savedIds = new Set(m.keys())
  document.querySelectorAll<HTMLElement>('#sheet-text .words li[data-id]').forEach(markSaved)
})
// Mastery changes (quiz, Carnet): redraw only if what is hidden changes.
let masteredSig = ''
function masterySig() {
  return `${settings.hideMasteredRuby ? `r${settings.hideMasteredRubyAt}:${signature(mastered, settings.hideMasteredRubyAt)}` : ''}|${
    settings.hideMasteredWords ? `w${settings.hideMasteredWordsAt}:${signature(mastered, settings.hideMasteredWordsAt)}` : ''
  }`
}
function onMastery() {
  const sig = masterySig()
  if (sig === masteredSig) return
  masteredSig = sig
  layoutKey = null // the furigana to show change, and so does the room they take
  refreshSheet()
  draw()
}
let masteryReady = false
const remaster = () => {
  mastered = masteredFrom(get(myWords), get(myKanji))
  if (masteryReady) onMastery()
  else masteredSig = masterySig()
}
myWords.subscribe(remaster)
myKanji.subscribe(remaster)
masteryReady = true

// List "word · reading · short meaning" under a bubble's text.
function wordList(ws: Word[], context: string, hits: [number, number][]) {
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
    const more = document.createElement('span')
    more.className = 'more'
    more.setAttribute('aria-hidden', 'true')
    more.textContent = '›'
    li.append(head, rd, ' : ', sense, more)
    li.dataset.id = wordId(w.lemma, w.reading)
    if (hits.some(([a, z]) => w.start < z && w.start + w.len > a)) li.dataset.hit = ''
    markSaved(li)
    // Touching the line opens the word sheet (not while the panel is
    // collapsed: the touch then opens the panel).
    li.tabIndex = 0
    li.setAttribute('role', 'button')
    li.addEventListener('click', (e) => {
      if (peeking()) return
      e.stopPropagation()
      sheetText.querySelectorAll('.words li.touched').forEach((o) => o.classList.remove('touched'))
      li.classList.add('touched')
      // Brief pressed look (iOS shows no :active without a touch handler).
      li.classList.add('press')
      setTimeout(() => li.classList.remove('press'), 220)
      openWordSheet({ word: w.lemma, reading: w.reading, senses: w.senses, context, ...page() })
    })
    ul.append(li)
  }
  return ul
}

// hits: pieces of the text to mark (search in Historique), in characters.
function appendRuby(el: HTMLElement, tokens: Token[], hits: [number, number][] = []) {
  const off = rubyOff(tokens)
  const isHit = (from: number, to: number) => hits.some(([a, z]) => from < z && to > a)
  let mark: HTMLElement | null = null
  const add = (node: Node | string, hit: boolean) => {
    if (!hit) mark = null
    else if (!mark) {
      mark = document.createElement('mark')
      el.append(mark)
    }
    ;(mark ?? el).append(node)
  }
  // Text without furigana: marked sign by sign.
  const plain = (text: string, start: number) => {
    if (!hits.length) return el.append(text)
    ;[...text].forEach((c, k) => add(c, isHit(start + k, start + k + 1)))
  }
  for (const [ti, tk] of tokens.entries()) {
    if (!hasKanji(tk.surface)) {
      plain(tk.surface, tk.start)
      continue
    }
    for (const seg of splitFurigana(tk.surface, tk.reading)) {
      if (!seg.ruby || isKnown(seg.text) || off(ti, seg.start, seg.text)) {
        plain(seg.text, tk.start + seg.start)
        continue
      }
      const ruby = document.createElement('ruby')
      const rt = document.createElement('rt')
      ruby.append(seg.text)
      rt.textContent = seg.ruby
      ruby.append(rt)
      add(ruby, isHit(tk.start + seg.start, tk.start + seg.start + [...seg.text].length))
    }
  }
}

let scrollToFocus = false
// final: the panel will not be rebuilt any more (words loaded); before that, the height
// of the entries still changes and it will need scrolling again.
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
  markTouched()
}

function openSheet(b: Bubble, x: number, y: number) {
  if (!scene) return
  // Text block: read the tapped sentence.
  if (b.sentences) b = sentenceNear(b, x, y) ?? b
  // List already shown: only highlight the entry (without rebuilding it).
  const same = b.tight && sheetMode === 'auto' && !sheet.hidden && !peeking()
  // Tight bubble already listed: highlight it in the list.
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

// ---------- Correcting a misread character ----------
// « Correction v2 », option A, chosen by the user on 2026-12-22: one pencil in
// the panel's header, for the active bubble (nothing in the list itself, she
// found a button there too heavy). The sheet is FixSheet.svelte; here, what it
// needs from the page. A correction changes the reading of the page and of its
// scan (rules in fix.ts); the app never corrects by itself.
type Unit = { refs: (CharRef & { br: boolean })[]; bubble: Bubble }
let units: Unit[] = []
let unitAt = 0
const fixListeners: (() => void)[] = []
fixBtn.addEventListener('click', (e) => {
  e.stopPropagation()
  for (const f of fixListeners) f()
})

function unitOf(sc: Scene, b: Bubble): Unit {
  const pieces = b.range ?? b.members.map((p) => ({ p, from: 0, to: Infinity }))
  const rows = !b.range && !b.vertical && !b.sentences
  const refs = pieces.flatMap(({ p, from, to }, n) => [...sc.items[p.i].text].slice(from, to).map((c, j) => ({ i: p.i, idx: from + j, c, br: rows && n > 0 && j === 0 })))
  return { refs, bubble: b }
}
/** The text with its corrections (as in the panel), and where each character
 *  now starts in it. */
function textWith(refs: Unit['refs'], cells: string[]) {
  let text = ''
  let n = 0
  const at: number[] = []
  refs.forEach((r, k) => {
    if (r.br && n) {
      text += '\n'
      n++
    }
    at.push(n)
    text += cells[k]
    n += [...cells[k]].length
  })
  return { text, at }
}
const asRead = (u: Unit) => u.refs.map((r) => r.c)

function fixView(): FixView | null {
  const u = units[unitAt]
  if (!u) return null
  return { index: unitAt, total: units.length, kind: u.bubble.range ? 'Phrase' : 'Bulle', chars: u.refs.map(({ c, br }) => ({ c, br })) }
}
/** Makes a bubble the active one, in the panel and on the page. */
function focusBubble(b: Bubble) {
  if (tightBubbles.includes(b)) {
    sheetMode = 'auto'
    focusText = b.text
    scrollToFocus = true
    dismissed.delete(b.text)
  } else {
    sheetMode = 'tap'
    const r = b.members[0].r
    selectedPoint = { x: r.x + r.w / 2, y: r.y + r.h / 2 }
  }
  sheetExpanded = true
  refreshSheet()
  draw()
  // Still being filled: it scrolls once the meanings are there.
  markFocus(sheetFilled === sheetSeq)
}
function openFix(): FixView | null {
  if (mode === 'live') {
    if (!hold) return null
    freezeFrame()
    draw()
  }
  const sc = scene
  const b = sc && focusedBubble()
  if (!sc || !b) return null
  // The panel's list, numbered as on the page; or, for a bubble touched alone,
  // the other bubbles without a number.
  const plain = bubbles.filter((x) => !x.tight && !x.sentences)
  const list = tightBubbles.includes(b) ? tightBubbles : readingOrder(plain, plain.filter((x) => x.vertical).length * 2 >= plain.length)
  units = list.map((x) => unitOf(sc, x))
  unitAt = Math.max(0, list.indexOf(b))
  return fixView()
}
function goFix(step: -1 | 1) {
  const u = units[unitAt + step]
  if (!u) return null
  unitAt += step
  focusBubble(u.bubble)
  return fixView()
}

/** Place of a character on the image shown, in its own pixels. */
function placeOf(sc: Scene, r: CharRef) {
  const m = mapper(sc.src)
  const back = (x: number, y: number, size: number) => ({ x: (x - m.x(0)) / m.scale, y: (y - m.y(0)) / m.scale, size: size / m.scale })
  const p = placed.find((q) => q.i === r.i)
  if (!p) return null
  const v = p.orient !== 'h' && (p.orient === 'v' || p.r.h > p.r.w)
  const n = Math.max(1, p.n)
  const cell = (v ? p.r.h : p.r.w) / n
  const x = v ? p.r.x + p.r.w / 2 : p.r.x + (r.idx + 0.5) * cell
  const y = v ? p.r.y + (r.idx + 0.5) * cell : p.r.y + p.r.h / 2
  const q = p.bend ? bendPoint(p.bend, x, y) : { x, y }
  return back(q.x, q.y, Math.max(cell, Math.min(p.r.w, p.r.h)))
}
function cropFix(canvas: HTMLCanvasElement, k: number | null) {
  const sc = scene
  const u = units[unitAt]
  if (!sc || !u) return
  const ctx = sizeCanvas(canvas)
  const W = canvas.clientWidth
  const H = canvas.clientHeight
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, W, H)
  const at = k === null ? null : placeOf(sc, u.refs[k])
  let cx: number, cy: number, h: number
  if (at) {
    // Four characters high, the touched one in the middle.
    ;({ x: cx, y: cy } = at)
    h = at.size * 4
  } else {
    const all = u.refs.map((r) => placeOf(sc, r)).filter((q) => q !== null)
    if (!all.length) return
    const pad = all[0].size
    const x0 = Math.min(...all.map((q) => q.x)) - pad
    const x1 = Math.max(...all.map((q) => q.x)) + pad
    const y0 = Math.min(...all.map((q) => q.y)) - pad
    const y1 = Math.max(...all.map((q) => q.y)) + pad
    cx = (x0 + x1) / 2
    cy = (y0 + y1) / 2
    h = Math.max(y1 - y0, ((x1 - x0) * H) / W)
  }
  const s = H / h
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(sc.src.el, W / 2 - cx * s, H / 2 - cy * s, sc.src.w * s, sc.src.h * s)
  if (!at) return
  const d = at.size * 1.2 * s
  ctx.strokeStyle = RED
  ctx.lineWidth = 2.5
  ctx.strokeRect((W - d) / 2, (H - d) / 2, d, d)
}

// The signs the reader hesitated on. The scans kept before 2026-12-22 have
// none: the line is cut out of the kept image and read again, once.
const reread = new WeakMap<OcrItem, Promise<string[]>>()
function altsOfLine(sc: Scene, it: OcrItem): Promise<string[]> {
  if (it.alts) return Promise.resolve(it.alts)
  let p = reread.get(it)
  if (!p) reread.set(it, (p = readAgain(sc, it)))
  return p
}
async function readAgain(sc: Scene, it: OcrItem): Promise<string[]> {
  const k = sc.ratio
  const x = Math.max(0, Math.round(it.box.x * k))
  const y = Math.max(0, Math.round(it.box.y * k))
  const w = Math.min(sc.src.w - x, Math.round(it.box.width * k))
  const h = Math.min(sc.src.h - y, Math.round(it.box.height * k))
  // A slanted line does not sit straight in its box.
  if (it.path || w < 8 || h < 8) return []
  try {
    const bitmap = await createImageBitmap(sc.src.el as ImageBitmapSource, x, y, w, h)
    while (busy) await new Promise((r) => setTimeout(r, 100))
    await ocrReady
    const r = await runLine(bitmap)
    return r?.alts ? altsFrom(it.text, r.text, r.alts) : []
  } catch {
    return []
  }
}
// The reader also knows Chinese signs and old variants: those the kanji
// dictionary does not have are dropped, those out of use in Japanese (no school
// grade, no frequency, no level) step back behind a few others.
const EXTRA = /[々〆〇ヶヵ]/
const stepBack = async (c: string): Promise<number | null> => {
  if (!hasKanji(c) || EXTRA.test(c) || kanjiLevel(c)) return 0
  const k = await kanjiInfo(c).catch(() => undefined)
  return k === null ? null : !k || k.g || k.f ? 0 : 4
}
async function othersFix(k: number): Promise<string[]> {
  const sc = scene
  const r = units[unitAt]?.refs[k]
  if (!sc || !r) return []
  const list = [...new Set((await altsOfLine(sc, sc.items[r.i]))[r.idx] ?? '')].filter((c) => c !== r.c)
  const back = await Promise.all(list.map(stepBack))
  const at = (i: number) => i + back[i]!
  const kept = list.map((_, i) => i).filter((i) => back[i] !== null)
  return kept.sort((a, b) => at(a) - at(b)).slice(0, 6).map((i) => list[i])
}

const covering = (words: Word[], at: number) => words.find((w) => at >= w.start && at < w.start + w.len)
async function wordFix(cells: string[], k: number): Promise<FixWord | null> {
  const u = units[unitAt]
  if (!u || !cells[k]) return null
  const { text, at } = textWith(u.refs, cells)
  const [tokens] = await segment([text])
  const w = covering(await lookupWords(tokens ?? []), at[k])
  return w ? { word: w.lemma, reading: w.reading, sense: w.senses[0] ?? '', surface: w.surface, start: w.start } : null
}
const readingsFix: FixApi['readings'] = async (w) =>
  (await lookupReadings(w.word)).flatMap(({ reading, sense }) => {
    const here = readingAs(w.word, reading, w.surface)
    return here ? [{ said: reading, reading: here, sense }] : []
  })

const saveFix: FixApi['save'] = async (cells, reading) => {
  const sc = scene
  const u = units[unitAt]
  // The page may still be on its way to the history.
  await keeping
  if (!sc || !u || scene !== sc || u.refs.some((r) => [...sc.items[r.i].text][r.idx] !== r.c)) return null
  await Promise.all([loadMyWords(), loadScans()])
  const id = kept?.el === sc.src.el ? kept.id : undefined
  const own = kept?.own
  const before: Reading = { items: sc.items, tokens: sc.tokens, fixes: sc.fixes }
  const was = textWith(u.refs, asRead(u))
  const now = textWith(u.refs, cells)
  const oldText = was.text.trim()
  const newText = now.text.trim()

  // The page.
  const r = applyCells(sc.items, u.refs, cells)
  const added: Fix[] = [...r.fixes]
  if (reading) added.push(readingFix(now.text, reading.w.start, reading.w.surface, reading.w.word, reading.r.said, reading.r.reading))
  const fixes = [...sc.fixes, ...added]
  const lines = reading ? [...new Set(u.refs.map((x) => x.i))] : r.changed
  const after: Reading = { items: r.items, tokens: await retoken(r.items, sc.tokens, lines, fixes), fixes }
  const wordsOf = async (text: string, f: Fix[]) => {
    let missing = false
    const [tokens] = await segment([text], f)
    const words = tokens ? await lookupWords(tokens, () => (missing = true)).catch(() => ((missing = true), [])) : []
    return { words, missing }
  }
  const [oldW, newW] = await Promise.all([wordsOf(was.text, before.fixes), wordsOf(now.text, fixes)])
  if (scene !== sc || sc.items !== before.items) return null
  const show = (x: Reading) => {
    relay(sc, x)
    if (scene !== sc) return
    // The same bubble stays the active one, whatever became of it.
    const first = u.refs[0]
    const holds = (b: Bubble) => (b.range ? b.range.some((q) => q.p.i === first.i && first.idx >= q.from && first.idx < q.to) : !b.sentences && b.members.some((p) => u.refs.some((q) => q.i === p.i)))
    const b = [...tightBubbles, ...bubbles].find(holds)
    if (b) focusBubble(b)
    else if (sheetMode === 'tap') closeSheet(false)
  }
  show(after)

  // Its scan in the history.
  const entry = id ? get(scans).find((e) => e.id === id) : undefined
  const write = async (x: Pick<ScanEntry, 'items' | 'tokens' | 'fixes'>) => {
    const e = get(scans).find((y) => y.id === id)
    if (e) await putScan({ ...e, ...x, text: textOfItems(x.items) })
  }
  const queue = (f: () => Promise<void>) => (keeping = keeping.then(f).catch((e) => log(`correction : ${e instanceof Error ? e.message : e}`)))
  await queue(async () => {
    if (!entry) return
    if (own) return write(after)
    const { items, tokens } = await refix(entry.items, entry.tokens, added)
    await write({ items, tokens, fixes: [...(entry.fixes ?? []), ...added] })
  })

  // The Carnet: the words and kanji saved from that sentence follow its text;
  // those that were only a misreading are offered for replacement.
  const shown = [...tightBubbles, ...bubbles].map((b) => b.text)
  const here = (x: MyWord | MyKanji) => x.context === oldText || (!!id && x.scan === id && !(x.context && shown.includes(x.context)))
  const idOf = (w: Word) => wordId(w.lemma, w.reading)
  const newIds = new Set(newW.words.map(idOf))
  const oldIds = new Set(oldW.words.map(idOf))
  type Lost = { w?: MyWord; k?: MyKanji; next?: Word; ch?: string }
  const lost: Lost[] = []
  if (!oldW.missing && !newW.missing)
    for (const w of oldW.words) {
      const mine = get(myWords).get(idOf(w))
      if (!mine || newIds.has(mine.id) || !here(mine) || lost.some((l) => l.w === mine)) continue
      const ks = u.refs.flatMap((_, k) => (was.at[k] >= w.start && was.at[k] < w.start + w.len ? [k] : []))
      const next = newW.words.find((n) => !oldIds.has(idOf(n)) && ks.some((k) => now.at[k] < n.start + n.len && now.at[k] + [...cells[k]].length > n.start))
      lost.push({ w: mine, next })
    }
  for (const [k, ref] of u.refs.entries()) {
    const mine = cells[k] !== ref.c && hasKanji(ref.c) && !newText.includes(ref.c) ? get(myKanji).get(ref.c) : undefined
    if (!mine || lost.some((l) => l.k === mine) || !(here(mine) || lost.some((l) => l.w && l.w.word === mine.from))) continue
    lost.push({ k: mine, ch: [...cells[k]].find((c) => hasKanji(c) && c !== ref.c) })
  }
  const follow = <T extends MyWord | MyKanji>(xs: Iterable<T>) =>
    newText && newText !== oldText ? [...xs].filter((x) => x.context === oldText && (!x.scan || !id || x.scan === id) && !lost.some((l) => l.w === x || l.k === x)) : []
  const moved = { words: follow(get(myWords).values()), kanji: follow(get(myKanji).values()) }
  await rewriteItems({ words: moved.words.map((w) => ({ ...w, context: newText })), kanji: moved.kanji.map((k) => ({ ...k, context: newText })) })

  const gone: FixGone[] = await Promise.all(
    lost.map(async ({ w, k, next, ch }): Promise<FixGone> => {
      if (w)
        return {
          old: { text: w.word, reading: w.reading, sense: w.senses[0] ?? '' },
          now: next ? { text: next.lemma, reading: next.reading, sense: next.senses[0] ?? '' } : null,
          have: !!next && get(myWords).has(idOf(next)),
        }
      const info = ch ? await kanjiInfo(ch).catch(() => null) : null
      return { old: { text: k!.ch, reading: '', sense: k!.meanings[0] ?? '' }, now: ch ? { text: ch, reading: '', sense: info?.m?.[0] ?? '' } : null, have: !!ch && get(myKanji).has(ch) }
    }),
  )
  const put: { words: string[]; kanji: string[] } = { words: [], kanji: [] }
  const replace = async () => {
    const words: MyWord[] = []
    const kanji: MyKanji[] = []
    for (const { w, next } of lost) {
      if (!w || !next || get(myWords).has(idOf(next))) continue
      // Same place in the Carnet (date, book, page), without the mastery.
      const { quiz: _, ...rest } = w
      words.push({ ...rest, id: idOf(next), word: next.lemma, reading: next.reading, senses: [...next.senses], level: await wordLevel(next.lemma, next.reading), context: newText })
    }
    for (const { k, ch } of lost) {
      if (!k || !ch || get(myKanji).has(ch)) continue
      const info = await kanjiInfo(ch).catch(() => null)
      const { quiz: _, ...rest } = k
      const from = lost.find((l) => l.w?.word === k.from && l.next)?.next?.lemma ?? k.from
      kanji.push({ ...rest, ch, meanings: info?.m ?? [], on: info?.on ?? [], kun: info?.kun ?? [], level: kanjiLevel(ch), ...(from ? { from } : {}), context: newText })
    }
    put.words = words.map((w) => w.id)
    put.kanji = kanji.map((k) => k.ch)
    await rewriteItems({ words, kanji }, { words: lost.flatMap((l) => (l.w ? [l.w.id] : [])), kanji: lost.flatMap((l) => (l.k ? [l.k.ch] : [])) })
  }
  const undo = async () => {
    if (sc.items === after.items) show(before)
    if (entry) await queue(() => write({ items: entry.items, tokens: entry.tokens, fixes: entry.fixes }))
    await rewriteItems(
      { words: [...moved.words, ...lost.flatMap((l) => (l.w ? [l.w] : []))], kanji: [...moved.kanji, ...lost.flatMap((l) => (l.k ? [l.k] : []))] },
      put,
    )
  }

  const changes = u.refs.flatMap((x, k) => (cells[k] === x.c ? [] : [{ from: x.c, to: cells[k] }]))
  const [one] = changes
  const message =
    changes.length > 1 ? `${changes.length} caractères corrigés.` : !one ? `Lecture changée\u00a0: ${reading?.r.said}.` : !one.to ? `${one.from} effacé.` : `${one.from} corrigé en ${one.to}.`
  log(`correction : ${changes.length} caractères${reading ? ', 1 lecture' : ''}`)
  return { message, gone, replace, undo } satisfies FixDone
}
const fixApi: FixApi = { open: openFix, go: goFix, crop: cropFix, others: othersFix, word: wordFix, readings: readingsFix, save: saveFix }

// Tapping the collapsed panel expands it.
sheet.addEventListener('click', (e) => {
  if (!peeking() || (e.target as HTMLElement).closest('#sheet-close, #sheet-mode, #sheet-copy, #sheet-fix')) return
  sheetExpanded = true
  refreshSheet()
  draw()
})

// Closed by the user, the panel slides out from where it is, at the speed of
// the finger that let it go (it used to vanish at once, too abrupt for her,
// 2026-12-22). It counts as closed (`hidden`) from the start: class `leaving`
// only keeps it on screen, out of reach, until the slide ends.
let leaving: Animation | null = null
function stopLeaving() {
  sheet.classList.remove('leaving')
  if (leaving) sheet.classList.toggle('peek', !!sheetMode && peeking())
  leaving?.cancel()
  leaving = null
}
function slideOut(speed: number) {
  stopLeaving()
  if (sheet.hidden || !moving()) return
  const from = Math.max(0, dragDy)
  const way = Math.max(1, stageEl.getBoundingClientRect().bottom - sheet.getBoundingClientRect().top)
  const ease = release(speed, way, RELEASE)
  const frames = Array.from({ length: 21 }, (_, i) => ({ transform: `translateY(${from + ease(i / 20) * way}px)`, opacity: Math.min(1, 2 - i / 10) }))
  sheet.classList.add('leaving')
  const a = (leaving = sheet.animate(frames, { duration: RELEASE, fill: 'forwards' }))
  a.onfinish = () => leaving === a && stopLeaving()
}

// dismiss: it does not open again by itself for these bubbles.
function closeSheet(byUser = true, speed = 0, dismiss = byUser) {
  if (byUser) slideOut(speed)
  else if (!ghost) stopLeaving()
  dragDy = 0
  if (dismiss && sheetMode === 'auto') for (const b of tightBubbles) dismissed.add(b.text)
  sheetSeq++
  sheetMode = null
  sheetKey = ''
  sheetExpanded = false
  if (!leaving) sheet.classList.remove('peek')
  sheet.hidden = true
  sheet.style.transform = ''
  selectedPoint = null
  touched = null
  searched = null
  draw()
}

// The bubble being read must stay visible above the panel: if it is underneath,
// the image scrolls up (video, frozen image and furigana together).
let shift = 0
function updateShift() {
  let want = 0
  const b = sheet.hidden || peeking() ? null : focusedBubble()
  if (b && !trackingLost) {
    const r = toScreen(b.r)
    // The panel may sit above the bottom bar: measure where its top really is.
    const sheetTop = sheet.getBoundingClientRect().top - stageEl.getBoundingClientRect().top
    const top = 56 // keep the top of the bubble below the status bar
    want = Math.max(0, Math.min(r.y + r.h + 16 - sheetTop, r.y - top))
  }
  // Live, the bubble moves a little every frame: only move beyond 24 points.
  if (mode === 'live' && Math.abs(want - shift) < 24 && want !== 0) return
  if (want === shift) return
  shift = want
  slideStill()
}

// Swiping the panel down closes it: from its top (handle, title),
// or from the text when it is already scrolled to the top.
let dragY: number | null = null
let dragDy = 0
let dragV = 0 // px per ms
let dragT = 0
sheet.addEventListener('touchstart', (e) => {
  const onText = sheetText.contains(e.target as Node)
  dragY = !onText || sheetText.scrollTop <= 0 ? e.touches[0].clientY : null
  dragDy = 0
  dragV = 0
}, { passive: true })
sheet.addEventListener('touchmove', (e) => {
  if (dragY === null) return
  const dy = e.touches[0].clientY - dragY
  if (dragT && e.timeStamp > dragT) dragV = (dy - dragDy) / (e.timeStamp - dragT)
  dragT = e.timeStamp
  dragDy = dy
  // It follows the finger at once, downwards only.
  sheet.style.transition = 'none'
  if (dragDy <= 0) {
    sheet.style.transform = ''
    return
  }
  e.preventDefault()
  sheet.style.transform = `translateY(${dragDy}px)`
}, { passive: false })
sheet.addEventListener('touchend', (e) => {
  if (dragY === null) return
  dragY = null
  if (dragDy > 70) {
    sheet.style.transition = ''
    return closeSheet(true, e.timeStamp - dragT < 80 ? dragV : 0)
  }
  // Let go: back in place, without a bounce.
  sheet.style.transition = moving() ? 'transform 0.2s ease-out' : ''
  sheet.style.transform = ''
  setTimeout(() => dragY === null && (sheet.style.transition = ''), 300)
})

// ---------- Motion tracking ----------
// At each camera frame, measure how much the text moved since
// the image read, and shift the furigana by as much.
let lastMotionAt = performance.now()
let lastTarget: View | null = null
// Previous frame: when the text is lost from view, compare it with the
// current frame to know whether the camera stopped (and start a read).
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
    // Lost from view: count motion only if the image still moves
    // from frame to frame. Otherwise the camera is stable and a read starts again.
    const step = before ? estimateMotion(before, cur) : null
    if (!step || step.lost || Math.hypot(step.dx, step.dy) > 0.5 || Math.abs(step.s - 1) > 0.005) lastMotionAt = performance.now()
    return
  }
  trackingLost = false
  // Total motion since the image read = motion of the reference, then since the reference.
  const b = anchor.base
  const total = { s: d.s * b.s, dx: d.s * b.dx + d.dx, dy: d.s * b.dy + d.dy }
  // Far from the reference (shift or zoom): the current frame becomes the
  // new reference, to follow large motions without losing the text.
  if (Math.hypot(d.dx, d.dy) > 16 || Math.abs(d.s - 1) > 0.08) anchor = { pyr: cur, base: total, last: { s: 1, dx: 0, dy: 0 } }
  else anchor.last = { s: d.s, dx: d.dx, dy: d.dy }
  const m = mapper(sc.src)
  const k = (sc.src.w / THUMB_W) * m.scale // thumbnail pixels to screen points
  const next: View = { s: total.s, x: total.dx * k, y: total.dy * k }
  // Distance in screen points between two views (zoom counts at the screen edge).
  const gap = (a: View, z: View) => Math.hypot(a.x - z.x, a.y - z.y) + Math.abs(a.s - z.s) * 200
  // More than 1.5 points from one frame to the next: the camera moves (very
  // small zoom changes are ignored, they are measurement noise).
  const moved = (a: View, z: View) => Math.hypot(a.x - z.x, a.y - z.y) + Math.max(0, Math.abs(a.s - z.s) - 0.003) * 200
  if (!fresh && lastTarget && moved(next, lastTarget) > 1.5) lastMotionAt = performance.now()
  lastTarget = next
  // Adaptive smoothing: small gaps (measurement noise, shaking hand)
  // are strongly damped; real motions are followed right away.
  const dist = gap(next, view)
  const a = fresh ? 1 : dist < 3 ? 0.2 : dist < 10 ? 0.5 : 1
  view = { s: view.s + (next.s - view.s) * a, x: view.x + (next.x - view.x) * a, y: view.y + (next.y - view.y) * a }
}

type VideoWithFrameCallback = HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }
let frameCount = 0
// Only one callback chain at a time: restarted at each new camera
// stream (iOS may drop pending callbacks when the stream changes).
let frameLoop = 0
function onVideoFrame(token: number) {
  if (token !== frameLoop) return
  // Camera still for more than a second: only one frame in three is tracked.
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

// ---------- Reading loop ----------
let busy = false
let running = false

// The models or the dictionary could not load: reading is impossible.
class Unavailable extends Error {}

// Page photographed at an angle: the image (photo, frozen or held) is straightened
// before its first read, and that is the one displayed (src/deskew.ts).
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

// ---------- History (v1 milestone 4) ----------
// Each read of a photo, a frozen image or a still moment of the camera is
// kept (src/history.ts) with a reduced image and the reading. A page already
// in the history (`samePage`, asked by the user on 2026-12-21) is not added
// again: its scan moves to the top, with the more complete of the two
// readings (the new one unless the old one read clearly more). A new read of
// the same photo (Tourner) always replaces its scan.
let lastKept: { id: string; photo: number } | null = null
let keeping: Promise<void> = Promise.resolve()
// Scan of the history whose image is on screen, new or reopened: the button at
// the top right files it into a book (src/books.ts), and the words and kanji
// saved from it get its book. A new scan has none until the user files it
// (asked by her on 2026-12-22). `el`: the image it was read from.
// `own`: its reading is the one shown (not a fuller one kept from before).
let kept: { id: string; el: Source['el']; own: boolean } | null = null
let shownScan: string | null = null
const shownListeners: ((id: string | null) => void)[] = []
/** At every draw, which follows each change of image. */
function syncShown() {
  const id = kept && scene?.src.el === kept.el ? kept.id : null
  if (id === shownScan) return
  shownScan = id
  for (const f of shownListeners) f(id)
}
function setKept(id: string, el: Source['el'], own = true) {
  kept = { id, el, own }
  syncShown()
}
/** The page a word is saved from, for its sheet. */
const page = () => ({ scan: shownScan ?? undefined, book: get(scans).find((e) => e.id === shownScan)?.book })

function keepScan(sc: Scene, readW: number, readH: number) {
  const text = sc.items.map((it) => it.text).join('\n')
  if (japaneseCount(text) < 4 || !(sc.src.el instanceof ImageBitmap)) return
  const source: ScanEntry['source'] = mode === 'photo' ? 'photo' : mode === 'frozen' ? 'frozen' : 'live'
  const turned = source === 'photo' && lastKept?.photo === photoGen ? lastKept.id : null
  const photo = photoGen
  // What the layout found, before anything else can change it.
  const prose = textShown()
  const nBubbles = bubbles.length
  const words = new Set(sc.tokens.flat().filter((t) => hasKanji(t.surface)).map((t) => t.base || t.surface))
  const entry = {
    at: Date.now(),
    source,
    kind: (prose ? 'livre' : nBubbles > 1 ? 'manga' : 'texte') as ScanEntry['kind'],
    count: !prose && nBubbles > 1 ? nBubbles : words.size,
    text,
    readW,
    readH,
    // Plain copies: the worker's arrays are fine, but keep nothing shared.
    items: sc.items.map((it) => ({ ...it })),
    tokens: sc.tokens,
  }
  const el = sc.src.el
  const { w, h } = sc.src
  // One at a time: two quick reads of one page must find each other.
  keeping = keeping.then(() => storeScan(entry, el, w, h, turned, photo, sc))
}

async function storeScan(
  entry: Omit<ScanEntry, 'id' | 'image' | 'thumb' | 'w' | 'h' | 'book'>,
  el: ImageBitmap,
  w: number,
  h: number,
  turned: string | null,
  photo: number,
  sc: Scene,
) {
  try {
    const t0 = performance.now()
    let id = turned
    // The corrections made on that page are put back on its new reading, on
    // screen too.
    const putBack = async (old: ScanEntry | undefined) => {
      if (!old?.fixes?.length) return
      const fixed = await refix(entry.items, entry.tokens, old.fixes)
      Object.assign(entry, fixed, { text: textOfItems(fixed.items) })
      relay(sc, fixed)
      log(`corrections remises : ${fixed.changed.length} lignes`)
    }
    if (!id) {
      await loadScans()
      const same = get(scans).find((e) => samePage(e.text, entry.text))
      if (same && japaneseCount(same.text) > 1.15 * japaneseCount(entry.text) && (await readable(same))) {
        // The page kept read more: it only moves to the top.
        lastKept = { id: same.id, photo }
        await putScan({ ...same, at: entry.at })
        await putBack(same)
        setKept(same.id, el, false)
        log('historique : page déjà là, remontée')
        return
      }
      id = same?.id ?? null
    }
    if (id) await putBack(get(scans).find((e) => e.id === id))
    const image = await jpeg(el, w, h, IMAGE_SIDE, 0.72)
    const thumb = await jpeg(el, w, h, THUMB_SIDE, 0.6)
    lastKept = { id: id ?? newScanId(entry.at), photo }
    // A page already kept stays in its book.
    const book = id ? get(scans).find((e) => e.id === id)?.book : undefined
    const rec: ScanEntry = { ...entry, id: lastKept.id, image: image.blob, thumb: thumb.blob, w: image.w, h: image.h }
    if (book) rec.book = book
    await putScan(rec)
    setKept(rec.id, el)
    log(`historique ${id ? 'mis à jour' : '+1'} (${Math.round(image.blob.size / 1024)} Ko, ${Math.round(performance.now() - t0)} ms)`)
  } catch (e) {
    log(`historique : ${e instanceof Error ? e.message : e}`)
  }
}

const textOfItems = (items: OcrItem[]) => items.map((it) => it.text).join('\n')
type Reading = { items: OcrItem[]; tokens: Token[][]; fixes: Fix[] }
/** Corrections put on a reading that does not have them: the lines they
 *  change, and the words of these lines (of all, for a chosen reading). */
async function refix(items: OcrItem[], tokens: Token[][], fixes: Fix[]): Promise<Reading & { changed: number[] }> {
  const r = applyFixes(items, fixes)
  const lines = fixes.some((f) => f.kind === 'reading') ? items.map((_, i) => i) : r.changed
  return { items: r.items, tokens: await retoken(r.items, tokens, lines, fixes), fixes, changed: r.changed }
}
async function retoken(items: OcrItem[], tokens: Token[][], lines: number[], fixes: Fix[]) {
  const out = [...tokens]
  if (!lines.length) return out
  const got = await segment(lines.map((i) => items[i].text), fixes)
  lines.forEach((i, j) => (out[i] = got[j] ?? []))
  return out
}
/** The page shown, laid out again with another reading (no appearing
 *  furigana: it is the same page). */
function relay(sc: Scene, { items, tokens, fixes }: Reading) {
  if (scene !== sc) return
  Object.assign(sc, { items, tokens, fixes })
  if (layoutKey) layoutKey = { ...layoutKey, w: -1 }
  lastText = textOfItems(items)
  sheetKey = '' // the same text can have another reading
  draw()
}

// Reopens a scan of the history: its image with its furigana and its panel,
// from what was read then (no new read). ✕ goes back to the history.
let fromHistory = false
const originListeners: ((h: boolean) => void)[] = []
function setFromHistory(h: boolean) {
  fromHistory = h
  for (const f of originListeners) f(h)
}
/** Shows a scan of the history with what was read then, without a new read. */
function layScan(e: ScanEntry, bitmap: ImageBitmap) {
  searched = null
  straightened.add(bitmap) // already straightened when it was read
  photoBitmap?.close()
  photoBitmap = bitmap
  still_ = { s: 1, x: 0, y: 0 }
  showStill()
  drawStill()
  const src: Source = { el: bitmap, w: bitmap.width, h: bitmap.height, fit: 'contain' }
  scene = { src, ratio: bitmap.width / e.readW, items: e.items, tokens: e.tokens, fixes: e.fixes ?? [] }
  setKept(e.id, bitmap)
  textMode = e.textMode ?? 'auto'
  view = { s: 1, x: 0, y: 0 }
  layoutKey = null
  draw()
  lastText = e.text
}
// The page is decoded and laid out before anything moves: done during the
// transition, that work (0.1 s and more) made it jerk. Then the list or the home
// screen fades out over it while it grows into place, and the panel comes up.
let entering = false
let overHome = false // that page was opened from the home screen: ✕ goes back there
let homeTimer: ReturnType<typeof setTimeout> | undefined
function homeLeft() {
  clearTimeout(homeTimer)
  if ($('intro').dataset.leaving === undefined) return
  delete $('intro').dataset.leaving
  syncHome()
}
const nextFrame = () => new Promise((r) => requestAnimationFrame(r))
async function openScan(e: ScanEntry, look?: PageMark | PageFind): Promise<boolean> {
  const gen = ++photoGen
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(e.image)
  } catch (err) {
    // The list or the home screen stays (it used to be a black screen with
    // Safari's own words). The image comes back with a new launch: src/history.ts.
    log(`scan illisible : ${err instanceof Error ? err.message : err}`)
    if (gen === photoGen) say('Cette image ne peut pas être affichée pour le moment. Ferme complètement l\u2019app, puis ouvre-la à nouveau.')
    return false
  }
  if (gen !== photoGen) {
    bitmap.close()
    return false
  }
  dropGhost()
  const home = $('intro')
  overHome = !home.hidden && !stageEl_.classList.contains('inactive')
  const fades = overHome && moving()
  if (fades) home.dataset.leaving = ''
  setMode('photo')
  setFromHistory(true)
  dropHold()
  parkCamera()
  releaseStill()
  closeSheet(false)
  scene = null
  draw()
  freezeBtn.textContent = 'Caméra'
  freezeBtn.classList.add('on')
  setStatus('')
  rotateBtn.hidden = true
  entering = moving()
  layScan(e, bitmap)
  if (look) 'find' in look ? showFound(look.find) : markWord(look)
  log('scan rouvert depuis l\u2019historique')
  if (!entering) return true
  // Two frames for that work, shown under the list or the home screen, before
  // anything moves. (Data attributes: Svelte rewrites the stage's classes.)
  stageEl_.dataset.paging = 'in'
  await nextFrame()
  await nextFrame()
  entering = false
  if (panelIn?.playState === 'paused') panelIn.play()
  setTimeout(() => stageEl_.dataset.paging === 'in' && delete stageEl_.dataset.paging, PAGE_IN)
  for (const c of [still, overlay]) c.animate([{ scale: '0.94' }, { scale: '1' }], { duration: PAGE_IN, easing: 'cubic-bezier(0.25, 0.6, 0.2, 1)' })
  if (fades) {
    home.hidden = true // its own fade (Home.svelte), as long as the list's
    clearTimeout(homeTimer)
    homeTimer = setTimeout(homeLeft, PAGE_IN + 50)
  }
  return true
}

// ✕ on that page: a picture of it stays under the list that fades back in (it
// used to turn black first). Back to the home screen, it goes dark (`goDark`).
let ghost: HTMLCanvasElement | null = null
let ghostTimer: ReturnType<typeof setTimeout> | undefined
function dropGhost() {
  clearTimeout(ghostTimer)
  delete stageEl_.dataset.paging
  if (!ghost) return
  ghost.remove()
  ghost.width = ghost.height = 0 // iOS frees its memory at once
  ghost = null
}
function leaveGhost() {
  dropGhost()
  homeLeft() // closed while the home screen was still fading out
  if (!moving() || still.hidden || !still.width) return
  const g = document.createElement('canvas')
  g.className = 'page-ghost'
  g.width = still.width
  g.height = still.height
  const ctx = g.getContext('2d')!
  for (const c of [still, overlay]) if (c.width) ctx.drawImage(c, 0, 0, g.width, g.height)
  g.style.transform = still.style.transform
  stageEl_.append(g)
  stageEl_.dataset.paging = 'out'
  ghost = g
  g.animate([{ scale: '1', opacity: 1 }, { scale: '0.96', opacity: 0 }], { duration: PAGE_OUT, easing: 'ease-in-out', fill: 'forwards' })
  ghostTimer = setTimeout(dropGhost, PAGE_OUT + 60)
}

/** Pieces of lines a bubble or a sentence is made of. */
const rangesOf = (b: Bubble) => b.range ?? b.members.map((p) => ({ p, from: 0, to: p.n }))
/** Bubbles and sentences in reading order, with the words found in their lines. */
type Part = Passage & { b: Bubble; block: Bubble }
function partsOf(sc: Laid, list: Bubble[]): Part[] {
  const rtl = list.filter((b) => b.vertical).length * 2 >= list.length
  return readingOrder(list, rtl).flatMap((block) =>
    (block.sentences ?? [block]).map((b) => {
      let text = ''
      let at = 0
      const tokens: Token[] = []
      for (const { p, from, to } of rangesOf(b)) {
        text += [...sc.items[p.i].text].slice(from, to).join('')
        for (const t of sc.tokens[p.i] ?? []) if (t.start >= from && t.start < to) tokens.push({ ...t, start: at + t.start - from })
        at += to - from
      }
      return { b, block, text, tokens }
    }),
  )
}
/** [from, to) in the text of a bubble or sentence, as pieces of its lines. */
function piecesOf(b: Bubble, from: number, to: number) {
  const out: Piece[] = []
  let at = 0
  for (const r of rangesOf(b)) {
    const n = r.to - r.from
    if (from < at + n && to > at) out.push({ p: r.p, from: r.from + Math.max(0, from - at), to: r.from + Math.min(n, to - at) })
    at += n
  }
  return out
}

/** A page of the history laid out as on the screen, without showing it (« Vu
 *  dans 3 pages »). Kept: a page is asked for again for each word. */
const laidOut = new WeakMap<ScanEntry, { w: number; h: number; list: Passage[] }>()
function passages(e: ScanEntry): Passage[] {
  const w = overlay.clientWidth
  const h = overlay.clientHeight
  const known = laidOut.get(e)
  if (known?.w === w && known.h === h) return known.list
  const src: Frame = { w: e.w, h: e.h, fit: 'contain' }
  const sc: Laid = { src, ratio: e.w / e.readW, items: e.items, tokens: e.tokens }
  const shown = textMode
  textMode = e.textMode ?? 'auto'
  try {
    const bs = layoutBubbles(keepText(placeItems(sc, mapper(src, false)), sc), e.items)
    for (const b of bs) if (b.sentences) b.sentences = splitSentences(sc, b)
    const list = partsOf(sc, bs).map(({ text, tokens }) => ({ text, tokens }))
    laidOut.set(e, { w, h, list })
    return list
  } finally {
    textMode = shown
  }
}

/** Marks a word or kanji of the Carnet wherever it is on its page (« Voir la
 *  page »), and opens the panel on the sentence or bubble asked for, else on the
 *  first one with it. */
function markWord({ what, context, id }: PageMark) {
  if (!scene) return
  const flat = (s: string) => s.replace(/\s+/g, '')
  const own = flat(context ?? '')
  const locate = () =>
    scene
      ? partsOf(scene, bubbles).flatMap((part) => placesOf(part, what).map(([from, to]) => ({ b: part.block, part: part.b, pieces: piecesOf(part.b, from, to) })))
      : []
  const found = locate()
  const text = (f: Found) => rangesOf(f.part ?? f.b).map(({ p, from, to }) => [...(scene?.items[p.i].text ?? '')].slice(from, to).join('')).join('')
  const main = found.find((f) => own && flat(text(f)) === own) ?? found[0]
  if (!main) {
    // Read again since then, without it: at least its bubble, if it is there.
    const part = own ? partsOf(scene, bubbles).find((x) => flat(x.text) === own) : undefined
    return part && openAt(part.block, part.b, piecesOf(part.b, 0, 1)[0])
  }
  searched = { locate, found }
  touched = { ...main.pieces[0], id, opened: true }
  openAt(main.b, main.part, main.pieces[0])
}

// What is marked wherever it is on the page and in the panel, until the panel is
// closed: a text searched in Historique (asked by the user on 2026-12-22) or a
// word of the Carnet. `b`: a bubble or a whole text, `part`: its sentence.
type Piece = { p: Placed; from: number; to: number }
type Found = { b: Bubble; part?: Bubble; pieces: Piece[] }
let searched: { locate: () => Found[]; found: Found[] } | null = null
function findOnPage(query: string) {
  const found: Found[] = []
  const rtl = bubbles.filter((b) => b.vertical).length * 2 >= bubbles.length
  for (const b of readingOrder(bubbles, rtl)) {
    const text = b.members.map((p) => scene?.items[p.i].text ?? '').join('')
    for (const [from, to] of findText(text, query)) found.push({ b, pieces: piecesOf({ ...b, range: undefined }, from, to) })
  }
  return found
}
/** Opens the panel on the first bubble (or sentence) with that text. */
function showFound(query: string) {
  const locate = () => findOnPage(query)
  const found = locate()
  if (!found.length) return
  searched = { locate, found }
  const { b, pieces } = found[0]
  const { p, from } = pieces[0]
  openAt(b, b.sentences?.find((x) => x.range?.some((r) => r.p === p && from >= r.from && from < r.to)), pieces[0])
}
/** Opens the panel on a bubble, or on a sentence of a text. */
function openAt(b: Bubble, sentence: Bubble | undefined, { p, from }: Piece) {
  // A point where a tap would choose this bubble, not one that overlaps it.
  const v = b.vertical && p.orient !== 'h'
  const at = (from + 0.5) / Math.max(1, p.n)
  const points = [
    { x: p.r.x + p.r.w * (v ? 0.5 : at), y: p.r.y + p.r.h * (v ? at : 0.5) },
    ...b.members.map((m) => ({ x: m.r.x + m.r.w / 2, y: m.r.y + m.r.h / 2 })),
  ]
  const point = points.find((q) => bubbleAt(q.x, q.y) === b) ?? points[0]
  openSheet(sentence ?? b, point.x, point.y)
}

// ---------- Turning the pages ----------
// A scan reopened from a book (asked by the user on 2026-12-22): swiped
// sideways, it follows the finger with the next or previous page of the book
// beside it. Vertical books turn from right to left, like the printed ones. Only
// on the whole page: once zoomed in, one finger moves the image as before.
const turnEl = $<HTMLCanvasElement>('turn')
const PAGE_GAP = 20 // points between two pages
const TURN_MS = 300
// side: the page shown beside, -1 on the left, 1 on the right.
type Turn = { x: number; side: -1 | 0 | 1; left?: ScanEntry; right?: ScanEntry; images: Map<ScanEntry, Promise<ImageBitmap | null>> }
let turn: Turn | null = null
let turning = false // let go: sliding to its place
const canTurn = () => mode === 'photo' && fromHistory && !turning && still_.s === 1 && !!shownScan

function startTurn(): boolean {
  const list = get(scans)
  const pages = bookPages(list.find((e) => e.id === shownScan), list, get(books))
  if (pages.length < 2) return false
  const i = pages.findIndex((e) => e.id === shownScan)
  const [left, right] = rightToLeft(pages) ? [pages[i + 1], pages[i - 1]] : [pages[i - 1], pages[i + 1]]
  turn = { x: 0, side: 0, left, right, images: new Map() }
  return true
}
const beside = (t: Turn) => (t.side < 0 ? t.left : t.side > 0 ? t.right : undefined)
function moveTurn(dx: number) {
  if (!turn) return
  const t = turn
  const side = dx > 0 ? -1 : dx < 0 ? 1 : 0
  if (side && side !== t.side) {
    t.side = side
    turnEl.hidden = true
    const e = beside(t)
    if (e) {
      let image = t.images.get(e)
      if (!image) t.images.set(e, (image = createImageBitmap(e.image).catch(() => null)))
      void image.then((b) => {
        if (!b || turn !== t || beside(t) !== e) return
        turnEl.hidden = false
        const ctx = sizeCanvas(turnEl)
        const dw = turnEl.clientWidth
        const dh = turnEl.clientHeight
        const s = Math.min(dw / b.width, dh / b.height)
        ctx.fillStyle = '#000'
        ctx.fillRect(0, 0, dw, dh)
        ctx.drawImage(b, (dw - b.width * s) / 2, (dh - b.height * s) / 2, b.width * s, b.height * s)
      })
    }
  }
  // First or last page: it resists.
  t.x = beside(t) ? dx : dx * 0.25
  slideStill('none')
}
/** Puts the page (and the one beside it) where the finger or the panel wants
 *  them. */
function slideStill(transition?: string) {
  const x = turn?.x ?? 0
  for (const el of [video, still, overlay]) {
    if (transition !== undefined) el.style.transition = transition
    el.style.transform = x || shift ? `translate(${x}px, ${-shift}px)` : ''
  }
  if (!turn) return
  if (transition !== undefined) turnEl.style.transition = transition
  turnEl.style.transform = `translateX(${turn.x + turn.side * (overlay.clientWidth + PAGE_GAP)}px)`
}
/** Everything back in place at once. `keep`: the image that is now shown. */
function dropTurn(keep?: ImageBitmap) {
  if (!turn) return
  for (const image of turn.images.values()) void image.then((b) => b && b !== keep && b.close())
  turn = null
  turning = false
  turnEl.hidden = true
  turnEl.width = turnEl.height = 0
  slideStill('none')
  void overlay.offsetWidth // applied before the transitions come back
  for (const el of [video, still, overlay]) el.style.transition = ''
}
/** The finger left: the next page comes in, or this one goes back. */
async function endTurn(speed: number) {
  const t = turn
  if (!t) return
  const e = beside(t)
  const go = !!e && (Math.abs(t.x) > overlay.clientWidth * 0.28 || (Math.abs(speed) > 0.35 && Math.sign(speed) === Math.sign(t.x)))
  const gen = go ? ++photoGen : photoGen
  turning = true
  // The panel of this page leaves with it, and opens again if she comes back.
  if (go) closeSheet(true, 0, false)
  t.x = go ? -t.side * (overlay.clientWidth + PAGE_GAP) : 0
  slideStill(moving() ? `transform ${TURN_MS}ms cubic-bezier(0.25, 0.7, 0.3, 1)` : 'none')
  await new Promise((r) => setTimeout(r, ms(TURN_MS)))
  const bitmap = go ? await t.images.get(e) : null
  if (turn !== t) return // left meanwhile
  if (gen !== photoGen || !bitmap) {
    dropTurn()
    if (go && gen === photoGen) setStatus('Image illisible')
    return
  }
  setStatus('')
  touched = null
  shift = 0
  layScan(e!, bitmap)
  dropTurn(bitmap)
  log('page tournée')
}

let leaveListeners: (() => void)[] = []
/** `picture`: leaves a picture of the page over what comes back. */
function leaveHistoryScan(picture = true) {
  log('retour à l\u2019historique')
  photoGen++
  setFromHistory(false)
  if (picture) leaveGhost()
  else homeLeft() // closed while the home screen was still fading out
  closeSheet(!!ghost, 0, false)
  releaseStill()
  scene = null
  draw()
  setStatus('')
  // The camera starts again when the Scanner tab is shown.
  pausedByTab = true
  setMode('off')
  for (const f of leaveListeners) f()
}

async function processOnce(maxSide: number) {
  let src = currentSource()
  if (!src || busy) return
  busy = true
  pauseDownload(true)
  let bitmap: ImageBitmap | null = null
  try {
    await straighten()
    src = currentSource()
    if (!src) return
    if (ocrFailed) throw new Unavailable(`modèles de lecture : ${ocrFailed}`)
    if (langFailed) throw new Unavailable(`dictionnaire : ${langFailed}`)
    // Wait for the models before preparing the image (otherwise one image per loop, never freed).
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
    // Thumbnail of the same image, taken just before, to track motion afterwards.
    const ref = mode === 'live' && !hold ? pyramid(grabThumb(src.el, src.w, src.h)) : undefined
    bitmap = await createImageBitmap(src.el as ImageBitmapSource, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' })
    const capture = performance.now() - t0
    const sent = bitmap
    bitmap = null // transferred to the worker
    const ocr = await runOcr(sent)
    // Several errors in a row (GPU lost when coming back from background…): restart the worker.
    if (ocrErrorsInRow >= 3) startOcrWorker()
    else if (ocrReads >= RECYCLE_READS) recycleOcrWorker()
    if (ocr.aborted) return
    const lang = await runLang(ocr.items.map((it) => it.text))
    if (src.el === currentSource()?.el) {
      // Positions shown for the previous read (with the current shift).
      const prev =
        mode === 'live' && scene?.ref && !trackingLost && layoutKey?.scene === scene
          ? placed.map((p) => ({
              text: scene!.items[p.i].text,
              r: toScreen(p.r),
            }))
          : undefined
      scene = { src, ratio: src.w / w, items: ocr.items, tokens: lang.tokens, fixes: [], ref, prev }
      textMode = 'auto' // a forced "Manga / Texte" only applies to the corrected read
      view = { s: 1, x: 0, y: 0 }
      trackingLost = false
      if (ref && mode === 'live') trackStep(true)
      draw()
      if (mode === 'photo' || mode === 'frozen' || (mode === 'live' && hold)) keepScan(scene, w, h)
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
    // Camera switched off (or tab left) during the read: nothing to say there.
    if (mode !== 'off') setStatus(`${Math.round(total)} ms · ${ocr.items.length} zones`)
  } catch (e) {
    lastError = e instanceof Error ? e.message : String(e)
    if (e instanceof Unavailable) throw e
  } finally {
    bitmap?.close()
    busy = false
    pauseDownload(false)
  }
}

// Economical reading: the OCR is what heats the phone. It only
// runs once per still moment (auto freeze below). Without
// motion for 90 s, the app goes to sleep (image frozen, camera
// parked) until Reprendre is tapped.
const SLEEP_MS = 90_000
let lastReadAt = 0

// ---------- Auto freeze (2026-12-20, user's choice) ----------
// No furigana on moving video: as soon as the phone stays still
// for half a second, the current frame is kept ("held") and read at full size,
// and the furigana settle on it. The camera keeps running behind: when
// the phone moves again, the held image fades out and we wait for
// the next still moment. No camera cut, so neither blur nor zoom
// jump at each resume. "Figer" keeps the held image and parks the camera.
type Hold = { bitmap: ImageBitmap; ref: Pyramid; lost: number }
let hold: Hold | null = null
const HOLD_MS = 500
const HOLD_SHIFT = 30 // screen points of shift that release the held image

// Camera motion, frame by frame (without a held image), or relative
// to the held image (one frame in three).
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
    const m = mapper({ w: video.videoWidth, h: video.videoHeight, fit: 'cover' })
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

// The phone moved: the held image and its furigana fade out.
function releaseHold() {
  const h = hold
  if (!h) return
  hold = null
  scene = null
  anchor = null
  prevFrame = null
  lastMotionAt = performance.now()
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

// Camera off (photo, error): the held image no longer makes sense.
function dropHold() {
  if (!hold) return
  hold.bitmap.close()
  hold = null
}

// Reading impossible (models or dictionary): stop everything and say so.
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

// ---------- Camera and photo ----------
// On iPhone Pro, the main lens does not focus up close: the
// text of a book stays blurry. The "virtual" cameras (triple, dual
// wide) switch to macro mode by themselves, like the Camera app.
// We choose them when they exist, with a ×2 zoom that gives back the framing
// of the main lens (×1 = ultra wide on these cameras).
const SIZE = { width: { ideal: 1920 }, height: { ideal: 1080 } }

function pickVirtualCamera(devices: MediaDeviceInfo[]) {
  const cams = devices.filter((d) => d.kind === 'videoinput' && d.label)
  // Main lens only ("sans macro" setting): "Back Camera" /
  // "Caméra arrière", without ultra wide, telephoto or virtual camera.
  if (settings.lens === 'main')
    return cams.find((d) => /back|arri[eè]re/i.test(d.label) && !/ultra|tele|t[ée]l[ée]|dual|double|triple|wide|grand|front|avant/i.test(d.label)) ?? null
  return (
    cams.find((d) => /triple/i.test(d.label)) ??
    cams.find((d) => /(dual|double).*(wide|grand)|(wide|grand).*(dual|double)/i.test(d.label)) ??
    null
  )
}

type ZoomCaps = MediaTrackCapabilities & { zoom?: { min: number; max: number }; focusMode?: string[] }

// One camera start at a time. `cameraGen` changes at each stop:
// a start that became useless in the meantime (photo opened…) closes its stream.
let cameraStarting: Promise<void> | null = null
let startingGen = 0
let cameraGen = 0

function stopCamera() {
  dropHold()
  cameraGen++
  liveTrack = null
  const stream = video.srcObject as MediaStream | null
  stream?.getTracks().forEach((t) => t.stop())
  video.srcObject = null
  stopParked()
}

// Parked camera (2026-12-21). In a home-screen app, iOS forgets the camera
// permission as soon as capture stops, and asks again at the next start
// (seen on the user's iPhone after each frozen image, photo or tab change).
// So leaving the live view keeps the stream open and going back takes it
// again. The stream stays on the video element, paused and hidden (nothing
// is read or drawn): detached (srcObject = null) and attached again, iOS
// drew the camera in a 300 pt box in the middle of the screen and struggled
// to focus (seen on her iPhone on 2026-12-22, after « Reprendre »). It really
// stops after PARK_MS (10 min), before the iOS camera opens
// for a photo (else black screen), and when the lens setting changes.
const PARK_MS = 10 * 60_000
let parked: { stream: MediaStream; label: string; timer: ReturnType<typeof setTimeout> } | null = null
let liveLabel = ''

function parkCamera() {
  const stream = video.srcObject as MediaStream | null
  const track = stream?.getVideoTracks()[0]
  // Camera already parked, or still opening (that start is abandoned): a
  // parked camera stays parked.
  if (!stream || parked) {
    dropHold()
    cameraGen++
    liveTrack = null
    return
  }
  // Camera not ready yet: stop it as before.
  if (!track || track.readyState !== 'live' || !liveTrack) return stopCamera()
  dropHold()
  cameraGen++
  liveTrack = null
  video.pause()
  video.style.opacity = '0'
  const timer = setTimeout(() => {
    log('caméra arrêtée après 10 min de veille')
    stopParked()
  }, PARK_MS)
  parked = { stream, label: liveLabel, timer }
  syncStop()
  log('caméra en veille')
}
const parkedAlive = () => !!parked && parked.stream.getVideoTracks().some((t) => t.readyState === 'live')
function stopParked() {
  if (!parked) return
  clearTimeout(parked.timer)
  parked.stream.getTracks().forEach((t) => t.stop())
  if (video.srcObject === parked.stream) video.srcObject = null
  parked = null
  syncStop()
}

// « Éteindre » (asked by the user on 2026-12-22): she switches the camera off
// whenever she wants. Unlike the parked camera above, it really stops (the
// iPhone's indicator goes out) and only a tap opens it again. Offered on the
// live view, and on a frozen image while the camera is parked behind it: the
// image stays, « Reprendre » or ✕ then find the camera off.
function syncStop() {
  stopBtn.hidden = !(mode === 'live' || (mode === 'frozen' && parkedAlive()))
}
stopBtn.addEventListener('click', () => {
  if (mode !== 'live' && mode !== 'frozen') return
  log('caméra éteinte à la demande')
  if (mode === 'live') return closeCamera()
  stopCamera()
  setStatus('Caméra éteinte')
})
// The live view goes dark, then the home screen comes up. Stopping the camera
// makes the iPhone miss frames (black, then the home screen at once, in the
// user's recording of 2026-12-23): done behind the veil, once it is opaque. A
// photo or a frozen image closed onto the home screen goes the same way (« ça va
// trop vite » for the user, the same day: black for two frames, then the home
// screen).
let veil: HTMLElement | null = null
let closing: ReturnType<typeof setTimeout> | null = null
let behindVeil = () => {} // what is left to do once it is dark
function dropVeil() {
  veil?.remove()
  veil = null
}
function switchOff() {
  stopCamera()
  if (mode === 'live') toCamera()
}
/** Does it now, veil or not: also when the tab or the app is left meanwhile (the
 *  camera would only be parked). */
function endClosing() {
  if (closing === null) return
  clearTimeout(closing)
  closing = null
  behindVeil()
}
const closeCamera = () => goDark(switchOff)
/** Covers the screen, does `then`, which leads to the home screen, and shows it. */
function goDark(then: () => void) {
  if (closing !== null) return
  dropVeil()
  const home = $('intro')
  // Still opening (the home screen is there), or animations off: at once.
  if (!home.hidden || !moving()) return then()
  behindVeil = then
  const v = (veil = document.createElement('div'))
  v.className = 'camera-veil'
  stageEl_.append(v)
  const dark = async () => {
    if (veil !== v || closing === null) return
    // The veil goes away from the home screen: no fade of its own on top.
    home.style.transition = 'none'
    endClosing()
    await nextFrame()
    await nextFrame()
    home.style.transition = ''
    if (veil !== v) return
    v.style.pointerEvents = 'none'
    v.animate([{ opacity: 1 }, { opacity: 0 }], { duration: HOME_IN, easing: 'ease-in-out', fill: 'forwards' }).onfinish = () => veil === v && dropVeil()
  }
  // Follows the fade itself, then two frames for the opaque veil to be drawn: a
  // timer of the same length ran ahead of it when frames were late, and the home
  // screen showed through. The timer is only there so that the camera always stops.
  closing = setTimeout(dark, CAMERA_OUT + 500)
  v.animate([{ opacity: 0 }, { opacity: 1 }], { duration: CAMERA_OUT, easing: 'ease-in-out', fill: 'forwards' }).onfinish = async () => {
    await nextFrame()
    await nextFrame()
    dark()
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'hidden' || closing === null) return
  endClosing()
  dropVeil()
})
function unpark() {
  const p = parked
  if (!p) return null
  clearTimeout(p.timer)
  parked = null
  if (!p.stream.getVideoTracks().some((t) => t.readyState === 'live')) {
    p.stream.getTracks().forEach((t) => t.stop())
    if (video.srcObject === p.stream) video.srcObject = null
    return null
  }
  return { stream: p.stream, label: p.label }
}

// Running (a parked stream is on the video too, paused: not running).
const cameraLive = () => {
  const stream = video.srcObject as MediaStream | null
  return !parked && !!stream && stream.getVideoTracks().some((t) => t.readyState === 'live')
}

function startCamera(): Promise<void> {
  if (cameraLive()) return Promise.resolve()
  // A start abandoned by a stop is still ending (it closes its own stream):
  // wait for it, then really open, unless the camera was stopped again.
  if (cameraStarting && startingGen !== cameraGen) {
    const gen = cameraGen
    return cameraStarting.catch(() => {}).then(() => (gen === cameraGen ? startCamera() : undefined))
  }
  startingGen = cameraGen
  cameraStarting ??= openCamera().finally(() => {
    cameraStarting = null
  })
  return cameraStarting
}

// Chosen virtual camera (stable id for this site): opened
// directly on the next starts, without going through the default camera.
const CAMERA_KEY = 'shiori1.camera'

// Opens the camera: the saved virtual camera if any, else the default one,
// then the virtual camera (macro) if the default one was another.
async function acquireCamera(gen: number) {
  const stopAll = (st: MediaStream) => st.getTracks().forEach((t) => t.stop())
  const open = (video: MediaTrackConstraints) => navigator.mediaDevices.getUserMedia({ audio: false, video })
  let stream: MediaStream | null = null
  const saved = localStorage.getItem(CAMERA_KEY) ?? localStorage.getItem('shiori.camera')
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
    // keep the default camera
    if (!stream.active) stream = await open({ facingMode: { ideal: 'environment' }, ...SIZE })
  }
  return { stream, label }
}

async function openCamera() {
  const gen = cameraGen
  const stopAll = (st: MediaStream) => st.getTracks().forEach((t) => t.stop())
  // A parked camera (left a moment ago) is taken back as it is: no new
  // request, so iOS does not ask for the permission again.
  const kept = unpark()
  const { stream, label } = kept ?? (await acquireCamera(gen))
  if (kept) log('caméra reprise de la veille')
  if (gen !== cameraGen) {
    stopAll(stream)
    return
  }
  const track = stream.getVideoTracks()[0]
  // Camera stopped by iOS (call, other app): restart it if we are live.
  if (!kept) track?.addEventListener('ended', () => {
    if (mode === 'live' && document.visibilityState === 'visible') toCamera()
  })
  // Video hidden until the right zoom: no framing jump when opening.
  video.style.opacity = '0'
  // A parked stream is still on the video: assigning it again would reload
  // the element (the iOS bug above).
  if (video.srcObject !== stream) video.srcObject = stream
  await video.play()
  // Zoom and focus are set once frames arrive: on
  // iPhone, a zoom set before the camera ran was reported (×2) but
  // not applied on the first start (wider view than after "Reprendre").
  await firstFrame()
  if (gen !== cameraGen) return
  const zoom = await tuneCamera(track, label)
  const settle = await settleCamera(gen)
  if (gen !== cameraGen) return
  video.style.opacity = ''
  liveTrack = track ?? null
  liveLabel = label
  log(`caméra prête : ${label || 'par défaut'}${zoom} · nette en ${settle} ms`)
  startFrameLoop()
  const t = track?.getSettings()
  env.camera = t ? `${t.width}×${t.height} · ${label || 'caméra par défaut'}${zoom}` : ''
}

// After opening, the iPhone still changes zoom for a few frames
// (wide view then tight at "Reprendre") and focuses (image
// blurry at first). The video stays hidden, and the OCR waits, until the
// sharpness of the image centre stops changing: 0.35 s at least, 1.5 s at most.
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

// Camera zoom. On the iPhone's virtual cameras, Safari counts the
// zoom from the main lens (min 0.5 = ultra wide): ×1
// gives the Camera app framing, ×2 was too tight, ×1 made
// the characters too small for detection (2026-12-20): ×1.5. A pinch on the live image changes
// the zoom, and the app remembers it.
const ZOOM_KEY = 'shiori1.zoom'
let liveTrack: MediaStreamTrack | null = null
let zoomRange: { min: number; max: number } | null = null

async function tuneCamera(track: MediaStreamTrack | undefined, label: string) {
  if (!track) return ''
  try {
    const caps = (track.getCapabilities?.() ?? {}) as ZoomCaps
    const advanced: Record<string, unknown>[] = []
    zoomRange = caps.zoom && caps.zoom.max > caps.zoom.min ? { min: caps.zoom.min, max: caps.zoom.max } : null
    if (zoomRange && /triple|dual|double/i.test(label)) {
      const saved = Number(localStorage.getItem(ZOOM_KEY) ?? localStorage.getItem('shiori.zoom'))
      const wanted = saved > 0 ? saved : 1.5
      advanced.push({ zoom: Math.min(zoomRange.max, Math.max(zoomRange.min, wanted)) })
    }
    if (caps.focusMode?.includes('continuous')) advanced.push({ focusMode: 'continuous' })
    // Nothing that the camera has already (a parked camera taken back): a new
    // setting makes the iPhone reconfigure it and focus again.
    const now = track.getSettings() as Record<string, unknown>
    const changes = advanced.filter((c) => Object.entries(c).some(([k, v]) => k === 'zoom' ? Math.abs(Number(now.zoom) - Number(v)) > 0.01 : now[k] !== v))
    if (changes.length) await track.applyConstraints({ advanced: changes } as MediaTrackConstraints)
    const z = (track.getSettings() as MediaTrackSettings & { zoom?: number }).zoom
    return z ? ` · zoom ×${Math.round(z * 100) / 100}${zoomRange ? ` (${zoomRange.min} à ${zoomRange.max})` : ''}` : ''
  } catch {
    return '' // settings not supported: never mind
  }
}

// Photo or frozen image: pinch to zoom (up to ×6), drag to
// pan, double tap to go back to the whole image. The furigana
// are recomputed each time: zoomed in, they have more room.
// swipe: the page is being turned; x, t, v: last position, time and speed.
let gesture: { d: number; mx: number; my: number; z: typeof still_; moved: boolean; swipe?: boolean; x?: number; t?: number; v?: number } | null = null
let suppressClick = false
let lastTap = 0
let zoomFrame = 0
function resetZoom() {
  still_ = { s: 1, x: 0, y: 0 }
}
function applyZoom(z: typeof still_) {
  const src = currentSource()
  if (!src) return
  const dw = overlay.clientWidth
  const dh = overlay.clientHeight
  const base = src.fit === 'cover' ? Math.max(dw / src.w, dh / src.h) : Math.min(dw / src.w, dh / src.h)
  const s = Math.min(6, Math.max(1, z.s))
  // The image does not leave the screen: shift bounded by what overflows.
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
    if (turning) return void (gesture = null)
    dropTurn() // a second finger: a pinch after all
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
    // The point under the fingers stays under the fingers.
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
  } else if (e.touches.length === 1 && gesture.d === 0) {
    const { clientX, clientY } = e.touches[0]
    if (gesture.swipe === undefined) {
      const dx = Math.abs(clientX - gesture.mx)
      const dy = Math.abs(clientY - gesture.my)
      if (Math.max(dx, dy) < 10 || !canTurn()) return
      gesture.swipe = dx > 1.2 * dy && startTurn()
      if (!gesture.swipe) return
      gesture.moved = true
      gesture.mx = gesture.x = clientX
      gesture.t = e.timeStamp
    }
    if (!gesture.swipe || !turn || turning) return
    const dt = e.timeStamp - gesture.t!
    // Smoothed: the last move before the finger leaves is often a tiny one.
    if (dt > 0) gesture.v = 0.6 * ((clientX - gesture.x!) / dt) + 0.4 * (gesture.v ?? 0)
    gesture.x = clientX
    gesture.t = e.timeStamp
    moveTurn(clientX - gesture.mx)
  }
}, { passive: true })
$('stage').addEventListener('touchend', (e) => {
  if (!gesture || e.touches.length > 0) return
  const { moved, swipe, t = 0, v = 0 } = gesture
  gesture = null
  if (swipe && !turning) void endTurn(e.timeStamp - t < 80 ? v : 0)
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

// The iPhone took the touch over (notification, app switcher).
$('stage').addEventListener('touchcancel', () => {
  if (gesture?.swipe && !turning) void endTurn(0)
  gesture = null
})

// Pinch on the live image: camera zoom.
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


// Back from background: iOS may have stopped the camera.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && mode === 'live' && !cameraLive()) toCamera()
})

// Back to the camera without a tap on it (closing a photo, coming back to
// the tab or to the app): only if the camera is running or parked. Else
// (not opened since launch, stopped after 10 min parked, stopped for the iOS
// photo picker or by iOS), opening it would make iOS ask for the permission
// out of the blue: the home screen and its « Ouvrir la caméra » show instead,
// and the request follows that tap (validated by the user on 2026-12-21).
function toCamera() {
  if (cameraLive() || parkedAlive()) return void backToLive()
  log('caméra éteinte : accueil')
  dropHold()
  setFromHistory(false)
  photoGen++
  note(PHOTO_KEY, false)
  rotateBtn.hidden = true
  photoBitmap?.close()
  photoBitmap = null
  frozenBitmap?.close()
  frozenBitmap = null
  releaseStill()
  closeSheet(false)
  scene = null
  anchor = null
  draw()
  setMode('off')
  freezeBtn.textContent = 'Caméra'
  freezeBtn.classList.add('on')
  setStatus('')
}

// « Fermer » on a frozen image or a photo: back to the camera.
$('close').addEventListener('click', () => {
  if (mode === 'photo' && fromHistory) return overHome ? goDark(() => leaveHistoryScan(false)) : leaveHistoryScan()
  if (mode !== 'frozen' && mode !== 'photo' && mode !== 'off') return
  if (cameraLive() || parkedAlive()) toCamera()
  else goDark(toCamera)
})

// Leaving the « Scanner » tab: the camera is parked (nothing read or drawn
// while another screen is shown, see parkCamera). A frozen image or a photo stays.
function pause() {
  // « Éteindre » just touched: really off, not parked.
  endClosing()
  dropVeil()
  if (mode !== 'live') return
  log('onglet quitté')
  pausedByTab = true
  dropHold()
  parkCamera()
  setMode('off')
  scene = null
  draw()
  setStatus('')
}
function resume() {
  if (!pausedByTab) return
  pausedByTab = false
  if (mode === 'off') toCamera()
}

// Freezes the image: the last camera frame is kept and the camera parked
// (no reading while the image is frozen, see parkCamera).
function freezeFrame(): 'held' | 'new' | undefined {
  if (mode !== 'live') return
  log('figer')
  setMode('frozen')
  resetZoom()
  freezeBtn.textContent = 'Reprendre'
  freezeBtn.classList.add('on')
  if (hold) {
    // The held image (already read, or being read) becomes the frozen image.
    frozenBitmap?.close()
    frozenBitmap = hold.bitmap
    hold = null
    showStill()
    drawStill()
    parkCamera()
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
    // While waiting for the bitmap, the canvas serves as the frozen image.
    showStill()
    const ctx = sizeCanvas(still)
    const m = mapper({ w: keep.width, h: keep.height, fit: 'cover' })
    ctx.drawImage(keep, m.x(0), m.y(0), keep.width * m.scale, keep.height * m.scale)
  }
  parkCamera()
  return 'new'
}

// Opens a photo taken or chosen. We go through an <img> tag: Safari
// applies the photo's orientation there, and the image is reduced to 1920 px at most
// (maximum size read by the OCR), because iPhone photos (12 to 48 MP)
// exceed what Safari agrees to keep in memory for a canvas.
async function decodePhoto(file: File): Promise<ImageBitmap> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    // Only wait for loading (size known), without img.decode():
    // decode() prepares the image at full size (up to 200 MB for 48 MP),
    // whereas Safari can decode it directly downscaled when drawing.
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
    // Free the canvas memory right away (Safari keeps it otherwise).
    c.width = 0
    c.height = 0
    return bitmap
  } finally {
    URL.revokeObjectURL(url)
  }
}

// Note set during the whole opening of a photo: if the iPhone closes the page
// at that moment, we explain it on reopening.
const PHOTO_KEY = 'shiori1.photo'
const PICKING_KEY = 'shiori1.picking'
// Current step of the photo (opening or reading), for the message.
const STAGE_KEY = 'shiori1.photo-stage'
const stage = (s: 'ouverture' | 'lecture') => {
  log(`photo : ${s}`)
  try {
    sessionStorage.setItem(STAGE_KEY, s)
  } catch {
    // storage unavailable
  }
}

// If the iPhone still closed the page during a read, the following photos and
// frozen images are read at 1280 px instead of 1920 (until the
// next version of the app).
const SAFE_KEY = 'shiori1.safe-still'
let safeStill = false
try {
  safeStill = localStorage.getItem(SAFE_KEY) === __APP_VERSION__
} catch {
  // storage unavailable
}
const stillSide = () => (safeStill ? 1280 : 1920)
const note = (key: string, on: boolean) => {
  try {
    if (on) sessionStorage.setItem(key, String(Date.now()))
    else sessionStorage.removeItem(key)
  } catch {
    // storage unavailable
  }
}

// Changes with each photo opened and each return to the camera: a photo
// whose opening was overtaken stops by itself.
let photoGen = 0

async function openPhoto(file: File) {
  const gen = ++photoGen
  setFromHistory(false)
  // Photo mode right away: nothing else (back to camera, cancel) must
  // slip in during decoding.
  setMode('photo')
  stopCamera()
  releaseStill()
  scene = null
  draw()
  freezeBtn.textContent = 'Caméra'
  freezeBtn.classList.add('on')
  note(PHOTO_KEY, true)
  stage('ouverture')
  leaveHome()
  setStatus('Ouverture de la photo…')
  let bitmap: ImageBitmap
  try {
    bitmap = await decodePhoto(file)
  } catch (e) {
    if (gen === photoGen) {
      note(PHOTO_KEY, false)
      lastError = `Photo : ${e instanceof Error ? e.message : e} (${file.type || 'type inconnu'}, ${Math.round(file.size / 1024)} Ko)`
      setStatus('Impossible d\u2019ouvrir cette photo')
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

// Rotates the photo by a quarter turn (book photographed horizontally:
// the iOS picker gives no orientation) then reads it again.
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

// Each opening has its number: one given up on the way (another tab, a photo,
// « Éteindre »), then asked again, must not touch the newer one. Its error used
// to replace the camera with the home screen (the user's iPhone, 2026-12-24).
let liveTurn = 0
async function backToLive() {
  const turn = ++liveTurn
  const current = () => mode === 'live' && turn === liveTurn
  const fromHome = !$('intro').hidden
  log(mode === 'intro' ? 'ouverture de la caméra' : 'retour à la caméra')
  leaveHome()
  openingFromHome = fromHome
  setFromHistory(false)
  photoGen++
  note(PHOTO_KEY, false)
  setMode('live')
  // The frozen image stays shown until the camera is ready (at the right
  // zoom): no black frame or framing jump.
  rotateBtn.hidden = true
  photoBitmap?.close()
  photoBitmap = null
  frozenBitmap?.close()
  frozenBitmap = null
  // The furigana of the photo or frozen image no longer apply to the video, nor
  // its panel (that of a touched bubble used to stay open).
  closeSheet(false)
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
    // Given up: no play() on an empty video, WebKit keeps it waiting and
    // aborts it when the next stream comes.
    if (!current()) return
    await video.play()
  } catch (e) {
    if (!current()) return
    releaseStill()
    stopCamera() // its stream may be there already
    setMode('off')
    freezeBtn.textContent = 'Caméra'
    freezeBtn.classList.add('on')
    lastError = `Caméra : ${e instanceof Error ? e.message : e}`
    setStatus('')
    const err = $('intro-error')
    err.hidden = false
    err.textContent = `Impossible d\u2019ouvrir la caméra : ${(e instanceof Error ? e.message : String(e)).replace(/\.$/, '')}. Vérifie que Safari a le droit d\u2019utiliser la caméra.`
    return
  }
  if (!current()) return
  openingFromHome = false
  syncHome()
  // Fade from the frozen image to the video (already sharp and at the right zoom).
  const fade = ++stillFade
  still.style.transition = 'opacity 0.25s ease'
  still.style.opacity = '0'
  setTimeout(() => {
    still.style.transition = ''
    still.style.opacity = ''
    if (fade === stillFade && mode === 'live') releaseStill()
  }, 260)
  setStatus(env.ocrInitMs || ocrFailed ? '' : 'Chargement des modèles…')
  void loop()
}
let stillFade = 0
function showStill() {
  stillFade++ // a running fade must not remove the new image
  still.style.transition = ''
  still.style.opacity = ''
  still.hidden = false
}

$('start').addEventListener('click', () => {
  if (mode === 'intro' || mode === 'off') void backToLive()
})

let lastFreezeClick = 0
freezeBtn.addEventListener('click', async () => {
  // Fast double tap: keep only the first.
  const now = performance.now()
  if (now - lastFreezeClick < 500) return
  lastFreezeClick = now
  if (mode === 'live') {
    // Camera not ready yet (its image is still hidden): nothing to freeze, and
    // the start would be lost.
    if (!cameraLive() || !video.videoWidth || !liveTrack) return
    const how = freezeFrame()
    // On a frozen image, take the time to read at a better resolution.
    while (busy) await new Promise((r) => setTimeout(r, 50))
    // Held image already read: nothing to read again.
    if (how === 'held' && scene && scene.src.el === frozenBitmap) return
    // Wait for the frozen image's bitmap (a few milliseconds).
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

// The messages of the home screen (camera refused, photo or app closed by the
// iPhone) have been seen once she goes on.
function leaveHome() {
  $('intro-error').hidden = true
  $('crash').hidden = true
}

// Taking a photo opens the iOS camera over the app. With the
// live camera open, it gave a black screen: we stop it before
// opening the picker (except from a photo, where it already is), and we
// note that the picker is open to explain a possible reload.
function startPicking() {
  note(PICKING_KEY, true)
  // The iOS camera needs ours really stopped, parked included.
  stopParked()
  if (mode === 'picking') return
  if (mode === 'live' || mode === 'frozen') {
    setMode('picking')
    stopCamera()
    freezeBtn.textContent = 'Caméra'
    freezeBtn.classList.add('on')
  }
  // Free the displayed image. The OCR stays loaded: restarting it for each
  // photo made memory (WebGPU) climb until the page closed.
  releaseStill()
  scene = null
  draw()
}

function cancelPicking() {
  note(PICKING_KEY, false)
  // From the home screen: it stayed there.
  if (mode === 'intro' || mode === 'off') return
  // Otherwise back to the camera (the previous image was freed).
  if (mode === 'picking' || (mode === 'photo' && !photoBitmap)) toCamera()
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
  // Picker closed without a photo: go back where we were.
  input.addEventListener('cancel', cancelPicking)
}

// The page was reloaded while taking or reading a photo: say so.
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
  // storage unavailable
}

// Crash at the last opening: say so right on the home screen, with a
// report to copy (the journal of the last steps, kept on the phone).
if (crash) {
  // The older photo message would say the same thing, less precisely.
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

function onSettingsChange(next: Settings) {
  const prev = settings
  settings = next
  // Other lens: reopen the camera if it is running; a parked one is dropped.
  if (prev.lens !== settings.lens) stopParked()
  if (prev.lens !== settings.lens && cameraLive()) {
    stopCamera()
    void startCamera()
  }
  if (prev.known !== settings.known) {
    known = knownKanji(settings.known)
    layoutKey = null // the furigana to show change, and so does the room they take
    refreshSheet()
  }
  if (masterySig() !== masteredSig) onMastery()
  // Changing the model requires restarting the OCR worker (furigana shown stay).
  if (prev.model !== settings.model || prev.backend !== settings.backend) {
    setStatus('Chargement du modèle…')
    startOcrWorker()
  }
  draw()
}
settingsStore.subscribe((s) => {
  if (s !== settings) onSettingsChange(s)
})

// ---------- Word tapped on the page ----------
// Tapping a kanji with furigana (or its furigana) opens the word sheet (reading,
// meanings, JLPT, its kanji) over the page, and the bubble's text in the panel
// underneath, as « Texte de la bulle » did in the prototype.
let wordSeq = 0

// Tapped character: text zone and position of the character in its line.
function charAt(x0t: number, y0t: number): { p: Placed; b: Bubble; idx: number } | null {
  let x = x0t
  let y = y0t
  for (const b of bubbles) {
    for (const p of b.members) {
      const vertical = b.vertical && p.orient !== 'h'
      const r = p.r
      // Slanted line: the tapped point, mapped back into its upright box.
      if (p.bend) ({ x, y } = unbendPoint(p.bend, x0t, y0t))
      else ({ x, y } = { x: x0t, y: y0t })
      // Furigana are to the right of a column, above a row: tapping them counts too.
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

// The word last touched on the page (asked 2026-12-21: nothing showed which
// word had been touched): its characters are highlighted on the page, and its
// line in the panel. id: its key in the Carnet, once looked up.
// opened: the page was opened on it (« Voir la page »).
let touched: { p: Placed; from: number; to: number; id?: string; opened?: boolean } | null = null

// Returns true if the tap falls on a word with furigana (its sheet opens).
// In a tight bubble the word is only marked: the panel lists its words.
function showWordAt(x: number, y: number): boolean {
  if (!scene) return false
  const hit = charAt(x, y)
  if (!hit) return false
  const tokens = scene.tokens[hit.p.i] ?? []
  const tk = tokens.find((t) => hit.idx >= t.start && hit.idx < t.start + [...t.surface].length)
  if (!tk || !hasKanji(tk.surface) || isKnown(tk.surface)) return false
  const mine = ++wordSeq
  const mark = { p: hit.p, from: tk.start, to: tk.start + [...tk.surface].length, id: undefined as string | undefined }
  touched = mark
  const tight = hit.b.tight
  if (!tight) openSheet(hit.b, x, y)
  // Kept with the word if it is saved: its sentence in running text, else its bubble.
  const context = (hit.b.sentences?.find((s) => s.range?.some((r) => r.p === hit.p && hit.idx >= r.from && hit.idx < r.to)) ?? hit.b).text
  lookupWords(tokens)
    .then((words) => {
      if (mine !== wordSeq) return
      const w = words.find((w) => hit.idx >= w.start && hit.idx < w.start + w.len)
      if (w) Object.assign(mark, { from: w.start, to: w.start + w.len, id: wordId(w.lemma, w.reading) })
      draw()
      markTouched()
      if (tight) return
      openWordSheet(w ? { word: w.lemma, reading: w.reading, senses: w.senses, context, ...page() } : { word: tk.surface, reading: kataToHira(tk.reading), senses: [], context, ...page() })
    })
    .catch(() => {
      if (mine === wordSeq && !tight) openWordSheet({ word: tk.surface, reading: kataToHira(tk.reading), senses: [], context, ...page() })
    })
  draw()
  return !tight
}

// Once its sheet is closed, the word is no longer marked (asked 2026-12-21).
let sheetsOpen = false
sheets.subscribe((list) => {
  const open = list.length > 0
  if (sheetsOpen && !open) {
    touched = null
    sheetText.querySelectorAll('.words li.touched').forEach((li) => li.classList.remove('touched'))
    draw()
  }
  sheetsOpen = open
})

// The touched word's line in the panel: highlighted and scrolled into view.
function markTouched() {
  let first = true
  sheetText.querySelectorAll<HTMLElement>('.words li[data-id]').forEach((li) => {
    // The word touched, else what is searched (for a kanji, every word with it).
    const it = touched && (touched.id || !touched.opened) ? !!touched.id && li.dataset.id === touched.id : li.dataset.hit !== undefined
    const on = it && (!li.closest('.entry') || li.closest('.entry.focus') !== null || sheetMode === 'tap')
    li.classList.toggle('touched', on)
    if (on && first) {
      first = false
      li.scrollIntoView({ block: 'nearest' })
    }
  })
  // What is searched stays in view in the text, before its word's line.
  if (searched && (!touched || touched.opened)) sheetText.querySelector(sheetMode === 'auto' ? '.entry.focus mark' : 'mark')?.scrollIntoView({ block: 'nearest' })
}

// Highlight behind the touched word's characters, and the text searched.
function drawTouched(ctx: CanvasRenderingContext2D) {
  searched?.found.forEach((f, i) => f.pieces.forEach((q) => drawWordBox(ctx, q, i === 0 && !touched)))
  if (touched) drawWordBox(ctx, touched, true)
}
function drawWordBox(ctx: CanvasRenderingContext2D, touched: { p: Placed; from: number; to: number }, outline: boolean) {
  const p = touched.p
  const b = placed.includes(p) && bubbles.find((b) => b.members.includes(p))
  if (!b) return
  const v = b.vertical && p.orient !== 'h'
  const cell = (v ? p.r.h : p.r.w) / Math.max(1, p.n)
  const pad = 2
  const r = v
    ? { x: p.r.x - pad, y: p.r.y + touched.from * cell - pad, w: p.r.w + 2 * pad, h: (touched.to - touched.from) * cell + 2 * pad }
    : { x: p.r.x + touched.from * cell - pad, y: p.r.y - pad, w: (touched.to - touched.from) * cell + 2 * pad, h: p.r.h + 2 * pad }
  ctx.save()
  if (p.bend) {
    // Slanted line: the box follows the line at the word's place.
    const q = bendPoint(p.bend, r.x + r.w / 2, r.y + r.h / 2)
    ctx.translate(q.x, q.y)
    ctx.rotate(q.rot)
    ctx.translate(-r.w / 2, -r.h / 2)
    r.x = 0
    r.y = 0
  }
  ctx.fillStyle = 'rgba(184, 58, 42, 0.28)'
  ctx.strokeStyle = RED
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.roundRect(r.x, r.y, r.w, r.h, 4)
  ctx.fill()
  if (outline) ctx.stroke()
  ctx.restore()
}

// Tapping a word with furigana opens its sheet; tapping a bubble opens its
// text at the bottom; tapping elsewhere closes.
$('stage').addEventListener('click', (e) => {
  if (suppressClick) return
  const t = e.target as HTMLElement
  if (t !== video && t !== still && t.id !== 'stage') return
  const rect = overlay.getBoundingClientRect()
  const x = e.clientX - rect.left
  const y = e.clientY - rect.top
  const p = fromScreen({ x, y, w: 0, h: 0 })
  const before = touched
  if (!trackingLost && showWordAt(p.x, p.y)) return
  if (touched === before) touched = null
  const hit = trackingLost ? null : charAt(p.x, p.y)
  const b = hit?.b.sentences ? hit.b : trackingLost ? null : bubbleAt(p.x, p.y)
  if (b) openSheet(b, p.x, p.y)
  else if (!sheet.hidden) closeSheet()
})
$('sheet-close').addEventListener('click', () => closeSheet())

// Rotation or resize: live, the video dimensions
// change and the previous read no longer fits; forget it and read again.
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

// Test helpers (in development, or test build: VITE_TEST=1 npm run build).
if (import.meta.env.DEV || import.meta.env.VITE_TEST) {
  Object.assign(window, {
    __found: () => searched?.found.map((f) => ({ bubble: f.b.text, pieces: f.pieces.map((q) => ({ text: [...(scene?.items[q.p.i].text ?? '')].slice(q.from, q.to).join(''), r: q.p.r })) })) ?? [],
    __runs: () => runs,
    __passages: () => get(scans).map((e) => passages(e).map((x) => x.text)),
    __touched: () => touched && { text: scene?.items[touched.p.i].text, from: touched.from, to: touched.to, id: touched.id },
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
    // Text boxes and bubble numbers on screen: test 7 checks that no number covers text.
    __badges: () => ({
      badges: lastBadges.slice(0, lastBubbleBadges),
      texts: bubbles.flatMap((b) => b.members.map((p) => { const r = toScreen(p.r); return { x: r.x, y: r.y, w: r.w, h: r.h, tight: b.tight } })),
    }),
    __sentences: () => tightBubbles.map((b) => ({ num: b.num, text: b.text, spans: b.spans?.map((r) => [r.x, r.y, r.w, r.h].map(Math.round)) })),
    __blocks: () => bubbles.filter((b) => b.sentences).map((b) => ({ vertical: b.vertical, lines: b.members.length, breaks: b.members.filter((p) => b.breaks?.has(p)).map((p) => scene?.items[p.i].text) })),
    __raw: () => scene?.items.map((it, i) => [i, it.text.slice(0, 12), Math.round(it.box.x), Math.round(it.box.y), Math.round(it.box.width), Math.round(it.box.height), +it.confidence.toFixed(2), it.walls ?? [], it.ink ? [it.ink.x, it.ink.y, it.ink.width, it.ink.height].map(Math.round) : null, !!it.facing]),
    __shiori: () => ({ still: still_, mode, running, busy, trackingLost, view, hold: !!hold, sinceMotion: performance.now() - lastMotionAt, sinceRead: performance.now() - lastReadAt, scene: !!scene, ref: !!scene?.ref }),
  })
}

provideScanner({
  pause,
  resume,
  onMode: (f) => {
    modeListeners.push(f)
    f(mode)
  },
  metrics: metricsRows,
  report,
  lastText: () => lastText,
  jmdictDate: dictDate,
  openScan,
  onOrigin: (f) => {
    originListeners.push(f)
    f(fromHistory)
  },
  onShown: (f) => {
    shownListeners.push(f)
    f(shownScan)
  },
  onLeave: (f) => {
    leaveListeners.push(f)
  },
  onFix: (f) => {
    fixListeners.push(f)
  },
  fix: fixApi,
  passages,
  onLoading: (f) => {
    loadingListeners.push(f)
    f(loading)
  },
  tokenize: async (texts) => {
    try {
      await langReady
      return await segment(texts)
    } catch {
      return []
    }
  },
})
