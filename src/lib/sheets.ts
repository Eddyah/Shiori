// Word and kanji sheets, shown over any screen (the scanned page stays
// underneath). A stack: word → one of its kanji → a word with that kanji…
import { writable } from 'svelte/store'

// context: the bubble or sentence the word was found in (kept with the word
// when it is saved); book: the book of the scan it was found in (kept with
// the word or kanji saved from that sheet, Carnet filter « par livre »).
export type WordRef = { word: string; reading: string; senses: string[]; context?: string; book?: string }
export type SheetEntry = { kind: 'word'; w: WordRef } | { kind: 'kanji'; ch: string; from?: string; context?: string; book?: string }

export const sheets = writable<SheetEntry[]>([])

export const openWordSheet = (w: WordRef) => sheets.set([{ kind: 'word', w }])
export const pushSheet = (e: SheetEntry) => sheets.update((s) => [...s, e])
export const popSheet = () => sheets.update((s) => s.slice(0, -1))
export const closeSheets = () => sheets.set([])
