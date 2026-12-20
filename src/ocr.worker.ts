// Worker de lecture du texte (OCR) avec PaddleOCR.
// Il tourne à part pour que l'image de la caméra reste fluide.
import { ort } from './ort-setup'
import { appBase } from './base'
import {
  MODEL_BASE_URL,
  PaddleOcrService,
  V5_MOBILE_MODEL,
  V6_SMALL_MODEL,
  V6_TINY_MODEL,
  isWebGpuAvailable,
} from 'ppu-paddle-ocr/web'
import type { Box, ModelId, OcrItem, OcrRequest, OcrResponse } from './protocol'
import { background, inkBox, wallBetween } from './ink'
import { localSkew } from './deskew'

const PRESETS: Record<ModelId, { detection: string; recognition: string; charactersDictionary: string }> = {
  'v6-tiny': V6_TINY_MODEL,
  'v6-small': V6_SMALL_MODEL,
  'v5-mobile': V5_MOBILE_MODEL,
}

// Mesure de la mémoire GPU (développement seulement) : tampons vivants et pipelines.
const gpuStat = { bytes: 0, peak: 0, buffers: 0, pipelines: 0 }
if (import.meta.env.DEV) (globalThis as { __recShapes?: Set<string> }).__recShapes = new Set()
if (import.meta.env.DEV && typeof GPUDevice !== 'undefined') {
  const live = new Map<GPUBuffer, number>()
  const create = GPUDevice.prototype.createBuffer
  GPUDevice.prototype.createBuffer = function (desc: GPUBufferDescriptor) {
    const b = create.call(this, desc)
    live.set(b, desc.size)
    gpuStat.bytes += desc.size
    gpuStat.buffers = live.size
    gpuStat.peak = Math.max(gpuStat.peak, gpuStat.bytes)
    return b
  }
  const destroy = GPUBuffer.prototype.destroy
  GPUBuffer.prototype.destroy = function () {
    const n = live.get(this)
    if (n !== undefined) {
      live.delete(this)
      gpuStat.bytes -= n
      gpuStat.buffers = live.size
    }
    return destroy.call(this)
  }
  for (const name of ['createComputePipeline', 'createComputePipelineAsync'] as const) {
    const f = GPUDevice.prototype[name] as (...a: unknown[]) => unknown
    ;(GPUDevice.prototype as unknown as Record<string, unknown>)[name] = function (this: GPUDevice, ...a: unknown[]) {
      gpuStat.pipelines++
      return f.apply(this, a)
    }
  }
}

// Appareil WebGPU créé par ONNX Runtime : gardé pour le détruire avant que
// le worker soit remplacé (sinon iOS peut garder sa mémoire un moment).
const devices: GPUDevice[] = []
if (typeof GPUAdapter !== 'undefined') {
  const request = GPUAdapter.prototype.requestDevice
  GPUAdapter.prototype.requestDevice = async function (this: GPUAdapter, desc?: GPUDeviceDescriptor) {
    const d = await request.call(this, desc)
    devices.push(d)
    return d
  }
}

let service: PaddleOcrService | null = null
let canvas: OffscreenCanvas | null = null

const post = (msg: OcrResponse) => self.postMessage(msg)

// Utilise les modèles servis par l'app quand ils existent, sinon ceux de Hugging Face.
// Avec WebGPU, on prend la version .onnx du modèle quand l'app la sert :
// les fichiers .ort sont optimisés pour le processeur et WebGPU les refuse.
type Manifest = { files?: string[]; onnx?: Partial<Record<ModelId, { detection: string; recognition: string }>> }

async function modelUrls(model: ModelId, webgpu: boolean) {
  const base = new URL('models/', appBase).href
  let manifest: Manifest = {}
  // Deux essais : sans liste, l'app retéléchargerait 30 Mo depuis Hugging Face
  // et passerait en WebAssembly.
  for (let attempt = 0; attempt < 2 && !manifest.files; attempt++) {
    try {
      const res = await fetch(base + 'manifest.json', { cache: 'no-store' })
      if (res.ok) manifest = await res.json()
    } catch {
      // nouvel essai, puis Hugging Face
    }
  }
  const local = manifest.files ?? []
  const preset = { ...PRESETS[model] }
  const alt = webgpu ? manifest.onnx?.[model] : undefined
  if (alt && local.includes(alt.detection) && local.includes(alt.recognition)) {
    preset.detection = `${MODEL_BASE_URL}/${alt.detection}`
    preset.recognition = `${MODEL_BASE_URL}/${alt.recognition}`
  }
  const pick = (url: string) => {
    const rel = url.slice(MODEL_BASE_URL.length + 1)
    return local.includes(rel) ? base + rel : url
  }
  const urls = {
    detection: pick(preset.detection),
    recognition: pick(preset.recognition),
    charactersDictionary: pick(preset.charactersDictionary),
  }
  const isLocal = Object.values(urls).every((u) => u.startsWith(base))
  return { urls, isLocal }
}

async function init(model: ModelId, backend: 'auto' | 'wasm') {
  const t0 = performance.now()
  const webgpuAvailable = await isWebGpuAvailable()
  const providers = backend === 'wasm' || !webgpuAvailable ? ['wasm'] : ['webgpu', 'wasm']
  const { urls, isLocal } = await modelUrls(model, providers[0] === 'webgpu')
  let fallback: string | null = null
  service = new PaddleOcrService({
    model: urls,
    // Par défaut, la détection réduit l'image à 960 px : les petits caractères d'une
    // page entière disparaissent. On garde la taille envoyée (le réglage « Résolution »).
    detection: { maxSideLength: 1920 },
    // Lots de 4 lignes au plus (et LOT_WIDTH, vite.config.ts) : moins de mémoire au pic.
    recognition: { recBatchSize: 4, charactersDictionary: [] }, // dictionnaire rempli au chargement
    session: {
      executionProviders: providers,
      graphOptimizationLevel: 'all',
      onSessionFallback: (e: unknown) => {
        fallback = e instanceof Error ? e.message : String(e)
      },
    },
  })
  await service.initialize()
  patchDetectionThreshold()
  post({
    type: 'ready',
    initMs: Math.round(performance.now() - t0),
    webgpuAvailable,
    providers: `${fallback ? 'wasm (repli)' : providers.join(' + ')} · modèles .${urls.detection.split('.').pop()}`,
    fallback,
    localModels: isLocal,
    crossOriginIsolated: self.crossOriginIsolated === true,
  })
  void ort
}

// Repérage du texte des grandes images (photo, image figée) : au plus
// 1 million de pixels, comme une lecture de la caméra en 1280 × 720. Passer
// une photo de 1920 px d'un bloc dans le modèle de détection demandait au GPU
// environ trois fois plus de mémoire et iOS fermait la page. La lecture des
// caractères, elle, se fait toujours sur l'image entière : les petits signes
// restent nets. (Essayé aussi : détecter par morceaux. Moins bon, le modèle
// voit les lignes plus épaisses et colle les colonnes voisines.)
let DETECT_MAX_PIXELS = 1_000_000
let DETECT_THRESH = 50 // sur 255 (probabilité ≈ 0,2)
let lastDetect = ''

// Seuil de la carte de probabilité du modèle de détection. ppu-paddle-ocr
// garde tout pixel au-dessus de 0, ce qui gonfle chaque ligne et colle les
// colonnes voisines.
function patchDetectionThreshold() {
  type Det = { postprocessWithCanvasNative: (canvas: OffscreenCanvas, ...rest: unknown[]) => unknown }
  const det = (service as unknown as { detector: Det | null }).detector
  if (!det || DETECT_THRESH <= 0) return
  const orig = det.postprocessWithCanvasNative
  det.postprocessWithCanvasNative = function (canvas: OffscreenCanvas, ...rest: unknown[]) {
    const ctx = canvas.getContext('2d')
    if (ctx) {
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
      const d = img.data
      for (let i = 0; i < d.length; i += 4) {
        if (d[i] <= DETECT_THRESH) d[i] = d[i + 1] = d[i + 2] = 0
      }
      ctx.putImageData(img, 0, 0)
    }
    return orig.call(this, canvas, ...rest)
  }
}

function setDetectionSize(w: number, h: number) {
  const det = (service as unknown as { detector: { options: { maxSideLength: number } } | null }).detector
  if (!det) return
  const s = Math.min(1, Math.sqrt(DETECT_MAX_PIXELS / (w * h)))
  det.options.maxSideLength = Math.min(1920, Math.floor(Math.max(w, h) * s))
  lastDetect = `${Math.round(w * s)}×${Math.round(h * s)}`
}

// Boîte de l'encre d'une ligne, en pixels de l'image lue (mêmes repères que box).
function findInk(ctx: OffscreenCanvasRenderingContext2D, text: string, box: Box): Box | undefined {
  const x = Math.max(0, Math.floor(box.x))
  const y = Math.max(0, Math.floor(box.y))
  const w = Math.min(ctx.canvas.width - x, Math.ceil(box.width))
  const h = Math.min(ctx.canvas.height - y, Math.ceil(box.height))
  if (w < 3 || h < 3) return undefined
  const n = [...text].length
  const vertical = n < 2 ? null : h > w * 1.4
  try {
    const r = inkBox(ctx.getImageData(x, y, w, h).data, w, h, vertical)
    return r ? { x: x + r.x, y: y + r.y, width: r.w, height: r.h } : undefined
  } catch {
    return undefined
  }
}

// Pour chaque paire de lignes voisines et de même sens, cherche un trait qui
// les sépare (bord de bulle, de case, ou pli d'une page voisine) : deux
// colonnes ainsi séparées ne sont pas dans la même bulle.
function findWalls(ctx: OffscreenCanvasRenderingContext2D, items: OcrItem[]) {
  const rect = (it: OcrItem) => it.ink ?? it.box
  const orient = (it: OcrItem) => {
    const n = [...it.text].length
    const b = it.box
    return n < 2 ? '?' : b.height > b.width * 1.4 ? 'v' : 'h'
  }
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const oa = orient(items[i])
      const ob = orient(items[j])
      if (oa !== '?' && ob !== '?' && oa !== ob) continue
      const vertical = oa !== 'h' && ob !== 'h'
      const A = rect(items[i])
      const B = rect(items[j])
      const thick = vertical ? Math.max(Math.min(A.width, A.height), Math.min(B.width, B.height)) : Math.max(A.height, B.height)
      let x: number, y: number, w: number, h: number
      if (vertical) {
        const [L, R] = A.x <= B.x ? [A, B] : [B, A]
        x = L.x + L.width
        w = R.x - x
        y = Math.max(A.y, B.y)
        h = Math.min(A.y + A.height, B.y + B.height) - y
      } else {
        const [T, U] = A.y <= B.y ? [A, B] : [B, A]
        y = T.y + T.height
        h = U.y - y
        x = Math.max(A.x, B.x)
        w = Math.min(A.x + A.width, B.x + B.width) - x
      }
      // Seulement les voisines assez proches pour être regroupées, avec une bande entre elles.
      const gap = vertical ? w : h
      if (gap < 2 || gap > thick * 2 || (vertical ? h : w) < 4) continue
      try {
        const data = ctx.getImageData(Math.round(x), Math.round(y), Math.round(w), Math.round(h)).data
        const around = ctx.getImageData(Math.round(Math.min(A.x, B.x)), Math.round(Math.min(A.y, B.y)), Math.round(Math.max(A.x + A.width, B.x + B.width) - Math.min(A.x, B.x)), Math.round(Math.max(A.y + A.height, B.y + B.height) - Math.min(A.y, B.y))).data
        if (wallBetween(data, Math.round(w), Math.round(h), vertical, background(around))) {
          ;(items[i].walls ??= []).push(j)
          ;(items[j].walls ??= []).push(i)
        }
      } catch {
        // zone hors de l'image : pas de trait
      }
    }
  }
}

// Zones penchées (2026-12-20). Sur une page prise en perspective ou bombée,
// les colonnes d'un coin penchent de plusieurs degrés : le modèle de repérage
// colle alors des colonnes voisines en un seul gros cadre (quatre colonnes
// lues comme une seule, en charabia), et le cadre droit d'une colonne penchée
// attrape des bouts de ses voisines. Un cadre bien plus épais qu'un caractère
// signale ce cas : on découpe sa zone, on mesure l'angle de ses colonnes, on la
// tourne pour les remettre droites, et on la relit. La relecture remplace
// l'ancienne si elle lit plus de texte, et plus sûrement.
const JP = /[\u3040-\u30ff\u3400-\u9fff]/g
const MAX_TILTED_ZONES = 4
async function rereadTilted(ctx: OffscreenCanvasRenderingContext2D, items: OcrItem[]) {
  if (!service || items.length < 3) return
  const len = (b: Box) => Math.max(b.width, b.height)
  const thick = (b: Box) => Math.min(b.width, b.height)
  const nOf = (it: OcrItem) => [...it.text].length
  const pitches = items.filter((it) => nOf(it) >= 6).map((it) => len(it.box) / nOf(it)).sort((a, b) => a - b)
  if (pitches.length < 3) return
  const ch = pitches[pitches.length >> 1]
  const fat = items.filter((it) => nOf(it) >= 6 && thick(it.box) > ch * 1.6)
  if (!fat.length) return
  // Zones : cadres épais qui se touchent (à un caractère près), regroupés.
  type Zone = { x0: number; y0: number; x1: number; y1: number; cols: boolean }
  let zones: Zone[] = fat.map((it) => ({ x0: it.box.x - ch, y0: it.box.y - ch, x1: it.box.x + it.box.width + ch, y1: it.box.y + it.box.height + ch, cols: it.box.height > it.box.width }))
  for (let merged = true; merged; ) {
    merged = false
    for (let i = 0; i < zones.length && !merged; i++)
      for (let j = i + 1; j < zones.length && !merged; j++) {
        const a = zones[i]
        const b = zones[j]
        if (a.cols === b.cols && a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1) {
          zones[i] = { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1), cols: a.cols }
          zones.splice(j, 1)
          merged = true
        }
      }
  }
  const W = ctx.canvas.width
  const H = ctx.canvas.height
  // Une zone penchée va sur toute la hauteur du texte (toute la largeur pour
  // des lignes) : le repérage perd parfois le reste des colonnes collées, et il
  // n'y a alors aucun cadre pour signaler leur place.
  const top = Math.min(...items.map((it) => it.box.y))
  const bottom = Math.max(...items.map((it) => it.box.y + it.box.height))
  const left = Math.min(...items.map((it) => it.box.x))
  const right = Math.max(...items.map((it) => it.box.x + it.box.width))
  for (const z of zones) {
    if (z.cols) {
      z.y0 = Math.min(z.y0, top)
      z.y1 = Math.max(z.y1, bottom)
    } else {
      z.x0 = Math.min(z.x0, left)
      z.x1 = Math.max(z.x1, right)
    }
  }
  zones = zones
    .map((z) => ({ x0: Math.max(0, Math.floor(z.x0)), y0: Math.max(0, Math.floor(z.y0)), x1: Math.min(W, Math.ceil(z.x1)), y1: Math.min(H, Math.ceil(z.y1)), cols: z.cols }))
    .filter((z) => z.x1 - z.x0 > 2 * ch && z.y1 - z.y0 > 2 * ch)
    .sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0))
    .slice(0, MAX_TILTED_ZONES)
  const inside = (b: Box, z: Zone) => {
    const cx = b.x + b.width / 2
    const cy = b.y + b.height / 2
    return cx >= z.x0 && cx < z.x1 && cy >= z.y0 && cy < z.y1
  }
  const worth = (list: OcrItem[]) => list.reduce((s, it) => s + it.confidence * (it.text.match(JP)?.length ?? 0), 0)
  for (const z of zones) {
    let w = z.x1 - z.x0
    let h = z.y1 - z.y0
    const crop = new OffscreenCanvas(w, h)
    const cctx = crop.getContext('2d', { willReadFrequently: true })!
    cctx.drawImage(ctx.canvas, z.x0, z.y0, w, h, 0, 0, w, h)
    const deg = localSkew(crop, w, h, z.cols)
    if (Math.abs(deg) < 1.5) continue
    // Une fois tournées, les colonnes débordent sur les côtés de la zone : on
    // l'élargit (dans le sens étroit) de ce que l'angle leur fait parcourir.
    const extra = Math.ceil((Math.max(w, h) / 2) * Math.sin((Math.abs(deg) * Math.PI) / 180) + ch)
    if (z.cols) {
      z.x0 = Math.max(0, z.x0 - extra)
      z.x1 = Math.min(W, z.x1 + extra)
    } else {
      z.y0 = Math.max(0, z.y0 - extra)
      z.y1 = Math.min(H, z.y1 + extra)
    }
    w = z.x1 - z.x0
    h = z.y1 - z.y0
    crop.width = w
    crop.height = h
    cctx.drawImage(ctx.canvas, z.x0, z.y0, w, h, 0, 0, w, h)
    // Zone tournée (même taille) ; le fond découvert prend la couleur du papier.
    const turned = new OffscreenCanvas(w, h)
    const tctx = turned.getContext('2d', { willReadFrequently: true })!
    const bg = background(cctx.getImageData(0, 0, w, h).data)
    tctx.fillStyle = `rgb(${bg},${bg},${bg})`
    tctx.fillRect(0, 0, w, h)
    tctx.translate(w / 2, h / 2)
    tctx.rotate((deg * Math.PI) / 180)
    tctx.translate(-w / 2, -h / 2)
    tctx.drawImage(crop, 0, 0)
    tctx.setTransform(1, 0, 0, 1, 0, 0)
    const det = (service as unknown as { detector: { options: { maxSideLength: number } } | null }).detector
    const keep = det?.options.maxSideLength
    if (det) det.options.maxSideLength = Math.min(1920, Math.floor(Math.max(w, h) * Math.min(1, Math.sqrt(DETECT_MAX_PIXELS / (w * h)))))
    let again
    try {
      again = await service.recognize(turned, { flatten: true, noCache: true })
    } finally {
      if (det && keep !== undefined) det.options.maxSideLength = keep
    }
    // Retour aux repères de l'image : centre du cadre tourné en sens inverse.
    const t = (-deg * Math.PI) / 180
    const core = new Map<string, Box>()
    const fresh: (OcrItem & { key: string })[] = again.results
      .filter((r) => r.text.trim().length > 0)
      .map((r) => {
        // Les quatre coins, tournés en sens inverse : le cadre droit qui les
        // contient couvre la colonne penchée telle qu'elle est sur l'image.
        const xs: number[] = []
        const ys: number[] = []
        for (const [px, py] of [[r.box.x, r.box.y], [r.box.x + r.box.width, r.box.y], [r.box.x, r.box.y + r.box.height], [r.box.x + r.box.width, r.box.y + r.box.height]]) {
          const cx = px - w / 2
          const cy = py - h / 2
          xs.push(z.x0 + w / 2 + cx * Math.cos(t) - cy * Math.sin(t))
          ys.push(z.y0 + h / 2 + cx * Math.sin(t) + cy * Math.cos(t))
        }
        const x0 = Math.max(0, Math.min(...xs))
        const y0 = Math.max(0, Math.min(...ys))
        const box = { x: x0, y: y0, width: Math.min(W, Math.max(...xs)) - x0, height: Math.min(H, Math.max(...ys)) - y0 }
        // Cadre étroit (taille d'avant, autour du même centre) : pour reconnaître
        // une ligne déjà lue, sans attraper les voisines que le grand cadre touche.
        const mx = (Math.min(...xs) + Math.max(...xs)) / 2
        const my = (Math.min(...ys) + Math.max(...ys)) / 2
        core.set(r.text + mx + my, { x: mx - r.box.width / 2, y: my - r.box.height / 2, width: r.box.width, height: r.box.height })
        return { text: r.text + '', box, confidence: r.confidence, ink: findInk(ctx, r.text, box), key: r.text + mx + my }
      })
    // Les lignes fines de la zone (pas collées à une voisine) étaient déjà bien
    // lues droites : on les garde, et on écarte leur relecture.
    const thin = items.filter((it) => inside(it.box, z) && !fat.includes(it))
    const hits = (a: Box, b: Box) => {
      const cx = a.x + a.width / 2
      const cy = a.y + a.height / 2
      return cx >= b.x && cx < b.x + b.width && cy >= b.y && cy < b.y + b.height
    }
    const fresh2 = fresh.filter((f) => {
      const c = core.get(f.key) ?? f.box
      return !thin.some((it) => hits(c, it.box) || hits(it.box, c))
    })
    const old = items.filter((it) => inside(it.box, z) && fat.includes(it))
    if (import.meta.env.DEV) console.log(`penché zone ${JSON.stringify(z)} ${deg}° vieux ${old.map((it) => it.text).join('|')} neuf ${fresh.map((it) => it.text).join('|')}`)
    fresh.length = 0
    fresh.push(...fresh2)
    if (!fresh.length || worth(fresh) <= worth(old)) continue
    for (const it of old) items.splice(items.indexOf(it), 1)
    items.push(...fresh.map(({ key: _key, ...it }) => it))
    tilted.push(`${deg}° ${old.length}→${fresh.length}`)
  }
}
let tilted: string[] = []

async function run(id: number, bitmap: ImageBitmap) {
  if (!service) throw new Error('OCR pas encore prêt')
  setDetectionSize(bitmap.width, bitmap.height)
  const bitmapSize = `${bitmap.width}×${bitmap.height}`
  if (!canvas || canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
    canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  }
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()
  const t0 = performance.now()
  const result = await service.recognize(canvas, { flatten: true, noCache: true })
  const ms = Math.round(performance.now() - t0)
  const items: OcrItem[] = result.results
    .filter((r) => r.text.trim().length > 0)
    .map((r) => ({ text: r.text, box: r.box, confidence: r.confidence, ink: findInk(ctx, r.text, r.box) }))
  tilted = []
  await rereadTilted(ctx, items)
  if (import.meta.env.DEV && tilted.length) console.log('zones penchées relues : ' + tilted.join(', '))
  findWalls(ctx, items)
  if (import.meta.env.DEV) {
    const mb = (n: number) => Math.round(n / 1048576)
    const kept = mb((globalThis as { __ortFree?: number }).__ortFree ?? 0)
    const shapes = (globalThis as { __recShapes?: Set<string> }).__recShapes
    console.log(`OCR formes de lecture (lots × largeur) depuis le début : ${shapes?.size ?? '?'}`)
    console.log(`GPU ${bitmapSize} vivants ${mb(gpuStat.bytes)} Mo (${gpuStat.buffers} tampons), réserve ${kept} Mo, pic ${mb(gpuStat.peak)} Mo, pipelines ${gpuStat.pipelines}`)
    gpuStat.peak = gpuStat.bytes
  }
  post({ type: 'result', id, ms, items, detect: lastDetect + (tilted.length ? ` · relu penché ${tilted.join(', ')}` : ''), gpuCache: (globalThis as { __ortFree?: number }).__ortFree ?? 0 })
}

self.onmessage = async (event: MessageEvent<OcrRequest>) => {
  const msg = event.data
  try {
    if (msg.type === 'init') {
      if (Number.isFinite(msg.detThresh)) DETECT_THRESH = msg.detThresh!
      if (Number.isFinite(msg.detPixels)) DETECT_MAX_PIXELS = msg.detPixels!
      await init(msg.model, msg.backend)
    }
    else if (msg.type === 'run') await run(msg.id, msg.bitmap)
    else if (msg.type === 'dispose') {
      // Remplacement du worker (toutes les N lectures) : on rend tout tout de suite.
      try {
        await service?.destroy()
      } catch {
        // déjà libéré
      }
      service = null
      canvas = null
      for (const d of devices.splice(0)) d.destroy()
      post({ type: 'disposed' })
    }
  } catch (e) {
    post({ type: 'error', id: msg.type === 'run' ? msg.id : undefined, message: e instanceof Error ? e.message : String(e) })
  }
}
