<script lang="ts">
  // Mes mots (mockup « Écrans de l'app », validated 2026-12-20): two tabs,
  // Mots and Kanji, a search on the word, its reading or its English meaning,
  // filters « À réviser » and JLPT level. Touching a line opens its sheet.
  import Icon from '../lib/Icon.svelte'
  import Stamp from '../lib/sheets/Stamp.svelte'
  import KanjiTile from '../lib/sheets/KanjiTile.svelte'
  import { openWordSheet, sheets } from '../lib/sheets'
  import { cardStatus, loadMyWords, myKanji, myWords, storeError, type MyKanji, type MyWord } from '../mywords'
  import { kataToHira } from '../kana'
  import { todayQueue } from '../review'
  import { settings } from '../lib/settings'

  let { onsettings, onreview }: { onsettings: () => void; onreview: () => void } = $props()

  let tab = $state<'words' | 'kanji'>('words')
  let query = $state('')
  let filter = $state<'all' | 'due' | 1 | 2 | 3 | 4 | 5>('all')
  void loadMyWords()

  const now = Date.now()
  const words = $derived([...$myWords.values()].sort((a, b) => b.added - a.added))
  const kanji = $derived([...$myKanji.values()].sort((a, b) => b.added - a.added))
  const dueWords = $derived(words.filter((w) => cardStatus(w.card, now).due).length)
  const dueKanji = $derived(kanji.filter((k) => cardStatus(k.card, now).due).length)
  // Today's reviews (new cards within the daily limit).
  const today = $derived(todayQueue(words, kanji, $settings.newPerDay, now).length)

  // Search in kana too: katakana typed or read match their hiragana.
  const norm = (s: string) => kataToHira(s.trim().toLowerCase())
  const q = $derived(norm(query))
  const keep = (level: number | null, card: MyWord['card']) =>
    filter === 'all' ? true : filter === 'due' ? cardStatus(card, now).due : level === filter
  const shownWords = $derived(
    words.filter((w) => keep(w.level, w.card) && (!q || norm(w.word).includes(q) || norm(w.reading).includes(q) || w.senses.some((s) => s.toLowerCase().includes(q)))),
  )
  const shownKanji = $derived(
    kanji.filter(
      (k) =>
        keep(k.level, k.card) &&
        (!q || k.ch === query.trim() || [...k.on, ...k.kun].some((r) => norm(r).replace(/[.-]/g, '').includes(q)) || k.meanings.some((m) => m.toLowerCase().includes(q))),
    ),
  )
  const due = $derived(tab === 'words' ? dueWords : dueKanji)

  const openWord = (w: MyWord) => openWordSheet({ word: w.word, reading: w.reading, senses: w.senses, context: w.context })
  const openKanji = (k: MyKanji) => sheets.set([{ kind: 'kanji', ch: k.ch, from: k.from }])
  const LEVELS = [5, 4, 3, 2, 1] as const
</script>

<section class={['screen', { 'has-banner': today }]} aria-labelledby="words-title">
  <div class="screen-head">
    <div>
      <h2 id="words-title">Mes mots</h2>
      <div class="sub">
        {#if today}{today} à réviser aujourd’hui{:else}Gardés sur ce téléphone uniquement{/if}
      </div>
    </div>
    <button type="button" class="round" aria-label="Réglages" onclick={onsettings}><Icon name="gear" /></button>
  </div>

  <div class="tabs" role="tablist">
    <button type="button" role="tab" aria-selected={tab === 'words'} onclick={() => (tab = 'words')}>Mots · {words.length}</button>
    <button type="button" role="tab" aria-selected={tab === 'kanji'} onclick={() => (tab = 'kanji')}>Kanji · {kanji.length}</button>
  </div>

  <label class="search">
    <Icon name="search" size={18} />
    <input type="search" bind:value={query} placeholder={tab === 'words' ? 'Mot, lecture ou sens anglais' : 'Kanji, lecture ou sens anglais'} autocomplete="off" autocapitalize="off" spellcheck="false" />
  </label>

  <div class="chips">
    <button type="button" class={{ on: filter === 'all' }} onclick={() => (filter = 'all')}>Tous</button>
    <button type="button" class={{ on: filter === 'due' }} onclick={() => (filter = 'due')}>À réviser · {due}</button>
    {#each LEVELS as l (l)}
      <button type="button" class={{ on: filter === l }} onclick={() => (filter = l)}>N{l}</button>
    {/each}
  </div>

  {#if $storeError}<p class="small error">{$storeError}</p>{/if}

  {#if tab === 'words'}
    {#if !words.length}
      <div class="card empty">
        <p><b>Aucun mot pour l’instant.</b></p>
        <p>Dans le panneau du bas du Scanner, touche un mot pour ouvrir sa fiche, puis « Ajouter à mes mots ». Il garde la phrase où tu l’as trouvé.</p>
      </div>
    {:else if !shownWords.length}
      <p class="none">Aucun mot ne correspond.</p>
    {:else}
      <ul class="card list">
        {#each shownWords as w (w.id)}
          <li>
            <button type="button" onclick={() => openWord(w)}>
              <span class="main">
                <span class="head"><span class="w" lang="ja">{w.word}</span><span class="r" lang="ja">{w.reading}</span></span>
                <span class="s" lang="en">{w.senses[0] ?? ''}</span>
              </span>
              {@render side(w.level, cardStatus(w.card, now))}
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  {:else if !kanji.length}
    <div class="card empty">
      <p><b>Aucun kanji pour l’instant.</b></p>
      <p>Sur la fiche d’un mot, chaque kanji a un bouton « Ajouter ».</p>
    </div>
  {:else if !shownKanji.length}
    <p class="none">Aucun kanji ne correspond.</p>
  {:else}
    <ul class="card list">
      {#each shownKanji as k (k.ch)}
        <li>
          <button type="button" onclick={() => openKanji(k)}>
            <KanjiTile ch={k.ch} size={48} />
            <span class="main">
              <span class="r" lang="ja">{[...k.on.slice(0, 2), ...k.kun.slice(0, 2).map((r) => r.replace(/[.-]/g, ''))].join('、')}</span>
              <span class="s" lang="en">{k.meanings.slice(0, 3).join(', ')}</span>
            </span>
            {@render side(k.level, cardStatus(k.card, now))}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</section>

{#if today}
  <div class="banner">
    <span><b>{today} carte{today > 1 ? 's' : ''} à réviser</b><br /><small>environ {Math.max(1, Math.round((today * 10) / 60))} min</small></span>
    <button type="button" onclick={onreview}>Commencer</button>
  </div>
{/if}

{#snippet side(level: number | null, st: { label: string; due: boolean })}
  <span class="side">
    <Stamp {level} size={30} />
    <span class={['st', { due: st.due }]}>{st.label}</span>
  </span>
{/snippet}

<style>
  .has-banner { padding-bottom: calc(var(--tabbar-h) + 100px); }
  .tabs { display: flex; gap: 4px; padding: 4px; margin-bottom: 12px; border-radius: 12px; background: var(--deep); }
  .tabs button {
    flex: 1; height: 36px; border: 0; border-radius: 9px; background: transparent; color: var(--mute); font-size: 14px; font-weight: 700;
  }
  .tabs button[aria-selected='true'] { background: var(--card); color: var(--ink); }
  .search {
    display: flex; align-items: center; gap: 10px; height: 44px; padding: 0 14px; margin-bottom: 12px; border-radius: 12px;
    background: var(--card); color: var(--mute);
  }
  .search input { flex: 1; height: 100%; border: 0; background: none; color: var(--ink); font-size: 16px; outline: none; }
  .search input::placeholder { color: var(--mute); }
  .chips { display: flex; gap: 8px; overflow-x: auto; margin: 0 -18px 14px; padding: 0 18px; scrollbar-width: none; }
  .chips::-webkit-scrollbar { display: none; }
  .chips button {
    flex: none; height: 34px; padding: 0 14px; border-radius: 17px; border: 0; background: var(--card); color: var(--ink);
    font-size: 13px; font-weight: 700;
  }
  .chips button.on { background: var(--strong); color: var(--on-strong); }
  .list { list-style: none; margin: 0; padding: 0; }
  .list li + li { border-top: 1px solid var(--line); }
  .list button {
    width: 100%; display: flex; align-items: center; gap: 12px; padding: 12px 14px; border: 0; background: none;
    color: var(--ink); text-align: left;
  }
  .main { flex: 1 1 auto; display: flex; flex-direction: column; gap: 2px; }
  .head { display: flex; align-items: center; gap: 8px; }
  .w { font: 800 23px/1.2 var(--jp); }
  .r { font: 700 13px var(--jp); color: var(--shu); }
  .s { font-size: 13px; color: var(--ink2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .side { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 5px; }
  .st { font-size: 11px; font-weight: 700; color: var(--mute); }
  .st.due { color: var(--shu); }
  .empty { padding: 18px; color: var(--ink2); font-size: 15px; }
  .empty p { margin: 0 0 8px; }
  .empty b { color: var(--ink); }
  .banner {
    position: fixed; z-index: 11; left: 14px; right: 14px; bottom: calc(var(--tabbar-h) + 10px); display: flex; align-items: center; gap: 12px;
    padding: 12px 12px 12px 16px; border-radius: 16px; background: var(--seal); color: var(--on-seal); box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  }
  .banner span { flex: 1; font-size: 14px; line-height: 1.35; }
  .banner small { opacity: 0.85; font-size: 13px; }
  .banner button { height: 40px; padding: 0 16px; border: 0; border-radius: 20px; background: var(--on-seal); color: var(--seal); font-weight: 700; }
  .none { margin: 18px 0; text-align: center; color: var(--mute); font-size: 14px; }
</style>
