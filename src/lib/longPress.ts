// A finger held on something opens its menu (the books of « Par livre », asked
// by the user on 2026-12-23), as does a right click or the menu key. The tap
// that follows is not one: the finger leaves over what has just opened. The
// element needs `-webkit-touch-callout: none` and `user-select: none`, else iOS
// selects its text meanwhile.
const HOLD_MS = 450
const SLACK = 10 // px: a finger never stays quite still

/** `open` answers whether it opened something: if not, a slow tap stays a tap. */
export function longPress(open: () => boolean) {
  return (el: HTMLElement) => {
    let timer = 0, x = 0, y = 0, down = false, opened = false
    const stop = () => clearTimeout(timer)
    const up = () => {
      stop()
      down = false
    }
    const fire = () => {
      stop()
      opened = open() && down
    }
    const on = <K extends keyof HTMLElementEventMap>(type: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => {
      el.addEventListener(type, f, o)
      return () => el.removeEventListener(type, f, o)
    }
    const off = [
      on('pointerdown', (e) => {
        stop()
        opened = false
        down = e.isPrimary && !e.button
        if (!down) return
        x = e.clientX
        y = e.clientY
        timer = window.setTimeout(fire, HOLD_MS)
      }),
      on('pointermove', (e) => Math.hypot(e.clientX - x, e.clientY - y) > SLACK && stop()),
      on('pointerup', up),
      on('pointercancel', up), // the list scrolls
      on('pointerleave', up),
      // No click at all once open: it would land on the sheet, or behind it.
      on('touchend', (e) => opened && e.cancelable && e.preventDefault(), { passive: false }),
      on('click', (e) => {
        if (!opened) return
        opened = false
        e.preventDefault()
        e.stopImmediatePropagation()
      }, { capture: true }),
      // Android and Chromium send it by themselves for a held finger.
      on('contextmenu', (e) => {
        e.preventDefault()
        if (!opened) fire()
      }),
    ]
    return () => {
      stop()
      for (const f of off) f()
    }
  }
}
