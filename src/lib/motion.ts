// Transitions shared by the screens, the tab bar and the sheets, so that
// nothing appears or vanishes at once (asked by the user on 2026-12-21).
// All of them shrink to nothing when the « Animations » setting is off or the
// phone asks for reduced motion; the root then gets class `still`, which also
// cuts every CSS transition and animation (app.css).
import { get } from 'svelte/store'
import { cubicIn, cubicOut } from 'svelte/easing'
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
/** How long it takes (0.11 s at first for the sheets, too fast for the user). */
export const RELEASE = 320

/** A tab's screen comes in: fades in while rising a few points. */
export function viewIn(_: Element, { y = 10, duration = 220 } = {}): TransitionConfig {
  return { duration: ms(duration), easing: cubicOut, css: (t, u) => `opacity:${t};transform:translateY(${u * y}px)` }
}

/** A tab's screen goes away. Towards the scanner it fades out over the
 *  camera; towards another screen it stays still under the new one, which
 *  fades in on top (two screens fading together would flash the background). */
export function viewOut(_: Element, { fade = true, duration = 200 } = {}): TransitionConfig {
  return {
    duration: ms(duration),
    easing: cubicIn,
    css: (t) => `pointer-events:none;z-index:9;opacity:${fade ? t : 1}`,
  }
}

/** A screen pushed from the right (Réglages), and back. */
export function push(_: Element, { x = 40, duration = 240 } = {}): TransitionConfig {
  return { duration: ms(duration), easing: cubicOut, css: (t, u) => `opacity:${t};transform:translateX(${u * x}px)` }
}

/** The tab bar slides below the screen edge (frozen image, photo). */
export function bar(node: Element, { duration = 220 } = {}): TransitionConfig {
  const h = (node as HTMLElement).offsetHeight || 80
  return { duration: ms(duration), easing: cubicOut, css: (_t, u) => `transform:translateY(${u * h}px)` }
}

/** Plain fade (the dimmed backdrop under a sheet). */
export function fade(_: Element, { duration = 200 } = {}): TransitionConfig {
  return { duration: ms(duration), css: (t) => `opacity:${t}` }
}
