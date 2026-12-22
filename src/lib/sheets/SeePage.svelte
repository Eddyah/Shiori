<script lang="ts">
  // On the sheet of a word or kanji of the Carnet (asked by the user on
  // 2026-12-22): « Voir la page » reopens the only page of the history it is
  // on, « Vu dans 3 pages » lists them (src/pages.ts, PagesSheet.svelte).
  // Nothing if it is on none.
  import Icon from '../Icon.svelte'
  import { loadScans, scans } from '../../history'
  import { loadMyWords, myWords, type MyKanji, type MyWord } from '../../mywords'
  import { pagesWith, type SeenPage } from '../../pages'

  let { item, onpages }: { item: MyWord | MyKanji; onpages: (pages: SeenPage[]) => void } = $props()
  void loadScans()
  void loadMyWords()
  let pages = $state.raw<SeenPage[]>([])
  $effect(() => {
    let live = true
    void pagesWith(item, $scans, $myWords.values()).then((list) => {
      if (live) pages = list
    })
    return () => {
      live = false
    }
  })
</script>

{#if pages.length}
  <button type="button" class="btn ghost page" onclick={() => onpages(pages)}>
    <Icon name="openbook" size={20} /> {pages.length > 1 ? `Vu dans ${pages.length} pages` : 'Voir la page'}
  </button>
{/if}

<style>
  .page { width: 100%; margin-top: 10px; }
</style>
