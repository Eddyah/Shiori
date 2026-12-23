<script lang="ts">
  // The pages with a word or kanji of the Carnet (mockup « Pages d'un mot v1 »,
  // option A, chosen by the user on 2026-12-22): the page it was added from
  // first, each with its image, its sentence or bubble, its book, page number and
  // day. Beyond 6, by book, « Sans livre » last. Touching one opens it on that
  // bubble. A page erased meanwhile is left out.
  import { onDestroy } from 'svelte'
  import Icon from '../Icon.svelte'
  import Sentence from './Sentence.svelte'
  import { plural } from '../backupText'
  import { blankPaper } from '../blankPaper'
  import { dayLabel } from '../days'
  import { bookPages, books, loadBooks, type Book } from '../../books'
  import { scans, type ScanEntry } from '../../history'
  import type { SeenPage } from '../../pages'
  import { scanner } from '../../scan/bridge'
  import type { Token } from '../../protocol'

  let { pages, onopen }: { pages: SeenPage[]; onopen: (e: ScanEntry, page: SeenPage) => void } = $props()
  void loadBooks()

  // The words kept with a scan were found line by line: one cut by the end of a
  // column has the furigana of its pieces (やく + たば). Found again in the whole
  // sentence, as the panel does.
  let words = $state.raw(new Map<SeenPage, Token[]>())
  $effect(() => {
    const list = pages
    let live = true
    void scanner
      .then((api) => api.tokenize(list.map((p) => p.line.text)))
      .then((found) => {
        if (live) words = new Map(list.flatMap((p, i) => (found[i]?.length ? [[p, found[i]] as const] : [])))
      })
    return () => {
      live = false
    }
  })

  type Row = { e: ScanEntry; page: SeenPage; book?: Book; n: number }
  const rows = $derived.by(() => {
    const numbers = new Map<string, Map<string, number>>() // book → scan → page
    return pages.flatMap<Row>((page) => {
      const e = $scans.find((x) => x.id === page.id)
      if (!e) return []
      const book = $books.find((b) => b.id === e.book)
      if (book && !numbers.has(book.id)) numbers.set(book.id, new Map(bookPages(e, $scans, $books).map((x, i) => [x.id, i + 1])))
      return [{ e, page, book, n: (book && numbers.get(book.id)?.get(e.id)) || 0 }]
    })
  })
  const FLAT = 6
  type Group = { key: string; book?: Book; title: boolean; rows: Row[] }
  const groups = $derived.by<Group[]>(() => {
    if (rows.length <= FLAT) return [{ key: 'all', title: false, rows }]
    const out: Group[] = []
    const own = rows.filter((r) => r.page.own)
    if (own.length) out.push({ key: 'own', title: false, rows: own })
    const byBook = new Map<string, Row[]>()
    for (const r of rows) if (!r.page.own) byBook.set(r.book?.id ?? '', [...(byBook.get(r.book?.id ?? '') ?? []), r])
    for (const [id, list] of byBook) if (id) out.push({ key: id, book: list[0].book, title: true, rows: list })
    const loose = byBook.get('')
    if (loose) out.push({ key: '', title: true, rows: loose })
    return out
  })
  const day = (e: ScanEntry) => dayLabel(e.at).replace(/^(Hier|Aujourd)/, (d) => d.toLowerCase()).replaceAll(' ', '\u00a0')

  // Thumbnails as object URLs, freed with the sheet.
  const urls = new Map<string, string>()
  const thumbUrl = (e: ScanEntry) => {
    let u = urls.get(e.id)
    if (!u) urls.set(e.id, (u = URL.createObjectURL(e.thumb)))
    return u
  }
  onDestroy(() => urls.forEach((u) => URL.revokeObjectURL(u)))
</script>

{#each groups as g (g.key)}
  {#if g.title}
    <h3 class="book">
      {#if g.book}<i style:background="var(--c{g.book.look ?? 0})" aria-hidden="true"></i><span class="bt">{g.book.title}</span>{:else}<span class="bt">Sans livre</span>{/if}
      <span class="line"></span><small>{plural(g.rows.length, 'page')}</small>
    </h3>
  {/if}
  <ul class="rows">
    {#each g.rows as { e, page, book, n } (e.id)}
      <li>
        <button type="button" onclick={() => onopen(e, page)}>
          <span class="photo paper"><img src={thumbUrl(e)} alt="" {@attach blankPaper} /></span>
          <span class="main">
            <span class="ja" lang="ja"><Sentence {...page.line} tokens={words.get(page) ?? page.line.tokens} /></span>
            <span class="meta">
              {#if page.own}<em>Ajouté ici</em><br />{/if}
              {[book && !g.title ? book.title : '', n ? `page\u00a0${n}` : '', day(e)].filter(Boolean).join(' · ')}
            </span>
          </span>
          <Icon name="chevron" size={16} />
        </button>
      </li>
    {/each}
  </ul>
{:else}
  <p class="none">Ces pages ne sont plus dans l’historique.</p>
{/each}

<style>
  .rows { list-style: none; margin: 0; padding: 0; }
  .rows li + li { border-top: 1px solid var(--line); }
  .rows button { width: 100%; display: flex; align-items: center; gap: 14px; padding: 10px 2px; border: 0; background: none; color: var(--ink); text-align: left; }
  .rows button > :global(svg) { flex: none; color: var(--mute); }
  /* A photo mounted on cream paper, as in Historique. */
  .photo { flex: none; width: 58px; height: 74px; padding: 4px; border-radius: 3px; box-shadow: 0 2px 5px rgba(0, 0, 0, 0.35); }
  .rows li:nth-child(odd) .photo { transform: rotate(-1.6deg); }
  .rows li:nth-child(even) .photo { transform: rotate(1.2deg); }
  img { display: block; width: 100%; height: 100%; border-radius: 1px; object-fit: cover; background: #e6e0d3; }
  .main { flex: 1 1 auto; min-width: 0; }
  .ja { display: block; overflow-wrap: anywhere; font: 500 19px/1.85 var(--jp); }
  .meta { display: block; color: var(--mute); font: 400 15px/1.43 var(--ui); overflow-wrap: anywhere; }
  .meta em { color: var(--shu); font-style: normal; }
  .book { display: flex; align-items: center; gap: 10px; margin: 18px 0 2px; color: var(--ink); font: 400 19px/1.25 var(--head); }
  .book i { flex: none; width: 12px; height: 26px; clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 82%, 0 100%); }
  .book .bt { min-width: 0; overflow-wrap: anywhere; }
  .book .line { flex: 1 0 16px; height: 1px; background: var(--line); }
  .book small { flex: none; color: var(--mute); font: 400 15px/1.38 var(--ui); }
  .none { margin: 18px 0; text-align: center; color: var(--mute); font: 400 16px/1.38 var(--ui); }
</style>
