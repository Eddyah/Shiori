<script lang="ts">
  import { onMount } from 'svelte'
  import Icon from '../lib/Icon.svelte'
  import { push } from '../lib/motion'
  import { settings, type Settings, type Theme } from '../lib/settings'
  import { scanner } from '../scan/bridge'
  import Licences from './Licences.svelte'

  let { onclose, onintro }: { onclose: () => void; onintro: () => void } = $props()

  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => settings.update((s) => ({ ...s, [key]: value }))
  // Mastery thresholds (quiz), in %.
  const LEVELS = [50, 60, 70, 80, 90, 100]
  const THEMES: { id: Theme; label: string }[] = [
    { id: 'auto', label: 'Suivre l’iPhone' },
    { id: 'light', label: 'Clair' },
    { id: 'dark', label: 'Sombre' },
  ]

  let rows = $state<[string, string][]>([])
  let lastText = $state('')
  let licencesOpen = $state(false)
  let copied = $state('Copier les mesures')
  const version = __APP_VERSION__
  // During the tests, v1 is published at /v1/ next to the prototype.
  const prototype = location.pathname.includes('/v1/') ? '../' : ''

  const refresh = () =>
    scanner.then((api) => {
      rows = api.metrics()
      lastText = api.lastText()
    })

  onMount(() => {
    void refresh()
  })

  async function copy() {
    try {
      const api = await scanner
      await navigator.clipboard.writeText(api.report())
      copied = 'Copié'
    } catch {
      copied = 'Copie impossible'
    }
    setTimeout(() => (copied = 'Copier les mesures'), 1800)
  }
</script>

<section class="screen settings" aria-labelledby="settings-title" transition:push|global>
  <div class="top">
    <button type="button" class="round" aria-label="Retour" onclick={onclose}><Icon name="back" /></button>
    <h2 id="settings-title">Réglages</h2>
  </div>

  <h3 class="lbl">Apparence</h3>
  <div class="card group">
    <div class="field">
      <span>Thème</span>
      <div class="seg" role="radiogroup" aria-label="Thème">
        {#each THEMES as t (t.id)}
          <button type="button" role="radio" aria-checked={$settings.theme === t.id} onclick={() => set('theme', t.id)}>{t.label}</button>
        {/each}
      </div>
    </div>
  </div>

  <h3 class="lbl">Lecture</h3>
  <div class="card group">
    <label class="field">
      <span>Kanji que je connais <small>(sans furigana)</small></span>
      <select value={String($settings.known)} onchange={(e) => set('known', Number(e.currentTarget.value))}>
        <option value="0">Aucun : furigana partout</option>
        <option value="5">N5</option>
        <option value="4">N5 et N4</option>
        <option value="3">N5 à N3</option>
        <option value="2">N5 à N2</option>
        <option value="1">Tous ceux du JLPT (N5 à N1)</option>
      </select>
    </label>
    <label class="field check">
      <input type="checkbox" checked={$settings.hideMasteredRuby} onchange={(e) => set('hideMasteredRuby', e.currentTarget.checked)} />
      <span>Pas de furigana pour ce que je maîtrise <small>(mots et kanji du carnet, d’après le quiz)</small></span>
    </label>
    {#if $settings.hideMasteredRuby}
      <label class="field sub">
        <span>Maîtrisé à partir de</span>
        <select value={String($settings.hideMasteredRubyAt)} onchange={(e) => set('hideMasteredRubyAt', Number(e.currentTarget.value))}>
          {#each LEVELS as l (l)}<option value={String(l)}>{l} %</option>{/each}
        </select>
      </label>
    {/if}
    <label class="field check">
      <input type="checkbox" checked={$settings.hideMasteredWords} onchange={(e) => set('hideMasteredWords', e.currentTarget.checked)} />
      <span>Retirer du panneau les mots que je maîtrise <small>(liste sous le texte)</small></span>
    </label>
    {#if $settings.hideMasteredWords}
      <label class="field sub">
        <span>Maîtrisé à partir de</span>
        <select value={String($settings.hideMasteredWordsAt)} onchange={(e) => set('hideMasteredWordsAt', Number(e.currentTarget.value))}>
          {#each LEVELS as l (l)}<option value={String(l)}>{l} %</option>{/each}
        </select>
      </label>
    {/if}
    <label class="field">
      <span>Objectif de la caméra</span>
      <select value={$settings.lens} onchange={(e) => set('lens', e.currentTarget.value === 'main' ? 'main' : 'macro')}>
        <option value="macro">Auto, avec macro (petits textes de près)</option>
        <option value="main">Principal, sans macro (grandes pages, de plus loin)</option>
      </select>
    </label>
  </div>

  <details>
    <summary class="lbl">Avancé <span class="chev" aria-hidden="true"><Icon name="chevron" size={16} /></span></summary>
    <div class="card group">
      <label class="field">
        <span>Modèle de lecture (OCR)</span>
        <select value={$settings.model} onchange={(e) => set('model', e.currentTarget.value as Settings['model'])}>
          <option value="v6-small">PP-OCRv6 small (30 Mo, conseillé)</option>
          <option value="v6-tiny">PP-OCRv6 tiny (6 Mo, rapide, lit mal les kana)</option>
          <option value="v5-mobile">PP-OCRv5 mobile (japonais, vertical)</option>
        </select>
      </label>
      <label class="field">
        <span>Résolution de la caméra pour la lecture</span>
        <select value={String($settings.res)} onchange={(e) => set('res', Number(e.currentTarget.value))}>
          <option value="640">640 px (rapide)</option>
          <option value="960">960 px</option>
          <option value="1280">1280 px (conseillé)</option>
          <option value="1600">1600 px</option>
          <option value="1920">1920 px (pleine résolution)</option>
        </select>
      </label>
      <label class="field">
        <span>Quand relire le texte</span>
        <select value={String($settings.interval)} onchange={(e) => set('interval', Number(e.currentTarget.value))}>
          <option value="-1">Quand le téléphone s'arrête de bouger (conseillé)</option>
          <option value="0">En continu, aussi vite que possible</option>
          <option value="500">En continu, toutes les 0,5 s</option>
          <option value="1000">En continu, toutes les secondes</option>
          <option value="2000">En continu, toutes les 2 s</option>
        </select>
      </label>
      <label class="field">
        <span>Calcul</span>
        <select value={$settings.backend} onchange={(e) => set('backend', e.currentTarget.value === 'wasm' ? 'wasm' : 'auto')}>
          <option value="auto">WebGPU si possible</option>
          <option value="wasm">WebAssembly seulement</option>
        </select>
      </label>
      <label class="field check">
        <input type="checkbox" checked={$settings.boxes} onchange={(e) => set('boxes', e.currentTarget.checked)} />
        <span>Afficher les cadres de l'OCR</span>
      </label>
    </div>
  </details>

  <details ontoggle={refresh}>
    <summary class="lbl">Mesures et journal <span class="chev" aria-hidden="true"><Icon name="chevron" size={16} /></span></summary>
    <div class="card group">
      <table class="metrics">
        <tbody>
          {#each rows as [k, v] (k)}
            <tr><td>{k}</td><td>{v}</td></tr>
          {/each}
        </tbody>
      </table>
      <button type="button" class="btn strong" onclick={copy}>{copied}</button>
      <div class="field">
        <span>Dernier texte lu</span>
        <p class="last-text" lang="ja">{lastText || '—'}</p>
      </div>
    </div>
  </details>

  <h3 class="lbl">À propos</h3>
  <div class="card group about">
    <p>Shiori, version {version}.</p>
    <p>Tout se passe sur ce téléphone : aucune image ni aucun texte n'est envoyé.</p>
    <p>Sens des mots et kanji : JMdict et KANJIDIC2 (EDRDG, CC BY-SA 4.0), ordre des traits : KanjiVG (CC BY-SA 3.0). Shiori © 2026 Eddyah, tous droits réservés.</p>
    <button type="button" class="row-link" onclick={() => (licencesOpen = true)}>
      <span>Licences et sources</span><Icon name="chevron" size={16} />
    </button>
    <button type="button" class="row-link" onclick={onintro}>
      <span>Revoir la présentation</span><Icon name="chevron" size={16} />
    </button>
    {#if prototype}
      <p><a href={prototype}>Ouvrir le prototype</a> (l'ancienne version, toujours en ligne pendant les essais).</p>
    {/if}
  </div>
</section>

{#if licencesOpen}
  <Licences onclose={() => (licencesOpen = false)} />
{/if}

<style>
  .settings { z-index: 25; padding-bottom: max(32px, var(--safe-bottom)); }
  .top { display: flex; align-items: center; gap: 14px; margin: 4px 0 20px; }
  .top h2 { margin: 0; font: 800 28px/1.1 var(--title); }
  h3.lbl, summary.lbl { margin: 22px 2px 8px; }
  summary.lbl { cursor: pointer; min-height: 32px; display: flex; align-items: center; }
  summary.lbl { list-style: none; gap: 6px; }
  summary.lbl::-webkit-details-marker { display: none; }
  .chev { display: inline-flex; transition: transform 0.15s ease; }
  details[open] .chev { transform: rotate(90deg); }
  .group { padding: 4px 16px; }
  .field { display: grid; gap: 6px; padding: 12px 0; border-top: 1px solid var(--line); font-size: 15px; }
  .field:first-child { border-top: 0; }
  .field small { color: var(--mute); font-size: 13px; }
  .field.check { display: flex; align-items: center; gap: 12px; min-height: 48px; }
  .field.check input { width: 22px; height: 22px; flex: none; accent-color: var(--seal); }
  .field.check small { display: block; }
  .field.sub { border-top: 0; padding-top: 0; padding-left: 34px; grid-template-columns: 1fr auto; align-items: center; }
  select {
    min-height: 44px; font-size: 16px; border-radius: 10px; padding: 0 10px; background: var(--deep);
    border: 1px solid var(--line); color: var(--ink);
  }
  .seg { display: flex; gap: 4px; padding: 4px; border-radius: 12px; background: var(--deep); }
  .seg button { flex: 1; min-height: 38px; border: 0; border-radius: 9px; background: transparent; color: var(--mute); font-size: 14px; font-weight: 700; }
  .seg button[aria-checked='true'] { background: var(--card); color: var(--ink); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2); }
  .metrics { width: 100%; border-collapse: collapse; font-size: 13px; margin: 8px 0 12px; }
  .metrics td { padding: 6px 0; border-top: 1px solid var(--line); vertical-align: top; color: var(--ink2); }
  .metrics td:last-child { text-align: right; font-variant-numeric: tabular-nums; padding-left: 12px; color: var(--ink); }
  .last-text { margin: 0; white-space: pre-wrap; font-size: 15px; color: var(--ink2); }
  .about { font-size: 14px; color: var(--ink2); padding: 8px 16px; }
  .about p { margin: 8px 0; }
  .row-link {
    display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 48px;
    margin: 4px 0; padding: 0; border: 0; border-top: 1px solid var(--line); background: none;
    color: var(--ink); font: inherit; font-size: 15px; font-weight: 700; text-align: left;
  }
</style>
