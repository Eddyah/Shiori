// Swipe to the right to go back, from anywhere on a page (asked by the user on
// 2026-12-23 for the page of a book, as « ‹ Livres »). `el` is what is touched:
// the whole screen, its empty parts too. The page follows the
// finger; let go past a third of the width, or flicked, it goes back, else it
// comes back into place. Up and down still scrolls: the first points decide.
// `el` needs `touch-action: pan-y`, so that iOS leaves sideways moves here.
import { flushSync } from 'svelte'
import type { Attachment } from 'svelte/attachments'
import { swipeEase, swipeTime } from './motion'

type Handlers = {
  enabled: () => boolean
  /** The finger goes to the right: get what is under the page ready. */
  start: () => void
  /** How far the page is (px). */
  drag: (x: number) => void
  /** Let go at `x`, at `speed` px per ms. */
  end: (back: boolean, x: number, speed: number) => void
}

export function swipeBack(el: HTMLElement, h: Handlers): () => void {
  let x0 = 0, y0 = 0, x = 0, seen: { x: number; t: number }[] = [], mode: 'idle' | 'maybe' | 'late' | 'drag' = 'idle'
  const start = (e: TouchEvent) => {
    if (e.touches.length > 1) return finish(false) // a second finger: not a swipe
    // In a field, the finger moves the cursor.
    if (!h.enabled() || (e.target as Element).closest('input, textarea')) return
    mode = 'maybe'
    x0 = e.touches[0].clientX
    y0 = e.touches[0].clientY
    x = 0
    seen = [{ x: x0, t: e.timeStamp }]
  }
  const move = (e: TouchEvent) => {
    if (mode === 'idle') return
    const tx = e.touches[0].clientX
    seen = [...seen.filter((p) => e.timeStamp - p.t < 100), { x: tx, t: e.timeStamp }]
    if (mode !== 'drag') {
      const dx = tx - x0, dy = Math.abs(e.touches[0].clientY - y0)
      if (mode === 'maybe') {
        // Early: iOS scrolls by itself unless the first moves are taken.
        if (Math.max(Math.abs(dx), dy) < 4) return
        if (dx < dy || !e.cancelable) mode = 'late'
      }
      // It started up or down, then went clearly to the right, as a thumb does.
      if (mode === 'late') {
        if (dy > 40 || dx < -20) return void (mode = 'idle')
        if (dx < 24 || dx < dy * 2) return
      }
      mode = 'drag'
      x0 = tx
      h.start()
    }
    if (e.cancelable) e.preventDefault()
    x = Math.max(0, tx - x0)
    h.drag(x)
  }
  const finish = (back: boolean, s = 0) => {
    if (mode === 'drag') h.end(back, x, s)
    mode = 'idle'
  }
  const end = (e: TouchEvent) => {
    // Speed over the last 100 ms of the move; 0 when the finger had stopped.
    const a = seen[0], b = seen[seen.length - 1]
    const s = b && b.t > a.t && e.timeStamp - b.t < 80 ? (b.x - a.x) / (b.t - a.t) : 0
    finish(s > 0.3 || (x > innerWidth / 3 && s > -0.3), s)
  }
  const cancel = () => finish(x > innerWidth / 3)
  el.addEventListener('touchstart', start, { passive: true })
  el.addEventListener('touchmove', move, { passive: false })
  el.addEventListener('touchend', end)
  el.addEventListener('touchcancel', cancel)
  return () => {
    el.removeEventListener('touchstart', start)
    el.removeEventListener('touchmove', move)
    el.removeEventListener('touchend', end)
    el.removeEventListener('touchcancel', cancel)
  }
}

/** Réglages, and Avancé, Licences and the presentation over it: swiped to the
 *  right, the page goes back one level, as its back button (asked by the user on
 *  2026-12-23, « comme la mécanique dans l'historique »). `below` is the screen it
 *  slid over (`push` in lib/motion.ts, `.pushed` in app.css): it comes back in step.
 *  The page has class `swipe-off` (app.css). */
type Off = { below: string; onback: () => void; enabled?: () => boolean }
export const swipeOff = (o: Off): Attachment<HTMLElement> => (page) => {
  let under: HTMLElement | null = null, settling = 0
  const place = (x: number, d = 0, v = 0) => {
    const t = Math.min(1, x / innerWidth), move = d ? `transform ${d}ms ${swipeEase(v)}` : 'none'
    page.style.transition = move
    page.style.transform = `translateX(${x}px)`
    if (!under) return
    under.style.transition = move
    under.style.transform = `translateX(${(t - 1) * 70}px)`
  }
  const still = (e: Element | null) => !e?.getAnimations().length
  const off = swipeBack(page, {
    // Not while it slides in, or comes back into place.
    enabled: () => !settling && (o.enabled?.() ?? true) && still(page) && still(document.querySelector(o.below)),
    start: () => {
      under = document.querySelector<HTMLElement>(o.below)
      page.style.boxShadow = '0 0 26px rgba(0, 0, 0, 0.45)'
      page.style.willChange = 'transform'
    },
    drag: place,
    end: (back, x, speed) => {
      const to = back ? innerWidth + 30 : 0 // 30: its shadow too
      const dist = Math.abs(to - x), v = back ? speed : -speed, d = swipeTime(back, dist, v)
      page.style.pointerEvents = 'none' // no tap on what is leaving
      void page.offsetWidth // the transition starts from where the finger left
      place(to, d, (v * d) / Math.max(1, dist))
      settling = window.setTimeout(() => {
        settling = 0
        if (back) {
          page.dataset.swiped = '1' // no second way out
          flushSync(o.onback)
        } else for (const k of ['transition', 'transform', 'box-shadow', 'will-change', 'pointer-events']) page.style.removeProperty(k)
        release()
      }, d)
    },
  })
  const release = () => {
    for (const k of ['transition', 'transform']) under?.style.removeProperty(k)
    under = null
  }
  return () => {
    off()
    clearTimeout(settling)
    release()
  }
}
