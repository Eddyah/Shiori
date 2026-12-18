import './style.css'
import { hasKanji, splitFurigana } from './kana'
import type { Backend, LangResponse, ModelId, OcrItem, OcrResponse, Token } from './protocol'

// ---------- Éléments ----------
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const video = $<HTMLVideoElement>('video')
const still = $<HTMLCanvasElement>('still')
const overlay = $<HTMLCanvasElement>('overlay')
const statusEl = $('status')
const panel = $('panel')
const bar = $('bar')
const freezeBtn = $<HTMLButtonElement>('freeze')
const sel = {
  model: $<HTMLSelectElement>('set-model'),
  res: $<HTMLSelectElement>('set-res'),
  interval: $<HTMLSelectElement>('set-interval'),
  backend: $<HTMLSelectElement>('set-backend'),
  boxes: $<HTMLInputElement>('set-boxes'),
}

// ---------- Réglages, gardés sur le téléphone ----------
type Settings = { model: ModelId; res: number; interval: number; backend: Backend; boxes: boolean }
const DEFAULTS: Settings = { model: 'v6-small', res: 960, interval: 1000, backend: 'auto', boxes: false }
let settings: Settings = { ...DEFAULTS }
try {
  settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('toumei-proto') ?? '{}') }
} catch {
  // réglages par défaut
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
    const key = 'shiori-reloaded-for'
    if (sessionStorage.getItem(key) === version) return
    sessionStorage.setItem(key, version)
    const url = new URL(location.href)
    url.searchParams.set('v', version.slice(0, 7))
    location.replace(url.href)
  } catch {
    // hors ligne : on garde la version actuelle
  }
}
void checkForUpdate()
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void checkForUpdate()
})

// ---------- Mesures ----------
type Run = { key: string; capture: number; ocr: number; lang: number; total: number; chars: number; items: number }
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
    ['OCR, médiane (90 % sous)', cur.length ? `${ms(median(cur.map((r) => r.ocr)))} (${ms(p90(cur.map((r) => r.ocr)))})` : '—'],
    ['Mots et lectures, médiane', cur.length ? ms(median(cur.map((r) => r.lang))) : '—'],
    ['Capture de l\u2019image, médiane', cur.length ? ms(median(cur.map((r) => r.capture))) : '—'],
    ['Total par lecture, médiane', cur.length ? ms(median(cur.map((r) => r.total))) : '—'],
    ['Dernière lecture', last ? `${ms(last.total)}, ${last.items} zones, ${last.chars} caractères` : '—'],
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
  if (lastError) lines.push('', `Dernière erreur : ${lastError}`)
  lines.push('', 'Dernier texte lu :', lastText)
  return lines.filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n')
}

// ---------- Workers ----------
let ocrWorker: Worker
let ocrReady: Promise<void>
let pendingOcr = new Map<number, (r: { ms: number; items: OcrItem[] }) => void>()

function startOcrWorker() {
  ocrWorker?.terminate()
  pendingOcr.forEach((resolve) => resolve({ ms: 0, items: [] }))
  pendingOcr = new Map()
  env.ocrInitMs = 0
  env.providers = ''
  ocrWorker = new Worker(new URL('./ocr.worker.ts', import.meta.url), { type: 'module' })
  ocrReady = new Promise((resolve, reject) => {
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
        renderMetrics()
        resolve()
      } else if (m.type === 'result') {
        pendingOcr.get(m.id)?.({ ms: m.ms, items: m.items })
        pendingOcr.delete(m.id)
      } else if (m.type === 'error') {
        lastError = `OCR : ${m.message}`
        renderMetrics()
        if (m.id === undefined) reject(new Error(m.message))
        else {
          pendingOcr.get(m.id)?.({ ms: 0, items: [] })
          pendingOcr.delete(m.id)
        }
      }
    }
  })
  ocrWorker.postMessage({ type: 'init', model: settings.model, backend: settings.backend })
}

const langWorker = new Worker(new URL('./lang.worker.ts', import.meta.url), { type: 'module' })
const pendingLang = new Map<number, (r: { ms: number; tokens: Token[][] }) => void>()
const langReady = new Promise<void>((resolve) => {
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
      if (m.id !== undefined) {
        pendingLang.get(m.id)?.({ ms: 0, tokens: [] })
        pendingLang.delete(m.id)
      }
    }
  }
})

let seq = 0
const runOcr = (bitmap: ImageBitmap) =>
  new Promise<{ ms: number; items: OcrItem[] }>((resolve) => {
    const id = ++seq
    pendingOcr.set(id, resolve)
    ocrWorker.postMessage({ type: 'run', id, bitmap }, [bitmap])
  })
const runLang = (texts: string[]) =>
  new Promise<{ ms: number; tokens: Token[][] }>((resolve) => {
    const id = ++seq
    pendingLang.set(id, resolve)
    langWorker.postMessage({ type: 'tokenize', id, texts })
  })

// ---------- Source de l'image et correspondance avec l'écran ----------
type Source = { el: CanvasImageSource; w: number; h: number; fit: 'cover' | 'contain' }
let mode: 'live' | 'frozen' | 'photo' = 'live'
let photoBitmap: ImageBitmap | null = null

function currentSource(): Source | null {
  if (mode === 'photo' && photoBitmap) return { el: photoBitmap, w: photoBitmap.width, h: photoBitmap.height, fit: 'contain' }
  if (video.videoWidth) return { el: video, w: video.videoWidth, h: video.videoHeight, fit: 'cover' }
  return null
}

// Passe des coordonnées de l'image source aux coordonnées de l'écran.
function mapper(src: Source) {
  const dw = overlay.clientWidth
  const dh = overlay.clientHeight
  const scale = src.fit === 'cover' ? Math.max(dw / src.w, dh / src.h) : Math.min(dw / src.w, dh / src.h)
  const ox = (dw - src.w * scale) / 2
  const oy = (dh - src.h * scale) / 2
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

function drawStill() {
  if (mode !== 'photo' || !photoBitmap) return
  const ctx = sizeCanvas(still)
  const src = currentSource()!
  const m = mapper(src)
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, still.clientWidth, still.clientHeight)
  ctx.drawImage(photoBitmap, m.x(0), m.y(0), src.w * m.scale, src.h * m.scale)
}

// ---------- Dessin des furigana ----------
type Scene = { src: Source; ratio: number; items: OcrItem[]; tokens: Token[][] }
let scene: Scene | null = null

function draw() {
  const ctx = sizeCanvas(overlay)
  ctx.clearRect(0, 0, overlay.clientWidth, overlay.clientHeight)
  if (!scene) return
  const m = mapper(scene.src)
  const k = scene.ratio // de l'image envoyée à l'OCR vers l'image source
  scene.items.forEach((item, i) => {
    const text = item.text
    const n = [...text].length
    if (!n) return
    const bx = m.x(item.box.x * k)
    const by = m.y(item.box.y * k)
    const bw = item.box.width * k * m.scale
    const bh = item.box.height * k * m.scale
    const vertical = n > 1 && bh > bw * 1.4
    if (settings.boxes) {
      ctx.strokeStyle = 'rgba(232, 84, 58, 0.8)'
      ctx.lineWidth = 1
      ctx.strokeRect(bx, by, bw, bh)
    }
    const cell = vertical ? bh / n : bw / n // taille d'un caractère à l'écran
    const thick = vertical ? bw : bh
    const size = Math.max(10, Math.min(26, Math.min(cell, thick) * 0.55))
    ctx.font = `600 ${size}px "Hiragino Sans", system-ui, sans-serif`
    ctx.lineJoin = 'round'
    ctx.lineWidth = Math.max(2.5, size * 0.28)
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)'
    ctx.fillStyle = '#fff6c8'
    for (const tk of scene!.tokens[i] ?? []) {
      if (!hasKanji(tk.surface)) continue
      for (const seg of splitFurigana(tk.surface, tk.reading)) {
        if (!seg.ruby) continue
        const from = tk.start + seg.start
        const len = [...seg.text].length
        if (vertical) {
          const chars = [...seg.ruby]
          const y0 = by + from * cell
          const span = len * cell
          const step = Math.min(size * 1.05, span / chars.length)
          const top = y0 + (span - step * chars.length) / 2
          const x = bx + bw + size * 0.15
          ctx.textAlign = 'left'
          ctx.textBaseline = 'top'
          chars.forEach((c, j) => {
            ctx.strokeText(c, x, top + j * step)
            ctx.fillText(c, x, top + j * step)
          })
        } else {
          const cx = bx + (from + len / 2) * cell
          const maxW = Math.max(len * cell * 1.25, size * 1.2)
          ctx.textAlign = 'center'
          ctx.textBaseline = 'bottom'
          ctx.strokeText(seg.ruby, cx, by - 1, maxW)
          ctx.fillText(seg.ruby, cx, by - 1, maxW)
        }
      }
    }
  })
}

// ---------- Boucle de lecture ----------
let busy = false
let running = false

async function processOnce(maxSide: number) {
  const src = currentSource()
  if (!src || busy) return
  busy = true
  try {
    const t0 = performance.now()
    const s = Math.min(1, maxSide / Math.max(src.w, src.h))
    const w = Math.round(src.w * s)
    const h = Math.round(src.h * s)
    const bitmap = await createImageBitmap(src.el as ImageBitmapSource, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' })
    const capture = performance.now() - t0
    await ocrReady
    const ocr = await runOcr(bitmap)
    await langReady
    const lang = await runLang(ocr.items.map((it) => it.text))
    if (mode === 'live' || src.el === currentSource()?.el) {
      scene = { src, ratio: src.w / w, items: ocr.items, tokens: lang.tokens }
      draw()
    }
    const total = performance.now() - t0
    lastText = ocr.items.map((it) => it.text).join('\n')
    runs.push({
      key: settingsKey(),
      capture: Math.round(capture),
      ocr: ocr.ms,
      lang: lang.ms,
      total: Math.round(total),
      chars: ocr.items.reduce((a, it) => a + [...it.text].length, 0),
      items: ocr.items.length,
    })
    if (runs.length > 500) runs.shift()
    renderMetrics()
    setStatus(`${Math.round(total)} ms · ${ocr.items.length} zones`)
  } catch (e) {
    lastError = e instanceof Error ? e.message : String(e)
    renderMetrics()
  } finally {
    busy = false
  }
}

async function loop() {
  if (running) return
  running = true
  while (mode === 'live') {
    const t = performance.now()
    await processOnce(settings.res)
    const wait = settings.interval - (performance.now() - t)
    await new Promise((r) => setTimeout(r, Math.max(30, wait)))
  }
  running = false
}

// ---------- Caméra et photo ----------
async function startCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
  })
  video.srcObject = stream
  await video.play()
  const t = stream.getVideoTracks()[0]?.getSettings()
  env.camera = t ? `${t.width}×${t.height}` : ''
}

function showApp() {
  $('intro').hidden = true
  bar.hidden = false
  renderMetrics()
}

async function openPhoto(file: File) {
  photoBitmap?.close()
  photoBitmap = await createImageBitmap(file)
  mode = 'photo'
  video.pause()
  still.hidden = false
  freezeBtn.textContent = 'Caméra'
  freezeBtn.classList.add('on')
  scene = null
  draw()
  drawStill()
  showApp()
  setStatus('Lecture de la photo…')
  while (busy) await new Promise((r) => setTimeout(r, 50))
  await processOnce(Math.max(settings.res, 1600))
}

async function backToLive() {
  mode = 'live'
  still.hidden = true
  freezeBtn.textContent = 'Figer'
  freezeBtn.classList.remove('on')
  if (!video.srcObject) {
    try {
      await startCamera()
    } catch (e) {
      lastError = `Caméra : ${e instanceof Error ? e.message : e}`
      renderMetrics()
      return
    }
  }
  await video.play()
  loop()
}

$('start').addEventListener('click', async () => {
  try {
    await startCamera()
    showApp()
    setStatus('Chargement des modèles…')
    loop()
  } catch (e) {
    const err = $('intro-error')
    err.hidden = false
    err.textContent = `Impossible d'ouvrir la caméra : ${e instanceof Error ? e.message : e}. Vérifie que Safari a le droit d'utiliser la caméra.`
  }
})

freezeBtn.addEventListener('click', async () => {
  if (mode === 'live') {
    mode = 'frozen'
    video.pause()
    freezeBtn.textContent = 'Reprendre'
    freezeBtn.classList.add('on')
    // Sur une image figée, on prend le temps de lire en meilleure résolution.
    while (busy) await new Promise((r) => setTimeout(r, 50))
    setStatus('Lecture de l\u2019image figée…')
    await processOnce(Math.max(settings.res, 1280))
  } else {
    await backToLive()
  }
})

for (const id of ['photo', 'photo-intro']) {
  $<HTMLInputElement>(id).addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (file) openPhoto(file)
  })
}

$('toggle-panel').addEventListener('click', () => {
  panel.hidden = !panel.hidden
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

function onSettingsChange() {
  const prev = { ...settings }
  settings = {
    model: sel.model.value as ModelId,
    res: Number(sel.res.value),
    interval: Number(sel.interval.value),
    backend: sel.backend.value as Backend,
    boxes: sel.boxes.checked,
  }
  saveSettings()
  if (prev.model !== settings.model || prev.backend !== settings.backend) {
    setStatus('Chargement du modèle…')
    startOcrWorker()
  }
  draw()
  renderMetrics()
}
Object.values(sel).forEach((el) => el.addEventListener('change', onSettingsChange))

addEventListener('resize', () => {
  drawStill()
  draw()
})

startOcrWorker()
