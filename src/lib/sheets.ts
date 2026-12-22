// Word and kanji sheets, shown over any screen (the scanned page stays
// underneath). A stack: word → one of its kanji → a word with that kanji…
import { writable } from 'svelte/store'
import type { SeenPage } from '../pages'

// context: the bubble or sentence the word was found in (kept with the word
// when it is saved); scan and book: the scan it was found in, and its book
// (kept with the word or kanji saved from that sheet, src/books.ts).
export type WordRef = { word: string; reading: string; senses: string[]; context?: string; book?: string; scan?: string }
// pages: the pages of a word or kanji of the Carnet (« Vu dans 3 pages »).
// top: where the sheet was scrolled when one of its pages was opened.
export type SheetEntry = (
  | { kind: 'word'; w: WordRef }
  | { kind: 'kanji'; ch: string; from?: string; context?: string; book?: string; scan?: string }
  | { kind: 'pages'; name: string; pages: SeenPage[] }
) & { top?: number }

export const sheets = writable<SheetEntry[]>([])

export const openWordSheet = (w: WordRef) => sheets.set([{ kind: 'word', w }])
export const pushSheet = (e: SheetEntry) => sheets.update((s) => [...s, e])
export const popSheet = () => sheets.update((s) => s.slice(0, -1))
export const closeSheets = () => sheets.set([])
