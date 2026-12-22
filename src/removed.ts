// Words and kanji just taken out of the Carnet: « Annuler » brings them back
// for 7 s, exactly as they were, mastery included (asked by the user on
// 2026-12-22, like the erased scans of Historique). Several taken out in a row
// come back together; « Ajouter au carnet » touched again meanwhile brings that
// one back too, instead of a new entry without its mastery.
import { get, writable } from 'svelte/store'
import { myKanji, myWords, removeKanji, removeWord, restoreItems, type MyKanji, type MyWord } from './mywords'

export const UNDO_MS = 7000

type Removed = { words: MyWord[]; kanji: MyKanji[] }
const NONE: Removed = { words: [], kanji: [] }
export const removed = writable<Removed>(NONE)

let timer = 0
function keep(next: Removed) {
  clearTimeout(timer)
  timer = window.setTimeout(() => removed.set(NONE), UNDO_MS)
  removed.set(next)
}

export async function takeOutWord(id: string) {
  const w = get(myWords).get(id)
  if (!w) return
  const r = get(removed)
  keep({ ...r, words: [...r.words.filter((x) => x.id !== id), w] })
  await removeWord(id)
}

export async function takeOutKanji(ch: string) {
  const k = get(myKanji).get(ch)
  if (!k) return
  const r = get(removed)
  keep({ ...r, kanji: [...r.kanji.filter((x) => x.ch !== ch), k] })
  await removeKanji(ch)
}

/** « Annuler ». */
export async function putBackAll() {
  const r = get(removed)
  clearTimeout(timer)
  removed.set(NONE)
  await restoreItems(r.words, r.kanji)
}

/** Added again while it can still be brought back: true if it was. */
export async function putBackWord(id: string): Promise<boolean> {
  const r = get(removed)
  const w = r.words.find((x) => x.id === id)
  if (!w) return false
  removed.set({ ...r, words: r.words.filter((x) => x !== w) })
  await restoreItems([w], [])
  return true
}
export async function putBackKanji(ch: string): Promise<boolean> {
  const r = get(removed)
  const k = r.kanji.find((x) => x.ch === ch)
  if (!k) return false
  removed.set({ ...r, kanji: r.kanji.filter((x) => x !== k) })
  await restoreItems([], [k])
  return true
}
