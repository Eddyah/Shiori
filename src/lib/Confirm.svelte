<script lang="ts">
  // Asks before deleting books or scans, as « Quitter le quiz ? » does: one way
  // of asking everywhere (« Design system v1 », point 2, 2026-12-24).
  import type { Snippet } from 'svelte'
  import BottomSheet from './BottomSheet.svelte'

  let { title, text, yes = 'Supprimer', sub, lead, onyes, onclose }: { title: string; text: string; yes?: string; sub?: Snippet; lead?: Snippet; onyes: () => void; onclose: () => void } = $props()
</script>

<BottomSheet {title} {sub} {lead} {onclose}>
  <p class="asks">{text}</p>
  {#snippet foot()}
    <div class="pair">
      <button type="button" class="btn" onclick={onclose}>Annuler</button>
      <button type="button" class="btn seal" onclick={onyes}>{yes}</button>
    </div>
  {/snippet}
</BottomSheet>
