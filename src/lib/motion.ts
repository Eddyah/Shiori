// Transitions shared by the screens, the tab bar and the sheets, so that
// nothing appears or vanishes at once (asked by the user on 2026-12-21).
// All of them shrink to nothing when the « Animations » setting is off or the
// phone asks for reduced motion; the root then gets class `still`, which also
// cuts every CSS transition and animation (app.css).
import { get } from 'svelte/store'
import { cubicIn, cubicInOut, cubicOut } from 'svelte/easing'
import type { TransitionConfig } from 'svelte/transition'
import { settings } from './settings'

const reduced = matchMedia('(prefers-reduced-motion: reduce)')
let still = false
const update = () => {
  still = reduced.matches || !get(settings).motion
  document.documentElement.classList.toggle('still', still)
}
settings.subscribe(update)
reduced.addEventListener('change', update)

/** Whether things may move (setting on, and no reduced motion asked). */
export const moving = () => !still
export const ms = (d: number) => (still ? 0 : d)

/** Easing of a sheet or panel let go by the finger: it leaves at the finger's
 *  speed (px per ms), then goes on without a jolt. A fixed ease-out started
 *  far faster than the finger (« trop rapide », « pas saccadé », 2026-12-22). */
export function release(speed: number, distance: number, duration: number) {
  const a = Math.min(2.6, Math.max(0.3, (speed * duration) / Math.max(1, distance)))
  const b = 1.1 // still moving when it leaves the screen
  return (t: number) => a * (t ** 3 - 2 * t * t + t) + 3 * t * t - 2 * t ** 3 + b * (t ** 3 - t * t)
}
/** How long it takes (0.11 s at first for the sheets, too fast for the user;
 *  0.32 s, then « un tout petit peu plus rapide », 2026-12-22). */
export const RELEASE = 270
/** A sheet slides up: 0.29 s, the user's own figure (2026-12-22, after trying
 *  0.3, 0.48, 0.4, 0.35 and 0.27 s). */
export const SHEET_IN = 290
/** … down when closed without a swipe (✕, a tap beside it). */
export const SHEET_OUT = 210
/** … and its content sideways, word → kanji. */
export const SHEET_NEXT = 280

/** A book touched on the home screen comes to the middle and opens
 *  (BookFlight.svelte). Speed chosen by the user on 2026-12-22 (« 1.6 s » with
 *  the end of that time): twice as fast was too fast, twice as slow a little
 *  too slow. */
export const OPEN_BOOK = 1200
/** … then closes while going to its place at the top of its page (2026-12-23). */
export const CLOSE_BOOK = 700

/** A page of the history opens over the list it was touched in, and goes back:
 *  the list fades out while the page settles into place. 0.2 s, with the page
 *  still being laid out meanwhile, was « pas très smooth, trop rapide » for the
 *  user (2026-12-23). */
export const PAGE_IN = 420
export const PAGE_OUT = 340

/** « Éteindre »: the camera goes dark, then the home screen comes up out of it
 *  (the camera used to cut to black, then the home screen: « un peu violent »
 *  for the user, 2026-12-23). One after the other, never both mixed. */
export const CAMERA_OUT = 220
export const HOME_IN = 300

/** A book of « Par livre » opens: its page slides in over the books; and out
 *  when going back, about as long. 0.3 s, the books gone at once, then 0.23 to
 *  0.34 s for the way out were « trop rapides » for the user (2026-12-23). */
export const BOOK_IN = 540
export const BOOK_OUT = 500
/** A page let go after a swipe to the right (lib/swipeBack.ts), or slid away by a
 *  tap: from the finger's speed (`v`, of the whole way in the whole time) to still. */
export const swipeEase = (v: number) => `cubic-bezier(0.35, ${Math.min(0.9, 0.35 * Math.max(0, v)).toFixed(3)}, 0.3, 1)`
/** … and its time for `dist` px at `v` px per ms. Tapped or let go still:
 *  BOOK_OUT; flicked: a little faster. */
export const swipeTime = (back: boolean, dist: number, v: number) => ms(back ? Math.min(BOOK_OUT, Math.max(380, (1.8 * dist) / Math.max(v, 0.1))) : 320)
/** « Par jour » / « Par livre »: the two lists slide side by side, with the
 *  label of the tab (`.tabs` in app.css has the same time and easing). */
export const VIEW_TURN = 460

/** A block or a screen comes in: fades in while rising a few points. */
export function viewIn(_: Element, { y = 10, duration = 220 } = {}): TransitionConfig {
  return { duration: ms(duration), easing: cubicOut, css: (t, u) => `opacity:${t};transform:translateY(${u * y}px)` }
}

/** A list goes away as a page opens from it: it fades out over the page. */
export function viewOut(_: Element, { fade = true, duration = 200, soft = false } = {}): TransitionConfig {
  return {
    duration: ms(duration),
    easing: soft ? cubicInOut : cubicIn, // soft: a page opens under it
    css: (t) => `pointer-events:none;z-index:9;opacity:${fade ? t : 1}`,
  }
}

/** From tab to tab: short, they are touched often (0.3 s without mixing the
 *  screens up, agreed with the user on 2026-12-23; a 0.22 s cross-fade before). */
export const TAB = 300
/** A tab's screen comes in from its side, `from` 1 = right, -1 = left, 0 = not
 *  at all (its page goes away over it). It stays opaque. */
export function tabIn(_: Element, { from = 1 } = {}): TransitionConfig {
  return { duration: from ? ms(TAB) : 0, easing: gentle, css: (_t, u) => `transform:translateX(${from * u * 100}%);will-change:transform` }
}
/** … and leaves on the other side: a little way under the next one, or, towards
 *  the scanner (`off`), all the way over it, since the camera does not move. */
export function tabOut(_: Element, { to = -1, off = false } = {}): TransitionConfig {
  return { duration: ms(TAB), easing: gentle, css: (_t, u) => `pointer-events:none;z-index:${off ? 10 : 9};transform:translateX(${to * u * (off ? 100 : 30)}%);will-change:transform` }
}

/** cubic-bezier(0.35, 0, 0.3, 1), as `swipeEase(0)` in History.svelte and
 *  `.settings` below its pages: starts and ends gently. */
function gentle(x: number) {
  if (x <= 0 || x >= 1) return Math.min(1, Math.max(0, x))
  const at = (p1: number, p2: number, s: number) => 3 * p1 * s * (1 - s) ** 2 + 3 * p2 * s * s * (1 - s) + s ** 3
  let lo = 0, hi = 1
  for (let i = 0; i < 24; i++) {
    const s = (lo + hi) / 2
    if (at(0.35, 0.3, s) < x) lo = s
    else hi = s
  }
  return at(0, 1, (lo + hi) / 2)
}

/** A page that slides over the screen it was opened from, and off it when going
 *  back: Réglages, and Avancé, Licences and the presentation over Réglages. The
 *  page stays opaque: faded over a short way, the texts of both screens were
 *  mixed up for a moment (« pas naturel » for the user, 2026-12-23). Same speed
 *  as a book's page. Swiped away (swipeOff in lib/swipeBack.ts), it is gone already. */
export function push(node: Element) {
  return (o?: { direction: 'in' | 'out' }): TransitionConfig => (node as HTMLElement).dataset.swiped ? { duration: 0 } : ({
    // In: drawn first (a line of it shows), else WebKit loses the start of the way.
    delay: o?.direction === 'in' ? ms(PUSH_WAIT) : 0,
    duration: ms(o?.direction === 'in' ? BOOK_IN : BOOK_OUT),
    easing: gentle,
    // Out, a little further than the edge: its shadow too.
    css: (_t, u) => `transform:translateX(${u * (innerWidth + (o?.direction === 'in' ? -1 : 30))}px);box-shadow:0 0 26px rgba(0, 0, 0, 0.45);will-change:transform`,
  })
}
const PUSH_WAIT = 64

/** The tab bar slides below the screen edge (frozen image, photo). */
export function bar(node: Element, { duration = 220 } = {}): TransitionConfig {
  const h = (node as HTMLElement).offsetHeight || 80
  return { duration: ms(duration), easing: cubicOut, css: (_t, u) => `transform:translateY(${u * h}px)` }
}

/** Plain fade (the dimmed backdrop under a sheet). */
export function fade(_: Element, { duration = 200 } = {}): TransitionConfig {
  return { duration: ms(duration), css: (t) => `opacity:${t}` }
}

/** Lists and buttons that open, close or go away in Historique: they used to
 *  jump (« trop rapide » for the user, 2026-12-22). */
export const SOFT = 340

/** A block that opens or closes in height, pushing what is below. */
export function fold(node: Element, { duration = SOFT } = {}): TransitionConfig {
  const s = getComputedStyle(node)
  const css = ['height', 'padding-top', 'padding-bottom', 'margin-top', 'margin-bottom'].map((k) => [k, parseFloat(s.getPropertyValue(k)) || 0] as const)
  return {
    duration: ms(duration),
    easing: cubicInOut,
    css: (t) => `overflow:hidden;min-height:0;pointer-events:none;opacity:${t};${css.map(([k, v]) => `${k}:${v * t}px`).join(';')}`,
  }
}

/** An item of a flex row that opens or closes in width; `gap`: that of the
 *  row. Rows out of the screen do not move (200 scans at most). */
export function widen(node: Element, { gap = 0, duration = SOFT } = {}): TransitionConfig {
  const r = node.getBoundingClientRect()
  if (still || r.bottom < 0 || r.top > innerHeight) return { duration: 0 }
  const w = (node as HTMLElement).offsetWidth
  return { duration, easing: cubicInOut, css: (t, u) => `min-width:0;overflow:hidden;opacity:${t};width:${w * t}px;margin-right:${-gap * u}px` }
}

/** A floating block that comes up from the bottom, and goes back. */
export function lift(node: Element, { duration = SOFT } = {}): TransitionConfig {
  const h = (node as HTMLElement).offsetHeight || 120
  return { duration: ms(duration), easing: cubicOut, css: (t, u) => `pointer-events:${t < 1 ? 'none' : 'auto'};opacity:${t};transform:translateY(${u * h * 0.6}px)` }
}
