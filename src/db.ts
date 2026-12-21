// The app's IndexedDB database `shiori1` (apart from the prototype's
// storage): `words` and `kanji` (Carnet, src/mywords.ts), `scans` (history,
// src/history.ts, added in version 2), `books` (books of the history,
// src/books.ts, added in version 3).
const DB = 'shiori1'
const VERSION = 3
let dbp: Promise<IDBDatabase> | null = null

export function db(): Promise<IDBDatabase> {
  dbp ??= new Promise((resolve, reject) => {
    const rq = indexedDB.open(DB, VERSION)
    rq.onupgradeneeded = () => {
      const d = rq.result
      if (!d.objectStoreNames.contains('words')) d.createObjectStore('words', { keyPath: 'id' })
      if (!d.objectStoreNames.contains('kanji')) d.createObjectStore('kanji', { keyPath: 'ch' })
      if (!d.objectStoreNames.contains('scans')) d.createObjectStore('scans', { keyPath: 'id' })
      if (!d.objectStoreNames.contains('books')) d.createObjectStore('books', { keyPath: 'id' })
    }
    rq.onsuccess = () => {
      // Another tab opening a newer version: let it upgrade.
      rq.result.onversionchange = () => {
        rq.result.close()
        dbp = null
      }
      resolve(rq.result)
    }
    rq.onerror = () => reject(rq.error)
    rq.onblocked = () => reject(new Error('base de données bloquée'))
  })
  dbp.catch(() => (dbp = null))
  return dbp
}

export type StoreName = 'words' | 'kanji' | 'scans' | 'books'

/** One request in its own transaction, resolved once it is written. */
export function run<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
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
