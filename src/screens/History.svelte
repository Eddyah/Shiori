<script lang="ts">
  // Historique (mockup « Écrans de l'app », validated 2026-12-20): search in
  // the scans, Exporter / Importer, scans by day with a thumbnail, their
  // first line and « Livre · 9 mots · 1 ajouté · 07:42 ». Touching a scan
  // reopens it on the Scanner (no new read). « Modifier » to erase some, or
  // put them into a book. « Par jour / Par livre » (books asked by the user
  // on 2026-12-21, src/books.ts): each book with its scans, words added, and
  // « Livre en cours », Renommer, Supprimer. Look validated on 2026-12-22:
  // scans mounted on cream paper with a small ribbon in their book's colour,
  // books as Japanese-bound covers (src/lib/BookCover.svelte).
  import { onDestroy } from 'svelte'
  import Icon from '../lib/Icon.svelte'
  import { firstLine, historyError, loadScans, removeScans, scans, type ScanEntry } from '../history'
  import { loadMyWords, myWords } from '../mywords'
  import { exportSize } from '../backup'
  import { mb, plural, runExport, runImport } from '../lib/backupText'
  import { kataToHira } from '../kana'
  import BookCover from '../lib/BookCover.svelte'
  import BookPicker from '../lib/BookPicker.svelte'
  import { addBook, books, currentBook, loadBooks, removeBook, renameBook, setScansBook, type Book } from '../books'

  let { onsettings, onopen }: { onsettings: () => void; onopen: (e: ScanEntry) => void } = $props()
  void loadScans()
  void loadMyWords()
  void loadBooks()

  let view = $state<'days' | 'books'>('days')
  let openBook = $state<string | null>(null) // a book's page ('' = scans without a book)
  let filing = $state(false) // BookPicker for the scans picked
  let newTitle = $state('')
  let creating = $state(false)
  let renaming = $state('')
  let confirmDelete = $state(false)
  const book = $derived(openBook ? $books.find((b) => b.id === openBook) : undefined)

  let query = $state('')
  let editing = $state(false)
  let picked = $state<Set<string>>(new Set())
  let exporting = $state(false)
  let busy = $state('')
  let message = $state('')
  let error = $state('')

  // Thumbnails as object URLs, made once per scan and freed with the screen.
  const urls = new Map<string, string>()
  const thumbUrl = (e: ScanEntry) => {
    let u = urls.get(e.id)
    if (!u) urls.set(e.id, (u = URL.createObjectURL(e.thumb)))
    return u
  }
  onDestroy(() => urls.forEach((u) => URL.revokeObjectURL(u)))

  const norm = (s: string) => kataToHira(s.trim().toLowerCase())
  const found = $derived(query.trim() ? $scans.filter((e) => norm(e.text.replace(/\n/g, '')).includes(norm(query))) : $scans)
  const inBook = (e: ScanEntry, id: string) => (id ? e.book === id : !e.book || !$books.some((b) => b.id === e.book))
  const shown = $derived(view === 'books' && openBook !== null ? found.filter((e) => inBook(e, openBook!)) : found)

  // Books, with their scans (newest first), words added from them.
  const shelf = $derived(
    $books.map((b) => {
      const list = found.filter((e) => e.book === b.id)
      let words = 0
      for (const w of $myWords.values()) if (w.book === b.id) words++
      return { b, list, words, last: list[0]?.at ?? b.created }
    }),
  )
  // « 12 pages · 8 mots ajoutés »
  const bookMeta = (s: { list: ScanEntry[]; words: number }) =>
    [plural(s.list.length, 'page'), ...(s.words ? [`${s.words} mot${s.words > 1 ? 's' : ''} ajouté${s.words > 1 ? 's' : ''}`] : [])].join(' · ')
  const lookOf = (e: ScanEntry) => (e.book ? $books.find((b) => b.id === e.book)?.look : undefined)
  const own = $derived(shelf.find((x) => x.b.id === openBook)) // the open book's row
  const loose = $derived(found.filter((e) => inBook(e, '')))
  async function createBook(ev: SubmitEvent) {
    ev.preventDefault()
    if (!newTitle.trim()) return
    await addBook(newTitle)
    newTitle = ''
    creating = false
  }
  function enterBook(id: string) {
    openBook = id
    renaming = ''
    confirmDelete = false
    editing = false
    picked = new Set()
  }
  async function deleteBook(b: Book) {
    await removeBook(b.id)
    openBook = null
    confirmDelete = false
  }
  async function file(id: string | null) {
    await setScansBook([...picked], id)
    filing = false
    picked = new Set()
    editing = false
  }

  // Days, newest first: « Aujourd’hui », « Hier », « 18 décembre ».
  const dayKey = (t: number) => new Date(t).toDateString()
  function dayLabel(t: number) {
    const d = new Date(t)
    const today = new Date()
    const y = new Date(today)
    y.setDate(today.getDate() - 1)
    if (d.toDateString() === today.toDateString()) return 'Aujourd’hui'
    if (d.toDateString() === y.toDateString()) return 'Hier'
    return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) })
  }
  const days = $derived.by(() => {
    const out: { key: string; label: string; list: ScanEntry[] }[] = []
    for (const e of shown) {
      const k = dayKey(e.at)
      if (out[out.length - 1]?.key !== k) out.push({ key: k, label: dayLabel(e.at), list: [] })
      out[out.length - 1].list.push(e)
    }
    return out
  })

  // Words saved from that scan: their sentence is part of its text.
  const flat = (s: string) => s.replace(/\s+/g, '')
  function addedFrom(e: ScanEntry) {
    const t = flat(e.text)
    let n = 0
    for (const w of $myWords.values()) if (w.context && t.includes(flat(w.context))) n++
    return n
  }
  const KIND = { livre: 'Livre', manga: 'Manga', texte: 'Texte' }
  function meta(e: ScanEntry) {
    const parts = [KIND[e.kind], e.kind === 'manga' ? plural(e.count, 'bulle') : plural(e.count, 'mot')]
    const a = addedFrom(e)
    if (a) parts.push(`${a} ajouté${a > 1 ? 's' : ''}`)
    parts.push(new Date(e.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }))
    const t = view === 'days' && e.book ? $books.find((b) => b.id === e.book)?.title : ''
    if (t) parts.push(t)
    return parts.join(' · ')
  }

  function tap(e: ScanEntry) {
    if (!editing) return onopen(e)
    const next = new Set(picked)
    if (next.has(e.id)) next.delete(e.id)
    else next.add(e.id)
    picked = next
  }
  function toggleEdit() {
    editing = !editing
    picked = new Set()
  }
  async function erase(ids: string[]) {
    await removeScans(ids)
    for (const id of ids) {
      const u = urls.get(id)
      if (u) URL.revokeObjectURL(u)
      urls.delete(id)
    }
    picked = new Set()
    if (!$scans.length) editing = false
  }

  async function doExport(images: boolean) {
    busy = 'export'
    error = ''
    message = ''
    try {
      const m = await runExport(images)
      if (m) {
        message = m
        exporting = false
      }
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
    } finally {
      busy = ''
    }
  }
  async function doImport(ev: Event) {
    const input = ev.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    busy = 'import'
    error = ''
    message = ''
    try {
      message = await runImport(file)
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
    } finally {
      busy = ''
    }
  }
</script>

{#snippet photo(e: ScanEntry, ribbon = true)}
  <span class="photo paper">
    <img class="thumb" src={thumbUrl(e)} alt="" />
    {#if ribbon && lookOf(e) !== undefined}<span class="ribbon" style:background="var(--c{lookOf(e)})" aria-hidden="true"></span>{/if}
  </span>
{/snippet}

<section class={['screen', { editing }]} aria-labelledby="history-title">
  <div class="asanoha" aria-hidden="true"></div>
  <div class="screen-head">
    <div>
      <h2 id="history-title">Historique</h2>
      <div class="sub">Gardé sur ce téléphone uniquement</div>
    </div>
    <div class="head-btns">
      {#if $scans.length && !(view === 'books' && openBook === null)}
        <button type="button" class="text-btn" onclick={toggleEdit}>{editing ? 'OK' : 'Modifier'}</button>
      {/if}
      <button type="button" class="round" aria-label="Réglages" onclick={onsettings}><Icon name="gear" /></button>
    </div>
  </div>

  {#if $scans.length}
    <label class="search">
      <Icon name="search" size={18} />
      <input type="search" bind:value={query} placeholder="Chercher dans tes scans" autocomplete="off" autocapitalize="off" spellcheck="false" />
    </label>
  {/if}

  <div class="io">
    <button type="button" class={{ on: exporting }} disabled={!!busy} onclick={() => (exporting = !exporting)}><Icon name="upload" size={18} />Exporter</button>
    <label class={['imp', { dis: !!busy }]}>
      <Icon name="download" size={18} />{busy === 'import' ? 'Import…' : 'Importer'}
      <input type="file" accept=".json,application/json" hidden disabled={!!busy} onchange={doImport} />
    </label>
  </div>
  {#if exporting}
    <div class="card export">
      <p>Un fichier avec tes mots, tes kanji, ta maîtrise, tes réglages, l’historique et tes livres. Rien n’est envoyé : tu le ranges où tu veux (Fichiers, AirDrop…).</p>
      <button type="button" class="btn seal" disabled={!!busy} onclick={() => doExport(true)}>
        {busy === 'export' ? 'Préparation…' : `Avec les images (${mb(exportSize(true))})`}
      </button>
      <button type="button" class="btn ghost" disabled={!!busy} onclick={() => doExport(false)}>Sans les images ({mb(exportSize(false))})</button>
      <p class="small">Sans les images, seules les miniatures sont gardées : les scans rouverts seront flous.</p>
    </div>
  {/if}
  {#if message}<p class="note">{message}</p>{/if}
  {#if error}<p class="small error">{error}</p>{/if}
  {#if $historyError}<p class="small error">{$historyError}</p>{/if}

  {#if $scans.length || $books.length}
    <div class="tabs" role="tablist">
      <button type="button" role="tab" aria-selected={view === 'days'} onclick={() => ((view = 'days'), (openBook = null))}>Par jour</button>
      <button type="button" role="tab" aria-selected={view === 'books'} onclick={() => ((view = 'books'), (openBook = null), (editing = false), (picked = new Set()))}>Par livre · {$books.length}</button>
    </div>
  {/if}

  {#if view === 'books' && openBook === null}
    {#if creating}
      <form class="new" onsubmit={createBook}>
        <!-- svelte-ignore a11y_autofocus -->
        <input bind:value={newTitle} placeholder="Titre du livre" aria-label="Titre du nouveau livre" autocomplete="off" enterkeyhint="done" autofocus />
        <button type="submit" class="btn seal" disabled={!newTitle.trim()}>Créer</button>
        <button type="button" class="btn ghost" onclick={() => ((creating = false), (newTitle = ''))}>Annuler</button>
      </form>
    {:else}
      <button type="button" class="addbook" onclick={() => (creating = true)}><Icon name="plus" size={18} />Nouveau livre</button>
    {/if}
    {#if !$books.length}
      <div class="card empty">
        <p><b>Aucun livre pour l’instant.</b></p>
        <p>Crée un livre, puis choisis-le en haut de l’écran du Scanner (« Aucun livre ») : tes prochains scans y seront rangés. Avec « Modifier », tu peux aussi y ranger des scans déjà faits.</p>
      </div>
    {:else}
      <ul class="books">
        {#each shelf as s (s.b.id)}
          <li>
            <button type="button" onclick={() => enterBook(s.b.id)}>
              <BookCover title={s.b.title} look={s.b.look} current={$currentBook === s.b.id} />
              <span class="bt">{s.b.title}</span>
              <span class="m">{bookMeta(s)}</span>
            </button>
          </li>
        {/each}
        {#if loose.length}
          <li>
            <button type="button" onclick={() => enterBook('')}>
              <span class="loose" aria-hidden="true">{#each loose.slice(0, 2).reverse() as e (e.id)}{@render photo(e, false)}{/each}</span>
              <span class="bt">Sans livre</span>
              <span class="m">{plural(loose.length, 'scan')}</span>
            </button>
          </li>
        {/if}
      </ul>
    {/if}
  {:else}
    {#if view === 'books'}
      <div class="bookhead">
        <button type="button" class="back" onclick={() => (openBook = null)}><Icon name="back" size={18} />Livres</button>
        {#if book}
          <div class="bookrow">
            <div class="bookcover"><BookCover title={book.title} look={book.look} current={$currentBook === book.id} /></div>
            <div class="bookinfo">
              {#if renaming}
                <form class="new" onsubmit={(ev) => { ev.preventDefault(); void renameBook(book.id, renaming).then(() => (renaming = '')) }}>
                  <input bind:value={renaming} aria-label="Nouveau titre" autocomplete="off" enterkeyhint="done" />
                  <button type="submit" class="btn seal" disabled={!renaming.trim()}>OK</button>
                </form>
              {:else}
                <h3 class="booktitle">{book.title}</h3>
              {/if}
              {#if own}<p class="m">{bookMeta(own)}</p>{/if}
              <div class="bookbtns">
                {#if $currentBook === book.id}
                  <button type="button" class="chip on" onclick={() => currentBook.set(null)}><Icon name="check" size={14} />Livre en cours</button>
                {:else}
                  <button type="button" class="chip" onclick={() => currentBook.set(book.id)}>En faire le livre en cours</button>
                {/if}
                <button type="button" class="chip" onclick={() => (renaming = book.title)}>Renommer</button>
                <button type="button" class="chip" onclick={() => (confirmDelete = !confirmDelete)}>Supprimer</button>
              </div>
            </div>
          </div>
          {#if confirmDelete}
            <div class="card confirm">
              <p>Supprimer « {book.title} » ? Ses scans et ses mots restent, sans livre.</p>
              <button type="button" class="btn ghost" onclick={() => (confirmDelete = false)}>Annuler</button>
              <button type="button" class="btn seal" onclick={() => deleteBook(book)}>Supprimer</button>
            </div>
          {/if}
        {:else}
          <h3 class="booktitle dim">Sans livre</h3>
        {/if}
      </div>
    {/if}

    {#if !$scans.length}
      <div class="card empty">
        <p><b>Aucun scan pour l’instant.</b></p>
        <p>Chaque lecture (photo, image figée, ou caméra immobile sur une page) est gardée ici avec une image réduite. La toucher la rouvre avec ses furigana et ses mots, sans relire la page. Les 200 dernières sont gardées.</p>
      </div>
    {:else if !shown.length}
      <p class="none">{query.trim() ? `Aucun scan ne contient « ${query.trim()} ».` : 'Aucun scan dans ce livre pour l’instant.'}</p>
    {:else}
      {#each days as d (d.key)}
        <h3 class="lbl day">{d.label}</h3>
        <ul class="card list">
          {#each d.list as e (e.id)}
            <li>
              <button type="button" class={{ picked: picked.has(e.id) }} onclick={() => tap(e)} aria-pressed={editing ? picked.has(e.id) : undefined}>
                {#if editing}
                  <span class="check" aria-hidden="true">{#if picked.has(e.id)}<Icon name="check" size={16} />{/if}</span>
                {/if}
                {@render photo(e, view === 'days')}
                <span class="main">
                  <span class="t" lang="ja">{firstLine(e.text)}</span>
                  <span class="m">{meta(e)}</span>
                </span>
                {#if !editing}<span class="chev" aria-hidden="true"><Icon name="chevron" size={18} /></span>{/if}
              </button>
            </li>
          {/each}
        </ul>
      {/each}
    {/if}
  {/if}
</section>

{#if editing}
  <div class="erase">
    <button type="button" class="btn ghost" onclick={() => erase(shown.map((e) => e.id))}>Tout effacer</button>
    <button type="button" class="btn ghost" disabled={!picked.size} onclick={() => (filing = true)}>Ranger{picked.size ? ` (${picked.size})` : ''}</button>
    <button type="button" class="btn seal" disabled={!picked.size} onclick={() => erase([...picked])}>Effacer{picked.size ? ` (${picked.size})` : ''}</button>
  </div>
{/if}

{#if filing}
  <BookPicker title={`Ranger ${plural(picked.size, 'scan')} dans`} selected={null} noneLabel="Aucun livre (les sortir de leur livre)" onpick={file} onclose={() => (filing = false)} />
{/if}

<style>
  .editing { padding-bottom: calc(var(--tabbar-h) + 90px); }
  .erase .btn { padding: 0 8px; font-size: 14px; }
  .tabs { display: flex; gap: 4px; padding: 4px; margin-bottom: 12px; border-radius: 12px; background: var(--deep); }
  .tabs button { flex: 1; height: 36px; border: 0; border-radius: 9px; background: transparent; color: var(--mute); font-size: 14px; font-weight: 700; }
  .tabs button[aria-selected='true'] { background: var(--card); color: var(--ink); }
  .addbook {
    width: 100%; display: flex; align-items: center; justify-content: center; gap: 8px; height: 44px; margin-bottom: 12px; border: 0; border-radius: 12px;
    background: var(--card); color: var(--shu); font-size: 14px; font-weight: 700;
  }
  .new { display: flex; gap: 8px; margin-bottom: 12px; }
  .new input { flex: 1; min-width: 0; height: 44px; padding: 0 14px; border: 0; border-radius: 12px; background: var(--card); color: var(--ink); font-size: 16px; outline: none; }
  .new .btn { height: 44px; padding: 0 14px; }
  .dim { color: var(--ink2); font-weight: 600; }
  .books { list-style: none; margin: 20px 0 0; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 24px 20px; }
  .books button { width: 100%; display: flex; flex-direction: column; align-items: stretch; gap: 2px; padding: 0; border: 0; background: none; color: var(--ink); text-align: left; }
  .bt { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; margin: 10px 2px 0; overflow: hidden; font-size: 15px; font-weight: 700; line-height: 1.3; overflow-wrap: anywhere; }
  .books .m { margin: 0 2px; }
  .loose { position: relative; display: flex; align-items: center; justify-content: center; aspect-ratio: 3 / 4; border: 1.5px dashed var(--line); border-radius: 5px; }
  .loose .photo { position: absolute; transform: rotate(5deg) translate(12px, -4px); }
  .loose .photo + .photo { transform: rotate(-7deg) translate(-12px, 6px); }
  .loose .photo:only-child { transform: rotate(-3deg); }
  .bookhead { margin-bottom: 6px; }
  .bookrow { display: flex; gap: 18px; margin: 12px 0 6px; }
  .bookcover { flex: none; width: 116px; }
  .bookinfo { flex: 1; }
  .bookinfo .m { margin: 0 0 12px; font-size: 13px; }
  .back { display: inline-flex; align-items: center; gap: 4px; height: 36px; padding: 0 4px; border: 0; background: none; color: var(--shu); font-size: 15px; font-weight: 700; }
  .booktitle { margin: 0 0 2px; font-size: 23px; line-height: 1.25; overflow-wrap: anywhere; }
  .bookbtns { display: flex; flex-wrap: wrap; gap: 8px; }
  .chip { display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 14px; border: 0; border-radius: 17px; background: var(--card); color: var(--ink); font-size: 13px; font-weight: 700; }
  .chip.on { background: var(--seal); color: var(--on-seal); }
  .confirm { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; padding: 14px; margin-top: 12px; }
  .confirm p { grid-column: 1 / -1; margin: 0; font-size: 14px; color: var(--ink2); }
  .head-btns { display: flex; align-items: center; gap: 8px; }
  .text-btn { height: 44px; padding: 0 12px; border: 0; border-radius: 22px; background: var(--card); color: var(--ink); font-weight: 700; font-size: 14px; }
  .search {
    display: flex; align-items: center; gap: 10px; height: 44px; padding: 0 14px; margin-bottom: 12px; border-radius: 12px;
    background: var(--card); color: var(--mute);
  }
  .search input { flex: 1; height: 100%; border: 0; background: none; color: var(--ink); font-size: 16px; outline: none; }
  .search input::placeholder { color: var(--mute); }
  .io { display: flex; gap: 10px; margin-bottom: 12px; }
  .io button, .io .imp {
    flex: 1; display: flex; align-items: center; justify-content: center; gap: 8px; height: 40px; border-radius: 12px; border: 0;
    background: var(--card); color: var(--ink); font-size: 13px; font-weight: 700; cursor: pointer;
  }
  .io button.on { box-shadow: inset 0 0 0 1.5px var(--shu); }
  .io .dis, .io button:disabled { opacity: 0.5; }
  .export { display: flex; flex-direction: column; gap: 10px; padding: 16px; margin-bottom: 12px; }
  .export p { margin: 0; font-size: 14px; color: var(--ink2); }
  .export .small { font-size: 12px; color: var(--mute); }
  .btn:disabled { opacity: 0.5; }
  .note { margin: 0 2px 12px; font-size: 14px; color: var(--ok); }
  .day { margin: 16px 2px 8px; }
  .list { list-style: none; margin: 0; padding: 0; }
  .list li + li { border-top: 1px solid var(--line); }
  .list button {
    width: 100%; display: flex; align-items: center; gap: 14px; padding: 12px 14px; border: 0; background: none; color: var(--ink); text-align: left;
  }
  .list button.picked { background: rgba(229, 113, 95, 0.12); }
  .check {
    flex: none; width: 24px; height: 24px; border-radius: 12px; box-shadow: inset 0 0 0 1.5px var(--line); display: flex; align-items: center; justify-content: center;
  }
  .picked .check { background: var(--seal); color: var(--on-seal); box-shadow: none; }
  /* A scan: a photo mounted on cream paper, laid a little askew. */
  .photo { position: relative; flex: none; width: 56px; height: 72px; padding: 4px; border-radius: 3px; box-shadow: 0 2px 5px rgba(0, 0, 0, 0.35); }
  .list li:nth-child(odd) .photo { transform: rotate(-1.6deg); }
  .list li:nth-child(even) .photo { transform: rotate(1.2deg); }
  .thumb { display: block; width: 100%; height: 100%; border-radius: 1px; object-fit: cover; background: #e6e0d3; }
  .ribbon { position: absolute; top: -4px; right: 7px; width: 12px; height: 30px; clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 80%, 0 100%); }
  .main { flex: 1 1 auto; display: flex; flex-direction: column; gap: 4px; }
  .t { font: 700 17px/1.3 var(--jp); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .m { font-size: 12px; line-height: 1.4; color: var(--mute); }
  .chev { flex: none; color: var(--mute); display: flex; }
  .empty { padding: 18px; color: var(--ink2); font-size: 15px; }
  .empty p { margin: 0 0 8px; }
  .empty b { color: var(--ink); }
  .none { margin: 18px 0; text-align: center; color: var(--mute); font-size: 14px; }
  .erase {
    position: fixed; z-index: 11; left: 14px; right: 14px; bottom: calc(var(--tabbar-h) + 10px); display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px;
    padding: 10px; border-radius: 16px; background: var(--card); box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  }
</style>
