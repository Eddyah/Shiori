// Sens des mots : JMdict (EDRDG, CC BY-SA 4.0), gloses anglaises seulement.
// Le dictionnaire est découpé en morceaux (public/jmdict/NN.json, selon le
// premier caractère du mot) : on ne charge que ceux dont on a besoin, et le
// service worker les garde pour marcher sans réseau.
import { hasKanji, kataToHira } from './kana'
import type { Token } from './protocol'

// lectures (séparées par 、), 1 si mot courant, puis les sens.
type Raw = [string, number, ...string[]]
type Shard = Record<string, Raw[]>

const SHARDS = 128
// Chargé par la page (pas un worker) : relatif à l'adresse de la page.
const base = new URL('jmdict/', location.href).href
const shards = new Map<number, Promise<Shard>>()

// Version du dictionnaire (date de JMdict) : elle entre dans l'adresse des
// morceaux, pour que le service worker reprenne les nouveaux après une mise à jour.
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

/** Mot trouvé dans le texte : position en caractères, longueur, forme du dictionnaire, lecture et sens. */
export type Word = { start: number; len: number; surface: string; lemma: string; reading: string; senses: string[] }

// Plusieurs mots s'écrivent pareil (今日 : きょう, こんにち) : on garde celui dont la
// lecture est celle du texte, sinon un mot courant.
// strict : la lecture doit correspondre (mots composés : 4時に n'est pas 時に « by the way »).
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
 * Mots en kanji d'une ligne de texte découpée par kuromoji. On essaie d'abord
 * les mots composés de plusieurs morceaux (同い + 年 → 同い年), puis la forme
 * du dictionnaire (行っ → 行く), puis le morceau tel qu'il est écrit.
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
    // Le plus long mot composé d'abord (deux morceaux au moins).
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

/** Version du dictionnaire (date de JMdict), pour l'écran des licences. */
export async function dictDate(): Promise<string> {
  try {
    return (await getMeta()).created
  } catch {
    return ''
  }
}
