// Link between the scanner (camera, reading, furigana: plain TypeScript, loaded
// once the scan screen is in the page) and the app's other screens.
import type { ScanEntry } from '../history'
import type { Passage, Sought } from '../occurrences'
import type { Token } from '../protocol'
export type ScanMode = 'intro' | 'live' | 'frozen' | 'photo' | 'picking' | 'off'

/** A word or kanji to mark on a page reopened from the Carnet, and the sentence
 *  or bubble to open the panel on. `id`: the word's key in the Carnet. */
export type PageMark = { what: Sought; context?: string; id?: string }
/** Text searched in Historique: the page opens on the first bubble with it. */
export type PageFind = { find: string }

/** The bubble or sentence being corrected (FixSheet.svelte): its place among
 *  the others, and its characters (`br`: first of a new row). */
export type FixView = { index: number; total: number; kind: 'Bulle' | 'Phrase'; chars: { c: string; br: boolean }[] }
/** A word of that text once corrected: `surface` as written there, from the
 *  character `start` on. */
export type FixWord = { word: string; reading: string; sense: string; surface: string; start: number }
export type FixReading = { said: string; reading: string; sense: string }
/** A word or kanji of the Carnet that came from what was misread. `now`: what
 *  is printed (none known: null); `have`: already in the Carnet. */
export type FixGone = { old: { text: string; reading: string; sense: string }; now: { text: string; reading: string; sense: string } | null; have: boolean }
export type FixDone = { message: string; gone: FixGone[]; replace: () => Promise<void>; undo: () => Promise<void> }
// `cells`: one string per character of FixView.chars, as it should be (the
// same, another one, empty: taken off, several: some were skipped).
export type FixApi = {
  /** The bubble in red in the panel; freezes a live camera. */
  open: () => FixView | null
  /** The one before or after; it becomes the active one. */
  go: (step: -1 | 1) => FixView | null
  /** Draws that part of the page: the whole bubble, or around a character. */
  crop: (canvas: HTMLCanvasElement, k: number | null) => void
  /** The other signs the reader hesitated on for that character. */
  others: (k: number) => Promise<string[]>
  /** The word that character belongs to, or null. */
  word: (cells: string[], k: number) => Promise<FixWord | null>
  readings: (w: FixWord) => Promise<FixReading[]>
  /** null: the page has changed meanwhile. */
  save: (cells: string[], reading: { w: FixWord; r: FixReading } | null) => Promise<FixDone | null>
}

export type ModelLoad = { got: number; total: number }

export type ScannerApi = {
  // Leaving or coming back to the « Scanner » tab.
  pause: () => void
  resume: () => void
  // Called at once with the current mode, then at every change.
  onMode: (f: (m: ScanMode) => void) => void
  // Measurements shown in « Réglages ».
  metrics: () => [string, string][]
  report: () => string
  lastText: () => string
  jmdictDate: () => Promise<string>
  // History: reopen a scan (its image and reading, no new read); whether the
  // image shown comes from the history; ✕ on such a scan (back
  // to where it was opened). `look`: a word to mark on it, or a text to find.
  // Answers once the page is ready to be seen; false: another one was asked for.
  openScan: (e: ScanEntry, look?: PageMark | PageFind) => Promise<boolean>
  onOrigin: (f: (fromHistory: boolean) => void) => void
  // Scan of the history shown, new or reopened (null: none, or not kept yet).
  onShown: (f: (id: string | null) => void) => void
  onLeave: (f: () => void) => void
  // Bubbles and sentences of a scan of the history in reading order, as they are
  // on its page, without showing it.
  passages: (e: ScanEntry) => Passage[]
  // Models being downloaded (first launch), in bytes; null: nothing to wait for.
  onLoading: (f: (p: ModelLoad | null) => void) => void
  // Word segmentation with readings (kuromoji, the scanner's worker), for
  // the furigana of example sentences. Empty lists if it is unavailable.
  tokenize: (texts: string[]) => Promise<Token[][]>
  // The pencil of the panel, and what the correction sheet needs.
  onFix: (f: () => void) => void
  fix: FixApi
}

let provide: (api: ScannerApi) => void = () => {}
export const scanner: Promise<ScannerApi> = new Promise((resolve) => (provide = resolve))
export const provideScanner = (api: ScannerApi) => provide(api)
