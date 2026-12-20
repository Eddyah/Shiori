// JLPT level of words (Jonathan Waller's lists, CC BY, via Open Anki JLPT
// Decks), built by scripts/build-jlpt-words.mjs: { "今日": { "きょう": 5, "こんにち": 3 } }.
import { kataToHira } from './kana'

type Levels = Record<string, Record<string, number>>
let data: Promise<Levels> | null = null

function load() {
  data ??= fetch(new URL(`jlpt-words.json?v=${encodeURIComponent(__APP_VERSION__)}`, location.href)).then((r) => {
    if (!r.ok) throw new Error(`niveaux JLPT introuvables (${r.status})`)
    return r.json() as Promise<Levels>
  })
  data.catch(() => (data = null))
  return data
}

/** Level of a word with this reading (else its easiest level), or null. */
export async function wordLevel(word: string, reading: string): Promise<number | null> {
  try {
    const e = (await load())[word]
    if (!e) return null
    const r = kataToHira(reading)
    if (e[r] !== undefined) return e[r]
    if (e[''] !== undefined) return e['']
    return Math.max(...Object.values(e))
  } catch {
    return null
  }
}
