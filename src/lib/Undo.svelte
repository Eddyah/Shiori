<script lang="ts">
  // What was just erased or taken out, with « Annuler », floating above the tab
  // bar and over the sheets (Historique's scans, the Carnet's words and kanji).
  import type { Snippet } from 'svelte'
  import { lift } from './motion'

  let { children, onundo }: { children: Snippet; onundo: () => void } = $props()
</script>

<div class="undo" role="status" transition:lift>
  <span>{@render children()}</span>
  <button type="button" onclick={onundo}>Annuler</button>
</div>

<style>
  .undo {
    position: fixed; z-index: 62; left: 14px; right: 14px; bottom: calc(var(--tabbar-h) + 10px); display: flex; align-items: center; justify-content: space-between;
    padding: 6px 6px 6px 18px; border-radius: 5px; background: var(--card); color: var(--ink); box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
    font: 400 17.5px/1.3 var(--head);
  }
  .undo button { flex: none; height: 44px; padding: 0 16px; border: 0; background: none; color: var(--shu); font: 400 19px/1.3 var(--head); }
</style>
