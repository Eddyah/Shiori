<script lang="ts">
  // « Ajouter » / « Ajouté » for a kanji (mockup « Écrans de l'app »): saves
  // it to the Carnet (Kanji tab); touching « Ajouté » takes it out again.
  import Icon from '../Icon.svelte'
  import { kanjiInfo, kanjiLevel, type KanjiInfo } from '../../kanji'
  import { myKanji, saveKanji } from '../../mywords'
  import { putBackKanji, takeOutKanji } from '../../removed'

  let { ch, info, from, context, book, scan }: { ch: string; info?: KanjiInfo | null; from?: string; context?: string; book?: string; scan?: string } = $props()

  const saved = $derived($myKanji.has(ch))
  async function toggle() {
    if (saved) return void takeOutKanji(ch)
    if (await putBackKanji(ch)) return
    const k = info ?? (await kanjiInfo(ch).catch(() => null))
    await saveKanji({ ch, meanings: k?.m ?? [], on: k?.on ?? [], kun: k?.kun ?? [], level: kanjiLevel(ch), from, context, book, scan })
  }
</script>

<button type="button" class={['label add', { seal: !saved }]} aria-pressed={saved} aria-label={saved ? `${ch} est dans le carnet, toucher pour le retirer` : `Ajouter ${ch} au carnet`} onclick={toggle}>
  {#if saved}<Icon name="check" size={15} /> Ajouté{:else}<Icon name="bookmark" size={14} filled /> Ajouter{/if}
</button>

<style>
  .add { display: inline-flex; align-items: center; gap: 6px; height: 42px; padding: 0 17px; font-size: 18px; }
</style>
