<script lang="ts">
  // The sheet on top of the stack, over the current screen. Back goes to the
  // previous sheet, ✕ or a tap outside closes them all.
  import Icon from '../Icon.svelte'
  import { closeSheets, popSheet, pushSheet, sheets, type SheetEntry } from '../sheets'
  import WordSheet from './WordSheet.svelte'
  import KanjiSheet from './KanjiSheet.svelte'
  import { kanjiOf } from '../../kanji'

  const top = $derived<SheetEntry | undefined>($sheets[$sheets.length - 1])
  let scroller = $state<HTMLElement>()
  // A new sheet starts at its top.
  $effect(() => {
    void top
    scroller?.scrollTo(0, 0)
  })
  // « Kanji de 小説 · 1 sur 2 », with the other kanji of the word one tap away.
  const siblings = $derived(top?.kind === 'kanji' && top.from ? kanjiOf(top.from) : [])
  const index = $derived(top?.kind === 'kanji' ? siblings.indexOf(top.ch) : -1)
  function goSibling(d: number) {
    if (top?.kind !== 'kanji' || index < 0) return
    const ch = siblings[(index + d + siblings.length) % siblings.length]
    sheets.update((s) => [...s.slice(0, -1), { kind: 'kanji', ch, from: top.from }])
  }
  const onkey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && $sheets.length) closeSheets()
  }
</script>

<svelte:window onkeydown={onkey} />

{#if top}
  <div class="overlay" role="presentation" onclick={closeSheets}></div>
  <div class="sheet" role="dialog" aria-modal="true" aria-label={top.kind === 'word' ? 'Fiche du mot' : 'Fiche du kanji'}>
    <div class="bar">
      {#if $sheets.length > 1}
        <button type="button" class="round sm" aria-label="Retour" onclick={popSheet}><Icon name="back" size={20} /></button>
      {/if}
      <span class="where">
        {#if top.kind === 'kanji' && top.from && siblings.length > 1}
          Kanji de <span lang="ja">{top.from}</span> · {index + 1} sur {siblings.length}
        {:else if top.kind === 'kanji'}
          Kanji
        {/if}
      </span>
      {#if siblings.length > 1}
        <button type="button" class="round sm" aria-label="Kanji précédent" onclick={() => goSibling(-1)}><Icon name="back" size={18} /></button>
        <button type="button" class="round sm" aria-label="Kanji suivant" onclick={() => goSibling(1)}><Icon name="chevron" size={18} /></button>
      {/if}
      <button type="button" class="round sm" aria-label="Fermer" onclick={closeSheets}><Icon name="close" size={20} /></button>
    </div>
    <div class="scroll" bind:this={scroller}>
      {#if top.kind === 'word'}
        <WordSheet w={top.w} onkanji={(ch) => pushSheet({ kind: 'kanji', ch, from: top.w.word })} />
      {:else}
        <KanjiSheet ch={top.ch} from={top.from} onword={(w) => pushSheet({ kind: 'word', w })} />
      {/if}
    </div>
  </div>
{/if}

<style>
  .overlay { position: fixed; inset: 0; z-index: 60; background: rgba(0, 0, 0, 0.45); animation: fade 0.18s ease; }
  .sheet {
    position: fixed; z-index: 61; left: 0; right: 0; bottom: 0; top: max(72px, calc(env(safe-area-inset-top) + 40px));
    display: flex; flex-direction: column; background: var(--bg); color: var(--ink);
    border-radius: 26px 26px 0 0; box-shadow: 0 -10px 30px rgba(0, 0, 0, 0.4); animation: up 0.22s ease;
  }
  .bar { display: flex; align-items: center; gap: 8px; padding: 12px 14px 6px 18px; }
  .where { flex: 1 1 auto; font-size: 13px; color: var(--mute); }
  .round.sm { width: 36px; height: 36px; }
  .scroll { flex: 1 1 auto; overflow-y: auto; overscroll-behavior: contain; padding: 4px 20px max(24px, var(--safe-bottom)); }
  @keyframes up { from { transform: translateY(40px); opacity: 0; } }
  @keyframes fade { from { opacity: 0; } }
</style>
