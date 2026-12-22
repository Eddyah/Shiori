<script lang="ts">
  // Scan screen: camera, frozen image or photo, with furigana and the
  // bottom panel. The behaviour lives in scanner.ts (plain TypeScript, the
  // prototype's engine), loaded once this markup is in the page.
  import { onMount } from 'svelte'
  import './scanner.css'
  import Icon from '../lib/Icon.svelte'
  import { scanner, type FixApi, type FixView, type ScanMode } from './bridge'
  import FixSheet from './FixSheet.svelte'
  import Undo from '../lib/Undo.svelte'
  import BookPicker from '../lib/BookPicker.svelte'
  import { bookPages, books, loadBooks, setScansBook } from '../books'
  import { scans } from '../history'

  // from: the screen a reopened scan goes back to.
  let { active, onmode, from }: { active: boolean; onmode: (m: ScanMode) => void; from: 'Historique' | 'Carnet' } = $props()
  let ready = $state(false)
  let mode = $state<ScanMode>('intro')
  let fromHistory = $state(false)
  const logo = `${import.meta.env.BASE_URL}logo.svg`

  // The photo or frozen image shown, once kept in the history: a button at the
  // top right files it into a book (mockup validated on 2026-12-22 for a scan
  // reopened from the history; for new ones too since the « livre en cours »
  // was removed the same day). It shows the book it is in, or « Ranger ».
  void loadBooks()
  let shownId = $state<string | null>(null)
  let filing = $state(false)
  const shown = $derived(mode === 'photo' || mode === 'frozen' ? $scans.find((e) => e.id === shownId) : undefined)
  const shownBook = $derived(shown?.book ? $books.find((b) => b.id === shown.book) : undefined)
  // A scan reopened from a book: « Page 3 / 12 », swiped sideways to the others
  // (scanner.ts, « Turning the pages »).
  const pages = $derived(fromHistory ? bookPages(shown, $scans, $books) : [])

  // Correcting a misread character: the panel's pencil opens the sheet, then
  // « Annuler » shows for 7 s, as after an erasing.
  let fixing = $state<{ api: FixApi; view: FixView } | null>(null)
  let fixed = $state<{ message: string; undo: () => Promise<void> } | null>(null)
  let timer: ReturnType<typeof setTimeout> | undefined
  function corrected(message: string, undo: () => Promise<void>) {
    clearTimeout(timer)
    fixed = { message, undo }
    timer = setTimeout(() => (fixed = null), 7000)
  }
  function takeBack() {
    void fixed?.undo()
    fixed = null
  }

  onMount(() => {
    void import('./scanner')
    void scanner.then((api) => {
      api.onMode((m) => {
        mode = m
        onmode(m)
      })
      api.onOrigin((h) => (fromHistory = h))
      api.onShown((id) => {
        shownId = id
        filing = false
      })
      api.onFix(() => {
        const view = api.fix.open()
        if (!view) return
        fixed = null
        fixing = { api: api.fix, view }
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
  <canvas id="turn" hidden></canvas>

  <section id="intro">
    <img class="logo" src={logo} alt="" width="96" height="96" />
    <h1>Yomishiori <span lang="ja">栞</span></h1>
    <p>Vise un texte japonais : dès que le téléphone ne bouge plus, l’app le lit et ajoute les furigana. Touche un mot pour son sens.</p>
    <p class="small">Tout se passe sur ce téléphone : aucune image ni aucun texte n’est envoyé. Au premier lancement, l’app télécharge les modèles (environ 30 Mo).</p>
    <button id="start" type="button" class="btn seal">Démarrer la caméra</button>
    <label class="link">ou choisir une photo<input id="photo-intro" type="file" accept="image/*" hidden /></label>
    <p id="intro-error" class="error" hidden></p>
    <div id="crash" hidden>
      <p id="crash-text" class="error"></p>
      <button id="crash-copy" type="button" class="btn ghost">Copier le rapport</button>
    </div>
  </section>

  <div id="topbar">
    <button id="close" type="button" class="round" aria-label={fromHistory ? `Fermer et revenir ${from === 'Carnet' ? 'au carnet' : 'à l’historique'}` : 'Fermer et revenir à la caméra'}><Icon name="close" /></button>
    <span class="pill">
      {#if pages.length > 1 && shown}
        Page {pages.indexOf(shown) + 1} / {pages.length}
      {:else}
        <Icon name="pause" size={14} />
        {fromHistory ? from : mode === 'photo' ? 'Photo' : 'Image figée'}
      {/if}
    </span>
  </div>

  <div id="status" aria-live="polite"></div>

  {#if shown}
    <button id="scan-book" type="button" class={{ none: !shownBook }} aria-label={shownBook ? `Livre : ${shownBook.title}. Changer de livre` : 'Ranger cette page dans un livre'} onclick={() => (filing = true)}>
      {#if shownBook}<i style:background="var(--c{shownBook.look ?? 0})" aria-hidden="true"></i>{:else}<Icon name="book" size={15} />{/if}<span>{shownBook?.title ?? 'Ranger'}</span>
    </button>
  {/if}

  <!-- Camera off (not opened since launch, switched off with « Éteindre », or
       stopped after 10 min on standby): opened only when asked, so the iOS permission request follows
       a tap. -->
  <div id="camera-off" hidden>
    <p>La caméra est éteinte.</p>
    <button id="open-camera" type="button" class="btn seal">Ouvrir la caméra</button>
  </div>

  <!-- Labelled tools, as in the prototype: Photo (camera or library), the main
       button (Figer / Reprendre / Caméra), then Tourner on a photo or Éteindre
       while the camera runs. -->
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
      <button id="stop-camera" type="button" class="tool" aria-label="Éteindre la caméra" hidden>
        <span class="round"><Icon name="power" /></span><span class="cap">Éteindre</span>
      </button>
    </span>
  </nav>

  <section id="sheet" hidden>
    <div class="grip" aria-hidden="true"></div>
    <div class="row">
      <h2 id="sheet-title">Texte de la bulle</h2>
      <button id="sheet-mode" type="button"><span data-m="manga">Manga</span><span data-m="texte">Texte</span></button>
      <button id="sheet-fix" type="button" class="round small-round" aria-label="Corriger la bulle"><Icon name="pencil" size={18} /></button>
      <button id="sheet-close" type="button" class="round small-round" aria-label="Fermer le panneau"><Icon name="close" size={18} /></button>
    </div>
    <p id="sheet-note" class="small" hidden></p>
    <div id="sheet-text" lang="ja"></div>
  </section>

</main>

{#if fixing}
  <FixSheet api={fixing.api} first={fixing.view} ondone={corrected} onclose={() => (fixing = null)} />
{/if}
{#if fixed && active}
  <Undo low={mode === 'photo' || mode === 'frozen'} onundo={takeBack}>{fixed.message}</Undo>
{/if}

{#if filing && shown}
  <BookPicker
    title="Ranger cette page dans"
    selected={shownBook?.id ?? null}
    onpick={(id) => {
      void setScansBook([shown.id], id)
      filing = false
    }}
    onclose={() => (filing = false)}
  />
{/if}
