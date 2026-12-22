// Link between the scanner (camera, reading, furigana: plain TypeScript, loaded
// once the scan screen is in the page) and the app's other screens.
import type { ScanEntry } from '../history'
import type { Token } from '../protocol'
export type ScanMode = 'intro' | 'live' | 'frozen' | 'photo' | 'picking' | 'off'

/** A word to mark on a page reopened from the Carnet, and the sentence or
 *  bubble it was saved with. `id`: its key in the Carnet. */
export type PageMark = { word: string; context?: string; id?: string }
/** Text searched in Historique: the page opens on the first bubble with it. */
export type PageFind = { find: string }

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
  // Word segmentation with readings (kuromoji, the scanner's worker), for
  // the furigana of example sentences. Empty lists if it is unavailable.
  tokenize: (texts: string[]) => Promise<Token[][]>
}

let provide: (api: ScannerApi) => void = () => {}
export const scanner: Promise<ScannerApi> = new Promise((resolve) => (provide = resolve))
export const provideScanner = (api: ScannerApi) => provide(api)
