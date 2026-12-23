<script lang="ts" module>
  // Where the list was when it was left.
  let last: { view: 'days' | 'books'; openBook: string | null; query: string; top: number } | null = null
  /** Next opening with `resume`: « Par livre », or the page of a book (home screen). */
  export function openAt(book: string | null) {
    last = { view: 'books', openBook: book, query: '', top: 0 }
  }
</script>

<script lang="ts">
  // Historique (mockup « Écrans de l'app », validated 2026-12-20): search in
  // the scans, scans by day with a thumbnail, their
  // first line and « Livre · 9 mots · 1 ajouté · 07:42 ». Touching a scan
  // reopens it on the Scanner (no new read), on the bubble with the text
  // searched, if any (asked by the user on 2026-12-22). « Sélectionner » to put some into
  // a book, or erase them (on a book's page, only take them out of it). « Par jour / Par livre » (books asked by the user
  // on 2026-12-21, src/books.ts): each book with its scans, words added, and
  // « … » → Renommer, Supprimer, also under a finger held on its cover; there too,
  // « Sélectionner » deletes several books at once (asked on 2026-12-23). Exporter / Importer left this screen for
  // Réglages → Mes données only (asked by the user on 2026-12-22). Look validated on 2026-12-22:
  // scans mounted on cream paper, books as Japanese-bound covers
  // (src/lib/BookCover.svelte). Filing scans made visible the same day (she had
  // not found « Modifier » → « Ranger »; mockup validated): a ribbon at the
  // right of each scan (src/lib/Ribbon.svelte), its book's or empty, opens the books; a
  // book's page has « Ajouter des pages » (src/lib/AddPages.svelte). « Sans livre » is
  // a paper pocket (src/lib/Pocket.svelte, 2026-12-23), and its page has « Ranger ces pages ».
  import { flushSync, onDestroy, onMount, tick, untrack } from 'svelte'
  import { flip } from 'svelte/animate'
  import { cubicInOut } from 'svelte/easing'
  import Icon from '../lib/Icon.svelte'
  import SearchField from '../lib/SearchField.svelte'
  import { firstLine, historyError, loadScans, removeScans, restoreScans, scans, type ScanEntry } from '../history'
  import { loadMyWords, myWords } from '../mywords'
  import { plural } from '../lib/backupText'
  import { dayLabel } from '../lib/days'
  import { inLines } from '../find'
  import { BOOK_IN, fade, fold, lift, moving, ms, SOFT, swipeEase, swipeTime, VIEW_TURN, viewIn, widen } from '../lib/motion'
  import { blankPaper } from '../lib/blankPaper'
  import { longPress } from '../lib/longPress'
  import { swipeBack } from '../lib/swipeBack'
  import AddPages from '../lib/AddPages.svelte'
  import BookCover from '../lib/BookCover.svelte'
  import BookPicker from '../lib/BookPicker.svelte'
  import BookSheet from '../lib/BookSheet.svelte'
  import Pocket from '../lib/Pocket.svelte'
  import Ribbon from '../lib/Ribbon.svelte'
  import Undo from '../lib/Undo.svelte'
  import { addBook, books, comesFrom, loadBooks, removeBooks, renameBook, restoreBooks, setScansBook, type Book } from '../books'

  let { onsettings, onopen, resume = false, still = false }: { onsettings: () => void; onopen: (e: ScanEntry, find?: string) => void; resume?: boolean; still?: boolean } = $props()
  void loadScans()
  void loadMyWords()
  void loadBooks()

  // Back from a scan: the same book, search and place in the list.
  const was = untrack(() => resume) ? last : null
  let screenEl = $state<HTMLElement>()
  let top = 0
  onMount(() => {
    if (was) screenEl?.scrollTo(0, was.top)
  })
  onDestroy(() => (last = { view, openBook, query, top }))

  let view = $state<'days' | 'books'>(was?.view ?? 'days')
  let openBook = $state<string | null>(was?.openBook ?? null) // a book's page ('' = scans without a book)
  let filing = $state(false) // BookPicker, for the scans in `toFile`
  let toFile = $state<string[]>([])
  let adding = $state(false) // « Ajouter des pages » to the open book
  let done = $state('') // « 3 pages ajoutées », « 1 page retirée du livre »
  let newTitle = $state('')
  let creating = $state(false)
  let renaming = $state(false)
  let bookTitle = $state('') // the title being typed; empty, the field stays
  let titleField = $state<HTMLInputElement>()
  let confirmDelete = $state(false)
  let menu = $state(false) // « … » of a book
  const onShelf = $derived(view === 'books' && openBook === null)
  const book = $derived(openBook ? $books.find((b) => b.id === openBook) : undefined)

  let query = $state(was?.query ?? '')
  let editing = $state(false)
  let picked = $state<Set<string>>(new Set())

  // Thumbnails as object URLs, made once per image and freed with the screen. (Not
  // per scan: a scan written again gets new images, see src/history.ts.)
  const urls = new Map<Blob, string>()
  const thumbUrl = (e: ScanEntry) => {
    let u = urls.get(e.thumb)
    if (!u) urls.set(e.thumb, (u = URL.createObjectURL(e.thumb)))
    return u
  }
  onDestroy(() => urls.forEach((u) => URL.revokeObjectURL(u)))
  // The front page of the « Sans livre » pocket is shown larger than a
  // thumbnail: the kept image, one at a time.
  let large: { of: Blob; url: string } | undefined
  const largeUrl = (e: ScanEntry) => {
    if (large?.of !== e.image) {
      if (large) URL.revokeObjectURL(large.url)
      large = { of: e.image, url: URL.createObjectURL(e.image) }
    }
    return large.url
  }
  onDestroy(() => large && URL.revokeObjectURL(large.url))

  const found = $derived(query.trim() ? $scans.filter((e) => inLines(e.items, query)) : $scans)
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
  // The covers, then « Sans livre »: one list, so that they move together.
  const tiles = $derived([...shelf.map((s) => ({ id: s.b.id, s })), ...(loose.length ? [{ id: '', s: undefined }] : [])])
  const filed = $derived(toFile.length === 1 ? $scans.find((e) => e.id === toFile[0]) : undefined) // the only scan to file
  async function createBook(ev: SubmitEvent) {
    ev.preventDefault()
    if (!newTitle.trim()) return
    await addBook(newTitle)
    newTitle = ''
    creating = false
  }
  // Its page slides in from the right over the books, as it goes away.
  function enterBook(id: string) {
    if (peek || turn) return
    const d = ms(BOOK_IN), at = screenEl!.scrollTop
    flushSync(() => {
      openBook = id
      creating = renaming = confirmDelete = menu = editing = false
      done = ''
      picked = new Set()
      peek = d > 0
    })
    screenEl!.scrollTo(0, 0)
    if (!d) return
    shift = -at
    slide(innerWidth - 1) // a line of it shows: drawn now, not on its way
    // From further down the books: they come back up with the title meanwhile.
    const rise = at ? heads().map((e) => e.animate([{ transform: `translateY(${-at}px)` }, {}], { duration: d, easing: swipeEase(0) })) : []
    for (const a of rise) a.pause()
    drawn(() => {
      shift = 0
      slide(0, d)
      for (const a of rise) a.play()
      settle(false, d)
    })
  }
  // Everything laid out and drawn first, then it moves: else the first half of
  // the way is lost in WebKit, and what is left looks too fast.
  function drawn(go: () => void) {
    let n = 4
    const next = () => {
      if (n--) requestAnimationFrame(next)
      else if (pageEl && shelfEl) go()
      else peek = turn = false // another tab meanwhile
    }
    next()
  }
  function leaveBook() {
    openBook = null
    menu = editing = erasing = false
    picked = new Set()
  }

  // A book's page swiped to the right goes back to the books, as « ‹ Livres »
  // (asked by the user on 2026-12-23), which slides the page away too. They show
  // under it meanwhile, at the place they will have: nothing moves once the page
  // is gone. They are kept there, unseen, all along: put in place when the finger
  // started, the page only followed it from the middle of the screen on her
  // iPhone. Swiped from anywhere on the screen: a book with one page leaves its
  // lower half empty, and nothing answered there.
  let area = $state<HTMLElement>()
  let pageEl = $state<HTMLElement>()
  let shelfEl = $state<HTMLElement>()
  let peek = $state(false) // the books show under the page
  let shelved = $state(false) // the books are in place, shown or not
  // Opened on a book's page (home screen, back from a scan): once it is still.
  $effect(() => {
    if (view !== 'books') shelved = false
    else if (onShelf) shelved = true
    else if (!shelved) {
      const t = setTimeout(() => (shelved = true), 1500)
      return () => clearTimeout(t)
    }
  })
  let shift = 0 // how far the books are scrolled down with the page
  let settling = 0
  onDestroy(() => clearTimeout(settling))
  /** What is above the books: title, search, tabs. */
  const heads = () => [...screenEl!.children].slice(0, [...screenEl!.children].indexOf(area!))
  // The page at `x`, the books under it to match; in `d` ms.
  const slide = (x: number, d = 0, v = 0) => {
    if (!pageEl || !shelfEl) return
    const t = Math.min(1, x / innerWidth)
    pageEl.style.transition = shelfEl.style.transition = d ? `transform ${d}ms ${swipeEase(v)}, opacity ${d}ms ${swipeEase(v)}` : ''
    pageEl.style.transform = `translateX(${x}px)`
    shelfEl.style.transform = `translate(${(t - 1) * 70}px, ${shift}px)`
    shelfEl.style.opacity = String(0.35 + 0.65 * t)
  }
  // « Par jour » / « Par livre »: the two lists slide side by side, as their tabs
  // are. The user found the change unnatural on her iPhone (2026-12-23): one list
  // replaced the other at once, or after an empty screen.
  let turn = $state(false)
  let tab = $state(untrack(() => view)) // its label leaves when the lists do
  let wanted: 'days' | 'books' | null = null // tab touched while something slides
  function showWanted() {
    const next = wanted
    wanted = null
    if (next && next !== view) showView(next)
  }
  function showView(v: 'days' | 'books') {
    if (peek || turn) return void (wanted = v)
    if (v === view) return void (!onShelf && v === 'books' && back())
    const fromBook = openBook !== null // from a book's page: the list fades in
    const d = fromBook ? 0 : ms(VIEW_TURN)
    flushSync(() => {
      editing = erasing = renaming = menu = false
      picked = new Set()
      turn = d > 0
      view = v
      openBook = null
    })
    if (!d) tab = v
    if (!d) return void pageEl?.animate([{ opacity: 0 }, {}], { duration: ms(420), easing: 'ease-out' })
    const [come, go] = v === 'books' ? [shelfEl!, pageEl!] : [pageEl!, shelfEl!]
    const w = v === 'books' ? innerWidth : -innerWidth
    const put = (e: HTMLElement, x: number, t = '') => ((e.style.transition = t), (e.style.transform = `translateX(${x}px)`))
    shelfEl!.style.opacity = '1'
    // Only what the screen shows: a whole list on the move was slow in WebKit
    // (a few frames a second in WebKitGTK).
    const cut = screenEl!.scrollTop + screenEl!.clientHeight - area!.offsetTop
    put(go, 0)
    put(come, w - Math.sign(w) * 19) // a line of it shows: drawn now
    const tall = come.offsetHeight
    for (const e of [come, go]) e.style.maxHeight = `${cut}px`
    drawn(() => {
      // The list that comes may be too short to stay scrolled that far.
      const el = screenEl!, most = area!.offsetTop + tall + parseFloat(getComputedStyle(el).paddingBottom) - el.clientHeight
      if (el.scrollTop > most) el.scrollTo({ top: Math.max(0, most), behavior: 'smooth' })
      const t = `transform ${d}ms ${swipeEase(0)}`
      tab = v
      put(come, 0, t)
      put(go, -w, t)
      settling = window.setTimeout(() => {
        flushSync(() => (turn = false))
        for (const e of [come, go]) e.removeAttribute('style')
        showWanted()
      }, d)
    })
  }
  function back() {
    if (peek || turn) return
    editing = erasing = renaming = false
    startSwipe()
    slide(moving() ? 1 : 0)
    if (moving()) drawn(() => endSwipe(true, 0, 0))
    else endSwipe(true, 0, 0)
  }
  function startSwipe() {
    flushSync(() => {
      menu = false
      shelved = peek = true
    })
    // Page scrolled past the title and the tabs: back at the top, with a copy
    // of them over the books. Else they are on screen, and stay.
    const at = screenEl!.scrollTop
    const far = at >= area!.offsetTop
    shift = far ? at : 0
    if (far) {
      const head = document.createElement('div')
      head.className = 'ghost'
      for (const e of heads()) {
        const c = head.appendChild(e.cloneNode(true) as Element)
        for (const n of c.querySelectorAll('[id]')) n.removeAttribute('id')
        const field = c.querySelector('input')
        if (field) field.value = query
      }
      head.style.height = `${area!.offsetTop}px`
      shelfEl!.prepend(head)
    }
  }
  function endSwipe(back: boolean, x: number, speed: number) {
    const to = back ? innerWidth + 30 : 0 // 30: its shadow too
    const dist = Math.abs(to - x), v = back ? speed : -speed
    const d = swipeTime(back, dist, v)
    // Few books: the list may be too short to stay scrolled that far.
    const el = screenEl!, most = area!.offsetTop + shelfEl!.offsetHeight + parseFloat(getComputedStyle(el).paddingBottom) - el.clientHeight
    if (back && !shift && el.scrollTop > most) el.scrollTo({ top: Math.max(0, most), behavior: d ? 'smooth' : 'auto' })
    void pageEl?.offsetWidth // the transition starts from where the finger left
    slide(to, d, (v * d) / Math.max(1, dist))
    settle(back, d)
  }
  // Once the page is still: only it, or only the books.
  function settle(back: boolean, d: number) {
    settling = window.setTimeout(() => {
      const el = shelfEl
      const done = back && view === 'books'
      el?.querySelector('.ghost')?.remove()
      flushSync(() => {
        if (done) leaveBook()
        peek = false
      })
      for (const e of [el, pageEl]) e?.removeAttribute('style')
      if (done && shift) screenEl?.scrollTo(0, 0)
      showWanted()
    }, d)
  }
  $effect(() => {
    if (screenEl) return swipeBack(screenEl, { enabled: () => view === 'books' && !onShelf && !peek && !turn && !editing && !renaming, start: startSwipe, drag: slide, end: endSwipe })
  })
  // The field takes the focus during the tap itself: iOS only opens the
  // keyboard then.
  function startRename(b: Book) {
    flushSync(() => {
      menu = false
      confirmDelete = false
      bookTitle = b.title
      renaming = true
    })
    titleField?.focus()
    titleField?.setSelectionRange(bookTitle.length, bookTitle.length)
  }
  // Left empty, the book keeps its title.
  function endRename(ev: SubmitEvent, b: Book) {
    ev.preventDefault()
    renaming = false
    void renameBook(b.id, bookTitle)
  }
  function deleteBook(b: Book) {
    deleteBooks([b.id])
    openBook = null
    confirmDelete = false
    shelfEl?.animate([{ opacity: 0, transform: 'translateY(10px)' }, {}], { duration: ms(420), easing: 'ease-out' })
  }
  // Books deleted, from their page, their cover held or « Sélectionner »: they
  // can be brought back for a few seconds, like erased scans.
  let held = $state<string | null>(null) // the book whose cover is held
  const heldBook = $derived(shelf.find((s) => s.b.id === held))
  const choosing = $derived(editing && onShelf) // « Sélectionner » on the books
  function deleteBooks(ids: string[]) {
    const gone = removeBooks(ids)
    canUndo(ids.length > 1 ? `${ids.length} livres supprimés` : '1 livre supprimé', async () => restoreBooks(await gone))
    held = null
    editing = erasing = false
    picked = new Set()
  }
  function hold(id: string) {
    if (!onShelf || editing || turn || peek) return false
    held = id
    return true
  }
  function renameHeld(title: string) {
    if (held) void renameBook(held, title)
    held = null
  }
  function pickTile(id: string) {
    if (!choosing) return enterBook(id)
    toggle(id)
    erasing = false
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
    const t = openBook === null && e.book ? $books.find((b) => b.id === e.book)?.title : ''
    if (t) parts.push(t)
    return parts.join(' · ')
  }

  function tap(e: ScanEntry) {
    if (!editing) return onopen(e, query.trim())
    toggle(e.id)
  }
  function toggle(id: string) {
    const next = new Set(picked)
    if (!next.delete(id)) next.add(id)
    picked = next
  }
  // « Ranger ces pages » of « Sans livre »: all ticked, she takes off those she
  // does not want, then picks the book. Nothing is erased from there.
  let sorting = $state(false)
  function sortLoose() {
    const ids = shown.map((e) => e.id)
    if (ids.length === 1) return pickBook(ids)
    toggleEdit()
    sorting = true
    picked = new Set(ids)
  }
  function toggleEdit() {
    editing = !editing
    sorting = false
    erasing = false
    done = ''
    picked = new Set()
  }
  async function erase(ids: string[]) {
    const thumbs = $scans.filter((e) => ids.includes(e.id)).map((e) => e.thumb)
    await softly(() => removeScans(ids))
    for (const b of thumbs) {
      const u = urls.get(b)
      if (u) URL.revokeObjectURL(u)
      urls.delete(b)
    }
  }

  // Erasing can be undone for a few seconds, and « Tout effacer » asks first
  // (asked by the user on 2026-12-22).
  const UNDO_MS = 7000
  let undo = $state.raw<{ text: string; back: () => Promise<void> } | null>(null) // the last thing erased
  let erasing = $state(false) // « Tout effacer », or « Supprimer » of the books ticked, asks
  let undoTimer = 0
  onDestroy(() => clearTimeout(undoTimer))
  function canUndo(text: string, back: () => Promise<void>) {
    clearTimeout(undoTimer)
    undoTimer = window.setTimeout(() => (undo = null), UNDO_MS)
    undo = { text, back }
  }
  async function eraseSoftly(ids: string[]) {
    const gone = new Set(ids)
    const erased = $scans.filter((e) => gone.has(e.id))
    canUndo(erased.length > 1 ? `${erased.length} scans effacés` : '1 scan effacé', () => softly(() => restoreScans(erased)))
    editing = false
    erasing = false
    picked = new Set()
    await erase(ids)
  }
  function undoLast() {
    const back = undo?.back
    clearTimeout(undoTimer)
    undo = null
    void back?.()
  }
</script>

{#snippet photo(e: ScanEntry)}
  <span class="photo paper">
    <img class="thumb" src={thumbUrl(e)} alt="" {@attach blankPaper} />
  </span>
{/snippet}
{#snippet pocket()}
  <Pocket pages={loose.slice(0, 5).map(thumbUrl)} front={loose[0] && largeUrl(loose[0])} count={loose.length} />
{/snippet}
{#snippet mark(e: ScanEntry, b: Book | undefined)}
  <button type="button" transition:widen class={['mark', { has: b }]} aria-label={b ? `Livre : ${b.title}. Changer de livre` : 'Ranger dans un livre'} onclick={() => pickBook([e.id])}>
    <Ribbon title={b?.title} look={b?.look} />
  </button>
{/snippet}
{#snippet row(e: ScanEntry)}
  {@render photo(e)}
  <span class="main">
    <span class="t" lang="ja">{firstLine(e.text)}</span>
    <span class="m">{meta(e)}</span>
  </span>
{/snippet}

<svelte:window onclick={(e) => { if (menu && !(e.target as Element).closest('.more')) menu = false }} onkeydown={(e) => { if (e.key === 'Escape') menu = false }} />

<section class={['screen', { editing, peek, turn, inbook: view === 'books' && !onShelf }]} aria-labelledby="history-title" bind:this={screenEl} onscroll={() => (top = screenEl?.scrollTop ?? 0)}>
  <div class="asanoha" aria-hidden="true"></div>
  <div class="screen-head">
    <div>
      <h2 id="history-title">Historique</h2>
      <div class="sub">Gardé sur ce téléphone</div>
    </div>
    <div class="head-btns">
      <button type="button" class="round" aria-label="Réglages" onclick={onsettings}><Icon name="gear" /></button>
    </div>
  </div>

  {#if $scans.length}
    <SearchField bind:value={query} placeholder="Chercher dans tes scans" />
  {/if}

  {#if $historyError}<p class="small error">{$historyError}</p>{/if}

  {#if $scans.length || $books.length}
    <div class="tabs" role="tablist">
      <button type="button" role="tab" aria-selected={tab === 'days'} onclick={() => showView('days')}>Par jour</button>
      <button type="button" role="tab" aria-selected={tab === 'books'} onclick={() => showView('books')}>Par livre · {$books.length}</button>
    </div>
  {/if}

  <div class="area" bind:this={area}>
  {#if onShelf || turn || (shelved && view === 'books')}
    <div class={['shelved', { under: !onShelf }]} inert={!onShelf} aria-hidden={!onShelf || undefined} bind:this={shelfEl}>
    {#if creating}
      <form class="new" onsubmit={createBook}>
        <!-- svelte-ignore a11y_autofocus -->
        <input class="field" bind:value={newTitle} placeholder="Titre du livre" aria-label="Titre du nouveau livre" autocomplete="off" enterkeyhint="done" autofocus />
        <button type="submit" class="btn seal" disabled={!newTitle.trim()}>Créer</button>
        <button type="button" class="btn ghost" onclick={() => ((creating = false), (newTitle = ''))}>Annuler</button>
      </form>
    {:else}
      <div class="shelfbar">
        {#if choosing}
          <p in:fade={{ duration: SOFT }}>Touche les livres à supprimer</p>
        {:else}
          <button type="button" class="addbook edge" onclick={() => (creating = true)}><Icon name="plus" size={18} />Nouveau livre</button>
        {/if}
        {#if $books.length}<button type="button" class="label" onclick={toggleEdit}>{choosing ? 'OK' : 'Sélectionner'}</button>{/if}
      </div>
    {/if}
    {#if !$books.length}
      <div class="card empty" in:viewIn={{ duration: 300 }}>
        <p><b>Aucun livre pour l’instant.</b></p>
        <p>Crée un livre, puis touche « Ajouter des pages » dans ce livre. Tu peux aussi ranger une page juste après l’avoir scannée, avec « Ranger » en haut de l’écran.</p>
      </div>
    {:else}
      <ul class="books" in:viewIn|global={{ duration: onShelf && !turn ? 300 : 0 }}>
        {#each tiles as { id, s } (id)}
          <li animate:flip={{ duration: ms(SOFT), easing: cubicInOut }} transition:fade={{ duration: SOFT }}>
            {#if s}
              <button type="button" class={{ picked: choosing && picked.has(id) }} aria-pressed={choosing ? picked.has(id) : undefined} onclick={() => pickTile(id)} {@attach longPress(() => hold(id))}>
                <span class="pic">
                  <BookCover title={s.b.title} look={s.b.look} pages={s.list.length} />
                  {#if choosing}<span class="check" aria-hidden="true" transition:fade={{ duration: SOFT }}>{#if picked.has(id)}<Icon name="check" size={18} />{/if}</span>{/if}
                </span>
                <span class="bt">{s.b.title}</span>
                <span class="m">{bookMeta(s)}</span>
              </button>
            {:else}
              <button type="button" class="pocketed" disabled={choosing} onclick={() => enterBook('')}>
                {@render pocket()}
                <span class="bt">Sans livre</span>
                <span class="m">{plural(loose.length, 'scan')}</span>
              </button>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
    </div>
  {/if}
  {#if !onShelf || turn}
    <div class={['page', { swipes: openBook !== null, gone: onShelf }]} inert={onShelf} bind:this={pageEl}>
    {#if view === 'books' && openBook !== null}
      <div class="bookhead" in:viewIn|global={{ duration: still || peek ? 0 : 300 }}>
        <div class="bookbar">
          <button type="button" class="back" onclick={back}><Icon name="back" size={18} />Livres</button>
          {#if book}
            <div class="more">
              <button type="button" class="round" aria-label="Renommer ou supprimer le livre" aria-expanded={menu} onclick={() => (menu = !menu)}><Icon name="more" size={24} /></button>
              {#if menu}
                <div class="menu" transition:fade={{ duration: 140 }}>
                  <button type="button" onclick={() => startRename(book)}><Icon name="pencil" size={20} />Renommer</button>
                  <button type="button" class="del" onclick={() => ((menu = false), (renaming = false), (confirmDelete = true))}><Icon name="trash" size={20} />Supprimer le livre</button>
                </div>
              {/if}
            </div>
          {/if}
        </div>
        {#if book}
          <div class="bookrow">
            <div class="bookcover"><BookCover title={book.title} look={book.look} /></div>
            <div class="bookinfo">
              {#if renaming}
                <form class="new" onsubmit={(ev) => endRename(ev, book)}>
                  <input class="field" bind:value={bookTitle} bind:this={titleField} aria-label="Nouveau titre" autocomplete="off" enterkeyhint="done" />
                  <button type="submit" class="btn seal">OK</button>
                </form>
              {:else}
                <h3 class="booktitle">{book.title}</h3>
              {/if}
              {#if own}<p class="m">{bookMeta(own)}</p>{/if}
            </div>
          </div>
          {#if confirmDelete}
            <div class="card confirm" transition:fold>
              <p>Supprimer « {book.title} » ? Ses scans et ses mots restent, sans livre.</p>
              <button type="button" class="btn ghost" onclick={() => (confirmDelete = false)}>Annuler</button>
              <button type="button" class="btn seal" onclick={() => deleteBook(book)}>Supprimer</button>
            </div>
          {/if}
          {#if $scans.length && !editing}
            <button type="button" class="btn seal addpages" transition:fold onclick={() => ((adding = true), (done = ''))}><Icon name="plus" size={18} />Ajouter des pages</button>
          {/if}
          {#if done}<p class="note" role="status" transition:fold>{done}</p>{/if}
        {:else}
          <div class="bookrow">
            <div class="bookcover">{@render pocket()}</div>
            <div class="bookinfo">
              <h3 class="booktitle">Sans livre</h3>
              {#if loose.length}<p class="m">{plural(loose.length, 'scan')} à ranger</p>{/if}
            </div>
          </div>
          {#if loose.length && !editing}
            <button type="button" class="btn seal addpages" transition:fold onclick={sortLoose}><Icon name="bookmark" size={18} />{loose.length > 1 ? 'Ranger ces pages' : 'Ranger cette page'}</button>
          {/if}
        {/if}
      </div>
    {/if}

    {#if !$scans.length}
      <div class="card empty" in:viewIn={{ duration: 300 }}>
        <p><b>Aucun scan pour l’instant.</b></p>
        <p>Chaque lecture (photo, image figée, ou caméra immobile sur une page) est gardée ici avec une image réduite. La toucher la rouvre avec ses furigana et ses mots, sans relire la page. Les 200 dernières sont gardées.</p>
      </div>
    {:else if !shown.length}
      <p class="none">{query.trim() ? `Aucun scan ne contient « ${query.trim()} ».` : openBook ? 'Aucun scan dans ce livre pour l’instant.' : 'Toutes tes pages sont dans un livre.'}</p>
    {:else}
      <div class="scans">
      <!-- With the list it is for, not in the title: it came and went there by
           itself from « Par jour » to « Par livre » (2026-12-23). -->
      <button type="button" class="label text-btn" onclick={toggleEdit}>{editing ? 'OK' : 'Sélectionner'}</button>
      {#each days as d (d.key)}
        <div class="group" transition:leave|global>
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
      </div>
    {/if}
    </div>
  {/if}
  </div>
</section>

{#if editing}
  <div class="erase" transition:lift>
    {#if onShelf && erasing}
      <p>Supprimer {picked.size > 1 ? `ces ${picked.size} livres` : 'ce livre'} ? {picked.size > 1 ? 'Leurs scans et leurs mots' : 'Ses scans et ses mots'} restent, sans livre.</p>
      <button type="button" class="btn ghost" onclick={() => (erasing = false)}>Annuler</button>
      <button type="button" class="btn seal" onclick={() => deleteBooks([...picked])}>Supprimer</button>
    {:else if onShelf}
      <button type="button" class="btn seal file" disabled={!picked.size} onclick={() => (erasing = true)}><Icon name="trash" size={18} />{picked.size ? `Supprimer ${plural(picked.size, 'livre')}` : 'Supprimer'}</button>
      <button type="button" class="btn ghost file" onclick={() => (picked = new Set(picked.size ? [] : $books.map((b) => b.id)))}>{picked.size ? 'Tout décocher' : 'Tout cocher'}</button>
    {:else if erasing}
      <p>Effacer {shown.length > 1 ? `ces ${shown.length} scans` : 'ce scan'} de l’historique ? Tes mots restent dans le carnet.</p>
      <button type="button" class="btn ghost" onclick={() => (erasing = false)}>Annuler</button>
      <button type="button" class="btn seal" onclick={() => eraseSoftly(shown.map((e) => e.id))}>Tout effacer</button>
    {:else if sorting}
      <button type="button" class="btn seal file" disabled={!picked.size} onclick={() => pickBook([...picked])}><Icon name="bookmark" size={18} />{picked.size ? `Ranger ${plural(picked.size, 'page')} dans un livre` : 'Ranger dans un livre'}</button>
      <button type="button" class="btn ghost file" onclick={() => (picked = new Set(picked.size ? [] : shown.map((e) => e.id)))}>{picked.size ? 'Tout décocher' : 'Tout cocher'}</button>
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
{#if undo}
  <Undo onundo={undoLast} up={editing}>{undo.text}</Undo>
{/if}
{#if heldBook}
  <BookSheet book={heldBook.b} meta={bookMeta(heldBook)} onrename={renameHeld} ondelete={() => held && deleteBooks([held])} onclose={() => (held = null)} />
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
  /* A book's page swiped to the right, over the books (startSwipe). */
  .screen.inbook { touch-action: pan-y; }
  .screen.peek, .screen.turn { overflow: hidden; }
  .area { position: relative; isolation: isolate; }
  /* As tall as the screen, so that a short page hides the books below it too:
     WebKit did not draw a background reaching further down than the page. */
  .peek .page { position: relative; min-height: 100vh; clip-path: inset(0 -60px); will-change: transform; }
  .peek .page::before { content: ''; position: absolute; z-index: -1; inset: 0 -18px; background: var(--bg); box-shadow: 0 0 26px rgba(0, 0, 0, 0.45); }
  /* The books keep one layer, shown or not: changing it as the page left blanked
     them for a moment in WebKit. */
  .shelved { will-change: transform, opacity; }
  /* Not quite 0: drawn beforehand, ready for the finger. */
  .under { position: absolute; z-index: -1; top: 0; left: 0; right: 0; opacity: 0.001; }
  .screen:not(.peek, .turn) .under { bottom: 0; overflow: hidden; } /* they may be taller than the page */
  /* The two lists side by side (showView). */
  .turn .page { will-change: transform; }
  .turn .page, .turn .shelved { overflow: hidden; margin: 0 -18px; padding: 0 18px; }
  .page.gone { position: absolute; top: 0; left: 0; right: 0; }
  .under :global(.ghost) { position: absolute; z-index: -1; left: -18px; right: -18px; bottom: 100%; padding: max(20px, env(safe-area-inset-top)) 18px 0; }
  .erase .btn { padding: 0 8px; font-size: 18px; }
  .erase .file { grid-column: 1 / -1; }
  .scans { position: relative; }
  .swipes .scans { margin-top: 18px; }
  .text-btn { position: absolute; z-index: 1; top: 0; right: 0; height: 40px; padding: 0 16px; font-size: 18px; }
  .group:nth-child(2) .day { display: flex; align-items: center; min-height: 40px; margin-top: 0; }
  .shelfbar { display: flex; align-items: center; gap: 10px; min-height: 48px; margin-bottom: 12px; }
  .shelfbar p { flex: 1; margin: 0 2px; color: var(--ink2); font: 400 16px/1.38 var(--ui); }
  .shelfbar .label { flex: none; height: 48px; padding: 0 16px; font-size: 18px; }
  .addbook {
    flex: 1; min-width: 0; display: flex; align-items: center; justify-content: center; gap: 8px; height: 48px; color: var(--shu); --edge: var(--shu);
    font: 400 19px/1 var(--head);
  }
  .addpages { width: 100%; min-height: 50px; margin: 14px 0 0; }
  .addpages + .note { margin: 12px 2px 0; }
  .new { display: flex; gap: 8px; margin-bottom: 12px; }
  .new input { flex: 1; min-width: 0; height: 46px; padding: 0 14px; }
  .new .btn { min-height: 46px; padding: 0 14px; font-size: 18px; }
  .books { list-style: none; margin: 20px 0 0; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 24px 20px; }
  .books button { width: 100%; display: flex; flex-direction: column; align-items: stretch; gap: 2px; padding: 0; border: 0; background: none; color: var(--ink); text-align: left; -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
  .pic { position: relative; display: block; transition: transform 0.2s ease; }
  .books .picked .pic { transform: scale(0.94); }
  .pocketed { transition: opacity 0.34s ease; }
  .pocketed:disabled { opacity: 0.35; }
  .books .check { position: absolute; right: 9px; bottom: 9px; width: 30px; height: 30px; border-radius: 15px; background: rgba(28, 28, 28, 0.55); box-shadow: inset 0 0 0 2px #f4eee1; }
  .books .picked .check { background: var(--seal); box-shadow: 0 0 0 2px #f4eee1; }
  .bt { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; margin: 10px 2px 0; overflow: hidden; overflow-wrap: anywhere; font: 400 18px/1.25 var(--head); }
  .books .m { margin: 0 2px; }
  .bookhead { margin-bottom: 6px; }
  .bookbar { display: flex; align-items: center; justify-content: space-between; min-height: 44px; }
  .more { position: relative; z-index: 3; }
  .menu {
    position: absolute; right: 0; top: 50px; width: 224px; overflow: hidden; border-radius: 5px; background: var(--washi) 0 0 / 320px, var(--card);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.5), 0 0 0 1px var(--line);
  }
  .menu button { width: 100%; display: flex; align-items: center; gap: 12px; height: 50px; padding: 0 16px; border: 0; background: none; color: var(--ink); text-align: left; font: 400 17px/1.38 var(--ui); }
  .menu .del { border-top: 1px solid var(--line); color: var(--shu); }
  .bookrow { display: flex; align-items: center; gap: 18px; margin: 10px 0 18px; }
  .bookcover { flex: none; width: 122px; }
  .bookinfo { flex: 1; }
  .bookinfo .m { margin: 0; }
  .bookinfo .new { margin: 0 0 8px; }
  .back { display: inline-flex; align-items: center; gap: 4px; height: 36px; padding: 0 4px; border: 0; background: none; color: var(--shu); font: 400 18.5px/1.3 var(--head); }
  .booktitle { margin: 0 0 2px; overflow-wrap: anywhere; font: 400 27px/1.2 var(--head); }
  .confirm { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; padding: 14px; margin-top: 12px; }
  .confirm p { grid-column: 1 / -1; margin: 0; color: var(--ink2); font: 400 16px/1.38 var(--ui); }
  .head-btns { display: flex; align-items: center; gap: 8px; }
  .note { margin: 0 2px 12px; color: var(--ok); font: 400 16px/1.38 var(--ui); }
  .day { margin: 16px 2px 8px; }
  .list { list-style: none; margin: 0; padding: 0; }
  .list li + li { border-top: 1px solid var(--line); }
  .list li { display: flex; align-items: stretch; }
  .list .open {
    flex: 1; min-width: 0; min-height: 96px; display: flex; align-items: center; gap: 14px; padding: 12px 14px; border: 0; background: none; transition: background 0.2s ease; color: var(--ink); text-align: left;
  }
  .list .mark { flex: none; width: 62px; display: flex; align-items: flex-start; justify-content: center; padding: 0 8px 0 0; border: 0; background: none; }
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
  .m { word-break: keep-all; color: var(--mute); font: 400 15px/1.43 var(--ui); }
  .chev { flex: none; color: var(--mute); display: flex; }
  .empty { padding: 18px; color: var(--ink2); font: 400 16px/1.46 var(--ui); }
  .empty p { margin: 0 0 8px; }
  .empty b { color: var(--ink); font: 400 20px/1.3 var(--head); }
  .none { margin: 18px 0; text-align: center; color: var(--mute); font: 400 16px/1.38 var(--ui); }
  .erase {
    position: fixed; z-index: 11; left: 14px; right: 14px; bottom: calc(var(--tabbar-h) + 10px); display: grid; grid-template-columns: 1fr 1fr; gap: 8px;
    padding: 10px; border-radius: 5px; background: var(--card); box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  }
  .erase p { grid-column: 1 / -1; margin: 4px 6px; color: var(--ink2); font: 400 15.5px/1.43 var(--ui); }
</style>
