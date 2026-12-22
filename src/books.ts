// Books of the history (asked by the user on 2026-12-21, plan validated):
// she creates a book (a title is enough) and picks it as the « livre en
// cours »; every new scan goes into it (`book` on the scan, src/history.ts)
// until she picks another one or « Aucun livre ». The app cannot recognise
// a book by itself. Words and kanji saved from a scan of a book keep that
// book too (Carnet filter « par livre »). IndexedDB store `books` (src/db.ts);
// the book in progress is in localStorage (this phone only).
import { get, writable } from 'svelte/store'
import { run } from './db'
import { scans, putScan } from './history'
import { clearBook } from './mywords'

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

const CURRENT = 'shiori1.book'
export const currentBook = writable<string | null>(localStorage.getItem(CURRENT))
currentBook.subscribe((id) => {
  if (id) localStorage.setItem(CURRENT, id)
  else localStorage.removeItem(CURRENT)
})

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
      // The book in progress was deleted (or another phone's backup).
      const cur = get(currentBook)
      if (cur && !all.some((b) => b.id === cur)) currentBook.set(null)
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

/** Deletes a book: its scans, words and kanji stay, without a book. */
export async function removeBook(id: string) {
  books.update((l) => l.filter((x) => x.id !== id))
  if (get(currentBook) === id) currentBook.set(null)
  try {
    await run('books', 'readwrite', (s) => s.delete(id))
    await setScansBook(
      get(scans)
        .filter((e) => e.book === id)
        .map((e) => e.id),
      null,
    )
    await clearBook(id)
  } catch (e) {
    fail(e)
  }
}

/** Puts scans into a book (null: out of any book). */
export async function setScansBook(ids: string[], book: string | null) {
  const want = new Set(ids)
  for (const e of get(scans)) {
    if (!want.has(e.id) || (e.book ?? null) === book) continue
    const next = { ...e }
    if (book) next.book = book
    else delete next.book
    await putScan(next)
  }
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
