<script lang="ts">
  // A book touched on the home screen opens (mockups « Accueil v4 », option A,
  // « v5 » and « v6 », option A, chosen by the user on 2026-12-22 and 23): it
  // leaves the shelf, turns to face her and comes to the middle, its cover opens
  // (hinge on the right, like the Japanese-bound covers) on its last page
  // (OPEN_BOOK), then it closes while going to its place at the top of its page
  // of Historique (CLOSE_BOOK): the cover there is this very book. Everything is
  // worked out ahead as keyframes, so that the browser goes on smoothly while
  // Historique is being built, under the veil, during the end of the opening. A
  // tap skips to the page. With animations off, App opens the page at once and
  // this is never shown.
  // Smooth on the iPhone (the way back was jerky, 2026-12-23): the book only
  // leaves once Historique is drawn, and stays open meanwhile (it used to leave
  // at a set time: whatever the drawing took was missing from its way); the page
  // comes in by the veil going away, not by fading the whole page; one animation
  // at a time on each element; and no `perspective()` within a transform, which
  // WebKit loses on a 3D element (the book was drawn in the top left corner).
  import { flushSync, onDestroy, onMount } from 'svelte'
  import { cubicInOut, cubicOut } from 'svelte/easing'
  import BookCover from './BookCover.svelte'
  import BookSpine from './BookSpine.svelte'
  import { CLOSE_BOOK, OPEN_BOOK } from './motion'
  import { jpeg, type ScanEntry } from '../history'

  // el: the cover or the edge touched; page: its last page, if any.
  // onarrive: Historique must be there, on this book's page; onend: it is over.
  let { el, title, look, pages, page, onarrive, onend }: {
    el: HTMLElement
    title: string
    look?: number
    pages: number
    page?: ScanEntry
    onarrive: () => void
    onend: () => void
  } = $props()

  // svelte-ignore state_referenced_locally
  const from = el.getBoundingClientRect()
  // svelte-ignore state_referenced_locally
  const edge = el.classList.contains('spine')
  const W = Math.min(176, innerWidth * 0.44)
  const H = (W * 4) / 3
  const s0 = from.height / H // its size on the shelf, 1 in the middle
  const wide = from.height * 0.75 // width of its cover on the shelf
  const thick = edge ? from.width / s0 : 9

  // Parts of the movement, from 0 to 1.
  const TURN = [0.05, 0.6]
  const GO = 0.6
  const OPEN = [0.43, 1]
  const BUILD = 0.8 // Historique is built, the veil hides everything
  const READY = 600 // ms at most for it to be drawn
  // … and of the way to its place.
  const BACK = [0.03, 1]
  const SHUT = [0, 0.8]
  const PAGE = [0.14, 0.76] // Historique comes in
  const part = (t: number, a: number, b: number) => Math.min(1, Math.max(0, (t - a) / (b - a)))
  const mix = (a: number, b: number, x: number) => a + (b - a) * x

  let place: HTMLElement
  let book: HTMLElement
  let lid: HTMLElement
  let sheet: HTMLElement
  let veil: HTMLElement

  let pic = $state('')
  const urls: string[] = []
  const show = (b: Blob) => urls.push((pic = URL.createObjectURL(b)))

  let there = $state(0) // width of its cover in Historique, once known
  let gone = false
  let timer = 0
  let arrived = false
  function arrive() {
    if (arrived) return
    arrived = true
    clearTimeout(timer)
    // Built and measured before anything is drawn.
    flushSync(onarrive)
  }
  function skip() {
    arrive()
    onend()
  }

  const steps = Array.from({ length: 49 }, (_, i) => i / 48)
  /** Plays, then stays as it ends without the animation, so that the next one
   *  does not add to it. */
  function run(node: HTMLElement, duration: number, frame: (t: number) => Record<string, string | number>) {
    Object.assign(node.style, frame(1))
    return node.animate(steps.map(frame), { duration })
  }
  const cx = innerWidth / 2
  const cy = innerHeight * 0.44
  // Where the middle of the book is, and its size. The perspective is centred on
  // the book: no jump when it leaves the shelf.
  const at = (x: number, y: number, s: number) => ({ transform: `translate(${x - W / 2}px, ${y - H / 2}px) scale(${s})` })
  const turned = (deg: number) => {
    const side = Math.sin((-deg * Math.PI) / 180) // 1 seen from the edge, 0 from the front
    return { transform: `translate3d(${(-thick * side) / 2}px, 0px, ${(-W * side) / 2}px) rotateY(${deg}deg)` }
  }

  /** Historique drawn under the veil: the thumbnails in sight decoded, then two
   *  frames, the second one coming after the drawing. */
  async function drawn(view: HTMLElement) {
    const seen = [...view.querySelectorAll('img')].filter((i) => i.getBoundingClientRect().top < innerHeight)
    await Promise.all(seen.map((i) => i.decode().catch(() => {})))
    for (let i = 0; i < 2; i++) await new Promise((ok) => requestAnimationFrame(ok))
  }

  let undo = () => {}
  // Its place at the top of its page, and the page around it.
  async function goBack(opened: Promise<unknown>) {
    const cover = document.querySelector<HTMLElement>('.view .bookcover > *')
    const view = cover?.closest<HTMLElement>('.view')
    if (!cover || !view) return onend()
    there = cover.getBoundingClientRect().width
    cover.style.visibility = 'hidden'
    undo = () => (cover.style.visibility = '')
    await Promise.race([drawn(view), new Promise((ok) => setTimeout(ok, READY))])
    await opened
    if (gone) return
    const to = cover.getBoundingClientRect()
    const shut = (t: number) => cubicInOut(part(t, SHUT[0], SHUT[1]))
    const whole = run(place, CLOSE_BOOK, (t) => {
      const g = cubicInOut(part(t, BACK[0], BACK[1]))
      const s = mix(1, to.width / W, g)
      return at(mix(cx, to.left + to.width / 2, g) - (W / 2) * s * (1 - shut(t)), mix(cy, to.top + to.height / 2, g), s)
    })
    run(lid, CLOSE_BOOK, (t) => ({ transform: `rotateY(${174 * (1 - shut(t))}deg)` }))
    // Shut, only the cover casts a shadow, like the one it takes the place of.
    run(sheet, CLOSE_BOOK, (t) => ({ opacity: 1 - part(t, SHUT[1], 1) }))
    run(veil, CLOSE_BOOK, (t) => ({ opacity: 1 - cubicInOut(part(t, PAGE[0], PAGE[1])) }))
    whole.onfinish = () => onend()
  }

  onMount(() => {
    el.style.visibility = 'hidden'
    if (page) {
      show(page.thumb)
      // The thumbnail is too small for this size: a sharper one before it opens.
      void createImageBitmap(page.image)
        .then(async (full) => {
          const sharp = await jpeg(full, full.width, full.height, 720, 0.85)
          full.close()
          if (!gone) show(sharp.blob)
        })
        .catch(() => {})
    }
    const x0 = from.left + from.width / 2
    const y0 = from.top + from.height / 2
    const opened = (t: number) => cubicInOut(part(t, OPEN[0], OPEN[1]))
    const whole = run(place, OPEN_BOOK, (t) => {
      const go = part(t, 0, GO)
      // Up out of the row first, then towards the middle.
      return at(mix(x0, cx, cubicInOut(go)) - (W / 2) * opened(t), mix(y0, cy, cubicOut(go)), mix(s0, 1, cubicInOut(go)))
    })
    if (edge) run(book, OPEN_BOOK, (t) => turned(-90 * (1 - cubicInOut(part(t, TURN[0], TURN[1])))))
    run(lid, OPEN_BOOK, (t) => ({ transform: `rotateY(${174 * opened(t)}deg)` }))
    // The home screen is gone when Historique is built: never both at once.
    run(veil, OPEN_BOOK, (t) => ({ opacity: 0.75 * part(t, 0, 0.5) + 0.25 * part(t, 0.55, BUILD - 0.03) }))
    timer = window.setTimeout(() => {
      arrive()
      void goBack(whole.finished)
    }, OPEN_BOOK * BUILD)
  })
  onDestroy(() => {
    gone = true
    clearTimeout(timer)
    undo()
    urls.forEach((u) => URL.revokeObjectURL(u))
    el.style.visibility = ''
  })
</script>

<!-- Over everything, tab bar included. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="tap" aria-hidden="true" onclick={skip}></div>
<div class="veil" aria-hidden="true" bind:this={veil}></div>
<div class="flight" aria-hidden="true">
  <div class="stage">
    <div class="place" bind:this={place} style:width={`${W}px`} style:height={`${H}px`}>
      <div class="book" bind:this={book}>
        <div class="page paper" bind:this={sheet}>{#if pic}<img src={pic} alt="" />{/if}</div>
        <div class="lid" bind:this={lid}>
          <!-- Drawn at the size it has where it comes from, then where it goes: its
               title is not enlarged with it. Changed while it faces away. -->
          <div class="face"><div class="big" style:zoom={W / (there || wide)} style:width={`${there || wide}px`}><BookCover {title} {look} /></div></div>
          <div class="face inside paper"></div>
        </div>
        {#if edge}
          <div class="edge-face" style:width={`${thick}px`}><div class="big" style:zoom={H / from.height} style:--tall={`${from.height}px`}><BookSpine {title} {look} {pages} /></div></div>
        {/if}
      </div>
    </div>
  </div>
</div>

<style>
  .tap { position: fixed; inset: 0; z-index: 40; touch-action: none; }
  /* Over the screens (.view, 10, earlier in the page), under the book. */
  .veil { position: fixed; inset: 0 0 var(--tabbar-h); z-index: 10; background: var(--bg); will-change: opacity; pointer-events: none; }
  .flight { position: fixed; inset: 0; z-index: 11; overflow: hidden; pointer-events: none; }
  .stage { position: absolute; inset: 0; }
  .place { position: absolute; left: 0; top: 0; perspective: 1200px; -webkit-perspective: 1200px; will-change: transform; }
  .book { position: absolute; inset: 0; transform-style: preserve-3d; -webkit-transform-style: preserve-3d; }
  .page, .lid, .edge-face { position: absolute; top: 0; height: 100%; }
  .page {
    left: 0; width: 100%; box-sizing: border-box; padding: 7%; border-radius: 3px; transform: translateZ(-1px);
    box-shadow: 0 5px 12px rgba(0, 0, 0, 0.4), inset -14px 0 16px -10px rgba(0, 0, 0, 0.33);
  }
  .page img { display: block; width: 100%; height: 100%; object-fit: cover; border-radius: 1px; }
  .lid { left: 0; width: 100%; transform-style: preserve-3d; -webkit-transform-style: preserve-3d; transform-origin: 100% 50%; }
  .face { position: absolute; inset: 0; backface-visibility: hidden; -webkit-backface-visibility: hidden; }
  .inside { transform: rotateY(180deg); border-radius: 5px 3px 3px 5px; box-shadow: inset 16px 0 18px -12px rgba(0, 0, 0, 0.4), 0 5px 12px rgba(0, 0, 0, 0.33); }
  .edge-face { left: 100%; transform-origin: 0 50%; transform: rotateY(90deg); backface-visibility: hidden; -webkit-backface-visibility: hidden; }
</style>
