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
  openScan: (e: ScanEntry, look?: PageMark | PageFind) => void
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
}

let provide: (api: ScannerApi) => void = () => {}
export const scanner: Promise<ScannerApi> = new Promise((resolve) => (provide = resolve))
export const provideScanner = (api: ScannerApi) => provide(api)
