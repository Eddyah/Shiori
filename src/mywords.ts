// « Mes mots »: words and kanji the user saved, kept on the phone only
// (IndexedDB database `shiori1`, apart from the prototype's storage). Both
// lists are loaded once into Svelte stores; every change is written through.
// `quiz` keeps the last quiz results of each kind of question (src/quiz.ts).
import { get, writable } from 'svelte/store'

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
  added: number
  quiz?: QuizResults
}

export const wordId = (word: string, reading: string) => `${word}|${reading}`

export const myWords = writable<Map<string, MyWord>>(new Map())
export const myKanji = writable<Map<string, MyKanji>>(new Map())
export const storeError = writable('')

const DB = 'shiori1'
let dbp: Promise<IDBDatabase> | null = null
function db(): Promise<IDBDatabase> {
  dbp ??= new Promise((resolve, reject) => {
    const rq = indexedDB.open(DB, 1)
    rq.onupgradeneeded = () => {
      const d = rq.result
      if (!d.objectStoreNames.contains('words')) d.createObjectStore('words', { keyPath: 'id' })
      if (!d.objectStoreNames.contains('kanji')) d.createObjectStore('kanji', { keyPath: 'ch' })
    }
    rq.onsuccess = () => resolve(rq.result)
    rq.onerror = () => reject(rq.error)
    rq.onblocked = () => reject(new Error('base de données bloquée'))
  })
  dbp.catch(() => (dbp = null))
  return dbp
}

function run<T>(store: 'words' | 'kanji', mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const tx = d.transaction(store, mode)
        const rq = fn(tx.objectStore(store))
        tx.oncomplete = () => resolve(rq.result)
        tx.onerror = () => reject(tx.error ?? rq.error)
        tx.onabort = () => reject(tx.error ?? new Error('écriture annulée'))
      }),
  )
}

const fail = (e: unknown) => storeError.set(`Mes mots : ${e instanceof Error ? e.message : String(e)}`)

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
  const prev = get(myWords).get(rec.id)
  if (prev?.quiz) rec.quiz = prev.quiz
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
  const prev = get(myKanji).get(rec.ch)
  if (prev?.quiz) rec.quiz = prev.quiz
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
