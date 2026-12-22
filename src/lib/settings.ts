// App settings, kept on the phone and shared by the screens and the scanner.
import { writable } from 'svelte/store'
import type { Backend, ModelId } from '../protocol'

// known: known kanji, whose furigana are hidden (5 = N5, 4 = N5 and N4…; 0 = none).
// lens: "macro" = virtual camera (switches to macro by itself up close), "main" =
// main lens only (no macro switch, sharp image on a large page).
// theme: "auto" follows the iPhone (light or dark mode).
// quizWords, quizKanji, quizMode: last choices on the quiz start screen
// (-1 = all; readings answered among choices, typed, or a mix).
// hideMasteredRuby / hideMasteredRubyAt: no furigana for the Carnet's words
// and kanji mastered (quiz) at that percentage or more. hideMasteredWords /
// hideMasteredWordsAt: those words leave the panel's word list. Both off by
// default (asked by the user on 2026-12-21).
// motion: transitions and small animations (asked by the user on 2026-12-21);
// off, or when the iPhone asks for reduced motion, nothing moves (src/lib/motion.ts).
export type Theme = 'auto' | 'light' | 'dark'
// carnetSort: order of the Carnet (asked by the user on 2026-12-22).
export type CarnetSort = 'date' | 'mastery' | 'level'
export type Settings = {
  model: ModelId
  res: number
  interval: number
  backend: Backend
  boxes: boolean
  known: number
  lens: 'macro' | 'main'
  theme: Theme
  quizWords: number
  quizKanji: number
  quizMode: 'choice' | 'typed' | 'mix'
  hideMasteredRuby: boolean
  hideMasteredRubyAt: number
  hideMasteredWords: boolean
  hideMasteredWordsAt: number
  motion: boolean
  carnetSort: CarnetSort
}

export const DEFAULTS: Settings = { model: 'v6-small', res: 1280, interval: -1, backend: 'auto', boxes: false, known: 0, lens: 'macro', theme: 'dark', quizWords: 10, quizKanji: 5, quizMode: 'mix', hideMasteredRuby: false, hideMasteredRubyAt: 80, hideMasteredWords: false, hideMasteredWordsAt: 80, motion: true, carnetSort: 'date' }

const KEY = 'shiori1.settings'
// Key of the prototype's settings: read once, at the first launch of this version.
const PROTOTYPE_KEY = 'toumei-proto'

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY) ?? localStorage.getItem(PROTOTYPE_KEY)
    const { newPerDay: _, ...saved } = JSON.parse(raw ?? '{}')
    return { ...DEFAULTS, ...saved }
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
