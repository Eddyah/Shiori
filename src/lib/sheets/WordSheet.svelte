<script lang="ts">
  // Word sheet (mockup « Écrans de l'app », validated 2026-12-20): reading,
  // word, JLPT level, English senses (JMdict), Écouter, then its kanji as
  // tiles; touching one opens its full sheet.
  import Icon from '../Icon.svelte'
  import Stamp from './Stamp.svelte'
  import KanjiTile from './KanjiTile.svelte'
  import { splitKun } from './kun'
  import type { WordRef } from '../sheets'
  import { kanjiInfo, kanjiLevel, kanjiOf, type KanjiInfo } from '../../kanji'
  import { wordLevel } from '../../jlptWords'
  import { canSpeak, speak } from '../speak'
  import AddKanji from './AddKanji.svelte'
  import CopyIcon from '../CopyIcon.svelte'
  import { copyText } from '../../copy'
  import Examples from './Examples.svelte'
  import SeePage from './SeePage.svelte'
  import { myWords, saveWord, wordId } from '../../mywords'
  import { putBackWord, takeOutWord } from '../../removed'
  import type { SeenPage } from '../../pages'

  let { w, onkanji, onpages }: { w: WordRef; onkanji: (ch: string) => void; onpages?: (pages: SeenPage[]) => void } = $props()

  const id = $derived(wordId(w.word, w.reading))
  const mine = $derived($myWords.get(id))
  const saved = $derived(!!mine)
  async function toggle() {
    if (saved) return void takeOutWord(id)
    if (await putBackWord(id)) return
    const lv = level ?? (await wordLevel(w.word, w.reading).catch(() => null))
    await saveWord({ word: w.word, reading: w.reading, senses: w.senses, level: lv, context: w.context, book: w.book, scan: w.scan })
  }

  const chars = $derived(kanjiOf(w.word))
  let infos = $state<Record<string, KanjiInfo | null>>({})
  let level = $state<number | null>(null)
  let failed = $state('')

  $effect(() => {
    const word = w.word
    const reading = w.reading
    level = null
    void wordLevel(word, reading).then((l) => (level = l))
  })
  $effect(() => {
    const list = chars
    infos = {}
    failed = ''
    for (const ch of list) {
      kanjiInfo(ch)
        .then((i) => (infos = { ...infos, [ch]: i }))
        .catch((e) => (failed = e instanceof Error ? e.message : String(e)))
    }
  })
</script>

<div class="head">
  <div class="title">
    <p class="reading" lang="ja">{w.reading}</p>
    <div class="word">
      <h2 lang="ja">{w.word}</h2>
      <button type="button" class="round copy" aria-label="Copier le mot" onclick={() => copyText(w.word)}><CopyIcon text={w.word} size={20} /></button>
    </div>
  </div>
  <Stamp {level} />
</div>

{#if w.senses.length}
  <ol class={["senses", { single: w.senses.length === 1 }]} lang="en">
    {#each w.senses as s, i (i)}<li>{s}</li>{/each}
  </ol>
{:else}
  <p class="small">Pas dans le dictionnaire.</p>
{/if}

<div class="actions">
  {#if canSpeak()}
    <button type="button" class="btn ghost" onclick={() => speak(w.reading || w.word)}><Icon name="speaker" size={20} /> Écouter</button>
  {/if}
  {#if saved}
    <button type="button" class="btn ghost added" aria-pressed="true" onclick={toggle}><Icon name="check" size={18} /> Dans le carnet</button>
  {:else}
    <button type="button" class="btn seal" aria-pressed="false" onclick={toggle}><Icon name="bookmark" size={17} filled /> Ajouter au carnet</button>
  {/if}
</div>
{#if mine && onpages}<SeePage item={mine} {onpages} />{/if}

{#if chars.length}
  <div class="sep"><span class="lbl">{chars.length === 1 ? 'Son kanji' : `Ses ${chars.length} kanji`}</span><span class="line"></span></div>
  {#each chars as ch (ch)}
    <div class="kanji card">
      <button type="button" class="top" onclick={() => onkanji(ch)}>
        <KanjiTile {ch} />
        <span class="body">
          <span class="mean">{infos[ch]?.m?.slice(0, 3).join(', ') ?? (infos[ch] === null ? 'kanji rare' : '…')}</span>
          {#if infos[ch]?.on?.length}<span class="rd"><b>音</b> <span lang="ja">{infos[ch]!.on!.slice(0, 3).join('、')}</span></span>{/if}
          {#if infos[ch]?.kun?.length}
            <span class="rd"><b>訓</b> <span lang="ja">{#each infos[ch]!.kun!.slice(0, 3) as r, i (i)}{i ? '、' : ''}{splitKun(r).stem}<span class="oku">{splitKun(r).oku}</span>{/each}</span></span>
          {/if}
          {#if infos[ch]?.s}<span class="strokes">{infos[ch]!.s} traits</span>{/if}
        </span>
        <Stamp level={kanjiLevel(ch)} size={34} />
      </button>
      <div class="foot">
        <AddKanji {ch} info={infos[ch]} from={w.word} context={w.context} book={w.book} scan={w.scan} />
        <button type="button" class="more" onclick={() => onkanji(ch)}>Fiche complète <Icon name="chevron" size={14} /></button>
      </div>
    </div>
  {/each}
  <p class="hint">Les kanji ajoutés vont dans le carnet, onglet Kanji.</p>
  {#if failed}<p class="small error">{failed}</p>{/if}
{/if}

<Examples word={w.word} reading={w.reading} context={w.context} />

<style>
  .head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
  .reading { margin: 0; font-size: 16px; letter-spacing: 0.12em; color: var(--shu); }
  .word { display: flex; align-items: center; gap: 14px; }
  .copy { flex: none; width: 42px; height: 42px; }
  h2 { min-width: 0; margin: 2px 0 0; font: 800 48px/1.1 var(--jp); word-break: break-all; }
  .senses { margin: 14px 0 0; padding-left: 22px; font-size: 16px; line-height: 1.45; color: var(--ink2); }
  .senses li { margin: 3px 0; }
  .senses.single { list-style: none; padding-left: 0; }
  .actions { display: flex; gap: 10px; margin: 18px 0 4px; }
  .actions .btn { flex: 1 1 0; padding: 0 10px; white-space: nowrap; font-size: 19px; }
  @media (max-width: 400px) { .actions .btn { gap: 5px; padding: 0 6px; font-size: 16px; } }
  .sep { display: flex; align-items: center; gap: 10px; margin: 22px 0 12px; }
  .sep .line { flex: 1; height: 1px; background: var(--line); }
  .kanji { padding: 14px 14px 8px; margin-bottom: 10px; color: var(--ink); }
  .kanji .top {
    width: 100%; display: flex; align-items: flex-start; gap: 14px; padding: 0 0 10px; border: 0; background: none;
    text-align: left; color: inherit;
  }
  .strokes { margin-top: 4px; color: var(--mute); font: 400 15.5px/1.38 var(--ui); }
  .hint { margin: 4px 0 0; text-wrap: balance; text-align: center; color: var(--mute); font: 400 15.5px/1.38 var(--ui); }
  .body { flex: 1 1 auto; display: flex; flex-direction: column; gap: 3px; }
  .mean { font-size: 16px; font-weight: 700; }
  .rd { font-size: 14.5px; color: var(--ink2); }
  .rd b { color: var(--shu); font-family: var(--jp); margin-right: 2px; }
  .oku { color: var(--mute); }
  .foot { display: flex; justify-content: space-between; align-items: center; padding-top: 8px; border-top: 1px solid var(--line); }
  .more { display: inline-flex; align-items: center; gap: 2px; padding: 8px 0; border: 0; background: none; color: var(--shu); font: 400 18px/1.3 var(--head); }
</style>
