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

  let { w, onkanji }: { w: WordRef; onkanji: (ch: string) => void } = $props()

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
    <h2 lang="ja">{w.word}</h2>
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

{#if canSpeak()}
  <div class="actions">
    <button type="button" class="btn ghost" onclick={() => speak(w.reading || w.word)}><Icon name="speaker" size={20} /> Écouter</button>
  </div>
{/if}

{#if chars.length}
  <div class="sep"><span class="lbl">{chars.length === 1 ? 'Son kanji' : `Ses ${chars.length} kanji`}</span><span class="line"></span></div>
  {#each chars as ch (ch)}
    <button type="button" class="kanji card" onclick={() => onkanji(ch)}>
      <KanjiTile {ch} />
      <span class="body">
        <span class="mean">{infos[ch]?.m?.slice(0, 3).join(', ') ?? (infos[ch] === null ? 'kanji rare' : '…')}</span>
        {#if infos[ch]?.on?.length}<span class="rd"><b>音</b> <span lang="ja">{infos[ch]!.on!.slice(0, 3).join('、')}</span></span>{/if}
        {#if infos[ch]?.kun?.length}
          <span class="rd"><b>訓</b> <span lang="ja">{#each infos[ch]!.kun!.slice(0, 3) as r, i (i)}{i ? '、' : ''}{splitKun(r).stem}<span class="oku">{splitKun(r).oku}</span>{/each}</span></span>
        {/if}
        <span class="foot">{infos[ch]?.s ? `${infos[ch]!.s} traits` : ''}<span class="more">Fiche complète <Icon name="chevron" size={14} /></span></span>
      </span>
      <Stamp level={kanjiLevel(ch)} size={34} />
    </button>
  {/each}
  {#if failed}<p class="small error">{failed}</p>{/if}
{/if}

<style>
  .head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
  .reading { margin: 0; font-size: 16px; letter-spacing: 0.12em; color: var(--shu); }
  h2 { margin: 2px 0 0; font: 800 48px/1.1 var(--jp); word-break: break-all; }
  .senses { margin: 14px 0 0; padding-left: 22px; font-size: 16px; line-height: 1.45; color: var(--ink2); }
  .senses li { margin: 3px 0; }
  .senses.single { list-style: none; padding-left: 0; }
  .actions { display: flex; gap: 10px; margin: 18px 0 4px; }
  .actions .btn { flex: 1 1 0; }
  .sep { display: flex; align-items: center; gap: 10px; margin: 22px 0 12px; }
  .sep .line { flex: 1; height: 1px; background: var(--line); }
  .kanji {
    width: 100%; display: flex; align-items: flex-start; gap: 14px; padding: 14px; margin-bottom: 10px; border: 0;
    border-radius: 16px; text-align: left; color: var(--ink);
  }
  .body { flex: 1 1 auto; display: flex; flex-direction: column; gap: 3px; }
  .mean { font-size: 16px; font-weight: 700; }
  .rd { font-size: 13px; color: var(--ink2); }
  .rd b { color: var(--shu); font-family: var(--jp); margin-right: 2px; }
  .oku { color: var(--mute); }
  .foot { display: flex; justify-content: space-between; align-items: center; margin-top: 4px; font-size: 12px; color: var(--mute); }
  .more { display: inline-flex; align-items: center; gap: 2px; color: var(--shu); font-weight: 700; font-size: 13px; }
</style>
