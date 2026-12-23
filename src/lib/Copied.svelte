<script lang="ts">
  // « Copié : … », at the bottom of the screen, over the sheets; a touch
  // takes it away. So do other short messages (`say` in copy.ts). The status element stays, so that VoiceOver reads each text.
  import { copied, hideCopied } from '../copy'
  import { lift } from './motion'
</script>

<div role="status">
  {#if $copied}
    <button type="button" class="copied" onclick={hideCopied} transition:lift={{ duration: 200 }}>
      {#if $copied.said}{$copied.text}{:else if $copied.ok}<span>Copié&nbsp;: <span lang="ja">{$copied.text}</span></span>{:else}La copie n’a pas marché. Réessaie.{/if}
    </button>
  {/if}
</div>

<style>
  .copied {
    position: fixed; z-index: 63; left: 14px; right: 14px; bottom: max(10px, var(--safe-bottom)); min-height: 72px; display: flex; align-items: center;
    padding: 6px 18px; border: 0; border-radius: 5px; background: var(--card); color: var(--ink); box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
    text-align: left; font: 400 16px/1.38 var(--ui);
  }
  .copied > span { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; }
</style>
