// Messages échangés entre la page et les deux workers.

export type ModelId = 'v6-tiny' | 'v6-small' | 'v5-mobile'
export type Backend = 'auto' | 'wasm'

export type Box = { x: number; y: number; width: number; height: number }
// ink : où est vraiment l'encre de la ligne (le cadre de l'OCR déborde), voir src/ink.ts.
// walls : lignes dont un trait (bord de bulle, de case, pli de page) sépare celle-ci.
export type OcrItem = { text: string; box: Box; confidence: number; ink?: Box; walls?: number[] }

export type OcrRequest =
  | { type: 'init'; model: ModelId; backend: Backend; detThresh?: number; detPixels?: number }
  | { type: 'run'; id: number; bitmap: ImageBitmap }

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
  | { type: 'result'; id: number; ms: number; items: OcrItem[]; detect?: string }
  | { type: 'error'; id?: number; message: string }

export type Token = {
  surface: string
  reading: string // en hiragana, vide si inconnue
  start: number // position du premier caractère dans le texte de la ligne
}

export type LangRequest = { type: 'tokenize'; id: number; texts: string[] }

export type LangResponse =
  | { type: 'ready'; loadMs: number }
  | { type: 'result'; id: number; ms: number; tokens: Token[][] }
  | { type: 'error'; id?: number; message: string }

export type TranslateRequest = { type: 'load' } | { type: 'translate'; id: number; texts: string[] }
export type TranslateResponse =
  | { type: 'progress'; file: string; loaded: number; total: number }
  | { type: 'ready'; ms: number }
  | { type: 'partial'; id: number; index: number; text: string }
  | { type: 'result'; id: number; texts: string[]; ms: number }
  | { type: 'error'; id?: number; message: string }
