// « Mes mots »: words and kanji the user saved, kept on the phone only
// (IndexedDB database `shiori1`, apart from the prototype's storage). Both
// lists are loaded once into Svelte stores; every change is written through.
// `card` will hold the review state (FSRS) once reviews exist: no card means
// a new card, not reviewed yet.
import { get, writable } from 'svelte/store'

// Review state: `fsrs` is the ts-fsrs card (with Date fields, which IndexedDB
// keeps), `due` its due time in ms for sorting and filtering, `first` the
// time of the first review (to count new cards per day).
export type Card = { due: number; first: number; fsrs: Record<string, unknown> }
export type MyWord = {
  id: string // `${word}|${reading}`
  word: string
  reading: string
  senses: string[]
  level: number | null
  context?: string // bubble or sentence where it was found
  added: number
  card?: Card
}
export type MyKanji = {
  ch: string
  meanings: string[]
  on: string[]
  kun: string[]
  level: number | null
  from?: string // word it was saved from
  added: number
  card?: Card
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
      myWords.set(new Map(ws.map((w) => [w.id, w])))
      myKanji.set(new Map(ks.map((k) => [k.ch, k])))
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
  if (prev?.card) rec.card = prev.card
  myWords.update((m) => new Map(m).set(rec.id, rec))
  persist()
  await run('words', 'readwrite', (s) => s.put(rec)).catch(fail)
}

// Review result: only the card changes.
export async function setWordCard(id: string, card: Card) {
  const rec = get(myWords).get(id)
  if (!rec) return
  const next = { ...rec, card }
  myWords.update((m) => new Map(m).set(id, next))
  await run('words', 'readwrite', (s) => s.put(next)).catch(fail)
}
export async function setKanjiCard(ch: string, card: Card) {
  const rec = get(myKanji).get(ch)
  if (!rec) return
  const next = { ...rec, card }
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
  if (prev?.card) rec.card = prev.card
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

// « nouveau », « à réviser », « dans 3 j » (mockup « Écrans de l'app »).
export function cardStatus(card: Card | undefined, now = Date.now()): { label: string; due: boolean } {
  if (!card) return { label: 'nouveau', due: true }
  if (card.due <= now) return { label: 'à réviser', due: true }
  // Rounded like the delays on the review buttons (src/review.ts).
  const h = (card.due - now) / 3_600_000
  if (h < 20) return { label: `dans ${Math.max(1, Math.round(h))} h`, due: false }
  const days = Math.round(h / 24)
  return { label: days <= 1 ? 'demain' : `dans ${days} j`, due: false }
}
