<script lang="ts">
  // « Ajouter des pages » on a book's page (mockup validated by the user on
  // 2026-12-22): the scans without a book, by day, to tick (« Tout cocher »
  // takes a whole day), then « Ajouter N pages ».
  import type { Snippet } from 'svelte'
  import type { ScanEntry } from '../history'
  import type { Book } from '../books'
  import { plural } from './backupText'
  import BookCover from './BookCover.svelte'
  import BottomSheet from './BottomSheet.svelte'
  import Icon from './Icon.svelte'

  let {
    book,
    days,
    row,
    onadd,
    onclose,
  }: {
    book: Book
    days: { key: string; label: string; list: ScanEntry[] }[]
    row: Snippet<[ScanEntry]>
    onadd: (ids: string[]) => void
    onclose: () => void
  } = $props()

  let picked = $state<Set<string>>(new Set())
  const full = (list: ScanEntry[]) => list.every((e) => picked.has(e.id))
  function toggle(list: ScanEntry[], on: boolean) {
    const next = new Set(picked)
    for (const e of list) if (on) next.add(e.id)
    else next.delete(e.id)
    picked = next
  }
</script>

<BottomSheet title="Ajouter des pages" tall {onclose}>
  {#snippet lead()}<span class="c"><BookCover title={book.title} look={book.look} mini /></span>{/snippet}
  {#snippet sub()}dans {book.title}{/snippet}
  {#each days as d (d.key)}
    <div class="day">
      <h3 class="lbl">{d.label}</h3>
      <button type="button" aria-label={`${full(d.list) ? 'Tout décocher' : 'Tout cocher'} : ${d.label}`} onclick={() => toggle(d.list, !full(d.list))}>{full(d.list) ? 'Tout décocher' : 'Tout cocher'}</button>
    </div>
    <ul class="card list">
      {#each d.list as e (e.id)}
        <li>
          <button type="button" class={{ picked: picked.has(e.id) }} aria-pressed={picked.has(e.id)} onclick={() => toggle([e], !picked.has(e.id))}>
            <span class="check" aria-hidden="true">{#if picked.has(e.id)}<Icon name="check" size={16} />{/if}</span>
            {@render row(e)}
          </button>
        </li>
      {/each}
    </ul>
  {/each}
  <p class="only">{days.length ? 'Seules les pages sans livre sont ici.' : 'Toutes tes pages sont déjà dans un livre.'}</p>
  {#snippet foot()}
    <button type="button" class="btn seal add" disabled={!picked.size} onclick={() => onadd([...picked])}>{picked.size ? `Ajouter ${plural(picked.size, 'page')}` : 'Coche les pages à ajouter'}</button>
  {/snippet}
</BottomSheet>

<style>
  .c { flex: none; width: 33px; }
  .day { display: flex; align-items: center; justify-content: space-between; margin: 4px 2px 2px; }
  .day h3 { margin: 0; }
  .day button { min-height: 44px; padding: 0 4px; border: 0; background: none; color: var(--shu); font-size: 14px; font-weight: 700; }
  .list { list-style: none; margin: 0; padding: 0; }
  .list li + li { border-top: 1px solid var(--line); }
  .list button { width: 100%; display: flex; align-items: center; gap: 14px; padding: 12px 14px; border: 0; background: none; color: var(--ink); text-align: left; }
  .list button.picked { background: rgba(229, 113, 95, 0.12); }
  .check { flex: none; width: 24px; height: 24px; border-radius: 12px; box-shadow: inset 0 0 0 1.5px var(--mute); display: flex; align-items: center; justify-content: center; }
  .picked .check { background: var(--seal); color: var(--on-seal); box-shadow: none; }
  .only { margin: 14px 4px 0; font-size: 14px; color: var(--mute); }
  .add { width: 100%; font-size: 16px; }
  .add:disabled { background: var(--card); color: var(--mute); }
</style>
