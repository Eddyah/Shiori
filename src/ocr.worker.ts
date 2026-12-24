// Text reading (OCR) worker with PaddleOCR.
// It runs separately so the camera image stays smooth.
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
import { BINDING_WIDTH, findBinding, type Rect, STRIP } from './binding'
import { background, inkBox, strokeThrough, wallBetween } from './ink'
import { localSkew } from './deskew'

const PRESETS: Record<ModelId, { detection: string; recognition: string; charactersDictionary: string }> = {
  'v6-tiny': V6_TINY_MODEL,
  'v6-small': V6_SMALL_MODEL,
  'v5-mobile': V5_MOBILE_MODEL,
}

// GPU memory measurement (development only): live buffers and pipelines.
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

// WebGPU device created by ONNX Runtime: kept to destroy it before the
// worker is replaced (otherwise iOS may keep its memory for a while).
const devices: GPUDevice[] = []
if (typeof GPUAdapter !== 'undefined') {
  const request = GPUAdapter.prototype.requestDevice
  GPUAdapter.prototype.requestDevice = async function (this: GPUAdapter, desc?: GPUDeviceDescriptor) {
    const d = await request.call(this, desc)
    devices.push(d)
    return d
  }
}

// What the reader hesitated on, line by line (plugin `keepRunnersUp` in
// vite.config.ts): the signs that came next at each character it read.
type Hesitation = { text: string; confidence: number; chars: string[]; others: string[] }
const heard: { __hesitations?: Hesitation[] } = globalThis as never

// The other signs of each character of a line just read, most likely first.
// The library hands the text on without them: the line is found again by its
// confidence (a text cut out of a longer line keeps it) and its text.
function altsOf(text: string, confidence: number): string[] | undefined {
  for (const h of heard.__hesitations ?? []) {
    const at = h.confidence === confidence ? h.text.indexOf(text) : -1
    if (at < 0) continue
    const all = h.chars.flatMap((c, i) => [...c].map(() => h.others[i] ?? ''))
    const from = [...h.text.slice(0, at)].length
    return all.slice(from, from + [...text].length)
  }
  return undefined
}

let service: PaddleOcrService | null = null
let canvas: OffscreenCanvas | null = null

const post = (msg: OcrResponse) => self.postMessage(msg)

// Uses the models served by the app when they exist, otherwise Hugging Face's.
// With WebGPU, take the .onnx version of the model when the app serves it:
// .ort files are CPU-optimised and WebGPU rejects them.
type Manifest = { files?: string[]; onnx?: Partial<Record<ModelId, { detection: string; recognition: string }>> }

async function modelUrls(model: ModelId, webgpu: boolean) {
  const base = new URL('models/', appBase).href
  let manifest: Manifest = {}
  // Two attempts: without the list, WebGPU would not know its .onnx models and
  // fall back to WebAssembly.
  for (let attempt = 0; attempt < 2 && !manifest.files; attempt++) {
    try {
      const res = await fetch(base + 'manifest.json', { cache: 'no-store' })
      if (res.ok) manifest = await res.json()
    } catch {
      // retry, then the .ort models
    }
  }
  const local = manifest.files ?? []
  const preset = { ...PRESETS[model] }
  const alt = webgpu ? manifest.onnx?.[model] : undefined
  if (alt && local.includes(alt.detection) && local.includes(alt.recognition)) {
    preset.detection = `${MODEL_BASE_URL}/${alt.detection}`
    preset.recognition = `${MODEL_BASE_URL}/${alt.recognition}`
  }
  // Always the copies served with the app, checked by SHA-256 at build time
  // (scripts/copy-assets.mjs): never a third-party server (security review).
  const pick = (url: string) => base + url.slice(MODEL_BASE_URL.length + 1)
  const urls = {
    detection: pick(preset.detection),
    recognition: pick(preset.recognition),
    charactersDictionary: pick(preset.charactersDictionary),
  }
  const isLocal = Object.values(urls).every((u) => u.startsWith(base))
  return { urls, isLocal }
}

// First launch: the models (about 30 MB) are not on the phone yet. They are
// downloaded here, so that the home screen can show how far it is, and kept in
// the offline cache of public/sw.js, which does not see this first download
// (the service worker is not in charge of the page yet). Models already kept
// are left to the OCR library, as before: null. So is anything unexpected.
const APP_CACHE = 'shiori-app' // same name in public/sw.js
async function downloadModels(urls: Record<string, string>): Promise<Record<string, ArrayBuffer> | null> {
  if (import.meta.env.DEV) return null
  try {
    const cache = await caches.open(APP_CACHE)
    const names = Object.keys(urls)
    const kept = await Promise.all(names.map((n) => cache.match(urls[n])))
    if (kept.every(Boolean)) return null
    const responses = await Promise.all(names.map((n, i) => kept[i] ?? fetch(urls[n], { referrerPolicy: 'no-referrer' })))
    if (responses.some((r) => !r.ok || !r.body)) return null
    const sizes = responses.map((r) => Number(r.headers.get('content-length')) || 0)
    // Size unknown (compressed on the way): the usual one.
    const total = sizes[0] && sizes[1] ? sizes.reduce((a, b) => a + b, 0) : 31_000_000
    let got = 0
    let shown = 0
    const out: Record<string, ArrayBuffer> = {}
    await Promise.all(
      responses.map(async (r, i) => {
        const chunks: Uint8Array<ArrayBuffer>[] = []
        const reader = r.body!.getReader()
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          chunks.push(value as Uint8Array<ArrayBuffer>)
          got += value.length
          if (performance.now() - shown > 100) {
            shown = performance.now()
            post({ type: 'progress', got: Math.min(got, total), total })
          }
        }
        const blob = new Blob(chunks)
        chunks.length = 0
        // Storage full: the app still works, it only downloads them again.
        if (!kept[i]) await cache.put(urls[names[i]], new Response(blob)).catch(() => {})
        out[names[i]] = await blob.arrayBuffer()
      }),
    )
    post({ type: 'progress', got: total, total })
    return out
  } catch {
    return null
  }
}

async function init(model: ModelId, backend: 'auto' | 'wasm') {
  const t0 = performance.now()
  const webgpuAvailable = await isWebGpuAvailable()
  const providers = backend === 'wasm' || !webgpuAvailable ? ['wasm'] : ['webgpu', 'wasm']
  const { urls, isLocal } = await modelUrls(model, providers[0] === 'webgpu')
  let fallback: string | null = null
  service = new PaddleOcrService({
    model: (await downloadModels(urls)) ?? urls,
    // By default, detection downscales the image to 960 px: the small characters of a
    // whole page disappear. We keep the size sent (the "Résolution" setting).
    detection: { maxSideLength: 1920 },
    // Batches of at most 4 lines (and LOT_WIDTH, vite.config.ts): less memory at peak.
    recognition: { recBatchSize: 4, charactersDictionary: [] }, // dictionary filled at load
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

// Text detection on large images (photo, frozen image): at most
// 1 megapixel, like a camera read at 1280 × 720. Passing
// a 1920 px photo of a block through the detection model asked the GPU for
// about three times more memory and iOS closed the page. Character
// recognition, however, always runs on the full image: small marks
// stay sharp. (Also tried: detecting in tiles. Worse, the model
// sees thicker lines and glues neighbouring columns.)
let DETECT_MAX_PIXELS = 1_000_000
let DETECT_THRESH = 50 // out of 255 (probability ≈ 0.2)
let lastDetect = ''
// Detection map (threshold applied) of the last detection, at the
// model's scale: scale maps its pixels to those of the image read.
let lastMap: { mask: Uint8Array; w: number; h: number; scale: number } | null = null

// Threshold of the detection model's probability map. ppu-paddle-ocr
// keeps every pixel above 0, which swells each line and glues the
// neighbouring columns.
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

// Ink box of a line, in pixels of the image read (same frame as box).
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

// For each pair of neighbouring lines in the same direction, look for a stroke that
// separates them (bubble edge, panel edge, or fold of a facing page): two
// columns separated this way are not in the same bubble.
function findWalls(ctx: OffscreenCanvasRenderingContext2D, items: OcrItem[]) {
  const rect = (it: OcrItem) => it.ink ?? it.box
  const orient = (it: OcrItem) => {
    const n = [...it.text].length
    const b = it.box
    return n < 2 ? '?' : b.height > b.width * 1.4 ? 'v' : 'h'
  }
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (cutColumn(ctx, items[i], items[j])) {
        ;(items[i].walls ??= []).push(j)
        ;(items[j].walls ??= []).push(i)
        continue
      }
      if (items[i].path || items[j].path) {
        if (bentWall(ctx, items[i], items[j])) {
          ;(items[i].walls ??= []).push(j)
          ;(items[j].walls ??= []).push(i)
        }
        continue
      }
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
      // Only neighbours close enough to be grouped, with a band between them.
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
        // zone outside the image: no stroke
      }
    }
  }
}

// Centre of a column at height y, along its centre line if it is bent.
function columnAt(it: OcrItem, y: number): number {
  const p = it.path
  if (!p) return (it.ink ?? it.box).x + (it.ink ?? it.box).width / 2
  let k = 2
  while (k < p.length - 2 && p[k + 1] < y) k += 2
  const t = (y - p[k - 1]) / Math.max(1, p[k + 1] - p[k - 1])
  return p[k - 2] + (p[k] - p[k - 2]) * Math.min(1, Math.max(0, t))
}

// Two columns one above the other, close enough to be taken for a single one
// cut in two: does the edge of a bubble pass between them? Above it, a word of
// the scenery (the user, 2026-12-24: the menu on the wall of a restaurant was
// mixed with the bubble in front of it).
function cutColumn(ctx: OffscreenCanvasRenderingContext2D, a: OcrItem, b: OcrItem): boolean {
  const column = (it: OcrItem) => {
    const n = [...it.text].length
    if (n < 2 || it.box.height <= it.box.width * 1.4) return null
    const { y, height } = it.path ? it.box : (it.ink ?? it.box)
    return { it, y0: y, y1: y + height, char: Math.min(it.box.width, height / n) }
  }
  const A = column(a)
  const B = column(b)
  if (!A || !B) return false
  const [U, L] = A.y0 + A.y1 <= B.y0 + B.y1 ? [A, B] : [B, A]
  const char = Math.max(U.char, L.char)
  // Only where they are one above the other, or nearly.
  if (L.y0 - U.y1 > char || U.y1 - L.y0 > 1.5 * char || L.y1 < U.y1) return false
  const x = (columnAt(U.it, U.y1) + columnAt(L.it, L.y0)) / 2
  if (Math.abs(columnAt(U.it, U.y1) - columnAt(L.it, L.y0)) > 0.8 * char) return false
  const x0 = Math.max(0, Math.round(x - 0.8 * char))
  const x1 = Math.min(ctx.canvas.width, Math.round(x + 0.8 * char))
  const y0 = Math.max(0, Math.round(Math.min(U.y1, L.y0) - 0.8 * char))
  const y1 = Math.min(ctx.canvas.height, Math.round(Math.max(U.y1, L.y0) + 0.8 * char))
  if (x1 - x0 < 8 || y1 - y0 < 4) return false
  return strokeThrough(ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data, x1 - x0, y1 - y0, false)
}

// The same for two columns of which one at least is slanted or curved (`path`):
// the band between them follows them. Without it, the facing page of a book
// photographed at an angle would be read (otherPage in src/scan/scanner.ts).
function bentWall(ctx: OffscreenCanvasRenderingContext2D, a: OcrItem, b: OcrItem): boolean {
  // A column: its extent, its thickness and its centre at height y.
  const column = (it: OcrItem) => {
    if (!it.path) {
      const { x, y, width, height } = it.ink ?? it.box
      const tall = [...it.text].length > 1 && it.box.height > it.box.width * 1.4
      return tall ? { y0: y, y1: y + height, thick: width, at: () => x + width / 2 } : null
    }
    if (it.box.height <= it.box.width) return null
    const p = it.path
    const at = (y: number) => {
      let k = 2
      while (k < p.length - 2 && p[k + 1] < y) k += 2
      const t = (y - p[k - 1]) / Math.max(1, p[k + 1] - p[k - 1])
      return p[k - 2] + (p[k] - p[k - 2]) * t
    }
    return { y0: p[1], y1: p[p.length - 1], thick: it.box.width, at }
  }
  const A = column(a)
  const B = column(b)
  if (!A || !B) return false
  const y0 = Math.max(0, Math.round(Math.max(A.y0, B.y0)))
  const y1 = Math.min(ctx.canvas.height, Math.round(Math.min(A.y1, B.y1)))
  const thick = Math.max(A.thick, B.thick)
  // Beside a few characters only (printed furigana), the band means nothing.
  if (y1 - y0 < 4 * thick) return false
  const mid = (y0 + y1) / 2
  const [L, R] = A.at(mid) <= B.at(mid) ? [A, B] : [B, A]
  const from = (y: number) => Math.round(L.at(y) + L.thick / 2)
  const to = (y: number) => Math.round(R.at(y) - R.thick / 2)
  const gap = to(mid) - from(mid)
  // Only neighbours, as in findWalls.
  if (gap < 2 || gap > thick * 2) return false
  const x0 = Math.max(0, Math.round(Math.min(L.at(y0), L.at(y1)) - L.thick / 2))
  const x1 = Math.min(ctx.canvas.width, Math.round(Math.max(R.at(y0), R.at(y1)) + R.thick / 2))
  if (x1 - x0 < 4) return false
  const w = x1 - x0
  const rgba = ctx.getImageData(x0, y0, w, y1 - y0).data
  const bg = background(rgba)
  let hit = 0
  for (let y = y0; y < y1; y++) {
    for (let x = Math.max(x0, from(y)); x < Math.min(x1, to(y)); x++) {
      const p = ((y - y0) * w + x - x0) * 4
      if (Math.abs(((rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8) - bg) > 70) {
        hit++
        break
      }
    }
  }
  return hit >= (y1 - y0) * 0.85
}

// Manga page of an open book: the text of the facing page, beyond the binding
// (src/binding.ts), is marked. src/scan/scanner.ts leaves it out, unless the
// page is running text, which has its own rule.
function markFacing(ctx: OffscreenCanvasRenderingContext2D, items: OcrItem[]) {
  const signs = (it: OcrItem) => it.text.match(JP)?.length ?? 0
  const read = items.filter((it) => signs(it) >= 2)
  if (read.filter((it) => it.box.height > it.box.width * 1.4).length * 2 < read.length) return
  const { width: W, height: H } = ctx.canvas
  const mid = (it: OcrItem) => it.box.x + it.box.width / 2
  const sides = (['left', 'right'] as const).filter((side) => read.some((it) => (side === 'left' ? mid(it) < W * STRIP : mid(it) > W * (1 - STRIP))))
  if (!sides.length || read.length < 3) return
  const k = BINDING_WIDTH / W
  const small = new OffscreenCanvas(BINDING_WIDTH, Math.max(1, Math.round(H * k)))
  const sctx = small.getContext('2d', { willReadFrequently: true })!
  sctx.imageSmoothingQuality = 'high'
  sctx.drawImage(ctx.canvas, 0, 0, small.width, small.height)
  const rgba = sctx.getImageData(0, 0, small.width, small.height).data
  const data = new Uint8Array(small.width * small.height)
  for (let p = 0; p < data.length; p++) data[p] = (rgba[p * 4] * 77 + rgba[p * 4 + 1] * 150 + rgba[p * 4 + 2] * 29) >> 8
  const img = { data, w: small.width, h: small.height }
  // Text the binding cannot run through: read for sure, piece by piece if bent.
  const texts: Rect[] = read.filter((it) => signs(it) >= 3 && it.confidence >= 0.85).flatMap((it) => {
    const { x, y, width, height } = it.ink ?? it.box
    const p = it.path
    if (!p || height < width) return [{ x: x * k, y: y * k, width: width * k, height: height * k }]
    const w = width / 1.8 // the box of a bent line is wider than its characters
    return Array.from({ length: p.length / 2 - 1 }, (_, i) => ({ x: ((p[2 * i] + p[2 * i + 2]) / 2 - w / 2) * k, y: p[2 * i + 1] * k, width: w * k, height: (p[2 * i + 3] - p[2 * i + 1]) * k }))
  })
  for (const side of sides) {
    const binding = findBinding(img, side, texts)
    if (!binding) continue
    const beyond = items.filter((it) => {
      const at = binding[Math.min(img.h - 1, Math.max(0, Math.round((it.box.y + it.box.height / 2) * k)))]
      return side === 'left' ? mid(it) * k < at : mid(it) * k > at
    })
    // The page aimed at is the one with most of the text.
    const there = beyond.reduce((n, it) => n + signs(it), 0)
    if (there * 2 < read.reduce((n, it) => n + signs(it), 0)) for (const it of beyond) it.facing = true
  }
  small.width = small.height = 0
}

// Tilted zones (2026-12-20). On a page shot in perspective or curved,
// the columns of a corner lean by several degrees: the detection model
// then glues neighbouring columns into one big box (four columns
// read as one, as gibberish), and the upright box of a slanted column
// catches pieces of its neighbours. A box much thicker than a character
// signals this case: we crop its zone, measure the angle of its columns,
// rotate it to straighten them, and read it again. The reread replaces
// the old one if it reads more text, more confidently.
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
  // Zones: fat boxes touching each other (within one character), grouped.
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
  // A tilted zone spans the full height of the text (full width for
  // rows): detection sometimes loses the rest of the glued columns, and
  // then no box marks where they are.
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
    // Once rotated, the columns overflow the sides of the zone: we
    // widen it (in the narrow direction) by how far the angle moves them.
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
    // Rotated zone (same size); the uncovered background takes the paper colour.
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
    // Back to image coordinates: centre of the box rotated back.
    const t = (-deg * Math.PI) / 180
    const core = new Map<string, Box>()
    const fresh: (OcrItem & { key: string })[] = again.results
      .filter((r) => r.text.trim().length > 0)
      .map((r) => {
        // The four corners, rotated back: the upright box that contains them
        // covers the slanted column as it is in the image.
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
        // Narrow box (previous size, around the same centre): to recognise
        // a line already read, without catching the neighbours the large box touches.
        const mx = (Math.min(...xs) + Math.max(...xs)) / 2
        const my = (Math.min(...ys) + Math.max(...ys)) / 2
        core.set(r.text + mx + my, { x: mx - r.box.width / 2, y: my - r.box.height / 2, width: r.box.width, height: r.box.height })
        return { text: r.text + '', box, confidence: r.confidence, ink: findInk(ctx, r.text, box), alts: altsOf(r.text, r.confidence), key: r.text + mx + my }
      })
    // The thin lines of the zone (not glued to a neighbour) were already read
    // well upright: we keep them, and drop their reread.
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
    if (import.meta.env.DEV) console.log(`tilted zone ${JSON.stringify(z)} ${deg}° old ${old.map((it) => it.text).join('|')} new ${fresh.map((it) => it.text).join('|')}`)
    fresh.length = 0
    fresh.push(...fresh2)
    if (!fresh.length || worth(fresh) <= worth(old)) continue
    for (const it of old) items.splice(items.indexOf(it), 1)
    items.push(...fresh.map(({ key: _key, ...it }) => it))
    tilted.push(`${deg}° ${old.length}→${fresh.length}`)
  }
}
let tilted: string[] = []

// Slanted lines (2026-12-20, exercise page photographed at an angle).
// Detection finds each line, even slanted by a few degrees, but
// ppu-paddle-ocr crops it in an upright box: a 1,000 px line slanted
// by 5° gets a box 90 px taller, which also catches the line
// above, the one below and their furigana. The reading is
// gibberish, often dropped (confidence < 0.5): the whole top of the page was missing.
// Here, we take the detection map again: each line (elongated blob) has its
// angle (principal axis of its pixels). Those that lean enough for their
// upright box to be much thicker than them are cropped in a box rotated
// to their angle, straightened, then read again. The reread replaces the
// reads of the same zone if it reads more confident text.
// A detected line, in its own frame: principal axis U (reading direction),
// normal V, centre (mx, my), position along the axis from u0 to u1, and curved
// centre line v = p0 + p1·u + p2·u² (curved page). All in pixels of the image read.
type Slant = { mx: number; my: number; theta: number; u0: number; u1: number; p0: number; p1: number; p2: number; thick: number; vertical: boolean }
const slantV = (l: Slant, u: number) => l.p0 + l.p1 * u + l.p2 * u * u
// Point of the centre line, and direction of the line at that point (radians).
function slantAt(l: Slant, u: number) {
  const ux = Math.cos(l.theta)
  const uy = Math.sin(l.theta)
  const v = slantV(l, u)
  return { x: l.mx + u * ux - v * uy, y: l.my + u * uy + v * ux, dir: l.theta + Math.atan(l.p1 + 2 * l.p2 * u) }
}
// Position of an image point in the line's frame.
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
  // Principal axis of each blob (rows: left to right, columns: top to
  // bottom), then second-degree centre curve by least squares.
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
        // 3 × 3 normal equations (Cramer's rule).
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
    // The upright box is hardly thicker than the line: already read well.
    const across = vertical ? a.x1 - a.x0 + 1 : a.y1 - a.y0 + 1
    if (across < 1.5 * thick) return
    // Curve too strong for a text line: something else.
    const sag = Math.abs(f.p[2]) * (len / 2) ** 2
    if (sag > 3 * thick) return
    const k = scale
    // Centre line recentred in the middle of the residual band.
    const mid = (f.r0 + f.r1) / 2
    lines.push({ mx: f.mx * k, my: f.my * k, theta: f.theta, u0: f.u0 * k, u1: f.u1 * k, p0: (f.p[0] + mid) * k, p1: f.p[1], p2: f.p[2] / k, thick: thick * k, vertical })
  })
  // Blobs much thicker than the other lines: several glued lines
  // (tilted zones, see rereadTilted), not one line. Much thinner:
  // printed furigana, left as they are (keepText drops them).
  const th = lines.map((l) => l.thick).sort((a, b) => a - b)
  const med = th[th.length >> 1] ?? 0
  return lines.filter((l) => l.thick >= 0.7 * med && l.thick <= 2.2 * med)
}

const MAX_SLANT_STRIP = 2_000_000 // pixels of a strip of lines reread in one go
// ppu-paddle-ocr shrinks an image with a longer side before cropping its boxes
// (`maxCropSourceSideLength`).
const MAX_STRIP_SIDE = 2000
async function rereadSlanted(ctx: OffscreenCanvasRenderingContext2D, items: OcrItem[], map: typeof lastMap) {
  if (!service || !map) return
  const lines = slantedLines(map)
  if (!lines.length) return
  const W = ctx.canvas.width
  const H = ctx.canvas.height
  // ppu-paddle-ocr margins: 0.6 thickness at both ends, 0.4 across.
  const padA = (l: Slant) => 0.6 * l.thick
  const halfB = (l: Slant) => 0.9 * l.thick
  // Columns are cut out wider: filling the whole height given to the reader,
  // their small っ was often read as つ.
  const cutB = (l: Slant) => (l.vertical ? 1.25 * l.thick : halfB(l))
  const crops = lines.map((l) => {
    const along = Math.ceil(l.u1 - l.u0 + 2 * padA(l))
    const across = Math.ceil(2 * cutB(l))
    return { l, cw: l.vertical ? across : along, ch: l.vertical ? along : across }
  })
  const read: { l: Slant; text: string; confidence: number }[] = []
  for (let i = 0; i < crops.length; ) {
    // Lines put together in a strip, read in a single call: rows one above the
    // other, columns side by side. (Columns used to be stacked too: a strip
    // 30,000 px tall, shrunk to 2,000 by the library, so that every slanted
    // column of a novel was read as "..." and its time lost, 2026-12-24.)
    const cols = crops[i].l.vertical
    let n = 0
    let bw = 0
    let bh = 0
    for (; i + n < crops.length && crops[i + n].l.vertical === cols; n++) {
      const { cw, ch } = crops[i + n]
      const w = cols ? bw + cw + 4 : Math.max(bw, cw)
      const h = cols ? Math.max(bh, ch) : bh + ch + 4
      if (n > 0 && (w * h > MAX_SLANT_STRIP || Math.max(w, h) > MAX_STRIP_SIDE)) break
      bw = w
      bh = h
    }
    const strip = new OffscreenCanvas(bw, bh)
    const sctx = strip.getContext('2d')!
    sctx.fillStyle = '#fff'
    sctx.fillRect(0, 0, bw, bh)
    const boxes: Box[] = []
    let ox = 0
    let oy = 0
    for (const c of crops.slice(i, i + n)) {
      // Line straightened slice by slice, each rotated by the
      // slope of the centre line at that point.
      const l = c.l
      const step = Math.max(3, Math.round(l.thick / 2))
      const along = l.vertical ? c.ch : c.cw
      for (let a = 0; a < along; a += step) {
        const u = Math.min(l.u1 + padA(l), Math.max(l.u0 - padA(l), l.u0 - padA(l) + a + step / 2))
        const pt = slantAt(l, u)
        const sx = l.vertical ? ox + c.cw / 2 : a + step / 2
        const sy = l.vertical ? a + step / 2 : oy + c.ch / 2
        sctx.save()
        sctx.beginPath()
        if (l.vertical) sctx.rect(ox, a, c.cw, step + 1)
        else sctx.rect(a, oy, step + 1, c.ch)
        sctx.clip()
        sctx.translate(sx, sy)
        sctx.rotate((l.vertical ? Math.PI / 2 : 0) - pt.dir)
        sctx.drawImage(ctx.canvas, -pt.x, -pt.y)
        sctx.restore()
      }
      boxes.push({ x: ox, y: oy, width: c.cw, height: c.ch })
      if (cols) ox += c.cw + 4
      else oy += c.ch + 4
    }
    const res = await service.recognizeBoxes(strip, boxes)
    res.forEach((r, k) => read.push({ l: crops[i + k].l, text: r.text.trim(), confidence: r.confidence }))
    strip.width = strip.height = 0
    i += n
  }
  // Point inside the line's band (widened by grow across)?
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
    // Old reads of the same line: their centre is inside the line's
    // band. Printed furigana (smaller, above) are not.
    const old = items.filter((it) => !gone.has(it) && within(l, ...center(it.box), 0))
    // The upright box had already read that line well: its text is kept (it
    // tells っ from つ a little better), at the place found here. Left as a
    // thick box, it would be taken for glued lines (rereadTilted).
    const count = (t: string) => t.match(JP)?.length ?? 0
    const [first] = old
    const good = l.vertical && old.length === 1 && r.confidence >= 0.9 && first.confidence >= 0.97 && Math.abs(count(first.text) - count(r.text)) <= 1 ? first : null
    if (!good && worth([r]) <= worth(old)) continue
    old.forEach((it) => gone.add(it))
    // Centre line (one point per line thickness) and upright box of the same
    // length, centred on the middle of the line: see src/bend.ts.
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
      // Length up to the middle: up to the last point before it, plus the rest.
      if (u <= um) toMid = arc + Math.hypot(mid.x - pt.x, mid.y - pt.y)
      path.push(Math.round(pt.x * 10) / 10, Math.round(pt.y * 10) / 10)
      prev = pt
      if (u >= a1) break
    }
    const across = 2 * halfB(l)
    const box = l.vertical ? { x: mid.x - across / 2, y: mid.y - toMid, width: across, height: arc } : { x: mid.x - toMid, y: mid.y - across / 2, width: arc, height: across }
    const tilt = l.vertical ? l.theta - Math.PI / 2 : l.theta
    const said = good ?? { text: r.text, confidence: r.confidence, alts: altsOf(r.text, r.confidence) }
    fresh.push({ text: said.text, box, confidence: said.confidence, angle: (tilt * 180) / Math.PI, path, alts: said.alts })
  }
  if (!fresh.length) return
  // An old fat box covering several reread lines (lines glued
  // by the upright box): gibberish, dropped too.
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
  heard.__hesitations = []
  const result = await service.recognize(canvas, { flatten: true, noCache: true })
  const ms = Math.round(performance.now() - t0)
  const items: OcrItem[] = result.results
    .filter((r) => r.text.trim().length > 0)
    .map((r) => ({ text: r.text, box: r.box, confidence: r.confidence, ink: findInk(ctx, r.text, r.box), alts: altsOf(r.text, r.confidence) }))
  const map = lastMap
  lastMap = null
  tilted = []
  slanted = ''
  await rereadSlanted(ctx, items, map)
  await rereadTilted(ctx, items)
  if (import.meta.env.DEV && tilted.length) console.log('tilted zones reread: ' + tilted.join(', '))
  heard.__hesitations = []
  findWalls(ctx, items)
  const t1 = performance.now()
  markFacing(ctx, items)
  if (import.meta.env.DEV) {
    console.log(`facing page: ${items.filter((it) => it.facing).length} lines, looked for in ${Math.round(performance.now() - t1)} ms`)
    const mb = (n: number) => Math.round(n / 1048576)
    const kept = mb((globalThis as { __ortFree?: number }).__ortFree ?? 0)
    const shapes = (globalThis as { __recShapes?: Set<string> }).__recShapes
    console.log(`OCR recognition shapes (batches × width) since start: ${shapes?.size ?? '?'}`)
    console.log(`GPU ${bitmapSize} live ${mb(gpuStat.bytes)} MB (${gpuStat.buffers} buffers), pool ${kept} MB, peak ${mb(gpuStat.peak)} MB, pipelines ${gpuStat.pipelines}`)
    gpuStat.peak = gpuStat.bytes
  }
  post({ type: 'result', id, ms, items, detect: lastDetect + (slanted ? ` · ${slanted}` : '') + (tilted.length ? ` · relu penché ${tilted.join(', ')}` : ''), gpuCache: (globalThis as { __ortFree?: number }).__ortFree ?? 0 })
}

// A line of a scan kept without its `alts`, read again (src/scan/scanner.ts).
async function readLine(id: number, bitmap: ImageBitmap) {
  if (!service) throw new Error('OCR pas encore prêt')
  const c = new OffscreenCanvas(bitmap.width, bitmap.height)
  c.getContext('2d')!.drawImage(bitmap, 0, 0)
  bitmap.close()
  heard.__hesitations = []
  const [r] = await service.recognizeBoxes(c, [{ x: 0, y: 0, width: c.width, height: c.height }])
  const text = r?.text ?? ''
  const alts = text ? altsOf(text, r.confidence) : undefined
  heard.__hesitations = []
  c.width = c.height = 0
  post({ type: 'line', id, text, alts })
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
    else if (msg.type === 'line') await readLine(msg.id, msg.bitmap)
    else if (msg.type === 'dispose') {
      // Worker replacement (every N reads): release everything right away.
      try {
        await service?.destroy()
      } catch {
        // already released
      }
      service = null
      canvas = null
      for (const d of devices.splice(0)) d.destroy()
      post({ type: 'disposed' })
    }
  } catch (e) {
    post({ type: 'error', id: msg.type === 'run' || msg.type === 'line' ? msg.id : undefined, message: e instanceof Error ? e.message : String(e) })
  }
}
