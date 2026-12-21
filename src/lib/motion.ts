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
