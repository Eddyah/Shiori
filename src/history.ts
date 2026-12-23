// Scan history (v1 milestone 4, plan validated 2026-12-20): each read of a
// photo, a frozen image or a still moment of the camera is kept on the phone
// (IndexedDB store `scans`, src/db.ts) with a reduced image and what the
// reading found (OCR items and their tokens), so that reopening it shows its
// furigana and its panel again without reading the page again. 200 scans at
// most, the oldest erased.
import { get, writable } from 'svelte/store'
import { run } from './db'
import { log } from './journal'
import type { OcrItem, Token } from './protocol'
import type { Fix } from './scan/fix'

export const MAX_SCANS = 200
// Longest side of the kept image, and of its thumbnail, in pixels.
export const IMAGE_SIDE = 1600
export const THUMB_SIDE = 240

// livre: running text (text mode); manga: several bubbles; texte: the rest
// (a sign, a menu, a short note).
export type ScanKind = 'livre' | 'manga' | 'texte'
export type ScanEntry = {
  id: string
  at: number // time of the read (ms)
  source: 'photo' | 'frozen' | 'live'
  kind: ScanKind
  count: number // bubbles (manga) or words with kanji
  text: string // lines read, joined by line breaks
  image: Blob // JPEG, IMAGE_SIDE at most
  thumb: Blob // JPEG, THUMB_SIDE at most
  w: number // size of `image`
  h: number
  readW: number // size of the image that was read (coordinates of `items`)
  readH: number
  items: OcrItem[]
  tokens: Token[][]
  textMode?: 'manga' | 'texte' // « Manga / Texte » forced on that image
  book?: string // book it belongs to (src/books.ts)
  fixes?: Fix[] // corrected by hand; already done in `items`, put back on a new reading
}

export const scans = writable<ScanEntry[]>([]) // newest first
export const historyError = writable('')
const fail = (e: unknown) => historyError.set(`Historique : ${e instanceof Error ? e.message : String(e)}`)

// In Safari, an image read from the database is only a link to its file there.
// Writing its scan again (page scanned again, filed, corrected) or erasing it
// removes that file: the image already in hand could no longer be read until
// the app was closed and opened again (« Image illisible », the user,
// 2026-12-23), the scan could no longer be written, and « Annuler » lost an
// erased one for good. So the images of a scan are copied into memory before
// it is written or erased. Not those made since the launch: already in memory.
const onDisk = new WeakSet<Blob>()
const copies = new WeakMap<Blob, Promise<Blob>>()
function inMemory(b: Blob): Promise<Blob> {
  if (!onDisk.has(b)) return Promise.resolve(b)
  let copy = copies.get(b)
  if (!copy) {
    copy = b.arrayBuffer().then((data) => new Blob([data], { type: b.type }))
    copies.set(b, copy)
    copy.catch(() => copies.delete(b))
  }
  return copy
}
/** The scan with images that stay readable whatever becomes of its record. */
async function detached(e: ScanEntry): Promise<ScanEntry> {
  try {
    const [image, thumb] = await Promise.all([inMemory(e.image), inMemory(e.thumb)])
    return image === e.image && thumb === e.thumb ? e : { ...e, image, thumb }
  } catch (err) {
    log(`historique : image illisible (${err instanceof Error ? err.message : err})`)
    return e
  }
}
// One write at a time: « Annuler » touched while scans are still being erased
// must come after.
let writes: Promise<unknown> = Promise.resolve()
function inTurn(f: () => Promise<void>): Promise<void> {
  const done = writes.then(f).catch(fail)
  writes = done
  return done
}
/** Can its image still be read? */
export const readable = (e: ScanEntry) => inMemory(e.image).then(() => true, () => false)

let loaded: Promise<void> | null = null
export function loadScans(): Promise<void> {
  loaded ??= run<ScanEntry[]>('scans', 'readonly', (s) => s.getAll())
    .then((all) => {
      for (const e of all) for (const b of [e.image, e.thumb]) onDisk.add(b)
      scans.set(all.sort((a, b) => b.at - a.at))
    })
    .catch((e) => {
      loaded = null
      fail(e)
    })
  return loaded
}

export const newScanId = (at = Date.now()) => `${at.toString(36)}-${Math.random().toString(36).slice(2, 7)}`

/** Adds a scan (or replaces the one with the same id), then erases the
 *  oldest beyond MAX_SCANS. */
export async function putScan(e: ScanEntry) {
  await loadScans()
  e = await detached(e)
  let drop: ScanEntry[] = []
  scans.update((list) => {
    const next = [e, ...list.filter((x) => x.id !== e.id)].sort((a, b) => b.at - a.at)
    drop = next.slice(MAX_SCANS)
    return next.slice(0, MAX_SCANS)
  })
  await inTurn(async () => {
    await run('scans', 'readwrite', (s) => s.put(e))
    for (const d of drop) await run('scans', 'readwrite', (s) => s.delete(d.id))
  })
}

export async function removeScans(ids: string[]) {
  const gone = new Map(get(scans).filter((x) => ids.includes(x.id)).map((x) => [x.id, x]))
  scans.update((list) => list.filter((x) => !gone.has(x.id)))
  await inTurn(async () => {
    for (const id of ids) {
      const e = gone.get(id)
      if (e) await detached(e) // for « Annuler »
      await run('scans', 'readwrite', (s) => s.delete(id))
    }
  })
}

/** Writes scans as given, over those of the same id: scans just erased (« Annuler »
 *  in Historique), or taken out of a deleted book and back (src/books.ts). */
export async function restoreScans(entries: ScanEntry[]) {
  const list = await Promise.all(entries.map(detached))
  const back = new Set(list.map((e) => e.id))
  scans.update((l) => [...list, ...l.filter((x) => !back.has(x.id))].sort((a, b) => b.at - a.at))
  await inTurn(async () => {
    await Promise.all(list.map((e) => run('scans', 'readwrite', (s) => s.put(e))))
  })
}

const JA = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/

/** Japanese characters of a text: how much of the page was read. */
export const japaneseCount = (text: string) => [...text].filter((c) => JA.test(c)).length

/** Pairs of neighbouring Japanese characters, line by line. */
function pairs(text: string): Set<string> {
  const out = new Set<string>()
  for (const line of text.split('\n')) {
    const ja = [...line].filter((c) => JA.test(c))
    for (let i = 0; i + 1 < ja.length; i++) out.add(ja[i] + ja[i + 1])
  }
  return out
}

/** The same page read again (asked by the user on 2026-12-21: the history
 *  filled with copies of one page). The OCR rarely reads a page twice in
 *  exactly the same lines, so we compare the pairs of neighbouring
 *  characters of the two readings: at least 60 % in common (Dice). Two
 *  different pages share far fewer (particles and endings), and a page and
 *  a small part of it (one bubble) stay two scans. Below 8 pairs (a word or
 *  two), only the same text counts. */
export function samePage(a: string, b: string): boolean {
  if (a === b) return true
  const pa = pairs(a)
  const pb = pairs(b)
  if (Math.min(pa.size, pb.size) < 8) return false
  let common = 0
  for (const p of pa) if (pb.has(p)) common++
  return (2 * common) / (pa.size + pb.size) >= 0.6
}

const flat = (s: string) => s.replace(/\s+/g, '')
type Finder = (context: string) => boolean
const finders = new WeakMap<ScanEntry, Finder>()

/** Does this bubble or sentence (kept with a saved word) come from that scan?
 *  The scan keeps its lines as the OCR listed them, not in reading order, so
 *  a bubble of several columns is looked for as a chain of whole lines (the
 *  end of a line first and the start of one last, for a sentence). A page
 *  read again since then may differ by a few characters: 75 % of the pairs of
 *  neighbouring characters are then enough, from 8 pairs up. */
export function isFrom(e: ScanEntry, context: string | undefined): boolean {
  const c = flat(context ?? '')
  if (!c) return false
  let find = finders.get(e)
  if (!find) finders.set(e, (find = finder(e.text)))
  return find(c)
}
const contextPairs = new Map<string, Set<string>>()
// Asked for every scan and every saved word when Historique opens (up to 200
// scans): almost all are unrelated and must be told apart at once.
function finder(text: string): Finder {
  const lines = text.split('\n').map(flat).filter(Boolean)
  const all = lines.join('')
  const signs = new Set(all)
  const known = new Map<string, boolean>()
  let index: { whole: Set<string>; sizes: number[]; starts: Set<string>; ends: Set<string>; pairs: Set<string> } | null = null
  const build = () => {
    const whole = new Set(lines)
    const starts = new Set<string>()
    const ends = new Set<string>()
    for (const l of whole) {
      for (let n = 1; n <= l.length; n++) {
        starts.add(l.slice(0, n))
        ends.add(l.slice(-n))
      }
    }
    return { whole, sizes: [...new Set(lines.map((l) => l.length))], starts, ends, pairs: pairs(text) }
  }
  const search = (c: string) => {
    if (all.includes(c)) return true
    const size = [...c].length
    let absent = 0
    for (const ch of c) if (!signs.has(ch) && ++absent > size / 4) return false
    index ??= build()
    if (!absent) {
      // reach[i]: the first i characters are a chain of lines.
      const reach = Array<boolean>(c.length + 1).fill(false)
      for (let i = 1; i < c.length; i++) {
        if (!reach[i] && !index.ends.has(c.slice(0, i))) continue
        if (index.starts.has(c.slice(i))) return true
        for (const n of index.sizes) if (i + n < c.length && index.whole.has(c.slice(i, i + n))) reach[i + n] = true
      }
    }
    let want = contextPairs.get(c)
    if (!want) contextPairs.set(c, (want = pairs(c)))
    if (want.size < 8) return false
    let missing = 0
    for (const p of want) if (!index.pairs.has(p) && ++missing > want.size / 4) return false
    return true
  }
  return (c) => {
    let found = known.get(c)
    if (found === undefined) known.set(c, (found = search(c)))
    return found
  }
}

/** JPEG of a bitmap reduced to `side` pixels at most. */
export async function jpeg(src: CanvasImageSource, w: number, h: number, side: number, quality: number) {
  const s = Math.min(1, side / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w * s))
  c.height = Math.max(1, Math.round(h * s))
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height)
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', quality))
  const size = { w: c.width, h: c.height }
  c.width = 0
  c.height = 0
  if (!blob) throw new Error('image non enregistrable')
  return { blob, ...size }
}

/** The first line worth showing: the first one with Japanese in it. */
export function firstLine(text: string): string {
  const lines = text.split('\n')
  return lines.find((l) => /[\u3040-\u30ff\u3400-\u9fff]/.test(l)) ?? lines[0] ?? ''
}
