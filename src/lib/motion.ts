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

/** « Ajouter au carnet »: a small vermilion bookmark drops from the button
 *  into the Carnet tab (where the tab bar has it, or would have it when it is
 *  hidden), about 0.3 s (asked by the user on 2026-12-21). */
export function dropBookmark(from: Element | null) {
  if (still || !from) return
  const a = from.getBoundingClientRect()
  const tab = [...document.querySelectorAll<HTMLElement>('.tabbar .tab')][1]
  const icon = tab?.querySelector('svg')?.getBoundingClientRect()
  const to = icon ? { x: icon.left + icon.width / 2, y: icon.top + icon.height / 2 } : { x: (innerWidth * 3) / 8, y: innerHeight + 10 }
  const x0 = a.left + a.width / 2
  const y0 = a.top + a.height / 2
  const el = document.createElement('div')
  el.setAttribute('aria-hidden', 'true')
  el.style.cssText = `position:fixed;z-index:300;left:${x0 - 9}px;top:${y0 - 11}px;width:18px;height:22px;pointer-events:none;color:#b83a2a;filter:drop-shadow(0 2px 3px rgba(0,0,0,.3))`
  el.innerHTML = '<svg width="18" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M6 1h12v22l-6-4.5L6 23z"/></svg>'
  document.body.append(el)
  const dx = to.x - x0
  const dy = to.y - y0
  // Up a little, then down into the tab, shrinking.
  const run = el.animate(
    [
      { transform: 'translate(0, 0) scale(1) rotate(0deg)', opacity: 1 },
      { transform: `translate(${dx * 0.25}px, ${Math.min(-18, dy * 0.1)}px) scale(1.15) rotate(-8deg)`, opacity: 1, offset: 0.3 },
      { transform: `translate(${dx}px, ${dy}px) scale(0.55) rotate(0deg)`, opacity: icon ? 1 : 0.2 },
    ],
    { duration: 320, easing: 'cubic-bezier(0.5, 0, 0.6, 1)' },
  )
  run.onfinish = () => {
    el.remove()
    tab?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 220, easing: 'ease-out' })
  }
  run.oncancel = () => el.remove()
}
