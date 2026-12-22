<script lang="ts">
  // Choosing a book (asked by the user on 2026-12-21): from the scan screen
  // (book in progress, or the book of a scan reopened from the history) or
  // the history (put scans into a book). « Aucun livre », the books (newest
  // first) with their small covers, and a field to create one.
  import type { Snippet } from 'svelte'
  import BookCover from './BookCover.svelte'
  import BottomSheet from './BottomSheet.svelte'
  import Icon from './Icon.svelte'
  import { addBook, books, loadBooks } from '../books'

  let {
    title,
    selected,
    lead,
    onpick,
    onclose,
  }: {
    title: string
    /** null: no book; undefined: several scans, nothing ticked. */
    selected: string | null | undefined
    lead?: Snippet
    onpick: (id: string | null) => void
    onclose: () => void
  } = $props()

  void loadBooks()
  let name = $state('')
  let input = $state<HTMLInputElement>()
  async function create(ev: SubmitEvent) {
    ev.preventDefault()
    if (!name.trim()) return input?.focus()
    const b = await addBook(name)
    name = ''
    onpick(b.id)
  }
</script>

<BottomSheet {title} {lead} {onclose}>
  <div class="picker">
    <ul class="card list">
      <li>
        <button type="button" aria-pressed={selected === null} onclick={() => onpick(null)}>
          <span class="t none">Aucun livre</span>
          {#if selected === null}<Icon name="check" size={20} />{/if}
        </button>
      </li>
      {#each $books as b (b.id)}
        <li>
          <button type="button" aria-pressed={selected === b.id} onclick={() => onpick(b.id)}>
            <span class="c"><BookCover title={b.title} look={b.look} mini /></span>
            <span class="t">{b.title}</span>
            {#if selected === b.id}<Icon name="check" size={20} />{/if}
          </button>
        </li>
      {/each}
    </ul>
    <form class="new" onsubmit={create}>
      <input bind:this={input} bind:value={name} placeholder="Nouveau livre : son titre" aria-label="Titre du nouveau livre" autocomplete="off" enterkeyhint="done" />
      <button type="submit" class="btn seal" disabled={!name.trim()}><Icon name="plus" size={16} />Créer</button>
    </form>
  </div>
</BottomSheet>

<style>
  .list { list-style: none; margin: 0 0 12px; padding: 0; }
  .list li + li { border-top: 1px solid var(--line); }
  .list button {
    width: 100%; display: flex; align-items: center; gap: 14px; min-height: 52px; padding: 8px 14px; border: 0; background: none; color: var(--ink);
    text-align: left; font-size: 16px;
  }
  .list button > :global(svg) { flex: none; color: var(--shu); }
  .c { flex: none; width: 33px; }
  .t { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 700; }
  .t.none { font-weight: 500; color: var(--ink2); }
  .new { display: flex; gap: 8px; }
  .new input {
    flex: 1; min-width: 0; height: 46px; padding: 0 14px; border: 0; border-radius: 12px; background: var(--card); color: var(--ink); font-size: 16px; outline: none;
  }
  .new .btn { display: inline-flex; align-items: center; gap: 6px; height: 46px; padding: 0 16px; }
  .new .btn:disabled { opacity: 0.5; }
</style>
