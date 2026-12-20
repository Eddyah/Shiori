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
// Carte de repérage (seuil appliqué) de la dernière détection, à l'échelle du
// modèle : scale ramène ses pixels à ceux de l'image lue.
let lastMap: { mask: Uint8Array; w: number; h: number; scale: number } | null = null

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
      const mask = new Uint8Array(canvas.width * canvas.height)
      for (let i = 0, j = 0; j < mask.length; i += 4, j++) mask[j] = d[i] > 0 ? 1 : 0
      lastMap = { mask, w: canvas.width, h: canvas.height, scale: 1 / (rest[0] as number) }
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
      if (items[i].path || items[j].path) continue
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
  const fat = items.filter((it) => it.angle === undefined && nOf(it) >= 6 && thick(it.box) > ch * 1.6)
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

// Lignes penchées (2026-12-20, page d'exercices photographiée de biais). Le
// repérage trouve bien chaque ligne, même penchée de quelques degrés, mais
// ppu-paddle-ocr la découpe dans un cadre droit : une ligne de 1 000 px penchée
// de 5° fait un cadre de 90 px de haut de plus, qui attrape aussi la ligne
// d'au-dessus, celle d'en dessous et leurs furigana. La lecture est du
// charabia, souvent jetée (confiance < 0,5) : tout le haut de la page manquait.
// Ici, on reprend la carte de repérage : chaque ligne (tache allongée) a son
// angle (axe principal de ses pixels). Celles qui penchent assez pour que leur
// cadre droit soit bien plus épais qu'elles sont découpées dans un cadre tourné
// à leur angle, remises droites, puis relues. La relecture remplace les
// lectures de la même zone si elle lit plus de texte sûr.
// Une ligne repérée, dans son repère : axe principal U (sens de lecture),
// normale V, centre (mx, my), position le long de l'axe de u0 à u1, et ligne
// médiane courbe v = p0 + p1·u + p2·u² (page bombée). Tout en pixels de l'image lue.
type Slant = { mx: number; my: number; theta: number; u0: number; u1: number; p0: number; p1: number; p2: number; thick: number; vertical: boolean }
const slantV = (l: Slant, u: number) => l.p0 + l.p1 * u + l.p2 * u * u
// Point de la ligne médiane, et direction de la ligne en ce point (radians).
function slantAt(l: Slant, u: number) {
  const ux = Math.cos(l.theta)
  const uy = Math.sin(l.theta)
  const v = slantV(l, u)
  return { x: l.mx + u * ux - v * uy, y: l.my + u * uy + v * ux, dir: l.theta + Math.atan(l.p1 + 2 * l.p2 * u) }
}
// Position d'un point de l'image dans le repère de la ligne.
function slantUV(l: Slant, x: number, y: number) {
  const dx = x - l.mx
  const dy = y - l.my
  const ux = Math.cos(l.theta)
  const uy = Math.sin(l.theta)
  return { u: dx * ux + dy * uy, v: -dx * uy + dy * ux }
}

function slantedLines(map: NonNullable<typeof lastMap>): Slant[] {
  const { mask, w, h, scale } = map
  const label = new Int32Array(w * h)
  const stack: number[] = []
  type Acc = { n: number; sx: number; sy: number; sxx: number; syy: number; sxy: number; x0: number; y0: number; x1: number; y1: number }
  const accs: Acc[] = [{ n: 0, sx: 0, sy: 0, sxx: 0, syy: 0, sxy: 0, x0: 0, y0: 0, x1: 0, y1: 0 }]
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || label[start]) continue
    const id = accs.length
    const a: Acc = { n: 0, sx: 0, sy: 0, sxx: 0, syy: 0, sxy: 0, x0: w, y0: h, x1: 0, y1: 0 }
    accs.push(a)
    label[start] = id
    stack.push(start)
    while (stack.length) {
      const p = stack.pop()!
      const x = p % w
      const y = (p - x) / w
      a.n++
      a.sx += x
      a.sy += y
      a.sxx += x * x
      a.syy += y * y
      a.sxy += x * y
      if (x < a.x0) a.x0 = x
      if (x > a.x1) a.x1 = x
      if (y < a.y0) a.y0 = y
      if (y > a.y1) a.y1 = y
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
          const q = ny * w + nx
          if (mask[q] && !label[q]) {
            label[q] = id
            stack.push(q)
          }
        }
    }
  }
  // Axe principal de chaque tache (lignes : de gauche à droite, colonnes : de
  // haut en bas), puis courbe médiane du second degré par moindres carrés.
  type Fit = { mx: number; my: number; theta: number; ux: number; uy: number; u0: number; u1: number; s: number[]; r0: number; r1: number; p: number[] }
  const fits: (Fit | null)[] = accs.map((a) => {
    if (a.n < 20) return null
    const mx = a.sx / a.n
    const my = a.sy / a.n
    const cxx = a.sxx / a.n - mx * mx
    const cyy = a.syy / a.n - my * my
    const cxy = a.sxy / a.n - mx * my
    let theta = 0.5 * Math.atan2(2 * cxy, cxx - cyy)
    if (Math.abs(theta) > Math.PI / 4 && theta < 0) theta += Math.PI
    return { mx, my, theta, ux: Math.cos(theta), uy: Math.sin(theta), u0: Infinity, u1: -Infinity, s: [0, 0, 0, 0, 0, 0, 0, 0], r0: Infinity, r1: -Infinity, p: [0, 0, 0] }
  })
  for (let pass = 0; pass < 2; pass++) {
    for (let q = 0; q < label.length; q++) {
      const f = fits[label[q]]
      if (!f) continue
      const x = (q % w) - f.mx
      const y = Math.floor(q / w) - f.my
      const u = x * f.ux + y * f.uy
      const v = -x * f.uy + y * f.ux
      if (pass === 0) {
        if (u < f.u0) f.u0 = u
        if (u > f.u1) f.u1 = u
        const u2 = u * u
        f.s[0] += u
        f.s[1] += u2
        f.s[2] += u2 * u
        f.s[3] += u2 * u2
        f.s[4] += v
        f.s[5] += u * v
        f.s[6] += u2 * v
        f.s[7]++
      } else {
        const r = v - (f.p[0] + f.p[1] * u + f.p[2] * u * u)
        if (r < f.r0) f.r0 = r
        if (r > f.r1) f.r1 = r
      }
    }
    if (pass === 0)
      for (const f of fits) {
        if (!f) continue
        const [s1, s2, s3, s4, sv, suv, su2v, n] = f.s
        // Équations normales 3 × 3 (règle de Cramer).
        const m = [[n, s1, s2], [s1, s2, s3], [s2, s3, s4]]
        const det = (a: number[][]) => a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0])
        const d = det(m)
        const b = [sv, suv, su2v]
        if (Math.abs(d) < 1e-9) continue
        f.p = [0, 1, 2].map((k) => det(m.map((row, i) => row.map((val, j) => (j === k ? b[i] : val)))) / d)
      }
  }
  const lines: Slant[] = []
  fits.forEach((f, i) => {
    if (!f || !Number.isFinite(f.r0)) return
    const a = accs[i]
    const len = f.u1 - f.u0 + 1
    const thick = f.r1 - f.r0 + 1
    if (len < 4 * thick) return
    const vertical = Math.abs(f.theta) > Math.PI / 4
    const tilt = vertical ? f.theta - Math.PI / 2 : f.theta
    if (Math.abs(tilt) > (25 * Math.PI) / 180) return
    // Le cadre droit n'est guère plus épais que la ligne : déjà bien lue.
    const across = vertical ? a.x1 - a.x0 + 1 : a.y1 - a.y0 + 1
    if (across < 1.5 * thick) return
    // Courbe trop forte pour une ligne de texte : autre chose.
    const sag = Math.abs(f.p[2]) * (len / 2) ** 2
    if (sag > 3 * thick) return
    const k = scale
    // Ligne médiane recentrée au milieu de la bande des résidus.
    const mid = (f.r0 + f.r1) / 2
    lines.push({ mx: f.mx * k, my: f.my * k, theta: f.theta, u0: f.u0 * k, u1: f.u1 * k, p0: (f.p[0] + mid) * k, p1: f.p[1], p2: f.p[2] / k, thick: thick * k, vertical })
  })
  // Taches bien plus épaisses que les autres lignes : plusieurs lignes collées
  // (zones penchées, voir rereadTilted), pas une ligne. Bien plus fines :
  // furigana imprimés, laissés tels quels (keepText les écarte).
  const th = lines.map((l) => l.thick).sort((a, b) => a - b)
  const med = th[th.length >> 1] ?? 0
  return lines.filter((l) => l.thick >= 0.7 * med && l.thick <= 2.2 * med)
}

const MAX_SLANT_STRIP = 2_000_000 // pixels d'une bande de lignes relues d'un coup
async function rereadSlanted(ctx: OffscreenCanvasRenderingContext2D, items: OcrItem[], map: typeof lastMap) {
  if (!service || !map) return
  const lines = slantedLines(map)
  if (!lines.length) return
  const W = ctx.canvas.width
  const H = ctx.canvas.height
  // Marges de ppu-paddle-ocr : 0,6 épaisseur aux deux bouts, 0,4 en travers.
  const padA = (l: Slant) => 0.6 * l.thick
  const halfB = (l: Slant) => 0.9 * l.thick
  const crops = lines.map((l) => {
    const along = Math.ceil(l.u1 - l.u0 + 2 * padA(l))
    const across = Math.ceil(2 * halfB(l))
    return { l, cw: l.vertical ? across : along, ch: l.vertical ? along : across }
  })
  const read: { l: Slant; text: string; confidence: number }[] = []
  for (let i = 0; i < crops.length; ) {
    // Lignes empilées dans une bande, lues d'un seul appel.
    let n = 0
    let bw = 0
    let bh = 0
    while (i + n < crops.length && (n === 0 || Math.max(bw, crops[i + n].cw) * (bh + crops[i + n].ch + 4) <= MAX_SLANT_STRIP)) {
      bw = Math.max(bw, crops[i + n].cw)
      bh += crops[i + n].ch + 4
      n++
    }
    const strip = new OffscreenCanvas(bw, bh)
    const sctx = strip.getContext('2d')!
    sctx.fillStyle = '#fff'
    sctx.fillRect(0, 0, bw, bh)
    const boxes: Box[] = []
    let oy = 0
    for (const c of crops.slice(i, i + n)) {
      // Ligne remise droite tranche par tranche, chacune tournée selon la
      // pente de la ligne médiane à cet endroit.
      const l = c.l
      const step = Math.max(3, Math.round(l.thick / 2))
      const along = l.vertical ? c.ch : c.cw
      for (let a = 0; a < along; a += step) {
        const u = Math.min(l.u1 + padA(l), Math.max(l.u0 - padA(l), l.u0 - padA(l) + a + step / 2))
        const pt = slantAt(l, u)
        const sx = l.vertical ? c.cw / 2 : a + step / 2
        const sy = oy + (l.vertical ? a + step / 2 : c.ch / 2)
        sctx.save()
        sctx.beginPath()
        if (l.vertical) sctx.rect(0, oy + a, c.cw, step + 1)
        else sctx.rect(a, oy, step + 1, c.ch)
        sctx.clip()
        sctx.translate(sx, sy)
        sctx.rotate((l.vertical ? Math.PI / 2 : 0) - pt.dir)
        sctx.drawImage(ctx.canvas, -pt.x, -pt.y)
        sctx.restore()
      }
      boxes.push({ x: 0, y: oy, width: c.cw, height: c.ch })
      oy += c.ch + 4
    }
    const res = await service.recognizeBoxes(strip, boxes)
    res.forEach((r, k) => read.push({ l: crops[i + k].l, text: r.text.trim(), confidence: r.confidence }))
    strip.width = strip.height = 0
    i += n
  }
  // Point dans la bande de la ligne (élargie de grow en travers) ?
  const within = (l: Slant, x: number, y: number, grow: number) => {
    const { u, v } = slantUV(l, x, y)
    return u >= l.u0 - padA(l) && u <= l.u1 + padA(l) && Math.abs(v - slantV(l, u)) <= halfB(l) + grow
  }
  const worth = (list: { text: string; confidence: number }[]) => list.reduce((s, it) => s + it.confidence * (it.text.match(JP)?.length ?? 0), 0)
  const center = (b: Box): [number, number] => [b.x + b.width / 2, b.y + b.height / 2]
  const fresh: OcrItem[] = []
  const gone = new Set<OcrItem>()
  for (const r of read) {
    if (!r.text || r.confidence < 0.5) continue
    const l = r.l
    // Anciennes lectures de la même ligne : leur centre est dans la bande de
    // la ligne. Les furigana imprimés (plus petits, au-dessus) n'y sont pas.
    const old = items.filter((it) => !gone.has(it) && within(l, ...center(it.box), 0))
    if (worth([r]) <= worth(old)) continue
    old.forEach((it) => gone.add(it))
    // Ligne médiane (un point par épaisseur de ligne) et cadre droit de même
    // longueur, centré au milieu de la ligne : voir src/bend.ts.
    const path: number[] = []
    const a0 = l.u0 - padA(l)
    const a1 = l.u1 + padA(l)
    const um = (l.u0 + l.u1) / 2
    const mid = slantAt(l, um)
    let arc = 0
    let toMid = 0
    let prev: { x: number; y: number } | null = null
    for (let u = a0; ; u = Math.min(u + l.thick, a1)) {
      const pt = slantAt(l, u)
      if (prev) arc += Math.hypot(pt.x - prev.x, pt.y - prev.y)
      // Longueur jusqu'au milieu : jusqu'au dernier point avant lui, plus le reste.
      if (u <= um) toMid = arc + Math.hypot(mid.x - pt.x, mid.y - pt.y)
      path.push(Math.round(pt.x * 10) / 10, Math.round(pt.y * 10) / 10)
      prev = pt
      if (u >= a1) break
    }
    const across = 2 * halfB(l)
    const box = l.vertical ? { x: mid.x - across / 2, y: mid.y - toMid, width: across, height: arc } : { x: mid.x - toMid, y: mid.y - across / 2, width: arc, height: across }
    const tilt = l.vertical ? l.theta - Math.PI / 2 : l.theta
    fresh.push({ text: r.text, box, confidence: r.confidence, angle: (tilt * 180) / Math.PI, path })
  }
  if (!fresh.length) return
  // Un ancien cadre épais qui couvre plusieurs lignes relues (lignes collées
  // par le cadre droit) : du charabia, écarté aussi.
  for (const it of items) {
    if (gone.has(it)) continue
    const inside = fresh.filter((f) => {
      const [x, y] = center(f.box)
      return x >= it.box.x && x < it.box.x + it.box.width && y >= it.box.y && y < it.box.y + it.box.height
    })
    if (inside.length >= 2) gone.add(it)
  }
  const kept = items.filter((it) => !gone.has(it))
  items.splice(0, items.length, ...kept, ...fresh)
  slanted = `${fresh.length} lignes penchées relues (${gone.size} cadres remplacés)`
}
let slanted = ''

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
  const map = lastMap
  lastMap = null
  tilted = []
  slanted = ''
  await rereadSlanted(ctx, items, map)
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
  post({ type: 'result', id, ms, items, detect: lastDetect + (slanted ? ` · ${slanted}` : '') + (tilted.length ? ` · relu penché ${tilted.join(', ')}` : ''), gpuCache: (globalThis as { __ortFree?: number }).__ortFree ?? 0 })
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
