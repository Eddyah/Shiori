<script lang="ts">
  // Correcting a misread character (mockup « Correction v2 », option A, chosen
  // by the user on 2026-12-22), opened by the pencil of the panel: the page
  // beside the text, the signs the reader hesitated on, typing, taking a
  // character off, another reading of the word, or the whole text typed again.
  // Then, if a word of the Carnet came from the misreading, what to do with it.
  // What it changes on the page: scanner.ts, « Correcting a misread character ».
  import BottomSheet from '../lib/BottomSheet.svelte'
  import Icon from '../lib/Icon.svelte'
  import { hasKanji, kataToHira } from '../kana'
  import type { FixApi, FixDone, FixReading, FixView, FixWord } from './bridge'
  import { cellsOf } from './fix'

  let { api, first, ondone, onclose }: { api: FixApi; first: FixView; ondone: (message: string, undo: () => Promise<void>) => void; onclose: () => void } = $props()

  // svelte-ignore state_referenced_locally
  let view = $state.raw(first)
  // svelte-ignore state_referenced_locally
  let cells = $state(first.chars.map((x) => x.c))
  let at = $state<number | null>(null)
  let tab = $state<'sign' | 'reading'>('sign')
  let typed = $state('')
  let others = $state.raw<string[] | null>(null)
  let word = $state.raw<FixWord | null>(null)
  let looking = $state(false)
  let readings = $state.raw<FixReading[]>([])
  let chosen = $state.raw<{ w: FixWord; r: FixReading } | null>(null)
  let whole = $state(false)
  let text = $state('')
  let saving = $state(false)
  let failed = $state(false)
  let done = $state.raw<FixDone | null>(null)

  const was = $derived(at === null ? '' : view.chars[at].c)
  const now = $derived(at === null ? '' : cells[at])
  const plain = $derived(view.chars.map((x) => x.c))
  const retyped = $derived(text.replace(/\n/g, ''))
  const changed = $derived(whole ? retyped !== plain.join('') : !!chosen || cells.some((c, k) => c !== plain[k]))
  const name = $derived(view.kind === 'Phrase' ? 'phrase' : 'bulle')

  function show(v: FixView | null) {
    if (!v) return
    view = v
    cells = v.chars.map((x) => x.c)
    at = null
    chosen = null
  }
  function touch(k: number) {
    at = k
    typed = ''
    if (!hasKanji(cells[k])) tab = 'sign'
    others = null
    void api.others(k).then((list) => {
      if (at === k) others = list
    })
  }
  function set(c: string) {
    if (at === null) return
    cells[at] = c
    // A reading was chosen for the word as it was.
    chosen = null
    if (tab === 'reading' && !hasKanji(c)) tab = 'sign'
  }
  const pick = (c: string) => {
    typed = ''
    set(now === c ? was : c)
  }

  // The word that character makes, as it now stands.
  $effect(() => {
    const k = at
    const list = [...cells]
    if (k === null || !list[k]) {
      word = null
      return
    }
    looking = true
    let stale = false
    void api
      .word(list, k)
      .catch(() => null)
      .then(async (w) => {
        const rs = w ? await api.readings(w).catch(() => []) : []
        if (stale) return
        word = w
        readings = rs
        looking = false
      })
    return () => (stale = true)
  })
  const said = $derived(chosen?.r.said ?? word?.reading ?? '')
  function choose(r: FixReading) {
    if (!word) return
    chosen = kataToHira(r.said) === kataToHira(word.reading) ? null : { w: word, r }
  }

  let canvas = $state<HTMLCanvasElement>()
  $effect(() => {
    void view
    if (canvas) api.crop(canvas, whole ? null : at)
  })

  function retype() {
    text = view.chars.map((x, k) => (x.br ? '\n' : '') + cells[k]).join('')
    whole = true
  }

  async function save() {
    if (!changed || saving) return
    saving = true
    failed = false
    const d = await api.save(whole ? cellsOf(plain, [...retyped]) : [...cells], whole ? null : chosen).catch(() => null)
    saving = false
    if (!d) return (failed = true)
    const message = whole ? 'Phrase corrigée.' : d.message
    if (d.gone.length) done = { ...d, message }
    else {
      ondone(message, d.undo)
      onclose()
    }
  }
  // The Carnet: nothing changes there unless asked.
  async function swap() {
    if (!done || saving) return
    saving = true
    await done.replace()
    ondone(`${done.message} Carnet mis à jour.`, done.undo)
    onclose()
  }
  function close() {
    if (done) ondone(done.message, done.undo)
    onclose()
  }
  const short = (s: string) => s.split(/[;(]/)[0].trim()
  const canSwap = $derived(!!done?.gone.some((g) => g.now && !g.have))
  const one = $derived(done?.gone.length === 1 ? done.gone[0] : null)
</script>

{#snippet arrows()}
  <div class="nav">
    <button type="button" aria-label={`${view.kind} précédente`} disabled={view.index === 0 || changed} onclick={() => show(api.go(-1))}><Icon name="back" size={20} /></button>
    {view.kind}
    {view.index + 1} / {view.total}
    <button type="button" aria-label={`${view.kind} suivante`} disabled={view.index >= view.total - 1 || changed} onclick={() => show(api.go(1))}><Icon name="chevron" size={20} /></button>
  </div>
{/snippet}

{#snippet foot()}
  {#if done}
    <div class="col">
      <button type="button" class="btn seal" disabled={saving} onclick={swap}>
        {#if !one}{canSwap ? 'Tout remplacer' : 'Tout retirer'}{:else if canSwap}Remplacer par {one.now?.text}{:else}Retirer {one.old.text}{/if}
      </button>
      <button type="button" class="btn" onclick={close}>{one ? `Garder ${one.old.text}` : 'Garder comme avant'}</button>
    </div>
  {:else}
    <div class="ft">
      {#if whole}
        <button type="button" class="btn" onclick={() => (whole = false)}>Retour</button>
      {:else}
        <button type="button" class="btn" onclick={close}>Annuler</button>
      {/if}
      <button type="button" class="btn seal" disabled={!changed || saving} onclick={save}>Corriger</button>
    </div>
  {/if}
{/snippet}

<BottomSheet
  title={done ? 'Et dans ton carnet\u00a0?' : whole ? `Retaper la ${name}` : 'Corriger'}
  typing
  tools={done || whole || view.total < 2 ? undefined : arrows}
  {foot}
  onclose={close}
>
  {#if done}
    <p class="tx">Tu avais ajouté {#each done.gone as g, i (g)}{i ? (i === done.gone.length - 1 ? ' et ' : ', ') : ''}<span lang="ja">{g.old.text}</span>{/each} depuis cette {name}.</p>
    {#each done.gone as g (g)}
      <div class="pair">
        <div class="pc paper old"><i lang="ja">{g.old.reading}</i><b lang="ja" class={{ long: g.old.text.length > 3 }}>{g.old.text}</b><small lang="en">{short(g.old.sense)}</small></div>
        {#if g.now}
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6" /></svg>
          <div class="pc paper"><i lang="ja">{g.now.reading}</i><b lang="ja" class={{ long: g.now.text.length > 3 }}>{g.now.text}</b><small lang="en">{short(g.now.sense)}</small></div>
        {/if}
      </div>
      {#if !g.now}<p class="tx">Aucun mot connu pour le remplacer.</p>{:else if g.have}<p class="tx"><span lang="ja">{g.now.text}</span> y est déjà, avec ta maîtrise.</p>{/if}
    {/each}
    {#if canSwap}<p class="tx">{#if one}<span lang="ja">{one.now?.text}</span> repart{:else}Ce qui est remplacé repart{/if} à «&nbsp;nouveau&nbsp;» au quiz.</p>{/if}
  {:else}
    <div class="look">
      <canvas class="crop" bind:this={canvas} aria-label="Agrandissement de la page"></canvas>
      <div class="say">
        {#if whole}
          <p>Utile si l’app a sauté un caractère.</p>
          <textarea class="field" lang="ja" aria-label={`${view.kind} corrigée`} autocomplete="off" spellcheck="false" bind:value={text}></textarea>
        {:else}
          <p>{at === null ? 'Touche le caractère mal lu.' : 'Compare avec la page.'}</p>
          <!-- A long sentence scrolls here, the page staying in view. -->
          <div
            class="signs"
            lang="ja"
            role="group"
            aria-label="Caractères lus"
            ontouchstart={(e) => {
              if (e.currentTarget.scrollHeight > e.currentTarget.clientHeight + 2) e.stopPropagation()
            }}
          >
            {#each view.chars as x, k (k)}
              {#if x.br && k}<i></i>{/if}
              <button type="button" class={{ on: k === at, new: cells[k] !== x.c && cells[k], gone: !cells[k] }} aria-pressed={k === at} onclick={() => touch(k)}>{cells[k] || x.c}</button>
            {/each}
          </div>
        {/if}
      </div>
    </div>

    {#if !whole}
      {#if at !== null}
        <div class="seg" role="radiogroup" aria-label="Quoi corriger">
          <button type="button" role="radio" aria-checked={tab === 'sign'} onclick={() => (tab = 'sign')}>Le caractère</button>
          <button type="button" role="radio" aria-checked={tab === 'reading'} disabled={!hasKanji(now)} onclick={() => (tab = 'reading')}>Sa lecture</button>
        </div>
        {#if tab === 'sign'}
          <div class="others" lang="ja" aria-busy={!others}>
            {#each others ?? [] as c (c)}
              <button type="button" class="paper" aria-pressed={now === c} onclick={() => pick(c)}>{c}</button>
            {/each}
          </div>
          <div class="or">
            <input class="field" lang="ja" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Ou tape le bon" aria-label="Ou tape le bon" bind:value={typed} oninput={() => set(typed.trim() || was)} />
            <button
              type="button"
              class="label"
              onclick={() => {
                typed = ''
                set(now ? '' : was)
              }}>{now ? 'Effacer' : 'Remettre'}</button
            >
          </div>
        {:else if word && readings.length}
          <div class="readings" lang="ja">
            {#each readings as r (r.said)}
              <button type="button" aria-pressed={kataToHira(said) === kataToHira(r.said)} onclick={() => choose(r)}>{word.word} ({r.said})</button>
            {/each}
          </div>
          {#if readings.length < 2}<p class="tx">Le dictionnaire ne connaît que cette lecture.</p>{/if}
        {:else if !looking}
          <p class="tx">Pas de lecture connue pour ce caractère.</p>
        {/if}
        <div class="res" aria-live="polite">
          {#if !now}
            <span>Le caractère <b lang="ja">{was}</b> sera effacé.</span>
          {:else if word}
            <span><b lang="ja">{word.word}</b> <span lang="ja">({said})</span>&nbsp;: <span lang="en">{chosen?.r.sense ?? word.sense}</span></span>
          {:else if !looking}
            <span>{hasKanji(now) ? 'Aucun mot trouvé avec ce caractère.' : 'Pas de kanji ici, donc pas de sens à afficher.'}</span>
          {/if}
        </div>
      {/if}
      <button type="button" class="whole" onclick={retype}>Il en manque un&nbsp;? Retaper la {name}</button>
    {/if}
    {#if failed}<p class="tx" role="alert">La page a changé entre-temps, rien n’a été corrigé.</p>{/if}
  {/if}
</BottomSheet>

<style>
  .nav { display: flex; align-items: center; gap: 2px; font: 400 18px/1.2 var(--head); color: var(--ink2); white-space: nowrap; }
  .nav button { width: 40px; height: 44px; padding: 0; border: 0; background: none; color: var(--shu); display: grid; place-items: center; }
  .nav button:disabled { opacity: 0.3; }
  .look { display: flex; gap: 14px; align-items: flex-start; }
  .crop { flex: none; width: 118px; height: 212px; border-radius: 4px; background: #fff; box-shadow: 0 0 0 1px var(--line), 0 3px 10px rgba(0, 0, 0, 0.35); }
  .say { flex: 1; min-width: 0; }
  .say p { margin: 0 0 6px; font: 400 16px/1.35 var(--ui); color: var(--ink2); }
  .signs { display: flex; flex-wrap: wrap; gap: 5px; max-height: 230px; overflow-y: auto; overscroll-behavior: contain; }
  .signs i { flex-basis: 100%; height: 0; }
  .signs button { width: 44px; height: 46px; padding: 0; border: 0; border-radius: 3px; background: var(--card); box-shadow: inset 0 0 0 1px var(--line); color: var(--ink); font: 700 24px/1 var(--jp); white-space: nowrap; overflow: hidden; }
  .signs .on { box-shadow: inset 0 0 0 2.5px var(--shu); }
  .signs .new { color: var(--ok); }
  .signs .gone { color: var(--mute); text-decoration: line-through; }
  textarea { display: block; width: 100%; min-height: 176px; padding: 10px 14px; font: 700 21px/1.6 var(--jp); resize: none; }
  .seg { margin: 14px 0 10px; }
  .seg button { min-height: 44px; }
  .others { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 7px; min-height: 58px; }
  .others button { height: 58px; padding: 0; border: 0; border-radius: 3px; font: 700 30px/1 var(--jp); box-shadow: 0 0 0 1px var(--line); }
  .others [aria-pressed='true'] { box-shadow: 0 0 0 3px var(--ok); }
  .or { display: flex; gap: 8px; margin-top: 10px; }
  .or input { flex: 1; min-width: 0; height: 46px; padding: 0 14px; font: 400 17px/1.3 var(--ui); }
  .or .label { flex: none; min-height: 46px; padding: 0 14px; font-size: 18px; }
  .readings { display: grid; gap: 7px; }
  .readings button { min-height: 48px; padding: 0 14px; border: 0; border-radius: 3px; text-align: left; background: var(--card); box-shadow: inset 0 0 0 1px var(--line); color: var(--ink); font: 700 19px/1.3 var(--jp); }
  .readings [aria-pressed='true'] { box-shadow: inset 0 0 0 2.5px var(--ok); }
  .res { min-height: 58px; margin-top: 10px; padding: 8px 14px; border-radius: 4px; background: var(--card); font: 400 16px/1.4 var(--ui); color: var(--ink2); display: flex; align-items: center; }
  .res b { font: 700 19px/1.3 var(--jp); color: var(--ink); }
  .whole { display: block; min-height: 44px; margin: 6px auto -6px; padding: 0 4px; border: 0; background: none; color: var(--shu); font: 400 18px/1.3 var(--head); }
  .ft { display: flex; gap: 10px; }
  .ft .btn { flex: none; min-height: 50px; }
  .ft .seal { flex: 1; white-space: nowrap; }
  .tx { margin: 8px 2px 10px; font: 400 16.5px/1.45 var(--ui); color: var(--ink2); }
  .pair { display: flex; align-items: center; justify-content: center; gap: 12px; margin: 8px 0 14px; }
  .pc { flex: 1; max-width: 150px; padding: 14px 6px 12px; border-radius: 3px; text-align: center; box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35); }
  .pc b { display: block; font: 800 34px/1.15 var(--jp); }
  .pc b.long { font-size: 24px; line-height: 1.6; }
  .pc i { display: block; min-height: 1.4em; font: 400 15px/1.4 var(--jp); color: #8a3024; }
  .pc small { display: block; margin-top: 4px; font: 400 15px/1.3 var(--ui); }
  .pc.old { opacity: 0.62; }
  .pc.old b { text-decoration: line-through; text-decoration-thickness: 2px; }
  .col { display: grid; gap: 9px; }
  .col .btn { width: 100%; }
  @media (max-width: 380px) {
    .crop { width: 100px; height: 180px; }
    .look { gap: 10px; }
    .signs button { width: 40px; }
    .ft .btn { padding: 0 12px; font-size: 18px; }
    .others button { height: 52px; font-size: 26px; }
    .others { min-height: 52px; }
    .whole { font-size: 17px; }
  }
</style>
