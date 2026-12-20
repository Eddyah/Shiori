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
        const r = (await t(text, { max_new_tokens: 200 })) as { translation_text: string }[]
        out.push(r[0]?.translation_text ?? '')
        post({ type: 'partial', id: msg.id, index: out.length - 1, text: out[out.length - 1] })
      }
      post({ type: 'result', id: msg.id, texts: out, ms: Math.round(performance.now() - t0) })
    }
  } catch (err) {
    translator = null
    post({ type: 'error', id: msg.type === 'translate' ? msg.id : undefined, message: err instanceof Error ? err.message : String(err) })
  }
}
