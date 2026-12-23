// Books of the history (asked by the user on 2026-12-21, plan validated): she
// creates a book (a title is enough) and files her pages into it by hand. A
// new scan is never in a book: the « livre en cours », which took every new
// scan until she picked another one, was removed at her request on
// 2026-12-22. Words and kanji saved from a scan of a book keep that book too
// (Carnet filter « par livre »). IndexedDB store `books` (src/db.ts).
import { get, writable } from 'svelte/store'
import { run } from './db'
import { historyError, isFrom, loadScans, putScan, restoreScans, scans, type ScanEntry } from './history'
import { loadMyWords, myKanji, myWords, setItemsBook, storeError, type MyKanji, type MyWord } from './mywords'

/** `look`: its cover (colour and motif, src/lib/BookCover.svelte), given once
 *  and kept, so that a book is always recognised by its colour. */
export type Book = { id: string; title: string; created: number; look?: number }
export const LOOKS = 6

/** The least used cover, the first one when several are. */
function freeLook(list: Book[]) {
  const used = Array<number>(LOOKS).fill(0)
  for (const b of list) if (b.look !== undefined) used[b.look % LOOKS]++
  return used.indexOf(Math.min(...used))
}
const isLook = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < LOOKS

export const books = writable<Book[]>([]) // newest first
export const booksError = writable('')
const fail = (e: unknown) => booksError.set(`Livres : ${e instanceof Error ? e.message : String(e)}`)

// The « livre en cours » of earlier versions.
try { localStorage.removeItem('shiori1.book') } catch { /* storage unavailable */ }

let loaded: Promise<void> | null = null
export function loadBooks(): Promise<void> {
  loaded ??= run<Book[]>('books', 'readonly', (s) => s.getAll())
    .then((all) => {
      all.sort((a, b) => b.created - a.created)
      // Books made before covers existed (2026-12-22): oldest first.
      for (const b of [...all].reverse()) {
        if (isLook(b.look)) continue
        b.look = freeLook(all)
        void run('books', 'readwrite', (s) => s.put(b)).catch(fail)
      }
      books.set(all)
    })
    .catch((e) => {
      loaded = null
      fail(e)
    })
  return loaded
}

export const bookTitle = (id: string | null | undefined) => (id ? (get(books).find((b) => b.id === id)?.title ?? '') : '')

export async function addBook(title: string): Promise<Book> {
  await loadBooks()
  const b: Book = { id: `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, title: title.trim() || 'Sans titre', created: Date.now(), look: freeLook(get(books)) }
  books.update((l) => [b, ...l])
  await run('books', 'readwrite', (s) => s.put(b)).catch(fail)
  return b
}

export async function renameBook(id: string, title: string) {
  const b = get(books).find((x) => x.id === id)
  if (!b || !title.trim()) return
  const next = { ...b, title: title.trim() }
  books.update((l) => l.map((x) => (x.id === id ? next : x)))
  await run('books', 'readwrite', (s) => s.put(next)).catch(fail)
}

/** Books just deleted, and the book each scan, word and kanji was in. */
export type RemovedBooks = { books: Book[]; scans: Map<string, string>; words: Map<string, string>; kanji: Map<string, string> }

/** Deletes books: their scans, words and kanji stay, without a book. The books
 *  leave the list at once; the promise ends once all of it is written. */
export async function removeBooks(list: string[]): Promise<RemovedBooks> {
  const gone = new Set(list)
  const inside = (x: { book?: string }) => !!x.book && gone.has(x.book)
  const old = get(books).filter((b) => gone.has(b.id))
  const pages = get(scans).filter(inside)
  const out: RemovedBooks = { books: old, scans: new Map(pages.map((e) => [e.id, e.book!])), words: new Map(), kanji: new Map() }
  books.update((l) => l.filter((b) => !gone.has(b.id)))
  try {
    const written = restoreScans(pages.map(({ book: _, ...e }) => e))
    await Promise.all(old.map((b) => run('books', 'readwrite', (s) => s.delete(b.id))))
    await written
    await loadMyWords()
    const ws = [...get(myWords).values()].filter(inside)
    const ks = [...get(myKanji).values()].filter(inside)
    out.words = new Map(ws.map((w) => [w.id, w.book!]))
    out.kanji = new Map(ks.map((k) => [k.ch, k.book!]))
    await setItemsBook(ws, ks, null)
  } catch (e) {
    fail(e)
  }
  return out
}

/** « Annuler »: the books come back with what was in them, except what was
 *  erased, or filed into another book, since. */
export async function restoreBooks(r: RemovedBooks) {
  books.update((l) => [...l, ...r.books].sort((a, b) => b.created - a.created))
  const pages = get(scans).filter((e) => !e.book && r.scans.has(e.id))
  try {
    const written = restoreScans(pages.map((e) => ({ ...e, book: r.scans.get(e.id) })))
    await Promise.all(r.books.map((b) => run('books', 'readwrite', (s) => s.put(b))))
    await written
    for (const { id } of r.books) {
      const ws = [...get(myWords).values()].filter((w) => !w.book && r.words.get(w.id) === id)
      const ks = [...get(myKanji).values()].filter((k) => !k.book && r.kanji.get(k.ch) === id)
      await setItemsBook(ws, ks, id)
    }
  } catch (e) {
    fail(e)
  }
}

/** Puts scans into a book (null: out of any book); the words and kanji saved
 *  from them follow. */
export async function setScansBook(ids: string[], book: string | null) {
  const want = new Set(ids)
  for (const e of get(scans)) {
    if (!want.has(e.id) || (e.book ?? null) === book) continue
    const next = { ...e }
    if (book) next.book = book
    else delete next.book
    await putScan(next)
    await itemsFollow(e, book)
  }
}

let ids = new Set<string>() // the scans of the history
scans.subscribe((list) => (ids = new Set(list.map((e) => e.id))))
/** Was it saved from that scan? By the scan kept with it; without one (saved
 *  before 2026-12-22, or the scan was erased) by its sentence. */
export const comesFrom = (e: ScanEntry, x: MyWord | MyKanji) => (x.scan && ids.has(x.scan) ? x.scan === e.id : isFrom(e, x.context))

/** The scan a word or kanji of the Carnet was found in, if it is still in the
 *  history. A kanji saved before 2026-12-22 goes with its word. */
export function pageOf(x: MyWord | MyKanji, list: ScanEntry[], words: Iterable<MyWord>): ScanEntry | undefined {
  const from = 'ch' in x && x.context === undefined && !x.scan && x.from ? [...words].find((w) => w.word === x.from) : x
  return from && list.find((e) => comesFrom(e, from))
}

/** When a page was first scanned: the time is in its id, `at` changes when it
 *  is scanned again. */
export function firstSeen(e: ScanEntry): number {
  const t = parseInt(e.id.split('-')[0], 36)
  return t > 1.7e12 && t <= e.at ? t : e.at
}

/** Pages of the book of that scan, in the order they were first scanned. Empty
 *  if it is in no book. */
export function bookPages(e: ScanEntry | undefined, list: ScanEntry[], shelf: Book[]): ScanEntry[] {
  if (!e?.book || !shelf.some((b) => b.id === e.book)) return []
  return list.filter((x) => x.book === e.book).sort((a, b) => firstSeen(a) - firstSeen(b))
}

/** Is that book read from right to left? Vertical text (manga, novels): the
 *  next page is then on the left, as in the printed book. */
export function rightToLeft(pages: ScanEntry[]): boolean {
  let v = 0
  for (const p of pages) {
    for (const it of p.items) {
      const n = [...it.text].length
      if (n < 3) continue
      if (it.box.height > 1.5 * it.box.width) v += n
      else if (it.box.width > 1.5 * it.box.height) v -= n
    }
  }
  return v > 0
}

/** The words with this test, and the kanji saved with them. A kanji saved
 *  before 2026-12-22 has no sentence of its own: it goes with its word. */
function savedItems(test: (x: MyWord | MyKanji) => boolean): [MyWord[], MyKanji[]] {
  const ws = [...get(myWords).values()].filter(test)
  const names = new Set(ws.map((w) => w.word))
  return [ws, [...get(myKanji).values()].filter((k) => (k.context === undefined && !k.scan ? !!k.from && names.has(k.from) : test(k)))]
}

/** A scan moved from its book (`e`, as it was) to another one, or out of any
 *  (asked by the user on 2026-12-22: words saved before the page was filed
 *  were missing from the Carnet's book filter). The words and kanji of that
 *  scan go with it, if they were in the same book or, when it is filed, in
 *  none; those of another book stay there, and so do those found on another
 *  page still in the old book. */
export async function itemsFollow(e: ScanEntry, book: string | null) {
  await loadMyWords()
  const old = e.book ?? null
  const others = old ? get(scans).filter((x) => x.id !== e.id && x.book === old) : []
  const mine = (b?: string) => (b ? b === old : !!book)
  const [ws, ks] = savedItems((x) => mine(x.book) && comesFrom(e, x) && !(x.book && others.some((o) => comesFrom(o, x))))
  await setItemsBook(ws, ks.filter((k) => mine(k.book)), book)
}

/** Words and kanji without a book whose page is already in one: filed before
 *  they followed, or a backup of that time. Only when every page they may
 *  come from is in the same book. */
export async function catchUpItems() {
  await Promise.all([loadMyWords(), loadScans(), loadBooks()])
  const known = new Set(get(books).map((b) => b.id))
  const all = get(scans)
  const lost = (x: MyWord | MyKanji) => !x.book && !(x.scan && ids.has(x.scan))
  const home = new Map<string, string>() // sentence → the book of its pages
  for (const c of new Set([...get(myWords).values(), ...get(myKanji).values()].filter((x) => lost(x) && x.context).map((x) => x.context!))) {
    const from = new Set(all.filter((e) => isFrom(e, c)).map((e) => e.book))
    const [b] = from
    if (from.size === 1 && b && known.has(b)) home.set(c, b)
  }
  for (const b of new Set(home.values())) {
    const [ws, ks] = savedItems((x) => lost(x) && !!x.context && home.get(x.context) === b)
    await setItemsBook(ws, ks.filter((k) => !k.book), b)
  }
}

/** Once on each phone, after launch: from then on they follow by themselves. */
const CAUGHT_UP = 'shiori1.itemsfiled'
export async function catchUpOnce() {
  if (localStorage.getItem(CAUGHT_UP)) return
  await catchUpItems()
  if (!get(storeError) && !get(historyError) && !get(booksError)) localStorage.setItem(CAUGHT_UP, '1')
}

/** Import (src/backup.ts): adds the books not here yet. */
export async function importBooks(list: Book[]): Promise<number> {
  await loadBooks()
  const have = new Set(get(books).map((b) => b.id))
  const add = list.filter((b) => b && typeof b.id === 'string' && typeof b.title === 'string' && !have.has(b.id))
  for (const b of add) {
    const rec: Book = { id: b.id, title: b.title, created: typeof b.created === 'number' ? b.created : Date.now(), look: isLook(b.look) ? b.look : freeLook(get(books)) }
    await run('books', 'readwrite', (s) => s.put(rec))
    books.update((l) => [...l, rec].sort((x, y) => y.created - x.created))
  }
  return add.length
}
