// Copies into public/ the files the app serves itself:
// - the kuromoji dictionary (word segmentation),
// - the ONNX Runtime WebAssembly files,
// - the PaddleOCR models, downloaded from Hugging Face if the network allows,
// - the word dictionary (English JMdict, see build-jmdict.mjs),
// - the kanji data (KANJIDIC2, KanjiVG, related words, see build-kanji.mjs),
// - the JLPT level of words (data/jlpt-words.json, see build-jlpt-words.mjs).
// Every model is checked against its SHA-256; the CI build stops if one is
// missing or different.
import { cp, mkdir, writeFile, readFile, access, rename, rm } from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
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

// PaddleOCR models (snowfluke/ppu-paddle-ocr-models on Hugging Face). Each
// file is pinned by its SHA-256 (security review): a cached or downloaded
// file that does not match is never served, and the CI build stops. To
// update a model, put the new file's hash here (`sha256sum`) after checking
// where it comes from. The .ort files are CPU-optimised and WebGPU rejects
// them: the .onnx versions of v6 are used on the WebGPU path.
const HF = 'https://huggingface.co/snowfluke/ppu-paddle-ocr-models/resolve/main/'
const MODELS = {
  'detection/ort/PP-OCRv6_tiny_det.ort': '2816e82d26a09d6af722492f80f3059d458377c084eca88f34d84ddf9b385580',
  'recognition/ort/PP-OCRv6_tiny_rec.ort': 'efc46adf1bde1e05b58748268abb0e71791bfa8616c435676bbca13d1ea47767',
  'recognition/ppocrv6_tiny_dict.txt': '2f3717bbd530b681b6db3be35cc485e8a41a932b9558b833986bf0894eb21f2d',
  'detection/ort/PP-OCRv6_small_det.ort': 'c21be8d8268f0f45e2693b1d52432a290a56d008f6c1ff28b4baa7c35bab250e',
  'recognition/ort/PP-OCRv6_small_rec.ort': '40bccd9fa3ae2d14d724bf9d020c8f0edfc801489477b92f7449162a538366df',
  'recognition/ppocrv6_dict.txt': '41557512862dfe31970cf22407742b629725461dd84c0d8771bde9c87c2202c8',
  'detection/PP-OCRv5_mobile_det_infer.onnx': 'd7fe3ea74652890722c0f4d02458b7261d9f5ae6c92904d05707c9eb155c7924',
  'recognition/PP-OCRv5_mobile_rec_infer.onnx': 'd253c3cbee6e507828a5271a30ab0ec8ae7c2a99d0cc8e6f844fe380809d22b3',
  'recognition/ppocrv5_dict.txt': '9dfc80c50b6cb07399a47a7cf25d11db475fb4ad0e1fc96b2eff6467c8166ff3',
  'detection/PP-OCRv6_tiny_det.onnx': '193bab7a04fca699a6c82e6abb5b81bdb28177f0abd4062552b04908dafb19f8',
  'recognition/PP-OCRv6_tiny_rec.onnx': '9ef676d6ed3c88256a2d92c640c44f25b0c40947e111b14b8be8f594091563e6',
  'detection/PP-OCRv6_small_det.onnx': 'd73e0058b7a8086bbd57f3d10b8bcd4ff95363f67e06e2762b5e814fe9c9410e',
  'recognition/PP-OCRv6_small_rec.onnx': '5435fd747c9e0efe15a96d0b378d5bd157e9492ed8fd80edf08f30d02fa24634',
}
const onnx = {
  'v6-tiny': { detection: 'detection/PP-OCRv6_tiny_det.onnx', recognition: 'recognition/PP-OCRv6_tiny_rec.onnx' },
  'v6-small': { detection: 'detection/PP-OCRv6_small_det.onnx', recognition: 'recognition/PP-OCRv6_small_rec.onnx' },
}
const files = Object.keys(MODELS)
const sha256 = async (file) => createHash('sha256').update(await readFile(file)).digest('hex')

const exists = (p) => access(p).then(() => true, () => false)
const ok = []
const missing = []
for (const f of files) {
  const dest = path.join(pub, 'models', f)
  if (await exists(dest)) {
    if ((await sha256(dest)) === MODELS[f]) { ok.push(f); continue }
    console.warn(`Model ${f}: cached file does not match its SHA-256, downloading it again.`)
    await rm(dest, { force: true })
  }
  // Download to a temporary file, renamed only when complete and checked.
  const tmp = dest + '.part'
  try {
    const res = await fetchRetry(HF + f, 300000)
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
    await mkdir(path.dirname(dest), { recursive: true })
    await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp))
    const hash = await sha256(tmp)
    if (hash !== MODELS[f]) throw new Error(`unexpected SHA-256 ${hash} (Hugging Face commit ${res.headers.get('x-repo-commit') ?? '?'})`)
    await rename(tmp, dest)
    ok.push(f)
  } catch (e) {
    await rm(tmp, { force: true })
    missing.push(f)
    console.warn(`Model not downloaded (${f}): ${e.message}.`)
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
// Needs the JMdict file (related words): after buildJmdict.
const kanji = jmdict && (await buildKanji(root))
if (process.env.CI && !kanji) {
  console.error('Build stopped: kanji data missing.')
  process.exit(1)
}
await cp(path.join(root, 'data', 'jlpt-words.json'), path.join(pub, 'jlpt-words.json'))
if (process.env.CI && missing.length) {
  console.error(`Build stopped: models missing or not matching their SHA-256 (${missing.join(', ')}).`)
  process.exit(1)
}
