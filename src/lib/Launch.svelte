<script lang="ts">
  // Launch screen « Le marque-page » (chosen by the user on 2026-12-21; mockup
  // /mnt/project-files/design/ouverture/, option 1): on the sumi background
  // the book opens, the bookmark drops into it and its tassel swings, the
  // name fades in; then logo and name slide to their place on the home
  // screen (`#intro`) and the screen fades away. 1.6 s, 0.35 s still, then
  // about 0.7 s. Played at a cold launch only (not after a version reload,
  // which keeps the session), never with « Animations » off or reduced
  // motion; a tap skips it. Behind it, dark washi (chosen by the user on
  // 2026-12-22 among three filmed backgrounds, .../ouverture/washi/, 1): it
  // fades in from the plain sumi that iOS shows before the page.
  import { onMount } from 'svelte'
  import { moving } from './motion'
  import washi from '../assets/patterns/washi-launch.svg'

  // home: the home screen is what comes after (Scanner tab, no presentation).
  let { onend, home }: { onend: () => void; home: () => boolean } = $props()

  const END = 1.6
  const HOLD = 0.35
  const MOVE = 0.45
  const FADE = 0.25
  const DONE = END + HOLD + MOVE * 0.96 + FADE

  const cl = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
  const P = (t: number, a: number, b: number) => cl((t - a) / (b - a))
  const out = (x: number) => 1 - (1 - x) ** 3
  const io = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2)
  const L = (a: number, b: number, x: number) => a + (b - a) * x

  let root: HTMLDivElement
  let box: HTMLDivElement
  let paper: HTMLDivElement
  let name: HTMLDivElement
  let book: SVGGElement
  let strip: SVGGElement
  let tassel: SVGGElement
  let parts = $state<{ defs: string; bg: string; strip: string; tassel: string } | null>(null)

  /** The logo split as the mockup does: book, bookmark strip, tassel. */
  function split(svg: string) {
    const defs = /<defs>[\s\S]*?<\/defs>/.exec(svg)?.[0]
    const body = svg.split('</defs>', 2)[1]?.replace(/<\/svg>\s*$/, '')
    const i = body?.indexOf('<rect x="56" y="16"') ?? -1
    const j = body?.indexOf('<path d="M80 28') ?? -1
    if (!defs || !body || i < 0 || j < i) return null
    return { defs, bg: body.slice(0, i), strip: body.slice(i, j), tassel: body.slice(j) }
  }

  onMount(() => {
    let raf = 0
    let start = 0
    let target: { x: number; y: number; size: number; nx: number; ny: number } | null = null
    let stopped = false
    let skipped = false
    const finish = () => {
      if (stopped) return
      stopped = true
      cancelAnimationFrame(raf)
      onend()
    }
    // Test scripts drive the app at once (`dev.launch` brings it back).
    let test = false
    try { test = navigator.webdriver && !localStorage.getItem('dev.launch') } catch { /* storage unavailable */ }
    if (!moving() || test) return finish()

    // Where the home screen has its logo and name, measured when the move
    // starts (the page may have laid out meanwhile). Nothing to aim at (the
    // presentation is shown, another screen): plain fade.
    const measure = () => {
      const logo = document.querySelector<HTMLElement>('#intro .logo')
      const title = document.querySelector<HTMLElement>('#intro h1')
      const intro = logo?.closest<HTMLElement>('#intro')
      if (!home() || !logo || !title || !intro || intro.hidden || !logo.getClientRects().length) return null
      const r = logo.getBoundingClientRect()
      const n = title.getBoundingClientRect()
      return { x: r.left, y: r.top, size: r.width, nx: n.left + n.width / 2, ny: n.top + n.height / 2 }
    }

    const frame = (now: number) => {
      if (!start) start = skipped ? now - (END + HOLD) * 1000 : now
      const t = (now - start) / 1000
      const W = innerWidth
      const H = innerHeight
      if (t >= END + HOLD && target === null) target = measure() ?? { x: NaN, y: 0, size: 0, nx: 0, ny: 0 }
      const aim = target && !Number.isNaN(target.x) ? target : null
      const mv = aim ? io(P(t, END + HOLD, END + HOLD + MOVE)) : 0
      const hm = P(t, END + HOLD + MOVE * 0.96, END + HOLD + MOVE * 0.96 + FADE)

      // Logo: 172 pt, centred, a third of the way down; ends on the home one.
      const size0 = 172
      const x0 = W / 2 - size0 / 2
      const y0 = Math.round(H * 0.354)
      const size = aim ? L(size0, aim.size, mv) : size0
      const x = aim ? L(x0, aim.x, mv) : x0
      const y = aim ? L(y0, aim.y, mv) : y0
      const o = io(P(t, 0, 0.55))
      const f = out(P(t, 0.45, 1.15))
      const ty = L(-330, 0, f)
      const rot = f < 1 ? -14 * (1 - f) : 0
      const tt = Math.max(0, t - 1.0)
      const sw = t < 1.0 ? L(0, 16, P(t, 0.45, 1.0)) : 16 * Math.exp(-5 * tt) * Math.cos(tt * 13) * (tt > 0.6 ? 1 - P(tt, 0.6, 0.9) : 1)
      box.style.transform = `translate(${x}px, ${y}px) scale(${size / 160})`
      box.style.opacity = String(P(t, 0, 0.15))
      paper.style.opacity = String(P(t, 0, 0.3))
      book.setAttribute('transform', `translate(80 0) scale(${L(0.06, 1, o)} 1) translate(-80 0)`)
      strip.setAttribute('transform', `translate(0 ${ty}) rotate(${rot * 0.35} 80 28)`)
      strip.setAttribute('opacity', String(P(t, 0.42, 0.52)))
      tassel.setAttribute('transform', `rotate(${sw} 60 10)`)

      // Name: under the logo, fades in rising 10 pt; ends on the home title.
      const na = out(P(t, 1.1, 1.55))
      const ny0 = y0 + size0 + 32 + 32
      const nx = aim ? L(W / 2, aim.nx, mv) : W / 2
      const ny = (aim ? L(ny0, aim.ny, mv) : ny0) + 10 * (1 - na)
      name.style.transform = `translate(${nx}px, ${ny}px) translate(-50%, -50%)`
      name.style.opacity = String(na)

      root.style.opacity = String(1 - hm)
      if (t >= DONE) return finish()
      raf = requestAnimationFrame(frame)
    }

    // A tap: straight to the move (or the fade), never back.
    // Before the first frame (files still loading), it is kept for then.
    const skip = () => {
      skipped = true
      if (start && performance.now() - start < (END + HOLD) * 1000) start = performance.now() - (END + HOLD) * 1000
    }
    root.addEventListener('pointerdown', skip)

    // The logo comes from the app's own file (cached for offline use). If it
    // cannot be read, no animation.
    const timeout = setTimeout(finish, 1500)
    fetch(`${import.meta.env.BASE_URL}logo.svg`)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then(async (svg) => {
        parts = split(svg)
        if (!parts) return finish()
        // The name in the title font, as on the home screen, and the paper,
        // so that neither shows up halfway.
        const img = new Image()
        img.src = washi
        const ready = Promise.allSettled([document.fonts.load('400 48px "IM Fell English"'), img.decode()])
        await Promise.race([ready, new Promise((r) => setTimeout(r, 400))])
        clearTimeout(timeout)
        if (stopped) return
        requestAnimationFrame(() => (raf = requestAnimationFrame(frame)))
      })
      .catch(() => finish())
    return () => {
      clearTimeout(timeout)
      cancelAnimationFrame(raf)
      root.removeEventListener('pointerdown', skip)
    }
  })
</script>

<div class="launch" bind:this={root} aria-hidden="true">
  <div class="washi" bind:this={paper} style:--w={`url("${washi}")`}></div>
  <div class="box" bind:this={box}>
    <svg viewBox="0 0 160 160" width="160" height="160">
      {#if parts}{@html parts.defs}{/if}
      <defs>
        <clipPath id="launch-top"><path d="M-200 -900H360V40H160V136A24 24 0 0 1 136 160H24A24 24 0 0 1 0 136V40H-200Z" /></clipPath>
        <clipPath id="launch-book"><rect width="160" height="160" rx="24" /></clipPath>
      </defs>
      <g bind:this={book} clip-path="url(#launch-book)">{#if parts}{@html parts.bg}{/if}</g>
      <g clip-path="url(#launch-top)">
        <g bind:this={strip} opacity="0">
          {#if parts}{@html parts.strip}{/if}
          <g bind:this={tassel}>{#if parts}{@html parts.tassel}{/if}</g>
        </g>
      </g>
    </svg>
  </div>
  <div class="name" bind:this={name}>Yomishiori <span lang="ja">栞</span></div>
</div>

<style>
  /* Over everything, the tab bar and the presentation included. */
  .launch { position: fixed; inset: 0; z-index: 200; background: #1c1c1c; overflow: hidden; touch-action: none; }
  .washi { position: absolute; inset: 0; opacity: 0; background: var(--w) 0 0 / 480px, radial-gradient(ellipse 90% 62% at 50% 45%, #2b2824, #1c1c1c); will-change: opacity; }
  .box { position: absolute; left: 0; top: 0; width: 160px; height: 160px; transform-origin: 0 0; opacity: 0; filter: drop-shadow(0 6px 14px rgba(0, 0, 0, 0.4)); will-change: transform; }
  .box svg { display: block; overflow: visible; }
  .name { position: absolute; left: 0; top: 0; white-space: nowrap; color: #ede6d6; font: 400 48px/1.05 var(--head); opacity: 0; will-change: transform; }
  .name span { font-family: var(--title); font-size: 42px; }
</style>
