// Swipe a sheet down to close it (asked by the user on 2026-12-21): from its
// top bar (class `bar`), or from its content once scrolled to the top. Let go
// past 70 pt, or flicked down, and it closes from there at the finger's pace,
// as the bottom panel does (2026-12-22); otherwise it springs back. Shared by
// the word and kanji sheets (sheets/Sheets.svelte) and BottomSheet.svelte.
type Handlers = {
  scroller: () => HTMLElement | undefined
  /** The sheet follows the finger: how far down it is (px). */
  drag: (y: number) => void
  /** true: let go too early, it springs back; false: a new touch starts. */
  settle: (on: boolean) => void
  /** Closed by the swipe, from `from` px down, at `speed` px per ms. */
  close: (speed: number, from: number) => void
}

export function swipeDown(el: HTMLElement, h: Handlers): () => void {
  let y0 = 0, last = 0, lastT = 0, speed = 0, drag = 0, mode: 'idle' | 'maybe' | 'drag' | 'off' = 'idle'
  const top = () => h.scroller()?.scrollTop ?? 0
  const start = (e: TouchEvent) => {
    if (e.touches.length !== 1) return (mode = 'off')
    mode = (e.target as Element).closest('.bar') || top() <= 0 ? 'maybe' : 'off'
    y0 = last = e.touches[0].clientY
    lastT = e.timeStamp
    speed = drag = 0
    h.settle(false)
  }
  const move = (e: TouchEvent) => {
    if (mode === 'off' || mode === 'idle') return
    const y = e.touches[0].clientY
    const dy = y - y0
    if (mode === 'maybe') {
      if (Math.abs(dy) < 6) return
      // Upwards first: the content scrolls as usual.
      if (dy < 0 || top() > 0) return (mode = 'off')
      mode = 'drag'
      y0 = y
    }
    e.preventDefault()
    drag = Math.max(0, y - y0)
    h.drag(drag)
    const dt = e.timeStamp - lastT
    if (dt > 0) speed = (y - last) / dt
    last = y
    lastT = e.timeStamp
  }
  const end = (e: TouchEvent) => {
    if (mode === 'drag') {
      // px per ms over the last move, still moving when the finger left.
      const moved = e.timeStamp - lastT < 80
      if (drag > 70 || (moved && speed > 0.5)) h.close(moved ? speed : 0, drag)
      else {
        h.settle(true)
        h.drag(0)
      }
    }
    mode = 'idle'
  }
  el.addEventListener('touchstart', start, { passive: true })
  el.addEventListener('touchmove', move, { passive: false })
  el.addEventListener('touchend', end)
  el.addEventListener('touchcancel', end)
  return () => {
    el.removeEventListener('touchstart', start)
    el.removeEventListener('touchmove', move)
    el.removeEventListener('touchend', end)
    el.removeEventListener('touchcancel', end)
  }
}
