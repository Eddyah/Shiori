<script lang="ts">
  // Réglages avancés (redesign of 2026-12-21, mockup version A): the reading
  // settings, each row opening the native picker (a transparent select over
  // it), values changed from the advised ones in vermilion, the reading
  // frames, back to the advised values, then the metrics and the journal.
  import { onMount } from 'svelte'
  import Icon from '../lib/Icon.svelte'
  import { push } from '../lib/motion'
  import { DEFAULTS, settings, type Settings } from '../lib/settings'
  import { scanner } from '../scan/bridge'

  let { onclose }: { onclose: () => void } = $props()

  type Key = 'model' | 'res' | 'interval' | 'backend'
  // [value, short value shown on the row, full label of the picker]
  const ROWS: { key: Key; title: string; sub: string; opts: [string, string, string][] }[] = [
    {
      key: 'model', title: 'Modèle de lecture', sub: 'Le moteur qui reconnaît les caractères',
      opts: [
        ['v6-small', 'Précis', 'PP-OCRv6 small (30 Mo, conseillé)'],
        ['v6-tiny', 'Rapide', 'PP-OCRv6 tiny (6 Mo, rapide, lit mal les kana)'],
        ['v5-mobile', 'Ancien', 'PP-OCRv5 mobile (japonais, vertical)'],
      ],
    },
    {
      key: 'res', title: 'Résolution de la caméra', sub: 'Plus haute : plus précis, plus lent',
      opts: [
        ['640', '640 px', '640 px (rapide)'],
        ['960', '960 px', '960 px'],
        ['1280', '1280 px', '1280 px (conseillé)'],
        ['1600', '1600 px', '1600 px'],
        ['1920', '1920 px', '1920 px (pleine résolution)'],
      ],
    },
    {
      key: 'interval', title: 'Relire le texte', sub: 'Quand les furigana sont recalculés',
      opts: [
        ['-1', 'À l’arrêt', 'Quand le téléphone s’arrête de bouger (conseillé)'],
        ['0', 'En continu', 'En continu, aussi vite que possible'],
        ['500', 'Toutes les 0,5 s', 'En continu, toutes les 0,5 s'],
        ['1000', 'Toutes les secondes', 'En continu, toutes les secondes'],
        ['2000', 'Toutes les 2 s', 'En continu, toutes les 2 s'],
      ],
    },
    {
      key: 'backend', title: 'Calcul', sub: 'WebGPU est le plus rapide',
      opts: [
        ['auto', 'Automatique', 'WebGPU si possible (conseillé)'],
        ['wasm', 'WebAssembly', 'WebAssembly seulement'],
      ],
    },
  ]
  const ADVANCED = ['model', 'res', 'interval', 'backend', 'boxes'] as const

  const shown = (key: Key, opts: [string, string, string][]) => opts.find((o) => o[0] === String($settings[key]))?.[1] ?? String($settings[key])
  function choose(key: Key, v: string) {
    const value = key === 'res' || key === 'interval' ? Number(v) : v
    settings.update((s) => ({ ...s, [key]: value }) as Settings)
  }
  const changed = $derived(ADVANCED.filter((k) => $settings[k] !== DEFAULTS[k]).length)
  function reset() {
    settings.update((s) => ({ ...s, ...Object.fromEntries(ADVANCED.map((k) => [k, DEFAULTS[k]])) }))
  }

  let rows = $state<[string, string][]>([])
  let lastText = $state('')
  let copied = $state('Copier les mesures')
  onMount(() => {
    void scanner.then((api) => {
      rows = api.metrics()
      lastText = api.lastText()
    })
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

<section class="screen advanced" aria-labelledby="advanced-title" transition:push|global>
  <header class="top">
    <button type="button" class="round" aria-label="Retour aux réglages" onclick={onclose}><Icon name="back" /></button>
    <h2 id="advanced-title">Avancé</h2>
  </header>
  <p class="note first" role="status">{changed ? (changed > 1 ? `${changed} réglages modifiés.` : '1 réglage modifié.') : 'Tout est sur les valeurs conseillées.'}</p>

  <h3>Lecture du texte</h3>
  <div class="card">
    {#each ROWS as r (r.key)}
      <label class="row">
        <span class="txt"><b>{r.title}</b><small>{r.sub}</small></span>
        <span class={['val', { mod: $settings[r.key] !== DEFAULTS[r.key] }]}>{shown(r.key, r.opts)}</span>
        <span class="chev"><Icon name="chevron" size={16} /></span>
        <select value={String($settings[r.key])} aria-label={r.title} onchange={(e) => choose(r.key, e.currentTarget.value)}>
          {#each r.opts as [v, , full] (v)}<option value={v}>{full}</option>{/each}
        </select>
      </label>
    {/each}
  </div>
  <div class="card second">
    <button type="button" class="row" role="switch" aria-checked={$settings.boxes} onclick={() => settings.update((s) => ({ ...s, boxes: !s.boxes }))}>
      <span class="txt"><b>Afficher les cadres de lecture</b><small>Dessine les zones de texte trouvées</small></span><i class="sw" aria-hidden="true"></i>
    </button>
    {#if changed}
      <button type="button" class="row" onclick={reset}><span class="txt"><b class="shu">Revenir aux valeurs conseillées</b></span></button>
    {/if}
  </div>

  <h3>Mesures et journal</h3>
  <div class="card">
    <dl>
      {#each rows as [k, v] (k)}<dt>{k}</dt><dd>{v}</dd>{/each}
    </dl>
    <div class="exp"><button type="button" class="btn seal" onclick={copy}>{copied}</button></div>
    <div class="block">
      <b>Dernier texte lu</b>
      <p class="last" lang="ja">{lastText || '—'}</p>
    </div>
  </div>
</section>

<style>
  .advanced { z-index: 26; padding-bottom: max(40px, var(--safe-bottom)); }
  .top { display: flex; align-items: center; gap: 14px; min-height: 60px; }
  .top h2 { margin: 0; font: 400 34px/1.05 var(--head); }
  h3 { font: 400 22px/1.2 var(--head); margin: 24px 2px 8px; }
  /* Plain cards: this screen stays sober (her words, 2026-12-21). */
  .card { background: var(--card); }
  .card.second { margin-top: 12px; }
  .row {
    display: flex; align-items: center; gap: 12px; width: 100%; min-height: 54px; padding: 8px 16px; border: 0;
    border-top: 1px solid var(--line); background: none; color: var(--ink); text-align: left; position: relative; cursor: pointer;
  }
  .card > :first-child { border-top: 0; }
  .txt { flex: 1; min-width: 0; }
  .row b, .block > b { display: block; font-weight: 500; font-size: 16px; }
  .shu { color: var(--shu); }
  small { display: block; font-size: 13px; line-height: 1.4; color: var(--mute); margin-top: 2px; }
  .val { white-space: nowrap; color: var(--mute); font-size: 15px; text-align: right; max-width: 48%; overflow: hidden; text-overflow: ellipsis; }
  .val.mod { color: var(--shu); }
  .chev { display: inline-flex; color: var(--mute); }
  .row select { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; font-size: 16px; cursor: pointer; }
  .row:focus-within:has(select) { outline: 2px solid var(--shu); outline-offset: -2px; }
  .sw { width: 52px; height: 32px; border-radius: 16px; background: var(--off); flex: none; position: relative; transition: background 0.18s; }
  .sw::after {
    content: ''; position: absolute; top: 3px; left: 3px; width: 26px; height: 26px; border-radius: 13px; background: #fbf8f1;
    box-shadow: 0 1px 3px #0006; transition: transform 0.18s;
  }
  [aria-checked='true'] > .sw { background: var(--seal); }
  [aria-checked='true'] > .sw::after { transform: translateX(20px); }
  .note { font-size: 14px; color: var(--mute); margin: 8px 4px 0; }
  .note.first { margin: 0 2px; }
  dl { display: grid; grid-template-columns: 1fr auto; gap: 8px 12px; margin: 0; padding: 16px; font-size: 14px; color: var(--ink2); }
  dd { margin: 0; color: var(--ink); text-align: right; font-variant-numeric: tabular-nums; max-width: 60vw; overflow-wrap: anywhere; }
  .exp { display: grid; padding: 0 16px 16px; }
  .exp .btn { width: 100%; }
  .block { padding: 12px 16px 14px; border-top: 1px solid var(--line); }
  .last { margin: 4px 0 0; white-space: pre-wrap; font: 16px/1.7 var(--jp); color: var(--ink2); }
  :focus-visible { outline: 2px solid var(--shu); outline-offset: 2px; }
</style>
