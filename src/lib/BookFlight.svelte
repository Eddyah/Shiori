<script lang="ts">
  // A book touched on the home screen opens (mockups « Accueil v4 », option A,
  // and « v5 », chosen by the user on 2026-12-22): it leaves the shelf, turns to
  // face her and comes to the middle, its cover opens (hinge on the right, like
  // the Japanese-bound covers) on its last page, then its page of Historique
  // comes in. OPEN_BOOK in motion.ts is the only duration. Everything is worked
  // out ahead as keyframes, so that the browser goes on smoothly while
  // Historique is being built. It lies between the home screen and Historique,
  // which fades in over it; App takes it away once that is done, however long
  // Historique took to appear. A tap skips to the page. With animations off, App
  // opens the page at once and this is never shown.
  import { onDestroy, onMount } from 'svelte'
  import { cubicInOut, cubicOut } from 'svelte/easing'
  import BookCover from './BookCover.svelte'
  import BookSpine from './BookSpine.svelte'
  import { OPEN_BOOK } from './motion'
  import { jpeg, type ScanEntry } from '../history'

  // el: the cover or the edge touched; page: its last page, if any.
  // onarrive: Historique may come in, for that many ms.
  let { el, title, look, pages, page, onarrive }: {
    el: HTMLElement
    title: string
    look?: number
    pages: number
    page?: ScanEntry
    onarrive: (duration: number) => void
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
  const TURN = [0.04, 0.45]
  const GO = 0.45
  const OPEN = [0.325, 0.75]
  const LEAVE = [0.675, 0.85]
  const PAGE = 0.7
  const part = (t: number, a: number, b: number) => Math.min(1, Math.max(0, (t - a) / (b - a)))
  const mix = (a: number, b: number, x: number) => a + (b - a) * x

  let book: HTMLElement
  let lid: HTMLElement
  let veil: HTMLElement

  let pic = $state('')
  const urls: string[] = []
  const show = (b: Blob) => urls.push((pic = URL.createObjectURL(b)))

  let arrived = $state(false)
  let gone = false
  let timer = 0
  function arrive(duration: number) {
    if (arrived) return
    arrived = true
    clearTimeout(timer)
    onarrive(duration)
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
    const steps = Array.from({ length: 49 }, (_, i) => i / 48)
    const x0 = from.left + from.width / 2
    const y0 = from.top + from.height / 2
    const run = (node: HTMLElement, frame: (t: number) => Keyframe) => node.animate(steps.map(frame), { duration: OPEN_BOOK, fill: 'both' })
    const opened = (t: number) => cubicInOut(part(t, OPEN[0], OPEN[1]))
    run(book, (t) => {
      const go = part(t, 0, GO)
      const turn = edge ? -90 * (1 - cubicInOut(part(t, TURN[0], TURN[1]))) : 0
      const side = Math.sin((-turn * Math.PI) / 180) // 1 seen from the edge, 0 from the front
      const s = mix(s0, 1, cubicInOut(go)) * (1 + 0.1 * part(t, 0.7, 1))
      // Up out of the row first, then towards the middle; opened, both pages are centred.
      const x = mix(x0, innerWidth / 2, cubicInOut(go)) - (W / 2) * opened(t)
      const y = mix(y0, innerHeight * 0.44, cubicOut(go))
      return {
        // The perspective is centred on the book: no jump when it leaves the shelf.
        transform: `translate(${x - W / 2}px, ${y - H / 2}px) perspective(1200px) translate3d(${(-thick * s * side) / 2}px, 0px, ${(-W * s * side) / 2}px) scale3d(${s}, ${s}, ${s}) rotateY(${turn}deg)`,
      }
    })
    run(lid, (t) => ({ transform: `rotateY(${174 * opened(t)}deg)` }))
    run(book.parentElement!, (t) => ({ opacity: 1 - part(t, LEAVE[0], LEAVE[1]) }))
    run(veil, (t) => ({ opacity: 0.75 * part(t, 0, 0.375) }))
    timer = window.setTimeout(() => arrive(OPEN_BOOK * (1 - PAGE)), OPEN_BOOK * PAGE)
  })
  onDestroy(() => {
    gone = true
    clearTimeout(timer)
    urls.forEach((u) => URL.revokeObjectURL(u))
    el.style.visibility = ''
  })
</script>

{#if !arrived}
  <!-- Over everything, tab bar included. -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="tap" aria-hidden="true" onclick={() => arrive(1)}></div>
{/if}
<div class="flight" aria-hidden="true">
  <div class="veil" bind:this={veil}></div>
  <div class="stage">
    <div class="book" bind:this={book} style:width={`${W}px`} style:height={`${H}px`}>
      <div class="page paper">{#if pic}<img src={pic} alt="" />{/if}</div>
      <div class="lid" bind:this={lid}>
        <div class="face"><div class="big" style:zoom={W / wide} style:width={`${wide}px`}><BookCover {title} {look} /></div></div>
        <div class="face inside paper"></div>
      </div>
      {#if edge}
        <div class="edge-face" style:width={`${thick}px`}><div class="big" style:zoom={H / from.height} style:--tall={`${from.height}px`}><BookSpine {title} {look} {pages} /></div></div>
      {/if}
    </div>
  </div>
</div>

<style>
  .tap { position: fixed; inset: 0; z-index: 40; touch-action: none; }
  /* Under the screens (.view, 10). */
  .flight { position: fixed; inset: 0; z-index: 9; overflow: hidden; pointer-events: none; }
  .veil { position: absolute; inset: 0 0 var(--tabbar-h); background: var(--bg); opacity: 0; }
  .stage { position: absolute; inset: 0; }
  .book { position: absolute; left: 0; top: 0; transform-style: preserve-3d; -webkit-transform-style: preserve-3d; will-change: transform; }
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
