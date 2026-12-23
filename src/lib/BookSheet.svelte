<script lang="ts">
  // What a finger held on a book of « Par livre » opens (asked by the user on
  // 2026-12-23: « Supprimer » was only behind « … » on the book's own page):
  // Renommer and Supprimer le livre, each done in the sheet itself.
  import { flushSync } from 'svelte'
  import BookCover from './BookCover.svelte'
  import BottomSheet from './BottomSheet.svelte'
  import Icon from './Icon.svelte'
  import { fold } from './motion'
  import type { Book } from '../books'

  let { book, meta, onrename, ondelete, onclose }: { book: Book; meta: string; onrename: (title: string) => void; ondelete: () => void; onclose: () => void } = $props()

  let doing = $state<'' | 'rename' | 'delete'>('')
  let title = $state('')
  let field = $state<HTMLInputElement>()
  // The field takes the focus during the tap itself: iOS only opens the
  // keyboard then.
  function rename() {
    flushSync(() => {
      title = book.title
      doing = 'rename'
    })
    field?.focus()
    field?.setSelectionRange(title.length, title.length)
  }
  function save(ev: SubmitEvent) {
    ev.preventDefault()
    onrename(title)
  }
</script>

{#snippet lead()}<span class="c"><BookCover title={book.title} look={book.look} mini /></span>{/snippet}
{#snippet sub()}{meta}{/snippet}
<BottomSheet title={book.title} {sub} {lead} typing={doing === 'rename'} {onclose}>
  <div class="booksheet">
    {#if doing === 'rename'}
      <form onsubmit={save}>
        <input class="field" bind:value={title} bind:this={field} aria-label="Nouveau titre" autocomplete="off" enterkeyhint="done" />
        <button type="submit" class="btn seal">OK</button>
      </form>
    {:else if doing === 'delete'}
      <div class="ask" in:fold>
        <p>Supprimer ce livre ? Ses scans et ses mots restent, sans livre.</p>
        <button type="button" class="btn ghost" onclick={() => (doing = '')}>Annuler</button>
        <button type="button" class="btn seal" onclick={ondelete}>Supprimer</button>
      </div>
    {:else}
      <div class="card">
        <button type="button" onclick={rename}><Icon name="pencil" size={20} />Renommer</button>
        <button type="button" class="del" onclick={() => (doing = 'delete')}><Icon name="trash" size={20} />Supprimer le livre</button>
      </div>
    {/if}
  </div>
</BottomSheet>

<style>
  .c { flex: none; align-self: flex-start; width: 42px; }
  .card button {
    width: 100%; display: flex; align-items: center; gap: 14px; min-height: 56px; padding: 0 16px; border: 0; background: none; color: var(--ink);
    text-align: left; font: 400 17.5px/1.38 var(--ui);
  }
  .card .del { border-top: 1px solid var(--line); color: var(--shu); }
  form { display: flex; gap: 8px; }
  .field { flex: 1; min-width: 0; height: 50px; padding: 0 14px; }
  form .btn { min-height: 50px; padding: 0 20px; }
  .ask { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .ask p { grid-column: 1 / -1; margin: 0 2px 4px; color: var(--ink2); font: 400 16px/1.38 var(--ui); }
</style>
