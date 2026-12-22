<script lang="ts">
  // Réglages, redesigned with the user on 2026-12-21 (mockup version A,
  // /mnt/project-files/design/reglages/): Furigana, Caméra, Apparence, Mes
  // données, Plus. The technical settings are on their own page (Avancé).
  // Setting keys and defaults are those of src/lib/settings.ts.
  import Icon from '../lib/Icon.svelte'
  import { push } from '../lib/motion'
  import { settings, type Settings, type Theme } from '../lib/settings'
  import { exportSize } from '../backup'
  import { mb, runExport, runImport } from '../lib/backupText'
  import { loadScans } from '../history'
  import { loadMyWords } from '../mywords'
  import Licences from './Licences.svelte'
  import Advanced from './Advanced.svelte'
  import { offline, type OfflineState } from '../offline'


  // « Dictionnaire hors ligne » (src/offline.ts): meanings, examples, search
  // and kanji sheets downloaded ahead, so they work without internet.
  const pct = (o: OfflineState) => Math.min(100, Math.floor((o.mb / o.totalMb) * 100))
  const mo = (n: number) => `${Math.round(n)} Mo`
  function offlineText(o: OfflineState) {
    if (o.state === 'ready') return 'Tous les mots, sans internet'
    if (o.state === 'unsupported') return 'Indisponible dans ce navigateur'
    if (o.state === 'waiting') return 'En pause, reprendra avec internet'
    if (o.state === 'idle') return 'Démarre dans un instant'
    return `Téléchargement : ${mo(o.mb)} sur ${mo(o.totalMb)}`
  }
  let { onclose, onintro }: { onclose: () => void; onintro: () => void } = $props()

  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => settings.update((s) => ({ ...s, [key]: value }))
  const version = __APP_VERSION__
  const logo = `${import.meta.env.BASE_URL}logo.svg`

  // Known kanji: N3 lights N5, N4 and N3; the current level again goes one
  // level back (N5 again = none).
  const LEVELS = [5, 4, 3, 2, 1]
  const KNOWN: Record<number, string> = { 5: 'N5', 4: 'N5 et N4', 3: 'N5 à N3', 2: 'N5 à N2', 1: 'N5 à N1' }
  const pickLevel = (n: number) => set('known', $settings.known === n ? (n === 5 ? 0 : n + 1) : n)

  // Mastery thresholds, 50 to 100 % by 10.
  const step = (key: 'hideMasteredRubyAt' | 'hideMasteredWordsAt', d: number) => set(key, Math.min(100, Math.max(50, $settings[key] + d)))

  const THEMES: { id: Theme; label: string; fill: string; half?: boolean }[] = [
    { id: 'auto', label: 'iPhone', fill: '#f4eee1', half: true },
    { id: 'light', label: 'Clair', fill: '#f4eee1' },
    { id: 'dark', label: 'Sombre', fill: '#1c1c1c' },
  ]
  const LENSES: { id: Settings['lens']; label: string; sub: string; icon: string }[] = [
    { id: 'macro', label: 'Avec macro', sub: 'Petits textes, de près', icon: 'flower' },
    { id: 'main', label: 'Sans macro', sub: 'Grandes pages, de plus loin', icon: 'openbook' },
  ]

  /** Arrow keys move the choice of a radio group, as on iOS. */
  function arrows(e: KeyboardEvent) {
    const d = ({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as Record<string, number>)[e.key]
    if (!d) return
    e.preventDefault()
    const all = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="radio"]')]
    const next = all[(all.indexOf(document.activeElement as HTMLElement) + d + all.length) % all.length]
    next.focus()
    next.click()
  }

  // Mes données: the same export and import as Historique.
  let exporting = $state(false)
  let busy = $state('')
  let message = $state('')
  let error = $state('')
  void loadScans()
  void loadMyWords()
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

  let advancedOpen = $state(false)
  let licencesOpen = $state(false)
</script>

<section class="screen settings" aria-labelledby="settings-title" transition:push|global>
  <div class="asanoha" aria-hidden="true"></div>
  <header class="top">
    <button type="button" class="round" aria-label="Retour" onclick={onclose}><Icon name="back" /></button>
    <h2 id="settings-title">Réglages</h2>
  </header>

  <h3 class="first">Furigana</h3>
  <div class="card">
    <div class="block">
      <b id="known-label">Kanji que je connais déjà</b>
      <small>{$settings.known ? `Pas de furigana sur les kanji ${KNOWN[$settings.known]}` : 'Touche ton niveau pour alléger la page'}</small>
      <div class="lv" role="group" aria-labelledby="known-label">
        {#each LEVELS as n (n)}
          <button type="button" style:--b="var(--b{n})" style:--l="var(--l{n})" class={{ n4: n === 4 }} aria-pressed={$settings.known > 0 && n >= $settings.known} onclick={() => pickLevel(n)}>N{n}</button>
        {/each}
      </div>
    </div>
    <button type="button" class="row" role="switch" aria-checked={$settings.hideMasteredRuby} onclick={() => set('hideMasteredRuby', !$settings.hideMasteredRuby)}>
      <span><b>Masquer les furigana maîtrisés</b><small>Mots et kanji du carnet, d’après le quiz</small></span><i class="sw" aria-hidden="true"></i>
    </button>
    {#if $settings.hideMasteredRuby}
      {@render threshold('hideMasteredRubyAt', 'furigana')}
    {/if}
    <button type="button" class="row" role="switch" aria-checked={$settings.hideMasteredWords} onclick={() => set('hideMasteredWords', !$settings.hideMasteredWords)}>
      <span><b>Retirer les mots maîtrisés de la liste</b><small>Celle du panneau, sous le texte</small></span><i class="sw" aria-hidden="true"></i>
    </button>
    {#if $settings.hideMasteredWords}
      {@render threshold('hideMasteredWordsAt', 'liste')}
    {/if}
  </div>

  <h3>Caméra</h3>
  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <div class="card pick" role="radiogroup" aria-label="Objectif de la caméra" onkeydown={arrows}>
    {#each LENSES as l (l.id)}
      <button type="button" class="row" role="radio" aria-checked={$settings.lens === l.id} tabindex={$settings.lens === l.id ? 0 : -1} onclick={() => set('lens', l.id)}>
        <Icon name={l.icon} />
        <span><b>{l.label}</b><small>{l.sub}</small></span>
        <span class="ok"><Icon name="check" /></span>
      </button>
    {/each}
  </div>

  <h3>Apparence</h3>
  <div class="card">
    <div class="block">
      <b id="theme-label">Thème</b>
      <!-- svelte-ignore a11y_interactive_supports_focus -->
      <div class="seg" role="radiogroup" aria-labelledby="theme-label" onkeydown={arrows}>
        {#each THEMES as t (t.id)}
          <button type="button" role="radio" aria-checked={$settings.theme === t.id} tabindex={$settings.theme === t.id ? 0 : -1} onclick={() => set('theme', t.id)}>
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="10" fill={t.fill} stroke="#8b8478" stroke-width="1.5" />
              {#if t.half}<path d="M19 5A10 10 0 0 1 5 19z" fill="#1c1c1c" />{/if}
            </svg>
            {t.label}
          </button>
        {/each}
      </div>
    </div>
    <button type="button" class="row" role="switch" aria-checked={$settings.motion} onclick={() => set('motion', !$settings.motion)}>
      <span><b>Animations</b><small>Ouverture de l’app et passages entre les écrans</small></span><i class="sw" aria-hidden="true"></i>
    </button>
  </div>

  <h3>Mes données</h3>
  <div class="card">
    <button type="button" class="row" aria-expanded={exporting} disabled={!!busy} onclick={() => (exporting = !exporting)}>
      <Icon name="upload" />
      <span><b>Exporter</b><small>Carnet, quiz, historique et réglages</small></span>
      <span class="chev"><Icon name="chevron" size={16} /></span>
    </button>
    {#if exporting}
      <div class="exp">
        <button type="button" class="btn strong" disabled={!!busy} onclick={() => doExport(true)}>
          {busy === 'export' ? 'Préparation…' : `Avec les images (${mb(exportSize(true))})`}
        </button>
        <button type="button" class="btn ghost" disabled={!!busy} onclick={() => doExport(false)}>Sans les images ({mb(exportSize(false))})</button>
      </div>
    {/if}
    <label class={['row', { dis: !!busy }]}>
      <Icon name="download" />
      <span><b>{busy === 'import' ? 'Import…' : 'Importer'}</b><small>Ajoute sans effacer ce qui est déjà là</small></span>
      <span class="chev"><Icon name="chevron" size={16} /></span>
      <input type="file" accept=".json,application/json" hidden disabled={!!busy} onchange={doImport} />
    </label>
    <div class="row off-line">
      <Icon name="book" />
      <span><b>Dictionnaire hors ligne</b><small>{offlineText($offline)}</small></span>
      <span class="val">
        {#if $offline.state === 'ready'}<b>Prêt</b><span class="ok"><Icon name="check" size={18} /></span>
        {:else if $offline.state !== 'unsupported'}<b>{pct($offline)} %</b>{/if}
      </span>
      {#if $offline.state === 'running' || $offline.state === 'waiting' || $offline.state === 'idle'}
        <div class={['bar', { zz: $offline.state === 'waiting' }]}><i style:width="{pct($offline)}%"></i></div>
      {/if}
    </div>
  </div>
  {#if message}<p class="note" role="status">{message}</p>{/if}
  {#if error}<p class="note error" role="alert">{error}</p>{/if}
  <p class="note">Aucune image ni aucun texte ne quitte ce téléphone.</p>

  <h3>Plus</h3>
  <div class="card">
    <button type="button" class="row" onclick={() => (advancedOpen = true)}>
      <Icon name="gear" />
      <span><b>Réglages avancés</b><small>Lecture du texte, mesures et journal</small></span>
      <span class="chev"><Icon name="chevron" size={16} /></span>
    </button>
    <button type="button" class="row" onclick={onintro}>
      <Icon name="cards" />
      <span><b>Revoir la présentation</b></span>
      <span class="chev"><Icon name="chevron" size={16} /></span>
    </button>
    <button type="button" class="row" onclick={() => (licencesOpen = true)}>
      <Icon name="bookmark" />
      <span><b>Licences et sources</b><small>JMdict, KANJIDIC2, KanjiVG, Tatoeba…</small></span>
      <span class="chev"><Icon name="chevron" size={16} /></span>
    </button>
    <div class="row id">
      <img src={logo} alt="" width="44" height="44" />
      <span><b>Yomishiori</b><small>Version {version}<br />© 2026 Eddyah, tous droits réservés</small></span>
    </div>
  </div>
</section>

{#snippet threshold(key: 'hideMasteredRubyAt' | 'hideMasteredWordsAt', what: string)}
  <div class="at">
    <span>Maîtrisé à partir de</span>
    <div class="step">
      <button type="button" aria-label="Baisser le seuil ({what})" disabled={$settings[key] <= 50} onclick={() => step(key, -10)}><span>−</span></button>
      <output aria-live="polite">{$settings[key]} %</output>
      <button type="button" aria-label="Monter le seuil ({what})" disabled={$settings[key] >= 100} onclick={() => step(key, 10)}><span>+</span></button>
    </div>
  </div>
{/snippet}

{#if advancedOpen}
  <Advanced onclose={() => (advancedOpen = false)} />
{/if}

{#if licencesOpen}
  <Licences onclose={() => (licencesOpen = false)} />
{/if}

<style>
  .settings { z-index: 25; padding-bottom: max(40px, var(--safe-bottom)); }
  .top { display: flex; align-items: center; gap: 14px; min-height: 60px; }
  .top h2 { margin: 0; font: 800 28px/1.1 var(--title); }
  h3 { font: 800 18px/1.2 var(--title); margin: 24px 2px 8px; }
  h3.first { margin-top: 8px; }
  .card { border-radius: 16px; }
  .row {
    display: flex; align-items: center; gap: 12px; width: 100%; min-height: 54px; padding: 8px 16px; border: 0;
    border-top: 1px solid var(--line); background: none; color: var(--ink); text-align: left; position: relative; cursor: pointer;
  }
  .card > :first-child { border-top: 0; }
  .row > span:not(.chev):not(.ok) { flex: 1; min-width: 0; }
  .row b, .block > b { display: block; font-weight: 500; font-size: 16px; }
  small { display: block; font-size: 13px; line-height: 1.4; color: var(--mute); margin-top: 2px; }
  .row :global(svg) { flex: none; }
  .chev { display: inline-flex; color: var(--mute); }
  .row:disabled, .row.dis { opacity: 0.5; cursor: default; }
  .row.off-line { flex-wrap: wrap; cursor: default; }
  .row.off-line > span.val { flex: none; display: inline-flex; align-items: center; gap: 6px; }
  .off-line .val b { font-size: 15px; font-weight: 700; }
  .off-line .ok { display: inline-flex; color: var(--shu); }
  .off-line .bar { flex: 0 0 calc(100% - 34px); margin: 0 0 6px 34px; height: 4px; border-radius: 2px; background: var(--deep); overflow: hidden; }
  .off-line .bar i { display: block; height: 100%; border-radius: 2px; background: var(--seal); transition: width 0.3s; }
  .off-line .bar.zz i { background: var(--mute); }
  .block { padding: 12px 16px 14px; border-top: 1px solid var(--line); }
  .lv { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; margin-top: 12px; }
  .lv button {
    height: 46px; border: 0; border-radius: 12px; background: none; box-shadow: inset 0 0 0 1.5px var(--line);
    font-weight: 700; font-size: 15px; color: var(--l); transition: background 0.18s, color 0.18s, box-shadow 0.18s;
  }
  /* Each level in its colour, as on the stamps and bookmarks (2026-12-22). */
  .lv button[aria-pressed='true'] { background: var(--b); color: #f4eee1; box-shadow: none; }
  .lv button.n4[aria-pressed='true'] { color: #1e1b18; }
  .sw { width: 52px; height: 32px; border-radius: 16px; background: var(--off); flex: none; position: relative; transition: background 0.18s; }
  .sw::after {
    content: ''; position: absolute; top: 3px; left: 3px; width: 26px; height: 26px; border-radius: 13px; background: #fbf8f1;
    box-shadow: 0 1px 3px #0006; transition: transform 0.18s;
  }
  [aria-checked='true'] > .sw { background: var(--seal); }
  [aria-checked='true'] > .sw::after { transform: translateX(20px); }
  .at { display: flex; align-items: center; justify-content: space-between; padding: 0 6px 8px 16px; margin-top: -4px; font-size: 14px; color: var(--ink2); }
  .step { display: flex; align-items: center; }
  .step button { width: 44px; height: 44px; border: 0; background: none; padding: 6px; color: var(--ink); }
  .step button span { display: grid; place-items: center; height: 32px; border-radius: 16px; background: var(--sel); font-size: 20px; line-height: 1; }
  :global(:root[data-theme='light']) .step button span { background: var(--deep); }
  .step button:disabled { opacity: 0.35; cursor: default; }
  .step output { width: 56px; text-align: center; font-weight: 700; font-size: 15px; color: var(--ink); font-variant-numeric: tabular-nums; }
  .pick .row > :global(svg:first-child) { color: var(--mute); }
  .pick [aria-checked='true'] > :global(svg:first-child) { color: var(--shu); }
  .pick .ok { display: inline-flex; color: var(--shu); visibility: hidden; }
  .pick [aria-checked='true'] .ok { visibility: visible; }
  .pick [aria-checked='true'] b { font-weight: 700; }
  .seg { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 4px; margin-top: 10px; padding: 4px; border-radius: 12px; background: var(--deep); }
  .seg button {
    display: flex; align-items: center; justify-content: center; gap: 8px; min-height: 44px; border: 0; border-radius: 9px;
    background: none; padding: 0 4px; font-size: 15px; font-weight: 500; color: var(--mute); transition: background 0.18s, color 0.18s;
  }
  .seg button[aria-checked='true'] { background: var(--sel); color: var(--ink); font-weight: 700; }
  .exp { display: grid; gap: 10px; padding: 0 16px 16px; }
  .exp .btn { width: 100%; }
  .note { font-size: 14px; color: var(--mute); margin: 8px 4px 0; }
  .note.error { color: #ff8a75; }
  :global(:root[data-theme='light']) .note.error { color: #a3261a; }
  .row.id { cursor: default; padding: 16px; gap: 16px; border-top: 0; color: var(--p-ink); background: url('../assets/patterns/washi-cream.svg') 0 0 / 320px, var(--paper); }
  .id small { color: var(--p-ink2); }
  .id img { border-radius: 10px; flex: none; }
  .id b { font: 800 18px/1.2 var(--title); }
  :focus-visible { outline: 2px solid var(--shu); outline-offset: 2px; }
</style>
