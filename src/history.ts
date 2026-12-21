// Scan history (v1 milestone 4, plan validated 2026-12-20): each read of a
// photo, a frozen image or a still moment of the camera is kept on the phone
// (IndexedDB store `scans`, src/db.ts) with a reduced image and what the
// reading found (OCR items and their tokens), so that reopening it shows its
// furigana and its panel again without reading the page again. 200 scans at
// most, the oldest erased.
import { writable } from 'svelte/store'
import { run } from './db'
import type { OcrItem, Token } from './protocol'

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
}

export const scans = writable<ScanEntry[]>([]) // newest first
export const historyError = writable('')
const fail = (e: unknown) => historyError.set(`Historique : ${e instanceof Error ? e.message : String(e)}`)

let loaded: Promise<void> | null = null
export function loadScans(): Promise<void> {
  loaded ??= run<ScanEntry[]>('scans', 'readonly', (s) => s.getAll())
    .then((all) => scans.set(all.sort((a, b) => b.at - a.at)))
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
  let drop: ScanEntry[] = []
  scans.update((list) => {
    const next = [e, ...list.filter((x) => x.id !== e.id)].sort((a, b) => b.at - a.at)
    drop = next.slice(MAX_SCANS)
    return next.slice(0, MAX_SCANS)
  })
  try {
    await run('scans', 'readwrite', (s) => s.put(e))
    for (const d of drop) await run('scans', 'readwrite', (s) => s.delete(d.id))
  } catch (err) {
    fail(err)
  }
}

export async function removeScans(ids: string[]) {
  const gone = new Set(ids)
  scans.update((list) => list.filter((x) => !gone.has(x.id)))
  try {
    for (const id of ids) await run('scans', 'readwrite', (s) => s.delete(id))
  } catch (err) {
    fail(err)
  }
}

/** Share of lines in common: two reads of the same page while the phone
 *  barely moved are one scan, not two. */
export function sameText(a: string, b: string): boolean {
  const la = new Set(a.split('\n').filter((l) => l.length > 1))
  const lb = new Set(b.split('\n').filter((l) => l.length > 1))
  if (!la.size || !lb.size) return false
  let common = 0
  for (const l of la) if (lb.has(l)) common++
  return common / Math.min(la.size, lb.size) >= 0.6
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
