<script lang="ts">
  // « Voir la page » on the sheet of a word or kanji of the Carnet (asked by the
  // user on 2026-12-22): reopens the scan it was found in. Nothing if that scan
  // is no longer in the history.
  import Icon from '../Icon.svelte'
  import { loadScans, scans, type ScanEntry } from '../../history'
  import { loadMyWords, myWords, type MyKanji, type MyWord } from '../../mywords'
  import { pageOf } from '../../books'

  let { item, onpage }: { item: MyWord | MyKanji; onpage: (e: ScanEntry) => void } = $props()
  void loadScans()
  void loadMyWords()
  const page = $derived(pageOf(item, $scans, $myWords.values()))
</script>

{#if page}
  <button type="button" class="btn ghost page" onclick={() => onpage(page)}><Icon name="openbook" size={20} /> Voir la page</button>
{/if}

<style>
  .page { width: 100%; margin-top: 10px; }
</style>
