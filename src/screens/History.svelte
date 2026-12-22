<script lang="ts">
  // Historique (mockup « Écrans de l'app », validated 2026-12-20): search in
  // the scans, Exporter / Importer, scans by day with a thumbnail, their
  // first line and « Livre · 9 mots · 1 ajouté · 07:42 ». Touching a scan
  // reopens it on the Scanner (no new read). « Sélectionner » to put some into
  // a book, or erase them (on a book's page, only take them out of it). « Par jour / Par livre » (books asked by the user
  // on 2026-12-21, src/books.ts): each book with its scans, words added, and
  // Renommer, Supprimer. Look validated on 2026-12-22:
  // scans mounted on cream paper, books as Japanese-bound covers
  // (src/lib/BookCover.svelte). Filing scans made visible the same day (she had
  // not found « Modifier » → « Ranger »; mockup validated): a bookmark at the
  // right of each scan, in its book's colour or empty, opens the books; a
  // book's page has « Ajouter des pages » (src/lib/AddPages.svelte).
  import { onDestroy, tick } from 'svelte'
  import Icon from '../lib/Icon.svelte'
  import { firstLine, historyError, loadScans, removeScans, restoreScans, scans, type ScanEntry } from '../history'
  import { loadMyWords, myWords } from '../mywords'
  import { exportSize } from '../backup'
  import { mb, plural, runExport, runImport } from '../lib/backupText'
  import { kataToHira } from '../kana'
  import { fold, lift, viewIn, widen } from '../lib/motion'
  import AddPages from '../lib/AddPages.svelte'
  import BookCover from '../lib/BookCover.svelte'
  import BookPicker from '../lib/BookPicker.svelte'
  import { addBook, books, comesFrom, loadBooks, removeBook, renameBook, setScansBook, type Book } from '../books'

  let { onsettings, onopen }: { onsettings: () => void; onopen: (e: ScanEntry) => void } = $props()
  void loadScans()
  void loadMyWords()
  void loadBooks()

  let view = $state<'days' | 'books'>('days')
  let openBook = $state<string | null>(null) // a book's page ('' = scans without a book)
  let filing = $state(false) // BookPicker, for the scans in `toFile`
  let toFile = $state<string[]>([])
  let adding = $state(false) // « Ajouter des pages » to the open book
  let done = $state('') // « 3 pages ajoutées », « 1 page retirée du livre »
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
  const bookOf = (e: ScanEntry | undefined) => (e?.book ? $books.find((b) => b.id === e.book) : undefined)
  const own = $derived(shelf.find((x) => x.b.id === openBook)) // the open book's row
  const loose = $derived(found.filter((e) => inBook(e, '')))
  const filed = $derived(toFile.length === 1 ? $scans.find((e) => e.id === toFile[0]) : undefined) // the only scan to file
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
    done = ''
    editing = false
    picked = new Set()
  }
  async function deleteBook(b: Book) {
    await removeBook(b.id)
    openBook = null
    confirmDelete = false
  }
  // Scans erased or moved out of the list close up; those a search leaves out
  // go at once.
  let going = false
  const leave = (node: Element) => (going ? fold(node) : { duration: 0 })
  async function softly(f: () => Promise<void>) {
    going = true
    await f()
    await tick()
    going = false
  }
  async function file(id: string | null) {
    filing = false
    picked = new Set()
    editing = false
    await softly(() => setScansBook(toFile, id))
  }
  // On a book's page, scans are taken out of the book, never erased (asked by
  // the user on 2026-12-22).
  async function takeOut(ids: string[]) {
    picked = new Set()
    editing = false
    await softly(() => setScansBook(ids, null))
    done = ids.length > 1 ? `${ids.length} pages retirées du livre, toujours dans l’historique` : '1 page retirée du livre, toujours dans l’historique'
  }
  function pickBook(ids: string[]) {
    toFile = ids
    filing = true
  }
  // Each scan's bookmark, except on the page of its own book.
  const marks = $derived(!editing && !(view === 'books' && openBook))
  async function addPages(b: Book, ids: string[]) {
    adding = false
    await setScansBook(ids, b.id)
    done = `${plural(ids.length, 'page')} ajoutée${ids.length > 1 ? 's' : ''}`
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
  function byDay(list: ScanEntry[]) {
    const out: { key: string; label: string; list: ScanEntry[] }[] = []
    for (const e of list) {
      const k = dayKey(e.at)
      if (out[out.length - 1]?.key !== k) out.push({ key: k, label: dayLabel(e.at), list: [] })
      out[out.length - 1].list.push(e)
    }
    return out
  }
  const days = $derived(byDay(shown))

  // Words saved from that scan.
  function addedFrom(e: ScanEntry) {
    let n = 0
    for (const w of $myWords.values()) if (comesFrom(e, w)) n++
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
    erasing = false
    done = ''
    picked = new Set()
  }
  async function erase(ids: string[]) {
    await softly(() => removeScans(ids))
    for (const id of ids) {
      const u = urls.get(id)
      if (u) URL.revokeObjectURL(u)
      urls.delete(id)
    }
  }

  // Erasing can be undone for a few seconds, and « Tout effacer » asks first
  // (asked by the user on 2026-12-22).
  const UNDO_MS = 7000
  let erased = $state.raw<ScanEntry[]>([])
  let erasing = $state(false) // « Tout effacer » asks
  let undoTimer = 0
  onDestroy(() => clearTimeout(undoTimer))
  async function eraseSoftly(ids: string[]) {
    const gone = new Set(ids)
    erased = $scans.filter((e) => gone.has(e.id))
    clearTimeout(undoTimer)
    undoTimer = window.setTimeout(() => (erased = []), UNDO_MS)
    editing = false
    erasing = false
    picked = new Set()
    await erase(ids)
  }
  async function undoErase() {
    const list = erased
    clearTimeout(undoTimer)
    erased = []
    await softly(() => restoreScans(list))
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

{#snippet photo(e: ScanEntry)}
  <span class="photo paper">
    <img class="thumb" src={thumbUrl(e)} alt="" />
  </span>
{/snippet}
{#snippet mark(e: ScanEntry, b: Book | undefined)}
  <button type="button" transition:widen class={['mark', { has: b }]} style:color={b ? `var(--c${b.look ?? 0})` : undefined} aria-label={b ? `Livre : ${b.title}. Changer de livre` : 'Ranger dans un livre'} onclick={() => pickBook([e.id])}>
    <Icon name="bookmark" size={28} filled={!!b} />
  </button>
{/snippet}
{#snippet row(e: ScanEntry)}
  {@render photo(e)}
  <span class="main">
    <span class="t" lang="ja">{firstLine(e.text)}</span>
    <span class="m">{meta(e)}</span>
  </span>
{/snippet}

<section class={['screen', { editing }]} aria-labelledby="history-title">
  <div class="asanoha" aria-hidden="true"></div>
  <div class="screen-head">
    <div>
      <h2 id="history-title">Historique</h2>
      <div class="sub">Gardé sur ce téléphone</div>
    </div>
    <div class="head-btns">
      {#if $scans.length && !(view === 'books' && openBook === null)}
        <button type="button" class="text-btn" onclick={toggleEdit}>{editing ? 'OK' : 'Sélectionner'}</button>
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
      <div class="card empty" in:viewIn={{ duration: 300 }}>
        <p><b>Aucun livre pour l’instant.</b></p>
        <p>Crée un livre, puis touche « Ajouter des pages » dans ce livre. Tu peux aussi ranger une page juste après l’avoir scannée, avec « Ranger » en haut de l’écran.</p>
      </div>
    {:else}
      <ul class="books" in:viewIn|global={{ duration: 300 }}>
        {#each shelf as s (s.b.id)}
          <li>
            <button type="button" onclick={() => enterBook(s.b.id)}>
              <BookCover title={s.b.title} look={s.b.look} />
              <span class="bt">{s.b.title}</span>
              <span class="m">{bookMeta(s)}</span>
            </button>
          </li>
        {/each}
        {#if loose.length}
          <li>
            <button type="button" onclick={() => enterBook('')}>
              <span class="loose" aria-hidden="true">{#each loose.slice(0, 2).reverse() as e (e.id)}{@render photo(e)}{/each}</span>
              <span class="bt">Sans livre</span>
              <span class="m">{plural(loose.length, 'scan')}</span>
            </button>
          </li>
        {/if}
      </ul>
    {/if}
  {:else}
    {#if view === 'books'}
      <div class="bookhead" in:viewIn|global={{ duration: 300 }}>
        <button type="button" class="back" onclick={() => (openBook = null)}><Icon name="back" size={18} />Livres</button>
        {#if book}
          <div class="bookrow">
            <div class="bookcover"><BookCover title={book.title} look={book.look} /></div>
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
                <button type="button" class="chip" onclick={() => (renaming = book.title)}>Renommer</button>
                <button type="button" class="chip" onclick={() => (confirmDelete = !confirmDelete)}>Supprimer</button>
              </div>
            </div>
          </div>
          {#if confirmDelete}
            <div class="card confirm" transition:fold>
              <p>Supprimer « {book.title} » ? Ses scans et ses mots restent, sans livre.</p>
              <button type="button" class="btn ghost" onclick={() => (confirmDelete = false)}>Annuler</button>
              <button type="button" class="btn seal" onclick={() => deleteBook(book)}>Supprimer</button>
            </div>
          {/if}
          {#if $scans.length && !editing}
            <button type="button" class="addbook addpages" transition:fold onclick={() => ((adding = true), (done = ''))}><Icon name="plus" size={18} />Ajouter des pages</button>
          {/if}
          {#if done}<p class="note" role="status" transition:fold>{done}</p>{/if}
        {:else}
          <h3 class="booktitle dim">Sans livre</h3>
        {/if}
      </div>
    {/if}

    {#if !$scans.length}
      <div class="card empty" in:viewIn={{ duration: 300 }}>
        <p><b>Aucun scan pour l’instant.</b></p>
        <p>Chaque lecture (photo, image figée, ou caméra immobile sur une page) est gardée ici avec une image réduite. La toucher la rouvre avec ses furigana et ses mots, sans relire la page. Les 200 dernières sont gardées.</p>
      </div>
    {:else if !shown.length}
      <p class="none">{query.trim() ? `Aucun scan ne contient « ${query.trim()} ».` : 'Aucun scan dans ce livre pour l’instant.'}</p>
    {:else}
      {#each days as d (d.key)}
        <div transition:leave|global>
          <h3 class="lbl day">{d.label}</h3>
          <ul class="card list">
            {#each d.list as e (e.id)}
              <li transition:leave>
                <button type="button" class={['open', { picked: picked.has(e.id) }]} onclick={() => tap(e)} aria-pressed={editing ? picked.has(e.id) : undefined}>
                  {#if editing}
                    <span class="check" aria-hidden="true" transition:widen={{ gap: 14 }}>{#if picked.has(e.id)}<Icon name="check" size={16} />{/if}</span>
                  {/if}
                  {@render row(e)}
                  {#if !editing && !marks}<span class="chev" aria-hidden="true" transition:widen={{ gap: 14 }}><Icon name="chevron" size={18} /></span>{/if}
                </button>
                {#if marks}{@render mark(e, bookOf(e))}{/if}
              </li>
            {/each}
          </ul>
        </div>
      {/each}
    {/if}
  {/if}
</section>

{#if editing}
  <div class="erase" transition:lift>
    {#if erasing}
      <p>Effacer {shown.length > 1 ? `ces ${shown.length} scans` : 'ce scan'} de l’historique ? Tes mots restent dans le carnet.</p>
      <button type="button" class="btn ghost" onclick={() => (erasing = false)}>Annuler</button>
      <button type="button" class="btn seal" onclick={() => eraseSoftly(shown.map((e) => e.id))}>Tout effacer</button>
    {:else if view === 'books' && openBook}
      <button type="button" class="btn seal file" disabled={!picked.size} onclick={() => takeOut([...picked])}><Icon name="close" size={18} />{picked.size ? `Retirer ${plural(picked.size, 'page')} du livre` : 'Retirer du livre'}</button>
      <button type="button" class="btn ghost file" disabled={!picked.size} onclick={() => pickBook([...picked])}>Ranger dans un autre livre</button>
    {:else}
      <button type="button" class="btn seal file" disabled={!picked.size} onclick={() => pickBook([...picked])}><Icon name="bookmark" size={18} />{picked.size ? `Ranger ${plural(picked.size, 'page')} dans un livre` : 'Ranger dans un livre'}</button>
      <button type="button" class="btn ghost" disabled={!picked.size} onclick={() => eraseSoftly([...picked])}>Effacer{picked.size ? ` (${picked.size})` : ''}</button>
      <button type="button" class="btn ghost" disabled={!shown.length} onclick={() => (erasing = true)}>Tout effacer</button>
    {/if}
  </div>
{/if}
{#if erased.length}
  <div class="undo" role="status" transition:lift>
    <span>{erased.length > 1 ? `${erased.length} scans effacés` : '1 scan effacé'}</span>
    <button type="button" onclick={undoErase}>Annuler</button>
  </div>
{/if}

{#if filing}
  {#snippet lead()}{#if filed}<span class="lead">{@render photo(filed)}</span>{/if}{/snippet}
  <BookPicker title={toFile.length > 1 ? `Ranger ces ${toFile.length} pages dans` : 'Ranger cette page dans'} selected={filed ? (bookOf(filed)?.id ?? null) : undefined} {lead} onpick={file} onclose={() => (filing = false)} />
{/if}
{#if adding && book}
  <AddPages {book} days={byDay($scans.filter((e) => inBook(e, '')))} {row} onadd={(ids) => addPages(book, ids)} onclose={() => (adding = false)} />
{/if}

<style>
  .screen { transition: padding-bottom 0.34s ease; }
  .screen.editing { padding-bottom: calc(var(--tabbar-h) + 146px); }
  .erase .btn { padding: 0 8px; font-size: 14px; }
  .erase .file { grid-column: 1 / -1; font-size: 15px; }
  .tabs { display: flex; gap: 4px; padding: 4px; margin-bottom: 12px; border-radius: 12px; background: var(--deep); }
  .tabs button { flex: 1; height: 36px; border: 0; border-radius: 9px; background: transparent; color: var(--mute); font-size: 14px; font-weight: 700; }
  .tabs button[aria-selected='true'] { background: var(--card); color: var(--ink); }
  .addbook {
    width: 100%; display: flex; align-items: center; justify-content: center; gap: 8px; height: 44px; margin-bottom: 12px; border: 0; border-radius: 12px;
    background: var(--card); color: var(--shu); font-size: 14px; font-weight: 700;
  }
  .addpages { margin: 14px 0 0; }
  .addpages + .note { margin: 12px 2px 0; }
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
  .list li { display: flex; align-items: stretch; }
  .list .open {
    flex: 1; min-width: 0; display: flex; align-items: center; gap: 14px; padding: 12px 14px; border: 0; background: none; transition: background 0.2s ease; color: var(--ink); text-align: left;
  }
  .list .mark { flex: none; width: 52px; display: flex; align-items: center; justify-content: center; padding: 0 6px 0 0; border: 0; background: none; color: var(--mute); }
  /* The covers' dark colours, lighter on a dark card. */
  :global(:root:not([data-theme='light'])) .list .mark.has { filter: brightness(1.45); }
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
  .lead { flex: none; }
  .lead .photo { display: block; width: 44px; height: 57px; padding: 3px; transform: rotate(-1.6deg); }
  .main { flex: 1 1 auto; display: flex; flex-direction: column; gap: 4px; }
  .t { font: 700 17px/1.3 var(--jp); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .m { font-size: 12px; line-height: 1.4; color: var(--mute); }
  .chev { flex: none; color: var(--mute); display: flex; }
  .empty { padding: 18px; color: var(--ink2); font-size: 15px; }
  .empty p { margin: 0 0 8px; }
  .empty b { color: var(--ink); }
  .none { margin: 18px 0; text-align: center; color: var(--mute); font-size: 14px; }
  .erase {
    position: fixed; z-index: 11; left: 14px; right: 14px; bottom: calc(var(--tabbar-h) + 10px); display: grid; grid-template-columns: 1fr 1fr; gap: 8px;
    padding: 10px; border-radius: 16px; background: var(--card); box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  }
  .erase p { grid-column: 1 / -1; margin: 4px 6px; font-size: 14px; line-height: 1.45; color: var(--ink2); }
  .undo {
    position: fixed; z-index: 11; left: 14px; right: 14px; bottom: calc(var(--tabbar-h) + 10px); display: flex; align-items: center; justify-content: space-between;
    padding: 6px 6px 6px 18px; border-radius: 16px; background: var(--card); color: var(--ink); font-size: 14px; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  }
  .undo button { height: 44px; padding: 0 16px; border: 0; background: none; color: var(--shu); font-size: 15px; font-weight: 700; }
</style>
