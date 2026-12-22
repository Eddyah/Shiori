<script lang="ts">
  // The sheet on top of the stack, over the current screen. Back goes to the
  // previous sheet, ✕ or a tap outside closes them all.
  import Icon from '../Icon.svelte'
  import { closeSheets, popSheet, pushSheet, sheets, type SheetEntry } from '../sheets'
  import WordSheet from './WordSheet.svelte'
  import KanjiSheet from './KanjiSheet.svelte'
  import PagesSheet from './PagesSheet.svelte'
  import { kanjiOf } from '../../kanji'
  import { plural } from '../backupText'
  import { cubicIn, cubicOut, quadOut } from 'svelte/easing'
  import { fade, ms, release, RELEASE, SHEET_IN, SHEET_NEXT, SHEET_OUT } from '../motion'
  import { swipeDown } from '../swipeDown'
  import { scans, type ScanEntry } from '../../history'
  import type { SeenPage } from '../../pages'
  import type { PageMark } from '../../scan/bridge'

  // « Voir la page », « Vu dans 3 pages », on every screen but the scanner (a page is already there).
  let { onpage }: { onpage?: (e: ScanEntry, look: PageMark) => void } = $props()

  // The only page opens at once, several are listed.
  function seePages(name: string, pages: SeenPage[]) {
    if (pages.length > 1) return pushSheet({ kind: 'pages', name, pages })
    const e = $scans.find((x) => x.id === pages[0]?.id)
    if (e) openPage(e, pages[0])
  }
  // The sheets come back scrolled to the same place.
  function openPage(e: ScanEntry, page: SeenPage) {
    if (top) top.top = scroller?.scrollTop
    onpage?.(e, page.mark)
  }

  const top = $derived<SheetEntry | undefined>($sheets[$sheets.length - 1])
  // Which way the content slides when the top sheet changes: forward (a
  // kanji of the word, the next kanji) from the right, back from the left.
  let dir = $state(1)
  let depth = 0
  $effect(() => {
    const n = $sheets.length
    if (n !== depth) dir = n > depth ? 1 : -1
    depth = n
  })
  let scroller = $state<HTMLElement>()
  // A new sheet starts at its top, unless it comes back from a page.
  let placed: SheetEntry | undefined
  $effect(() => {
    if (!top || !scroller) return void (placed = undefined)
    if (top === placed) return
    placed = top
    scroller.scrollTo(0, top.top ?? 0)
    top.top = undefined
  })
  // « Kanji de 小説 · 1 sur 2 », with the other kanji of the word one tap away.
  const siblings = $derived(top?.kind === 'kanji' && top.from ? kanjiOf(top.from) : [])
  const index = $derived(top?.kind === 'kanji' ? siblings.indexOf(top.ch) : -1)
  function goSibling(d: number) {
    if (top?.kind !== 'kanji' || index < 0) return
    const ch = siblings[(index + d + siblings.length) % siblings.length]
    dir = d
    sheets.update((s) => [...s.slice(0, -1), { kind: 'kanji', ch, from: top.from, context: top.context, book: top.book, scan: top.scan }])
  }
  // Swipe the sheet down to close it (src/lib/swipeDown.ts).
  let sheetEl = $state<HTMLElement>()
  let drag = $state(0)
  let settling = $state(false)
  // Closed by a swipe: it leaves from where the finger let go, at its speed.
  let swiped = false
  let letGo = 0 // px per ms
  $effect(() => {
    if (!sheetEl) return
    return swipeDown(sheetEl, {
      scroller: () => scroller,
      drag: (y) => (drag = y),
      settle: (on) => (settling = on),
      close: (speed) => {
        swiped = true
        letGo = speed
        closeSheets()
      },
    })
  })
  // Opening slides the sheet up, slowly enough to be followed; closing slides
  // it down from where the finger left it.
  function sheetIn(node: Element) {
    const h = (node as HTMLElement).offsetHeight
    return { duration: ms(SHEET_IN), easing: quadOut, css: (_t: number, u: number) => `transform:translateY(${u * h}px)` }
  }
  function sheetOut(node: Element) {
    const h = (node as HTMLElement).offsetHeight
    const from = drag
    if (swiped) return { duration: ms(RELEASE), easing: release(letGo, h - from, RELEASE), css: (_t: number, u: number) => `transform:translateY(${from + u * (h - from)}px)` }
    return { duration: ms(SHEET_OUT), easing: cubicIn, css: (_t: number, u: number) => `transform:translateY(${from + u * (h - from)}px)` }
  }
  function fadeOut(node: Element) {
    return fade(node, { duration: swiped ? RELEASE : SHEET_OUT })
  }
  function slideIn(_: Element) {
    const x = 44 * dir
    return { duration: ms(SHEET_NEXT), easing: quadOut, css: (t: number, u: number) => `opacity:${t};transform:translateX(${u * x}px)` }
  }
  // Once closed, the next sheet starts undragged.
  $effect(() => {
    if (!top) {
      drag = 0
      setTimeout(() => (swiped = false), RELEASE + 40)
    }
  })

  const onkey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && $sheets.length) closeSheets()
  }
</script>

<svelte:window onkeydown={onkey} />

{#if top}
  <div class="overlay" role="presentation" onclick={closeSheets} in:fade={{ duration: SHEET_IN }} out:fadeOut style:opacity={drag ? Math.max(0.2, 1 - drag / 500) : undefined}></div>
  <div
    class={['sheet', { settling }]}
    role="dialog"
    aria-modal="true"
    aria-label={top.kind === 'word' ? 'Fiche du mot' : top.kind === 'kanji' ? 'Fiche du kanji' : 'Pages'}
    bind:this={sheetEl}
    in:sheetIn
    out:sheetOut
    style:transform={drag ? `translateY(${drag}px)` : undefined}
  >
    <div class="grip" aria-hidden="true"></div>
    <div class="bar">
      {#if $sheets.length > 1}
        <button type="button" class="round sm" aria-label="Retour" onclick={popSheet}><Icon name="back" size={20} /></button>
      {/if}
      <div class="where">
        {#if top.kind === 'kanji' && top.from && siblings.length > 1}
          Kanji de <span lang="ja">{top.from}</span> · {index + 1}&nbsp;sur&nbsp;{siblings.length}
        {:else if top.kind === 'kanji'}
          Kanji
        {:else if top.kind === 'pages'}
          <h2><span lang="ja">{top.name}</span> dans tes pages</h2>
          <span>{plural(top.pages.length, 'page')}{top.pages[0].own ? ', la page d’ajout en premier' : ''}</span>
        {/if}
      </div>
      {#if siblings.length > 1}
        <button type="button" class="round sm" aria-label="Kanji précédent" onclick={() => goSibling(-1)}><Icon name="back" size={18} /></button>
        <button type="button" class="round sm" aria-label="Kanji suivant" onclick={() => goSibling(1)}><Icon name="chevron" size={18} /></button>
      {/if}
      <button type="button" class="round sm" aria-label="Fermer" onclick={closeSheets}><Icon name="close" size={20} /></button>
    </div>
    <div class="scroll" bind:this={scroller}>
      {#key top}
        <div in:slideIn>
          {#if top.kind === 'word'}
            <WordSheet w={top.w} onkanji={(ch) => pushSheet({ kind: 'kanji', ch, from: top.w.word, context: top.w.context, book: top.w.book, scan: top.w.scan })} onpages={onpage && ((list) => seePages(top.w.word, list))} />
          {:else if top.kind === 'kanji'}
            <KanjiSheet ch={top.ch} from={top.from} context={top.context} book={top.book} scan={top.scan} onword={(w) => pushSheet({ kind: 'word', w: { ...w, book: top.book, scan: top.scan } })} onpages={onpage && ((list) => seePages(top.ch, list))} />
          {:else}
            <PagesSheet pages={top.pages} onopen={openPage} />
          {/if}
        </div>
      {/key}
    </div>
  </div>
{/if}

<style>
  /* Layers of their own: the paper is painted once, not at each frame. */
  .overlay, .sheet { will-change: transform, opacity; }
  .overlay { position: fixed; inset: 0; z-index: 60; background: rgba(0, 0, 0, 0.45); }
  .sheet {
    position: fixed; z-index: 61; left: 0; right: 0; bottom: 0; top: max(72px, calc(env(safe-area-inset-top) + 40px));
    display: flex; flex-direction: column; background: var(--washi) 0 0 / 320px, var(--bg); color: var(--ink);
    border-radius: 26px 26px 0 0; box-shadow: 0 -10px 30px rgba(0, 0, 0, 0.4);
  }
  .sheet.settling { transition: transform 0.25s cubic-bezier(0.2, 0.8, 0.3, 1); }
  .grip { position: absolute; top: 6px; left: 50%; width: 38px; height: 5px; margin-left: -19px; border-radius: 3px; background: var(--line); }
  .bar { touch-action: none; display: flex; align-items: center; gap: 8px; padding: 12px 14px 6px 18px; }
  .where { flex: 1 1 auto; color: var(--mute); font: 400 16px/1.38 var(--ui); }
  h2 { margin: 0; color: var(--ink); font: 400 25px/1.2 var(--head); }
  h2 [lang='ja'] { font: 700 0.9em var(--jp); }
  .round.sm { flex: none; width: 36px; height: 36px; }
  .scroll { flex: 1 1 auto; overflow-y: auto; overscroll-behavior: contain; padding: 4px 20px max(24px, var(--safe-bottom)); }
</style>
