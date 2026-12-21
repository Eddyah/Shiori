<script lang="ts">
  // Choosing a book (asked by the user on 2026-12-21): from the scan screen
  // (book in progress) or the history (put scans into a book). « Aucun
  // livre », the books (newest first), and a field to create one.
  import Icon from './Icon.svelte'
  import { addBook, books, loadBooks } from '../books'
  import { bar, fade } from './motion'

  let {
    title,
    selected,
    noneLabel = 'Aucun livre',
    onpick,
    onclose,
  }: { title: string; selected: string | null; noneLabel?: string; onpick: (id: string | null) => void; onclose: () => void } = $props()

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

<div class="overlay" role="presentation" onclick={onclose} transition:fade|global></div>
<div class="picker" role="dialog" aria-modal="true" aria-label={title} transition:bar|global>
  <div class="row">
    <h2>{title}</h2>
    <button type="button" class="round" aria-label="Fermer" onclick={onclose}><Icon name="close" size={18} /></button>
  </div>
  <ul class="card list">
    <li>
      <button type="button" aria-pressed={selected === null} onclick={() => onpick(null)}>
        <span class="t none">{noneLabel}</span>
        {#if selected === null}<Icon name="check" size={18} />{/if}
      </button>
    </li>
    {#each $books as b (b.id)}
      <li>
        <button type="button" aria-pressed={selected === b.id} onclick={() => onpick(b.id)}>
          <Icon name="book" size={18} />
          <span class="t">{b.title}</span>
          {#if selected === b.id}<Icon name="check" size={18} />{/if}
        </button>
      </li>
    {/each}
  </ul>
  <form class="new" onsubmit={create}>
    <input bind:this={input} bind:value={name} placeholder="Nouveau livre : son titre" aria-label="Titre du nouveau livre" autocomplete="off" enterkeyhint="done" />
    <button type="submit" class="btn seal" disabled={!name.trim()}><Icon name="plus" size={16} />Créer</button>
  </form>
</div>

<style>
  .overlay { position: fixed; inset: 0; z-index: 70; background: rgba(0, 0, 0, 0.45); }
  .picker {
    position: fixed; z-index: 71; left: 0; right: 0; bottom: 0; max-height: 80%; overflow-y: auto; padding: 16px 16px max(16px, var(--safe-bottom));
    border-radius: 22px 22px 0 0; background: var(--bg); color: var(--ink); box-shadow: 0 -10px 30px rgba(0, 0, 0, 0.35);
  }
  .row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
  h2 { margin: 0; font-size: 18px; }
  .round { width: 36px; height: 36px; }
  .list { list-style: none; margin: 0 0 12px; padding: 0; }
  .list li + li { border-top: 1px solid var(--line); }
  .list button {
    width: 100%; display: flex; align-items: center; gap: 12px; min-height: 50px; padding: 0 14px; border: 0; background: none; color: var(--ink);
    text-align: left; font-size: 16px;
  }
  .list button :global(svg) { flex: none; color: var(--shu); }
  .t { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 700; }
  .t.none { font-weight: 500; color: var(--ink2); }
  .new { display: flex; gap: 8px; }
  .new input {
    flex: 1; min-width: 0; height: 46px; padding: 0 14px; border: 0; border-radius: 12px; background: var(--card); color: var(--ink); font-size: 16px; outline: none;
  }
  .new .btn { display: inline-flex; align-items: center; gap: 6px; height: 46px; padding: 0 16px; }
  .new .btn:disabled { opacity: 0.5; }
</style>
