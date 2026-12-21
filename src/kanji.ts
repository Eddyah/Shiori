// Kanji data for the sheets: KANJIDIC2 (EDRDG, CC BY-SA 4.0, English
// meanings), KanjiVG stroke order (CC BY-SA 3.0) and common JMdict words with
// each kanji, built by scripts/build-kanji.mjs into 64 shards loaded on demand.
import { JLPT_KANJI } from './jlpt'

export type KanjiInfo = {
  m?: string[] // English meanings
  on?: string[] // on'yomi (katakana)
  kun?: string[] // kun'yomi (hiragana, 「ちい.さい」: okurigana after the dot)
  s?: number // strokes
  g?: number // school grade (1–6, 8 = secondary school, 9–10 = names)
  f?: number // frequency rank in newspapers (1–2500)
  r?: string // radical
  w?: [string, string, string][] // common words: word, reading, sense
  p?: string[] // stroke paths (KanjiVG, 109 × 109)
}

export const SHARDS = 64
const base = new URL('kanji/', location.href).href
const shards = new Map<number, Promise<Record<string, KanjiInfo>>>()
let meta: Promise<{ created: string; kanjivg?: string }> | null = null

function getMeta() {
  meta ??= fetch(`${base}meta.json`).then((r) => {
    if (!r.ok) throw new Error(`données des kanji introuvables (${r.status})`)
    return r.json() as Promise<{ created: string; kanjivg?: string }>
  })
  meta.catch(() => (meta = null))
  return meta
}

export async function kanjiInfo(ch: string): Promise<KanjiInfo | null> {
  const n = ch.codePointAt(0)! % SHARDS
  let p = shards.get(n)
  if (!p) {
    p = getMeta()
      .then((m) => fetch(`${base}${n}.json?v=${encodeURIComponent(m.created)}`))
      .then((r) => {
        if (!r.ok) throw new Error(`données des kanji introuvables (${r.status})`)
        return r.json() as Promise<Record<string, KanjiInfo>>
      })
    p.catch(() => shards.delete(n))
    shards.set(n, p)
  }
  return (await p)[ch] ?? null
}

/** KanjiVG release (« 20250816 »), for the licences screen. */
export async function kanjiVgVersion(): Promise<string> {
  try {
    return (await getMeta()).kanjivg ?? ''
  } catch {
    return ''
  }
}

/** KANJIDIC2 date, for the licences screen. */
export async function kanjiDate(): Promise<string> {
  try {
    return (await getMeta()).created
  } catch {
    return ''
  }
}

/** JLPT level of a kanji (Jonathan Waller's lists), 5 (easiest) to 1. */
export function kanjiLevel(ch: string): 1 | 2 | 3 | 4 | 5 | null {
  for (const n of [5, 4, 3, 2, 1] as const) if (JLPT_KANJI[n].includes(ch)) return n
  return null
}

/** School grade as said in France: 1re à 6e année, collège, nom propre. */
export function gradeLabel(g?: number): string {
  if (!g) return ''
  if (g <= 6) return `école : ${g === 1 ? '1re' : `${g}e`} année`
  if (g === 8) return 'collège et lycée'
  return 'kanji de nom propre'
}

const KANJI = /[\u3400-\u9fff\uf900-\ufaff\u{20000}-\u{3134f}々]/u
/** The kanji of a word, once each, in order. */
export const kanjiOf = (word: string) => [...new Set([...word].filter((c) => KANJI.test(c) && c !== '々'))]
