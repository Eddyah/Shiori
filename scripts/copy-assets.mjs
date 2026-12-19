// Copie dans public/ les fichiers que l'app sert elle-même :
// - le dictionnaire de kuromoji (découpage en mots),
// - les fichiers WebAssembly d'ONNX Runtime,
// - les modèles PaddleOCR, téléchargés depuis Hugging Face si le réseau le permet.
// Si un modèle ne peut pas être téléchargé, l'app le chargera depuis Hugging Face.
import { cp, mkdir, writeFile, readFile, access, rename, rm, stat } from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import path from 'node:path'

// Hugging Face répond 429 quand on télécharge trop vite : on réessaie en
// attendant de plus en plus (10 s, 20 s, 40 s, 80 s).
async function fetchRetry(url, ms) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { signal: AbortSignal.timeout(ms) })
    if ((res.status !== 429 && res.status < 500) || attempt >= 4) return res
    const wait = Number(res.headers.get('retry-after')) * 1000 || 10000 * 2 ** attempt
    console.warn(`HTTP ${res.status} sur ${url}, nouvel essai dans ${Math.round(wait / 1000)} s`)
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
// Les fichiers .ort ci-dessus sont optimisés pour le processeur et ne marchent pas
// avec WebGPU. On cherche dans la liste du repo de modèles leurs versions .onnx.
const onnx = {}
try {
  const res = await fetchRetry('https://huggingface.co/api/models/snowfluke/ppu-paddle-ocr-models/tree/main?recursive=true', 30000)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const tree = (await res.json()).map((e) => e.path)
  console.log('Modèles de détection et de reconnaissance disponibles :')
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
  console.warn(`Liste des modèles indisponible : ${e.message}`)
  // Liste de la fois précédente (gardée avec les modèles en cache dans la CI).
  try {
    const prev = JSON.parse(await readFile(path.join(pub, 'models', 'manifest.json'), 'utf8'))
    for (const [k, v] of Object.entries(prev.onnx ?? {})) {
      onnx[k] = v
      files.push(v.detection, v.recognition)
    }
  } catch {
    // pas de liste précédente
  }
}
console.log('Versions .onnx retenues pour WebGPU :', JSON.stringify(onnx))

const exists = (p) => access(p).then(() => true, () => false)
const ok = []
const missing = []
for (const f of files) {
  const dest = path.join(pub, 'models', f)
  if (await exists(dest) && (await stat(dest)).size > 0) { ok.push(f); continue }
  // Téléchargement dans un fichier temporaire, renommé seulement s'il est complet :
  // un fichier coupé en plein téléchargement n'est jamais pris pour un bon modèle.
  const tmp = dest + '.part'
  try {
    const res = await fetchRetry(HF + f, 300000)
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
    await mkdir(path.dirname(dest), { recursive: true })
    await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp))
    // Taille annoncée (seulement si le serveur n'a pas compressé la réponse).
    const expected = res.headers.get('content-encoding') ? 0 : Number(res.headers.get('content-length'))
    if (expected && (await stat(tmp)).size !== expected) throw new Error('fichier incomplet')
    await rename(tmp, dest)
    ok.push(f)
  } catch (e) {
    await rm(tmp, { force: true })
    missing.push(f)
    console.warn(`Modèle non téléchargé (${f}) : ${e.message}. L'app le chargera depuis Hugging Face.`)
  }
}
// Modèle de traduction japonais → anglais (opus-mt-ja-en, Apache 2.0, version
// ONNX de Xenova), chargé par l'app seulement quand on demande une traduction.
// S'il manque, l'app le prend directement sur Hugging Face.
const TR = 'Xenova/opus-mt-ja-en'
const trFiles = [
  'config.json',
  'generation_config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'onnx/encoder_model_quantized.onnx',
  'onnx/decoder_model_merged_quantized.onnx',
]
let translate = true
for (const f of trFiles) {
  const dest = path.join(pub, 'models', TR, f)
  if (await exists(dest) && (await stat(dest)).size > 0) continue
  const tmp = dest + '.part'
  try {
    const res = await fetchRetry(`https://huggingface.co/${TR}/resolve/main/${f}`, 300000)
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
    await mkdir(path.dirname(dest), { recursive: true })
    await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp))
    const expected = res.headers.get('content-encoding') ? 0 : Number(res.headers.get('content-length'))
    if (expected && (await stat(tmp)).size !== expected) throw new Error('fichier incomplet')
    await rename(tmp, dest)
  } catch (e) {
    await rm(tmp, { force: true })
    translate = false
    console.warn(`Traduction : ${f} non téléchargé (${e.message}). L'app le chargera depuis Hugging Face.`)
  }
}

await mkdir(path.join(pub, 'models'), { recursive: true })
await writeFile(path.join(pub, 'models', 'manifest.json'), JSON.stringify({ files: ok, onnx, translate }, null, 2))
console.log(`Fichiers copiés. Modèles servis localement : ${ok.length}/${files.length}`)
// Dans la CI, une version sans tous ses modèles (ou sans les .onnx pour WebGPU)
// serait plus lente sans le dire : on arrête le build.
if (process.env.CI && (missing.length || Object.keys(onnx).length === 0)) {
  console.error(`Build arrêté : modèles manquants (${missing.join(', ') || 'versions .onnx introuvables'}).`)
  process.exit(1)
}
