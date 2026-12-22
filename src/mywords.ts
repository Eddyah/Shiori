// The Carnet (« Mes mots » until 2026-12-21): words and kanji the user
// saved, kept on the phone only (IndexedDB database `shiori1`, src/db.ts). Both
// lists are loaded once into Svelte stores; every change is written through.
// `quiz` keeps the last quiz results of each kind of question (src/quiz.ts).
import { get, writable } from 'svelte/store'
import { run } from './db'

// Last results (1 right, 0 wrong, oldest first) per kind of question:
// reading / meaning for a word, on / kun / meaning for a kanji.
export type QuizResults = Partial<Record<'reading' | 'meaning' | 'on' | 'kun', number[]>>
export type MyWord = {
  id: string // `${word}|${reading}`
  word: string
  reading: string
  senses: string[]
  level: number | null
  context?: string // bubble or sentence where it was found
  book?: string // book of the scan it was found in (src/books.ts)
  scan?: string // that scan (since 2026-12-22)
  added: number
  quiz?: QuizResults
}
export type MyKanji = {
  ch: string
  meanings: string[]
  on: string[]
  kun: string[]
  level: number | null
  from?: string // word it was saved from
  context?: string // bubble or sentence of that word (since 2026-12-22)
  book?: string // book of the scan it was found in
  scan?: string // that scan (since 2026-12-22)
  added: number
  quiz?: QuizResults
}

export const wordId = (word: string, reading: string) => `${word}|${reading}`

// A word written with a single kanji that is also in the Carnet as a kanji
// (今 and 今, asked by the user on 2026-12-22): one entry only, in the Kanji
// tab, with « mot : いま » on its row; it leaves the Mots tab (a search there
// still finds it), counts once in « à travailler » and is asked once in the
// quiz, as the kanji (its answers are copied to the word, src/screens/Quiz.svelte).
export const soloKanji = (w: MyWord, kanji: Map<string, MyKanji>) => [...w.word].length === 1 && kanji.has(w.word)
export const wordsOfKanji = (ch: string, words: Iterable<MyWord>) => [...words].filter((w) => w.word === ch)

export const myWords = writable<Map<string, MyWord>>(new Map())
export const myKanji = writable<Map<string, MyKanji>>(new Map())
export const storeError = writable('')

const fail = (e: unknown) => storeError.set(`Carnet : ${e instanceof Error ? e.message : String(e)}`)

let loaded: Promise<void> | null = null
export function loadMyWords(): Promise<void> {
  loaded ??= Promise.all([run<MyWord[]>('words', 'readonly', (s) => s.getAll()), run<MyKanji[]>('kanji', 'readonly', (s) => s.getAll())])
    .then(([ws, ks]) => {
      // The FSRS cards of the first reviews (2026-12-21, replaced by the
      // quiz) are dropped.
      const stale = (x: object) => 'card' in x
      const clean = <T extends object>(x: T): T => {
        const { card: _, ...rest } = x as T & { card?: unknown }
        return rest as T
      }
      const oldW = ws.filter(stale)
      const oldK = ks.filter(stale)
      ws = ws.map(clean)
      ks = ks.map(clean)
      myWords.set(new Map(ws.map((w) => [w.id, w])))
      myKanji.set(new Map(ks.map((k) => [k.ch, k])))
      for (const w of oldW) void run('words', 'readwrite', (s) => s.put(clean(w))).catch(fail)
      for (const k of oldK) void run('kanji', 'readwrite', (s) => s.put(clean(k))).catch(fail)
    })
    .catch((e) => {
      loaded = null
      fail(e)
    })
  return loaded
}

// Safari may erase site data after weeks without a visit unless storage is
// persistent; a home-screen app usually gets it.
let askedPersist = false
function persist() {
  if (askedPersist) return
  askedPersist = true
  void navigator.storage?.persist?.().catch(() => {})
}

export async function saveWord(w: Omit<MyWord, 'id' | 'added'> & { added?: number }) {
  await loadMyWords()
  // Plain copies: arrays coming from Svelte state are proxies, which
  // IndexedDB cannot store.
  const rec: MyWord = { ...w, senses: [...w.senses], id: wordId(w.word, w.reading), added: w.added ?? Date.now() }
  if (rec.context === undefined) delete rec.context
  if (rec.scan === undefined) delete rec.scan
  const prev = get(myWords).get(rec.id)
  if (prev?.quiz) rec.quiz = prev.quiz
  rec.book ??= prev?.book
  if (rec.book === undefined) delete rec.book
  myWords.update((m) => new Map(m).set(rec.id, rec))
  persist()
  await run('words', 'readwrite', (s) => s.put(rec)).catch(fail)
}

// Quiz answer: only the results change.
export async function setWordQuiz(id: string, quiz: QuizResults) {
  const rec = get(myWords).get(id)
  if (!rec) return
  const next = { ...rec, quiz }
  myWords.update((m) => new Map(m).set(id, next))
  await run('words', 'readwrite', (s) => s.put(next)).catch(fail)
}
export async function setKanjiQuiz(ch: string, quiz: QuizResults) {
  const rec = get(myKanji).get(ch)
  if (!rec) return
  const next = { ...rec, quiz }
  myKanji.update((m) => new Map(m).set(ch, next))
  await run('kanji', 'readwrite', (s) => s.put(next)).catch(fail)
}

export async function removeWord(id: string) {
  myWords.update((m) => {
    const n = new Map(m)
    n.delete(id)
    return n
  })
  await run('words', 'readwrite', (s) => s.delete(id)).catch(fail)
}

export async function saveKanji(k: Omit<MyKanji, 'added'> & { added?: number }) {
  await loadMyWords()
  const rec: MyKanji = { ...k, meanings: [...k.meanings], on: [...k.on], kun: [...k.kun], added: k.added ?? Date.now() }
  if (rec.from === undefined) delete rec.from
  if (rec.context === undefined) delete rec.context
  if (rec.scan === undefined) delete rec.scan
  const prev = get(myKanji).get(rec.ch)
  if (prev?.quiz) rec.quiz = prev.quiz
  rec.book ??= prev?.book
  if (rec.book === undefined) delete rec.book
  myKanji.update((m) => new Map(m).set(rec.ch, rec))
  persist()
  await run('kanji', 'readwrite', (s) => s.put(rec)).catch(fail)
}

export async function removeKanji(ch: string) {
  myKanji.update((m) => {
    const n = new Map(m)
    n.delete(ch)
    return n
  })
  await run('kanji', 'readwrite', (s) => s.delete(ch)).catch(fail)
}

/** Puts back words and kanji just taken out (src/removed.ts), as they were. */
export async function restoreItems(ws: MyWord[], ks: MyKanji[]) {
  ws = ws.filter((w) => !get(myWords).has(w.id))
  ks = ks.filter((k) => !get(myKanji).has(k.ch))
  if (ws.length) myWords.update((m) => new Map([...m, ...ws.map((w) => [w.id, w] as const)]))
  if (ks.length) myKanji.update((m) => new Map([...m, ...ks.map((k) => [k.ch, k] as const)]))
  await Promise.all([...ws.map((w) => run('words', 'readwrite', (s) => s.put(w))), ...ks.map((k) => run('kanji', 'readwrite', (s) => s.put(k)))]).catch(fail)
}

/** Writes words and kanji exactly as given, over those of the same name, and
 *  takes others out: a sentence corrected on its page, or that correction
 *  undone (src/scan/scanner.ts). */
export async function rewriteItems(put: { words: MyWord[]; kanji: MyKanji[] }, drop: { words: string[]; kanji: string[] } = { words: [], kanji: [] }) {
  const change = <T>(m: Map<string, T>, out: string[], back: [string, T][]) => {
    const n = new Map(m)
    for (const id of out) n.delete(id)
    for (const [id, x] of back) n.set(id, x)
    return n
  }
  if (put.words.length || drop.words.length) myWords.update((m) => change(m, drop.words, put.words.map((w) => [w.id, w])))
  if (put.kanji.length || drop.kanji.length) myKanji.update((m) => change(m, drop.kanji, put.kanji.map((k) => [k.ch, k])))
  await Promise.all([
    ...drop.words.map((id) => run('words', 'readwrite', (s) => s.delete(id))),
    ...drop.kanji.map((ch) => run('kanji', 'readwrite', (s) => s.delete(ch))),
    ...put.words.map((w) => run('words', 'readwrite', (s) => s.put(w))),
    ...put.kanji.map((k) => run('kanji', 'readwrite', (s) => s.put(k))),
  ]).catch(fail)
}

/** Puts words and kanji into a book, or out of any book (null). */
export async function setItemsBook(ws: MyWord[], ks: MyKanji[], book: string | null) {
  const put = <T extends { book?: string }>(x: T): T => {
    const next = { ...x }
    if (book) next.book = book
    else delete next.book
    return next
  }
  const newW = ws.map(put)
  const newK = ks.map(put)
  if (newW.length) myWords.update((m) => new Map([...m, ...newW.map((w) => [w.id, w] as const)]))
  if (newK.length) myKanji.update((m) => new Map([...m, ...newK.map((k) => [k.ch, k] as const)]))
  // All asked at once: a quiz answer given meanwhile is written after them.
  await Promise.all([...newW.map((w) => run('words', 'readwrite', (s) => s.put(w))), ...newK.map((k) => run('kanji', 'readwrite', (s) => s.put(k)))]).catch(fail)
}

/** A book deleted (src/books.ts): its words and kanji stay, without a book. */
export async function clearBook(book: string) {
  await loadMyWords()
  const of = (x: { book?: string }) => x.book === book
  await setItemsBook([...get(myWords).values()].filter(of), [...get(myKanji).values()].filter(of), null)
}

/** Import (src/backup.ts): adds the words and kanji not saved yet; those
 *  already here are kept as they are. Returns how many were added. */
export async function importItems(ws: MyWord[], ks: MyKanji[]): Promise<{ words: number; kanji: number }> {
  await loadMyWords()
  const haveW = get(myWords)
  const haveK = get(myKanji)
  const newW = ws.filter((w) => w && typeof w.word === 'string' && typeof w.reading === 'string' && !haveW.has(wordId(w.word, w.reading)))
  const newK = ks.filter((k) => k && typeof k.ch === 'string' && !haveK.has(k.ch))
  for (const w of newW) {
    const rec: MyWord = { ...w, id: wordId(w.word, w.reading), senses: [...(w.senses ?? [])], added: w.added ?? Date.now() }
    await run('words', 'readwrite', (s) => s.put(rec))
    myWords.update((m) => new Map(m).set(rec.id, rec))
  }
  for (const k of newK) {
    const rec: MyKanji = { ...k, meanings: [...(k.meanings ?? [])], on: [...(k.on ?? [])], kun: [...(k.kun ?? [])], added: k.added ?? Date.now() }
    await run('kanji', 'readwrite', (s) => s.put(rec))
    myKanji.update((m) => new Map(m).set(rec.ch, rec))
  }
  if (newW.length || newK.length) persist()
  return { words: newW.length, kanji: newK.length }
}
