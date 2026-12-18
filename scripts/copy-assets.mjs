// Copie dans public/ les fichiers que l'app sert elle-même :
// - le dictionnaire de kuromoji (découpage en mots),
// - les fichiers WebAssembly d'ONNX Runtime,
// - les modèles PaddleOCR, téléchargés depuis Hugging Face si le réseau le permet.
// Si un modèle ne peut pas être téléchargé, l'app le chargera depuis Hugging Face.
import { cp, mkdir, writeFile, access } from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import path from 'node:path'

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
const exists = (p) => access(p).then(() => true, () => false)
const ok = []
for (const f of files) {
  const dest = path.join(pub, 'models', f)
  if (await exists(dest)) { ok.push(f); continue }
  try {
    const res = await fetch(HF + f, { signal: AbortSignal.timeout(60000) })
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
    await mkdir(path.dirname(dest), { recursive: true })
    await pipeline(Readable.fromWeb(res.body), createWriteStream(dest))
    ok.push(f)
  } catch (e) {
    console.warn(`Modèle non téléchargé (${f}) : ${e.message}. L'app le chargera depuis Hugging Face.`)
  }
}
await mkdir(path.join(pub, 'models'), { recursive: true })
await writeFile(path.join(pub, 'models', 'manifest.json'), JSON.stringify({ files: ok }, null, 2))
console.log(`Fichiers copiés. Modèles servis localement : ${ok.length}/${files.length}`)
