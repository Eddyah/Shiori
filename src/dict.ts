// Word meanings: JMdict (EDRDG, CC BY-SA 4.0), English glosses only.
// The dictionary is split into shards (public/jmdict/NN.json, by the
// first character of the word): only the needed ones are loaded, and the
// service worker keeps them so it works offline.
import { hasKanji, kataToHira } from './kana'
import type { Token } from './protocol'

// readings (separated by 、), 1 if common word, then the senses.
type Raw = [string, number, ...string[]]
type Shard = Record<string, Raw[]>

const SHARDS = 128
// Loaded by the page (not a worker): relative to the page URL.
const base = new URL('jmdict/', location.href).href
const shards = new Map<number, Promise<Shard>>()

// Dictionary version (JMdict date): it goes into the shard URLs, so
// the service worker picks up new ones after an update.
let meta: Promise<{ created: string }> | null = null
function getMeta() {
  meta ??= fetch(`${base}meta.json`).then((r) => {
    if (!r.ok) throw new Error(`dictionnaire des mots introuvable (${r.status})`)
    return r.json() as Promise<{ created: string }>
  })
  meta.catch(() => (meta = null))
  return meta
}

function shard(key: string): Promise<Shard> {
  const n = key.codePointAt(0)! % SHARDS
  let p = shards.get(n)
  if (!p) {
    p = getMeta().then((m) => fetch(`${base}${n}.json?v=${encodeURIComponent(m.created)}`)).then((r) => {
      if (!r.ok) throw new Error(`dictionnaire des mots introuvable (${r.status})`)
      return r.json() as Promise<Shard>
    })
    p.catch(() => shards.delete(n))
    shards.set(n, p)
  }
  return p
}

/** Word found in the text: position in characters, length, dictionary form, reading and senses. */
export type Word = { start: number; len: number; surface: string; lemma: string; reading: string; senses: string[] }

// Several words are written the same (今日: きょう, こんにち): keep the one whose
// reading is the text's, otherwise a common word.
// strict: the reading must match (compound words: 4時に is not 時に "by the way").
function pick(list: Raw[], reading: string, exact: boolean, strict = false) {
  let best: { raw: Raw; reading: string; score: number } | null = null
  for (const raw of list) {
    const rs = raw[0].split('、')
    const same = reading ? rs.find((r) => kataToHira(r) === reading) : undefined
    const near = reading ? rs.find((r) => kataToHira(r).slice(0, 2) === reading.slice(0, 2)) : undefined
    if (strict && reading && !same && !near) continue
    const score = (same && exact ? 4 : 0) + (near ? 2 : 0) + raw[1]
    if (!best || score > best.score) best = { raw, reading: same ?? near ?? rs[0], score }
  }
  return best
}

/**
 * Kanji words of a text line segmented by kuromoji. Compound words of
 * several pieces are tried first (同い + 年 → 同い年), then the dictionary
 * form (行っ → 行く), then the piece as written.
 */
export async function lookupWords(tokens: Token[]): Promise<Word[]> {
  const MAX = 3
  const keys = new Set<string>()
  tokens.forEach((tk, i) => {
    let s = ''
    for (let k = i; k < Math.min(tokens.length, i + MAX); k++) {
      if (k > i && hasKanji(s + tokens[k].base)) keys.add(s + tokens[k].base) // 仲 + 良く → 仲良い
      s += tokens[k].surface
      if (hasKanji(s)) keys.add(s)
    }
    if (hasKanji(tk.base)) keys.add(tk.base)
  })
  const loaded = new Map<string, Raw[]>()
  await Promise.all(
    [...keys].map(async (k) => {
      const list = (await shard(k))[k]
      if (list) loaded.set(k, list)
    }),
  )
  const words: Word[] = []
  for (let i = 0; i < tokens.length; ) {
    const tk = tokens[i]
    if (!hasKanji(tk.surface)) {
      i++
      continue
    }
    let found: Word | null = null
    // Longest compound word first (at least two pieces).
    for (let k = Math.min(tokens.length, i + MAX); k > i + 1 && !found; k--) {
      const part = tokens.slice(i, k)
      const s = part.map((t) => t.surface).join('')
      const lemma = part.slice(0, -1).map((t) => t.surface).join('') + part[part.length - 1].base
      for (const key of [s, lemma]) {
        const list = loaded.get(key)
        const p = list && pick(list, part.map((t) => t.reading).join(''), key === s, true)
        if (!p) continue
        found = { start: tk.start, len: [...s].length, surface: s, lemma: key, reading: p.reading, senses: p.raw.slice(2) as string[] }
        break
      }
    }
    if (!found) {
      const inflected = tk.base !== tk.surface
      for (const key of inflected ? [tk.base, tk.surface] : [tk.surface]) {
        const list = loaded.get(key)
        if (!list) continue
        const p = pick(list, tk.reading, key === tk.surface)
        if (p) {
          found = { start: tk.start, len: [...tk.surface].length, surface: tk.surface, lemma: key, reading: p.reading, senses: p.raw.slice(2) as string[] }
          break
        }
      }
    }
    if (found) {
      words.push(found)
      const end = found.start + found.len
      while (i < tokens.length && tokens[i].start < end) i++
    } else i++
  }
  return words
}

/** Dictionary version (JMdict date), for the licences screen. */
export async function dictDate(): Promise<string> {
  try {
    return (await getMeta()).created
  } catch {
    return ''
  }
}

/** One word looked up as written (related words of a kanji): its reading and senses. */
export async function lookupEntry(word: string, reading = ''): Promise<{ reading: string; senses: string[] } | null> {
  const list = (await shard(word))[word]
  const p = list && pick(list, kataToHira(reading), true)
  return p ? { reading: p.reading, senses: p.raw.slice(2) as string[] } : null
}

// Example sentences (Tatoeba, CC BY 2.0 FR, linked to JMdict's senses by the
// EDRDG): public/jmdict/ex/NN.json, same shards as the words. Per entry: its
// readings, then [form used in the sentence, Japanese, English].
export type Example = { form: string; ja: string; en: string }
type ExShard = Record<string, [string, ...[string, string, string][]][]>
const exShards = new Map<number, Promise<ExShard>>()
export async function lookupExamples(word: string, reading = ''): Promise<Example[]> {
  const n = word.codePointAt(0)! % SHARDS
  let p = exShards.get(n)
  if (!p) {
    p = getMeta().then((m) => fetch(`${base}ex/${n}.json?v=${encodeURIComponent(m.created)}`)).then((r) => {
      if (!r.ok) throw new Error(`exemples introuvables (${r.status})`)
      return r.json() as Promise<ExShard>
    })
    p.catch(() => exShards.delete(n))
    exShards.set(n, p)
  }
  const list = (await p)[word]
  if (!list) return []
  const r = kataToHira(reading)
  const entry = list.find((e) => e[0].split('、').some((x) => kataToHira(x) === r)) ?? list[0]
  return (entry.slice(1) as [string, string, string][]).map(([form, ja, en]) => ({ form, ja, en }))
}
