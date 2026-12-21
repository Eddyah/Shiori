<script lang="ts">
  // Historique (mockup « Écrans de l'app », validated 2026-12-20): search in
  // the scans, Exporter / Importer, scans by day with a thumbnail, their
  // first line and « Livre · 9 mots · 1 ajouté · 07:42 ». Touching a scan
  // reopens it on the Scanner (no new read). « Modifier » to erase some.
  import { onDestroy } from 'svelte'
  import Icon from '../lib/Icon.svelte'
  import { firstLine, historyError, loadScans, removeScans, scans, type ScanEntry } from '../history'
  import { loadMyWords, myWords } from '../mywords'
  import { exportBlob, exportName, exportSize, importFile, saveFile } from '../backup'
  import { kataToHira } from '../kana'

  let { onsettings, onopen }: { onsettings: () => void; onopen: (e: ScanEntry) => void } = $props()
  void loadScans()
  void loadMyWords()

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
  const shown = $derived(query.trim() ? $scans.filter((e) => norm(e.text.replace(/\n/g, '')).includes(norm(query))) : $scans)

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
  const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? 's' : ''}`
  function meta(e: ScanEntry) {
    const parts = [KIND[e.kind], e.kind === 'manga' ? plural(e.count, 'bulle') : plural(e.count, 'mot')]
    const a = addedFrom(e)
    if (a) parts.push(`${a} ajouté${a > 1 ? 's' : ''}`)
    parts.push(new Date(e.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }))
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

  const mb = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} Ko` : `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0).replace('.', ',')} Mo`)
  async function doExport(images: boolean) {
    busy = 'export'
    error = ''
    message = ''
    try {
      const blob = await exportBlob(images)
      const how = await saveFile(blob, exportName())
      if (how !== 'cancelled') {
        message = `Export prêt (${mb(blob.size)}) : ${$myWords.size} mots, ${$scans.length} scans${images ? ' avec leurs images' : ', miniatures seulement'}.`
        exporting = false
      }
    } catch (e) {
      error = `Export impossible : ${e instanceof Error ? e.message : String(e)}`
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
      const r = await importFile(file)
      const bits = [plural(r.words, 'mot'), `${r.kanji} kanji`, plural(r.scans, 'scan')]
      message = `Importé : ${bits.join(', ')}.${r.known ? ` ${plural(r.known, 'scan')} déjà là.` : ''}${r.settings ? ' Réglages repris.' : ''}`
    } catch (e) {
      error = `Import impossible : ${e instanceof Error ? e.message : String(e)}`
    } finally {
      busy = ''
    }
  }
</script>

<section class={['screen', { editing }]} aria-labelledby="history-title">
  <div class="screen-head">
    <div>
      <h2 id="history-title">Historique</h2>
      <div class="sub">Gardé sur ce téléphone uniquement</div>
    </div>
    <div class="head-btns">
      {#if $scans.length}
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
      <p>Un fichier avec tes mots, tes kanji, ta maîtrise, tes réglages et l’historique. Rien n’est envoyé : tu le ranges où tu veux (Fichiers, AirDrop…).</p>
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

  {#if !$scans.length}
    <div class="card empty">
      <p><b>Aucun scan pour l’instant.</b></p>
      <p>Chaque lecture (photo, image figée, ou caméra immobile sur une page) est gardée ici avec une image réduite. La toucher la rouvre avec ses furigana et ses mots, sans relire la page. Les 200 dernières sont gardées.</p>
    </div>
  {:else if !shown.length}
    <p class="none">Aucun scan ne contient « {query.trim()} ».</p>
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
              <img class="thumb" src={thumbUrl(e)} alt="" />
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
</section>

{#if editing}
  <div class="erase">
    <button type="button" class="btn ghost" onclick={() => erase($scans.map((e) => e.id))}>Tout effacer</button>
    <button type="button" class="btn seal" disabled={!picked.size} onclick={() => erase([...picked])}>Effacer{picked.size ? ` (${picked.size})` : ''}</button>
  </div>
{/if}

<style>
  .editing { padding-bottom: calc(var(--tabbar-h) + 90px); }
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
  .thumb { flex: none; width: 52px; height: 68px; border-radius: 6px; object-fit: cover; background: #e6e0d3; }
  .main { flex: 1 1 auto; display: flex; flex-direction: column; gap: 4px; }
  .t { font: 700 17px/1.3 var(--jp); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .m { font-size: 12px; line-height: 1.4; color: var(--mute); }
  .chev { flex: none; color: var(--mute); display: flex; }
  .empty { padding: 18px; color: var(--ink2); font-size: 15px; }
  .empty p { margin: 0 0 8px; }
  .empty b { color: var(--ink); }
  .none { margin: 18px 0; text-align: center; color: var(--mute); font-size: 14px; }
  .erase {
    position: fixed; z-index: 11; left: 14px; right: 14px; bottom: calc(var(--tabbar-h) + 10px); display: grid; grid-template-columns: 1fr 1fr; gap: 10px;
    padding: 10px; border-radius: 16px; background: var(--card); box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  }
</style>
