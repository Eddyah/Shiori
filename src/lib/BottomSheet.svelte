<script lang="ts">
  // A sheet from the bottom of the screen, with its title and ✕: choosing a
  // book (BookPicker.svelte), adding pages to a book (AddPages.svelte). It
  // moves like the word sheet: slides up, swiped down or ✕ or a tap outside to
  // close. Moved to <body>: a screen is a layer below the tab bar, which would
  // otherwise cover the bottom of the sheet.
  import type { Snippet } from 'svelte'
  import { cubicIn, quadOut } from 'svelte/easing'
  import Icon from './Icon.svelte'
  import { fade, ms, release, RELEASE } from './motion'
  import { swipeDown } from './swipeDown'

  let {
    title,
    sub,
    lead,
    tall = false,
    foot,
    children,
    onclose,
  }: { title: string; sub?: Snippet; lead?: Snippet; tall?: boolean; foot?: Snippet; children: Snippet; onclose: () => void } = $props()

  const OPEN = 400 // as the word sheet (0.3 s was too fast for the user)
  let sheet = $state<HTMLElement>()
  let scroller = $state<HTMLElement>()
  let drag = $state(0)
  let settling = $state(false)
  let speed = -1 // px per ms when swiped away, -1 when closed otherwise

  $effect(() => {
    if (!sheet) return
    return swipeDown(sheet, {
      scroller: () => scroller,
      drag: (y) => (drag = y),
      settle: (on) => (settling = on),
      close: (v) => {
        speed = v
        onclose()
      },
    })
  })
  function toBody(node: HTMLElement) {
    document.body.append(node)
  }
  function sheetIn(node: HTMLElement) {
    const h = node.offsetHeight
    return { duration: ms(OPEN), easing: quadOut, css: (_t: number, u: number) => `transform:translateY(${u * h}px)` }
  }
  function sheetOut(node: HTMLElement) {
    const h = node.offsetHeight
    const from = drag
    return {
      duration: ms(speed < 0 ? 240 : RELEASE),
      easing: speed < 0 ? cubicIn : release(speed, h - from, RELEASE),
      css: (_t: number, u: number) => `transform:translateY(${from + u * (h - from)}px)`,
    }
  }
  const fadeOut = (node: Element) => fade(node, { duration: speed < 0 ? 200 : RELEASE })
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && onclose()} />

<div class="layer" {@attach toBody}>
  <div class="overlay" role="presentation" onclick={onclose} in:fade|global={{ duration: OPEN }} out:fadeOut|global style:opacity={drag ? Math.max(0.2, 1 - drag / 500) : undefined}></div>
  <div
    class={['bottom', { tall, settling }]}
    role="dialog"
    aria-modal="true"
    aria-label={title}
    bind:this={sheet}
    in:sheetIn|global
    out:sheetOut|global
    style:transform={drag ? `translateY(${drag}px)` : undefined}
  >
    <div class="bar">
      <span class="grip" aria-hidden="true"></span>
      {@render lead?.()}
      <div class="titles">
        <h2>{title}</h2>
        {#if sub}<p>{@render sub()}</p>{/if}
      </div>
      <button type="button" class="round" aria-label="Fermer" onclick={onclose}><Icon name="close" size={18} /></button>
    </div>
    <div class={['scroll', { last: !foot }]} bind:this={scroller}>{@render children()}</div>
    {#if foot}<div class="foot">{@render foot()}</div>{/if}
  </div>
</div>

<style>
  .overlay, .bottom { will-change: transform, opacity; }
  .overlay { position: fixed; inset: 0; z-index: 70; background: rgba(0, 0, 0, 0.45); }
  .bottom {
    position: fixed; z-index: 71; left: 0; right: 0; bottom: 0; max-height: 80%; display: flex; flex-direction: column;
    background: var(--washi) 0 0 / 320px, var(--bg); color: var(--ink); border-radius: 26px 26px 0 0; box-shadow: 0 -10px 30px rgba(0, 0, 0, 0.4);
  }
  .bottom.tall { top: max(72px, calc(env(safe-area-inset-top) + 40px)); max-height: none; }
  .bottom.settling { transition: transform 0.25s cubic-bezier(0.2, 0.8, 0.3, 1); }
  .bar { position: relative; flex: none; touch-action: none; display: flex; align-items: center; gap: 12px; padding: 20px 16px 12px 18px; }
  .grip { position: absolute; top: 6px; left: 50%; width: 38px; height: 5px; margin-left: -19px; border-radius: 3px; background: var(--line); }
  .titles { flex: 1; }
  h2 { margin: 0; font: 400 26px/1.15 var(--head); }
  .titles p { margin: 0; color: var(--ink2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font: 400 15.5px/1.38 var(--ui); }
  .round { width: 40px; height: 40px; }
  .scroll { flex: 1 1 auto; overflow-y: auto; overscroll-behavior: contain; padding: 0 16px 14px; }
  .scroll.last { padding-bottom: max(16px, var(--safe-bottom)); }
  .foot { flex: none; padding: 12px 16px max(16px, var(--safe-bottom)); border-top: 1px solid var(--line); }
</style>
