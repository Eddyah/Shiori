// Transitions shared by the screens, the tab bar and the sheets, so that
// nothing appears or vanishes at once (asked by the user on 2026-12-21).
// All of them shrink to nothing when the phone asks for reduced motion.
import { cubicIn, cubicOut } from 'svelte/easing'
import type { TransitionConfig } from 'svelte/transition'

const reduced = matchMedia('(prefers-reduced-motion: reduce)')
export const ms = (d: number) => (reduced.matches ? 0 : d)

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
