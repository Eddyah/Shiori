// Worker de découpage en mots et de lectures, avec kuromoji.js (dictionnaire IPADIC).
import { TokenizerBuilder } from '@patdx/kuromoji'
import { appBase } from './base'
import { kataToHira } from './kana'
import type { LangRequest, LangResponse, Token } from './protocol'

const post = (msg: LangResponse) => self.postMessage(msg)
const dictBase = new URL('dict/', appBase).href

// Les fichiers du dictionnaire sont compressés en gzip. Selon le serveur, ils arrivent
// déjà décompressés ou non : on regarde les deux premiers octets.
async function loadArrayBuffer(name: string): Promise<ArrayBuffer> {
  const res = await fetch(dictBase + name)
  if (!res.ok) throw new Error(`Dictionnaire introuvable : ${name} (${res.status})`)
  const buf = await res.arrayBuffer()
  const head = new Uint8Array(buf, 0, 2)
  if (head[0] !== 0x1f || head[1] !== 0x8b) return buf
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).arrayBuffer()
}

const t0 = performance.now()
const tokenizerPromise = new TokenizerBuilder({ loader: { loadArrayBuffer } }).build()
tokenizerPromise.then(
  () => post({ type: 'ready', loadMs: Math.round(performance.now() - t0) }),
  (e) => post({ type: 'error', message: `Dictionnaire : ${e instanceof Error ? e.message : e}` }),
)

self.onmessage = async (event: MessageEvent<LangRequest>) => {
  const msg = event.data
  try {
    const tokenizer = await tokenizerPromise
    const t = performance.now()
    const tokens: Token[][] = msg.texts.map((text) => {
      let pos = 0
      return tokenizer.tokenize(text).map((tk) => {
        const start = pos
        // En caractères (points de code) : un kanji comme 𠮟 compte pour un.
        pos += [...tk.surface_form].length
        const reading = tk.reading && tk.reading !== '*' ? kataToHira(tk.reading) : ''
        const base = tk.basic_form && tk.basic_form !== '*' ? tk.basic_form : tk.surface_form
        return { surface: tk.surface_form, reading, base, start }
      })
    })
    post({ type: 'result', id: msg.id, ms: Math.round(performance.now() - t), tokens })
  } catch (e) {
    post({ type: 'error', id: msg.id, message: e instanceof Error ? e.message : String(e) })
  }
}
