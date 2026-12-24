// Messages exchanged between the page and the two workers.

export type ModelId = 'v6-tiny' | 'v6-small' | 'v5-mobile'
export type Backend = 'auto' | 'wasm'

export type Box = { x: number; y: number; width: number; height: number }
// ink: where the line's ink really is (the OCR box overflows), see src/ink.ts.
// walls: lines separated from this one by a stroke (bubble edge, panel edge, page fold).
// Slanted or curved line reread straightened (rereadSlanted): box is the
// line's box as if it were straight, path its real centre line
// (x0, y0, x1, y1…), angle its mean slope in degrees. See src/bend.ts.
// alts: for each character of the text, the other signs the reader hesitated
// on, most likely first (none in the scans kept before 2026-12-22). fixed: a
// line corrected by hand (src/scan/fix.ts), never dropped as noise. facing:
// beyond the binding, on the facing page of a manga (src/binding.ts).
export type OcrItem = { text: string; box: Box; confidence: number; ink?: Box; walls?: number[]; angle?: number; path?: number[]; alts?: string[]; fixed?: true; facing?: true }

export type OcrRequest =
  | { type: 'init'; model: ModelId; backend: Backend; detThresh?: number; detPixels?: number }
  | { type: 'run'; id: number; bitmap: ImageBitmap }
  // One line cropped from a page, read again for its `alts` only.
  | { type: 'line'; id: number; bitmap: ImageBitmap }
  | { type: 'dispose' }

export type OcrResponse =
  | {
      type: 'ready'
      initMs: number
      webgpuAvailable: boolean
      providers: string
      fallback: string | null
      localModels: boolean
      crossOriginIsolated: boolean
    }
  // First launch: bytes of the models downloaded so far.
  | { type: 'progress'; got: number; total: number }
  | { type: 'result'; id: number; ms: number; items: OcrItem[]; detect?: string; gpuCache?: number }
  | { type: 'line'; id: number; text: string; alts?: string[] }
  | { type: 'disposed' }
  | { type: 'error'; id?: number; message: string }

export type Token = {
  surface: string
  reading: string // in hiragana, empty if unknown
  base: string // dictionary form (行っ → 行く)
  start: number // position of the first character in the line's text
  said?: string // reading of `base` chosen by hand (src/scan/fix.ts)
}

export type LangRequest = { type: 'tokenize'; id: number; texts: string[] }

export type LangResponse =
  | { type: 'ready'; loadMs: number }
  | { type: 'result'; id: number; ms: number; tokens: Token[][] }
  | { type: 'error'; id?: number; message: string }
