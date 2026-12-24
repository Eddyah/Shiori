<script lang="ts">
  // A sheet from the bottom of the screen, with its title and ✕: choosing a
  // book (BookPicker.svelte), adding pages to a book (AddPages.svelte),
  // correcting a misread character (scan/FixSheet.svelte),
  // asking before something is deleted (Confirm.svelte). It moves like the word sheet: slides up, swiped down or ✕ or a tap outside to
  // close. Moved to <body>: a screen is a layer below the tab bar, which would
  // otherwise cover the bottom of the sheet.
  import type { Snippet } from 'svelte'
  import { cubicIn, quadOut } from 'svelte/easing'
  import Icon from './Icon.svelte'
  import { fade, ms, release, RELEASE, SHEET_IN, SHEET_OUT } from './motion'
  import { swipeDown } from './swipeDown'

  let {
    title,
    sub,
    lead,
    tall = false,
    typing = false,
    tools,
    foot,
    children,
    onclose,
  }: { title: string; sub?: Snippet; lead?: Snippet; tall?: boolean; typing?: boolean; tools?: Snippet; foot?: Snippet; children: Snippet; onclose: () => void } = $props()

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
  // typing: the sheet has a field; it sits on the keyboard, which covers the
  // bottom of the page on the iPhone (as the quiz does).
  let vv = $state<{ bottom: number; h: number } | null>(null)
  $effect(() => {
    const v = window.visualViewport
    if (!v || !typing) return
    const upd = () => (vv = v.height < window.innerHeight - 80 ? { bottom: Math.max(0, window.innerHeight - v.offsetTop - v.height), h: v.height } : null)
    v.addEventListener('resize', upd)
    v.addEventListener('scroll', upd)
    return () => {
      v.removeEventListener('resize', upd)
      v.removeEventListener('scroll', upd)
    }
  })
  // Svelte only removes the screen's own element when the screen goes: the
  // sheet, no longer inside it, has to be taken away here.
  function toBody(node: HTMLElement) {
    document.body.append(node)
    return () => node.remove()
  }
  function sheetIn(node: HTMLElement) {
    const h = node.offsetHeight
    return { duration: ms(SHEET_IN), easing: quadOut, css: (_t: number, u: number) => `transform:translateY(${u * h}px)` }
  }
  function sheetOut(node: HTMLElement) {
    const h = node.offsetHeight
    const from = drag
    return {
      duration: ms(speed < 0 ? SHEET_OUT : RELEASE),
      easing: speed < 0 ? cubicIn : release(speed, h - from, RELEASE),
      css: (_t: number, u: number) => `transform:translateY(${from + u * (h - from)}px)`,
    }
  }
  const fadeOut = (node: Element) => fade(node, { duration: speed < 0 ? SHEET_OUT : RELEASE })
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && onclose()} />

<div class="layer" {@attach toBody}>
  <div class="overlay" role="presentation" onclick={onclose} in:fade|global={{ duration: SHEET_IN }} out:fadeOut|global style:opacity={drag ? Math.max(0.2, 1 - drag / 500) : undefined}></div>
  <div
    class={['bottom', { tall, settling, typing }]}
    role="dialog"
    aria-modal="true"
    aria-label={title}
    bind:this={sheet}
    in:sheetIn|global
    out:sheetOut|global
    style:transform={drag ? `translateY(${drag}px)` : undefined}
    style:bottom={vv ? `${vv.bottom}px` : undefined}
    style:max-height={vv ? `${vv.h - 8}px` : undefined}
  >
    <div class="bar">
      <span class="grip" aria-hidden="true"></span>
      {@render lead?.()}
      <div class="titles">
        <h2>{title}</h2>
        {#if sub}<p>{@render sub()}</p>{/if}
      </div>
      {@render tools?.()}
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
  .bottom.typing { max-height: 94%; }
  .bottom.settling { transition: transform 0.25s cubic-bezier(0.2, 0.8, 0.3, 1); }
  .bar { position: relative; flex: none; touch-action: none; display: flex; align-items: center; gap: 12px; padding: 20px 16px 12px 18px; }
  .grip { position: absolute; top: 6px; left: 50%; width: 38px; height: 5px; margin-left: -19px; border-radius: 3px; background: var(--line); }
  .titles { flex: 1; min-width: 0; }
  h2 { margin: 0; overflow-wrap: anywhere; font: 400 26px/1.15 var(--head); }
  .titles p { margin: 0; color: var(--ink2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font: var(--f-help); }
  .scroll { flex: 1 1 auto; overflow-y: auto; overscroll-behavior: contain; padding: 0 16px 14px; }
  .scroll.last { padding-bottom: max(16px, var(--safe-bottom)); }
  .foot { flex: none; padding: 12px 16px max(16px, var(--safe-bottom)); border-top: 1px solid var(--line); }
</style>
