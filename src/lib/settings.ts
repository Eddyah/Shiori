// App settings, kept on the phone and shared by the screens and the scanner.
import { writable } from 'svelte/store'
import type { Backend, ModelId } from '../protocol'

// known: known kanji, whose furigana are hidden (5 = N5, 4 = N5 and N4…; 0 = none).
// lens: "macro" = virtual camera (switches to macro by itself up close), "main" =
// main lens only (no macro switch, sharp image on a large page).
// theme: "auto" follows the iPhone (light or dark mode).
// newPerDay: new review cards (words and kanji) introduced each day.
export type Theme = 'auto' | 'light' | 'dark'
export type Settings = {
  model: ModelId
  res: number
  interval: number
  backend: Backend
  boxes: boolean
  known: number
  lens: 'macro' | 'main'
  theme: Theme
  newPerDay: number
}

export const DEFAULTS: Settings = { model: 'v6-small', res: 1280, interval: -1, backend: 'auto', boxes: false, known: 0, lens: 'macro', theme: 'dark', newPerDay: 20 }

const KEY = 'shiori1.settings'
// Key of the prototype's settings: read once, at the first launch of this version.
const PROTOTYPE_KEY = 'toumei-proto'

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY) ?? localStorage.getItem(PROTOTYPE_KEY)
    return { ...DEFAULTS, ...JSON.parse(raw ?? '{}') }
  } catch {
    return { ...DEFAULTS }
  }
}

export const settings = writable<Settings>(load())

settings.subscribe((s) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    // storage unavailable: never mind
  }
})
