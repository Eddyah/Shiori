// Link between the scanner (camera, reading, furigana: plain TypeScript, loaded
// once the scan screen is in the page) and the app's other screens.
export type ScanMode = 'intro' | 'live' | 'frozen' | 'photo' | 'picking' | 'off'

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
}

let provide: (api: ScannerApi) => void = () => {}
export const scanner: Promise<ScannerApi> = new Promise((resolve) => (provide = resolve))
export const provideScanner = (api: ScannerApi) => provide(api)
