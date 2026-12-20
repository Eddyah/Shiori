// Copies into public/ the files the app serves itself:
// - the kuromoji dictionary (word segmentation),
// - the ONNX Runtime WebAssembly files,
// - the PaddleOCR models, downloaded from Hugging Face if the network allows,
// - the word dictionary (English JMdict, see build-jmdict.mjs),
// - the kanji data (KANJIDIC2, KanjiVG, related words, see build-kanji.mjs),
// - the JLPT level of words (data/jlpt-words.json, see build-jlpt-words.mjs).
// If a model cannot be downloaded, the app will load it from Hugging Face.
import { cp, mkdir, writeFile, readFile, access, rename, rm, stat } from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import path from 'node:path'
import { buildJmdict } from './build-jmdict.mjs'
import { buildKanji } from './build-kanji.mjs'

// Hugging Face answers 429 when downloading too fast: we retry,
// waiting longer each time (10 s, 20 s, 40 s, 80 s).
async function fetchRetry(url, ms) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { signal: AbortSignal.timeout(ms) })
    if ((res.status !== 429 && res.status < 500) || attempt >= 4) return res
    const wait = Number(res.headers.get('retry-after')) * 1000 || 10000 * 2 ** attempt
    console.warn(`HTTP ${res.status} on ${url}, retrying in ${Math.round(wait / 1000)} s`)
    await new Promise((r) => setTimeout(r, Math.min(wait, 90000)))
  }
}

const root = path.resolve(import.meta.dirname, '..')
const pub = path.join(root, 'public')

await cp(path.join(root, 'node_modules/@patdx/kuromoji/dict'), path.join(pub, 'dict'), { recursive: true })

await mkdir(path.join(pub, 'ort'), { recursive: true })
for (const v of ['', '.jsep', '.asyncify', '.jspi']) {
  for (const ext of ['.mjs', '.wasm']) {
    const f = `ort-wasm-simd-threaded${v}${ext}`
    await cp(path.join(root, 'node_modules/onnxruntime-web/dist', f), path.join(pub, 'ort', f))
  }
}

const HF = 'https://huggingface.co/snowfluke/ppu-paddle-ocr-models/resolve/main/'
const files = [
  'detection/ort/PP-OCRv6_tiny_det.ort',
  'recognition/ort/PP-OCRv6_tiny_rec.ort',
  'recognition/ppocrv6_tiny_dict.txt',
  'detection/ort/PP-OCRv6_small_det.ort',
  'recognition/ort/PP-OCRv6_small_rec.ort',
  'recognition/ppocrv6_dict.txt',
  'detection/PP-OCRv5_mobile_det_infer.onnx',
  'recognition/PP-OCRv5_mobile_rec_infer.onnx',
  'recognition/ppocrv5_dict.txt',
]
// The .ort files above are CPU-optimised and do not work
// with WebGPU. We look for their .onnx versions in the model repo's file list.
const onnx = {}
try {
  const res = await fetchRetry('https://huggingface.co/api/models/snowfluke/ppu-paddle-ocr-models/tree/main?recursive=true', 30000)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const tree = (await res.json()).map((e) => e.path)
  console.log('Available detection and recognition models:')
  for (const p of tree.filter((p) => /^(detection|recognition)\//.test(p))) console.log('  ' + p)
  for (const size of ['tiny', 'small']) {
    const find = (kind) =>
      tree.find((p) => p.startsWith(`${kind}/`) && !p.includes('/ort/') && new RegExp(`PP-OCRv6_${size}_${kind.slice(0, 3)}[^/]*\\.onnx$`, 'i').test(p) && !/int8|quant/i.test(p))
    const det = find('detection')
    const rec = find('recognition')
    if (det && rec) {
      onnx[`v6-${size}`] = { detection: det, recognition: rec }
      files.push(det, rec)
    }
  }
} catch (e) {
  console.warn(`Model list unavailable: ${e.message}`)
  // List from the previous time (kept with the cached models in the CI).
  try {
    const prev = JSON.parse(await readFile(path.join(pub, 'models', 'manifest.json'), 'utf8'))
    for (const [k, v] of Object.entries(prev.onnx ?? {})) {
      onnx[k] = v
      files.push(v.detection, v.recognition)
    }
  } catch {
    // no previous list
  }
}
console.log('Versions .onnx retenues pour WebGPU :', JSON.stringify(onnx))

const exists = (p) => access(p).then(() => true, () => false)
const ok = []
const missing = []
for (const f of files) {
  const dest = path.join(pub, 'models', f)
  if (await exists(dest) && (await stat(dest)).size > 0) { ok.push(f); continue }
  // Download to a temporary file, renamed only when complete:
  // a file cut mid-download is never taken for a good model.
  const tmp = dest + '.part'
  try {
    const res = await fetchRetry(HF + f, 300000)
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
    await mkdir(path.dirname(dest), { recursive: true })
    await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp))
    // Announced size (only if the server did not compress the response).
    const expected = res.headers.get('content-encoding') ? 0 : Number(res.headers.get('content-length'))
    if (expected && (await stat(tmp)).size !== expected) throw new Error('fichier incomplet')
    await rename(tmp, dest)
    ok.push(f)
  } catch (e) {
    await rm(tmp, { force: true })
    missing.push(f)
    console.warn(`Model not downloaded (${f}): ${e.message}. The app will load it from Hugging Face.`)
  }
}
await mkdir(path.join(pub, 'models'), { recursive: true })
await writeFile(path.join(pub, 'models', 'manifest.json'), JSON.stringify({ files: ok, onnx }, null, 2))
console.log(`Files copied. Models served locally: ${ok.length}/${files.length}`)
// In the CI, a version without all its models (or without the .onnx for WebGPU)
// would be slower without saying so: we stop the build.
const jmdict = await buildJmdict(root)
if (process.env.CI && !jmdict) {
  console.error('Build stopped: JMdict dictionary missing.')
  process.exit(1)
}
// Needs JMdict_e.gz (related words): after buildJmdict.
const kanji = jmdict && (await buildKanji(root))
if (process.env.CI && !kanji) {
  console.error('Build stopped: kanji data missing.')
  process.exit(1)
}
await cp(path.join(root, 'data', 'jlpt-words.json'), path.join(pub, 'jlpt-words.json'))
if (process.env.CI && (missing.length || Object.keys(onnx).length === 0)) {
  console.error(`Build stopped: missing models (${missing.join(', ') || '.onnx versions not found'}).`)
  process.exit(1)
}
