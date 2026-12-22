<script lang="ts" module>
  export type Filters = { levels: number[]; weak: boolean; book: string }
  export const NO_FILTERS: Filters = { levels: [], weak: false, book: '' }
</script>

<script lang="ts">
  // « Trier et filtrer » (Carnet; asked by the user on 2026-12-22, mockup
  // « Carnet v1 », option A): the order of the list, remembered in the
  // settings, then its filters: levels (several at once), only what is left to
  // work on, one book. The list changes behind at each touch.
  import BookCover from './BookCover.svelte'
  import BottomSheet from './BottomSheet.svelte'
  import Icon from './Icon.svelte'
  import { settings, type CarnetSort } from './settings'
  import { books } from '../books'

  let {
    filters,
    weak,
    total,
    shown,
    count,
    onchange,
    onclose,
  }: { filters: Filters; weak: number; total: number; shown: number; count: (n: number) => string; onchange: (f: Filters) => void; onclose: () => void } = $props()

  const SORTS: { id: CarnetSort; label: string; how: string }[] = [
    { id: 'date', label: 'Date', how: 'Les derniers ajoutés en premier.' },
    { id: 'mastery', label: 'Maîtrise', how: 'Les moins connus en premier.' },
    { id: 'level', label: 'Niveau', how: 'Du plus simple, N5, au plus difficile, N1.' },
  ]
  const LEVELS = [5, 4, 3, 2, 1]
  const any = $derived(filters.levels.length > 0 || filters.weak || !!filters.book)
  const set = (f: Partial<Filters>) => onchange({ ...filters, ...f })
  const level = (n: number) => set({ levels: LEVELS.filter((l) => filters.levels.includes(l) !== (l === n)) })
</script>

<BottomSheet title="Trier et filtrer" {onclose}>
  <h3 id="sort-label">Trier par</h3>
  <div class="seg" role="radiogroup" aria-labelledby="sort-label">
    {#each SORTS as s (s.id)}
      <button type="button" role="radio" aria-checked={$settings.carnetSort === s.id} onclick={() => settings.update((v) => ({ ...v, carnetSort: s.id }))}>{s.label}</button>
    {/each}
  </div>
  <p class="how">{SORTS.find((s) => s.id === $settings.carnetSort)?.how}</p>

  <h3 id="level-label">Niveau JLPT</h3>
  <div class="lv" role="group" aria-labelledby="level-label">
    {#each LEVELS as n (n)}
      <button type="button" style:--b="var(--b{n})" style:--l="var(--l{n})" class={['edge', { n4: n === 4 }]} aria-pressed={filters.levels.includes(n)} onclick={() => level(n)}>N{n}</button>
    {/each}
  </div>

  <h3>Maîtrise</h3>
  <div class="card rows">
    <button type="button" role="switch" aria-checked={filters.weak} onclick={() => set({ weak: !filters.weak })}>
      <span class="t">Seulement à travailler<small>{weak} sur {total}</small></span><i class="sw" aria-hidden="true"></i>
    </button>
  </div>

  {#if $books.length}
    <h3 id="book-label">Livre</h3>
    <div class="card rows" role="radiogroup" aria-labelledby="book-label">
      <button type="button" role="radio" aria-checked={!filters.book} onclick={() => set({ book: '' })}>
        <span class="t none">Tous les livres</span>
        {#if !filters.book}<Icon name="check" size={20} />{/if}
      </button>
      {#each $books as b (b.id)}
        <button type="button" role="radio" aria-checked={filters.book === b.id} onclick={() => set({ book: b.id })}>
          <span class="c"><BookCover title={b.title} look={b.look} mini /></span>
          <span class="t one">{b.title}</span>
          {#if filters.book === b.id}<Icon name="check" size={20} />{/if}
        </button>
      {/each}
    </div>
  {/if}

  {#snippet foot()}
    <div class="acts">
      {#if any}<button type="button" class="btn" onclick={() => onchange(NO_FILTERS)}>Tout enlever</button>{/if}
      <button type="button" class="btn seal" onclick={onclose}>{shown ? `Voir ${count(shown)}` : 'Fermer'}</button>
    </div>
  {/snippet}
</BottomSheet>

<style>
  h3 { margin: 18px 2px 8px; font: 400 19px/1.2 var(--head); color: var(--ink2); }
  h3:first-child { margin-top: 0; }
  .how { margin: 8px 2px 0; color: var(--mute); font: 400 15.5px/1.38 var(--ui); }
  .lv { margin-top: 0; }
  .rows button {
    width: 100%; min-height: 54px; display: flex; align-items: center; gap: 14px; padding: 8px 14px; border: 0; background: none; color: var(--ink);
    text-align: left; font-size: 16px;
  }
  .rows button + button { border-top: 1px solid var(--line); }
  .rows button > :global(svg) { flex: none; color: var(--shu); }
  .t { flex: 1; min-width: 0; font: 400 18px/1.38 var(--ui); }
  .t small { display: block; color: var(--mute); font: 400 15.5px/1.38 var(--ui); }
  .t.none { color: var(--ink2); }
  .t.one { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .c { flex: none; width: 33px; }
  .acts { display: flex; gap: 10px; }
  .acts .btn { flex: none; min-height: 50px; padding: 0 18px; white-space: nowrap; }
  .acts .seal { flex: 1; }
  @media (max-width: 400px) { .acts .btn { padding: 0 13px; font-size: 17px; } }
</style>
