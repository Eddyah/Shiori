// Worker de traduction japonais → anglais, sur le téléphone (rien n'est envoyé).
// Modèle opus-mt-ja-en (Apache 2.0, version ONNX de Xenova) avec transformers.js,
// en WebAssembly : le GPU reste à la lecture du texte (OCR). Chargé seulement
// quand on demande une traduction ; ses fichiers sont gardés par le service
// worker de l'app pour marcher ensuite sans réseau.
import { env, pipeline, type TranslationPipeline } from '@huggingface/transformers'
import { appBase } from './base'
import type { TranslateRequest, TranslateResponse } from './protocol'

const MODEL = 'Xenova/opus-mt-ja-en'

// Fichiers servis par l'app seulement (models/Xenova/opus-mt-ja-en/…).
// Chemin sans origine : avec une URL complète, transformers.js croit le
// fichier distant et va le chercher sur Hugging Face.
env.localModelPath = new URL('models/', appBase).pathname
env.allowLocalModels = true
env.allowRemoteModels = false
// Le service worker de l'app garde déjà les fichiers : pas de deuxième copie.
env.useBrowserCache = false
const wasm = env.backends.onnx.wasm
if (wasm) {
  wasm.wasmPaths = new URL('ort/', appBase).href
  wasm.numThreads = 1
}

const post = (m: TranslateResponse) => self.postMessage(m)
let translator: Promise<TranslationPipeline> | null = null

function load() {
  translator ??= pipeline('translation', MODEL, {
    dtype: 'q8',
    device: 'wasm',
    session_options: { enableCpuMemArena: false, enableMemPattern: false, graphOptimizationLevel: 'disabled' },
    progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
      if (p.status === 'progress' && p.file && p.total) post({ type: 'progress', file: p.file, loaded: p.loaded ?? 0, total: p.total })
    },
  }) as Promise<TranslationPipeline>
  return translator
}

// Sortie qui part en boucle malgré tout : on la cache plutôt que de l'afficher.
function clean(t: string) {
  const words = t.toLowerCase().match(/[a-z']+/g) ?? []
  let run = 1
  for (let i = 1; i < words.length; i++) {
    run = words[i] === words[i - 1] ? run + 1 : 1
    if (run >= 4) return '(traduction incertaine)'
  }
  if (/(.)\1{7,}/.test(t)) return '(traduction incertaine)'
  return t.trim()
}

self.onmessage = async (e: MessageEvent<TranslateRequest>) => {
  const msg = e.data
  try {
    if (msg.type === 'load') {
      const t0 = performance.now()
      await load()
      post({ type: 'ready', ms: Math.round(performance.now() - t0) })
    } else if (msg.type === 'translate') {
      const t = await load()
      const t0 = performance.now()
      const out: string[] = []
      // Une bulle à la fois : chaque résultat s'affiche dès qu'il est prêt.
      for (const text of msg.texts) {
        // Longueur bornée selon le texte, et pas de répétitions : un texte mal lu
        // (« あ器 ») faisait boucler le modèle (« ah, ah, ah… »), 2026-12-20.
        const r = (await t(text, {
          max_new_tokens: Math.min(200, 12 + 4 * [...text].length),
          no_repeat_ngram_size: 3,
          repetition_penalty: 1.2,
        })) as { translation_text: string }[]
        out.push(clean(r[0]?.translation_text ?? ''))
        post({ type: 'partial', id: msg.id, index: out.length - 1, text: out[out.length - 1] })
      }
      post({ type: 'result', id: msg.id, texts: out, ms: Math.round(performance.now() - t0) })
    }
  } catch (err) {
    translator = null
    post({ type: 'error', id: msg.type === 'translate' ? msg.id : undefined, message: err instanceof Error ? err.message : String(err) })
  }
}
