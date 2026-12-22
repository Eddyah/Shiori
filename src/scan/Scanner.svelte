<script lang="ts">
  // Scan screen: camera, frozen image or photo, with furigana and the
  // bottom panel. The behaviour lives in scanner.ts (plain TypeScript, the
  // prototype's engine), loaded once this markup is in the page.
  import { onMount } from 'svelte'
  import './scanner.css'
  import Icon from '../lib/Icon.svelte'
  import { scanner, type ScanMode } from './bridge'
  import BookPicker from '../lib/BookPicker.svelte'
  import { books, currentBook, loadBooks, setScansBook } from '../books'
  import { scans } from '../history'

  let { active, onmode }: { active: boolean; onmode: (m: ScanMode) => void } = $props()
  let ready = $state(false)
  let mode = $state<ScanMode>('intro')
  let fromHistory = $state(false)
  const logo = `${import.meta.env.BASE_URL}logo.svg`

  // Book in progress (src/books.ts): shown on the camera, the frozen image
  // and the photo; touching it picks another one or « Aucun livre ».
  void loadBooks()
  let picking = $state(false)
  const bookName = $derived($books.find((b) => b.id === $currentBook)?.title ?? '')
  const showBook = $derived(!fromHistory && (mode === 'live' || mode === 'frozen' || mode === 'photo'))

  // A scan reopened from the history has a button of its own at the same
  // place (mockup validated on 2026-12-22): the book it is in, or « Ranger ».
  // It files that scan only, never the book in progress.
  let openedId = $state<string | null>(null)
  let filing = $state(false)
  const opened = $derived(fromHistory && mode === 'photo' ? $scans.find((e) => e.id === openedId) : undefined)
  const openedBook = $derived(opened?.book ? $books.find((b) => b.id === opened.book) : undefined)

  onMount(() => {
    void import('./scanner')
    void scanner.then((api) => {
      api.onMode((m) => {
        mode = m
        onmode(m)
      })
      api.onOrigin((h, id) => {
        fromHistory = h
        openedId = id
        filing = false
      })
      ready = true
    })
  })

  $effect(() => {
    if (!ready) return
    const on = active
    void scanner.then((api) => (on ? api.resume() : api.pause()))
  })
</script>

<main id="stage" class={{ inactive: !active }}>
  <video id="video" playsinline muted autoplay></video>
  <canvas id="still" hidden></canvas>
  <canvas id="overlay"></canvas>

  <section id="intro">
    <img class="logo" src={logo} alt="" width="96" height="96" />
    <h1>Yomishiori <span lang="ja">栞</span></h1>
    <p>Vise un texte japonais : dès que le téléphone ne bouge plus, l'app le lit et ajoute les furigana. Touche un mot pour son sens.</p>
    <p class="small">Tout se passe sur ce téléphone : aucune image ni aucun texte n'est envoyé. Au premier lancement, l'app télécharge les modèles (environ 30 Mo).</p>
    <button id="start" type="button" class="btn seal">Démarrer la caméra</button>
    <label class="link">ou choisir une photo<input id="photo-intro" type="file" accept="image/*" hidden /></label>
    <p id="intro-error" class="error" hidden></p>
    <div id="crash" hidden>
      <p id="crash-text" class="error"></p>
      <button id="crash-copy" type="button" class="btn ghost">Copier le rapport</button>
    </div>
  </section>

  <div id="topbar" class={{ history: fromHistory }}>
    <button id="close" type="button" class="round" aria-label={fromHistory ? 'Fermer et revenir à l’historique' : 'Fermer et revenir à la caméra'}><Icon name="close" /></button>
    <span class="pill">
      <Icon name="pause" size={14} />
      {fromHistory ? 'Historique' : mode === 'photo' ? 'Photo' : 'Image figée'}
    </span>
    <span class="round-spacer" aria-hidden="true"></span>
  </div>

  <div id="status" aria-live="polite"></div>

  {#if showBook}
    <button id="book-chip" type="button" class={{ none: !bookName }} aria-label={bookName ? `Livre en cours : ${bookName}. Changer de livre` : 'Aucun livre en cours. Choisir un livre'} onclick={() => (picking = true)}>
      <Icon name="book" size={15} /><span>{bookName || 'Aucun livre'}</span>
    </button>
  {/if}

  {#if opened}
    <button id="scan-book" type="button" class={{ none: !openedBook }} aria-label={openedBook ? `Livre : ${openedBook.title}. Changer de livre` : 'Ranger cette page dans un livre'} onclick={() => (filing = true)}>
      {#if openedBook}<i style:background="var(--c{openedBook.look ?? 0})" aria-hidden="true"></i>{:else}<Icon name="book" size={15} />{/if}<span>{openedBook?.title ?? 'Ranger'}</span>
    </button>
  {/if}

  <!-- Camera off (not opened since launch, or stopped after 10 min on
       standby): opened only when asked, so the iOS permission request follows
       a tap. -->
  <div id="camera-off" hidden>
    <p>La caméra est éteinte.</p>
    <button id="open-camera" type="button" class="btn seal">Ouvrir la caméra</button>
  </div>

  <!-- Labelled tools, as in the prototype: Photo (camera or library), the main
       button (Figer / Reprendre / Caméra) and Tourner on a photo. -->
  <nav id="bar" hidden>
    <label class="tool" aria-label="Prendre ou choisir une photo">
      <span class="round"><Icon name="photo" /></span><span class="cap">Photo</span>
      <input id="photo" type="file" accept="image/*" hidden />
    </label>
    <button id="freeze" type="button">Figer</button>
    <span class="slot">
      <button id="rotate" type="button" class="tool" aria-label="Tourner la photo d'un quart de tour" hidden>
        <span class="round"><Icon name="rotate" /></span><span class="cap">Tourner</span>
      </button>
    </span>
  </nav>

  <section id="sheet" hidden>
    <div class="grip" aria-hidden="true"></div>
    <div class="row">
      <h2 id="sheet-title">Texte de la bulle</h2>
      <button id="sheet-mode" type="button"><span data-m="manga">Manga</span><span data-m="texte">Texte</span></button>
      <button id="sheet-close" type="button" class="round small-round" aria-label="Fermer le panneau"><Icon name="close" size={18} /></button>
    </div>
    <p id="sheet-note" class="small" hidden></p>
    <div id="sheet-text" lang="ja"></div>
  </section>

</main>

{#if picking}
  <BookPicker
    title="Livre en cours"
    selected={$currentBook}
    onpick={(id) => {
      currentBook.set(id)
      picking = false
    }}
    onclose={() => (picking = false)}
  />
{/if}
{#if filing && opened}
  <BookPicker
    title="Ranger cette page dans"
    selected={openedBook?.id ?? null}
    onpick={(id) => {
      void setScansBook([opened.id], id)
      filing = false
    }}
    onclose={() => (filing = false)}
  />
{/if}
