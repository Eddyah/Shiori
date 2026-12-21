<script lang="ts">
  // « Ajouter » / « Ajouté » for a kanji (mockup « Écrans de l'app »): saves
  // it to the Carnet (Kanji tab); touching « Ajouté » takes it out again.
  import { dropBookmark } from '../motion'
  import Icon from '../Icon.svelte'
  import { kanjiInfo, kanjiLevel, type KanjiInfo } from '../../kanji'
  import { myKanji, removeKanji, saveKanji } from '../../mywords'

  let { ch, info, from, book }: { ch: string; info?: KanjiInfo | null; from?: string; book?: string } = $props()

  const saved = $derived($myKanji.has(ch))
  async function toggle(e?: Event) {
    if (saved) return void removeKanji(ch)
    dropBookmark(e?.currentTarget as Element | null)
    const k = info ?? (await kanjiInfo(ch).catch(() => null))
    await saveKanji({ ch, meanings: k?.m ?? [], on: k?.on ?? [], kun: k?.kun ?? [], level: kanjiLevel(ch), from, book })
  }
</script>

<button type="button" class={['add', { saved }]} aria-pressed={saved} aria-label={saved ? `${ch} est dans le carnet, toucher pour le retirer` : `Ajouter ${ch} au carnet`} onclick={toggle}>
  {#if saved}<Icon name="check" size={15} /> Ajouté{:else}<Icon name="bookmark" size={14} filled /> Ajouter{/if}
</button>

<style>
  .add {
    display: inline-flex; align-items: center; gap: 6px; height: 36px; padding: 0 14px; border-radius: 18px; border: 0;
    background: var(--seal); color: var(--on-seal); font-size: 13px; font-weight: 700;
  }
  .add.saved { background: transparent; color: var(--ink2); box-shadow: inset 0 0 0 1.5px var(--line); }
</style>
