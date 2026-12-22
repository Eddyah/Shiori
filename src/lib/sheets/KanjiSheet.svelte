<script lang="ts">
  // Full kanji sheet (mockup « Écrans de l'app »; cream paper card with the
  // JLPT bookmark, validated on 2026-12-22): meanings, strokes,
  // radical, school grade, JLPT, on and kun readings with their sound, stroke
  // order (KanjiVG) with an « Animer » button, and common words with it.
  import Icon from '../Icon.svelte'
  import Bookmark from './Bookmark.svelte'
  import Seal from './Seal.svelte'
  import KanjiTile from './KanjiTile.svelte'
  import Strokes from './Strokes.svelte'
  import { splitKun } from './kun'
  import type { WordRef } from '../sheets'
  import { gradeLabel, kanjiInfo, kanjiLevel, type KanjiInfo } from '../../kanji'
  import { lookupEntry } from '../../dict'
  import { kataToHira } from '../../kana'
  import { canSpeak, speak } from '../speak'
  import AddKanji from './AddKanji.svelte'
  import CopyIcon from '../CopyIcon.svelte'
  import { copyText } from '../../copy'
  import SeePage from './SeePage.svelte'
  import type { SeenPage } from '../../pages'
  import { myKanji, myWords, wordsOfKanji } from '../../mywords'
  import { mastery, withWords } from '../../quiz'

  let { ch, from, context, book, scan, onword, onpages }: { ch: string; from?: string; context?: string; book?: string; scan?: string; onword: (w: WordRef) => void; onpages?: (pages: SeenPage[]) => void } = $props()

  let k = $state<KanjiInfo | null | undefined>(undefined)
  let error = $state('')
  let animate = $state(0)
  $effect(() => {
    const c = ch
    k = undefined
    error = ''
    animate = 0
    kanjiInfo(c)
      .then((i) => { if (c === ch) k = i })
      .catch((e) => (error = e instanceof Error ? e.message : String(e)))
  })

  const facts = $derived(
    [k?.s ? `${k.s} trait${k.s > 1 ? 's' : ''}` : '', k?.r && k.r !== ch ? `clé ${k.r}` : k?.r ? 'est une clé' : '', gradeLabel(k?.g)]
      .filter(Boolean)
      .join(' · '),
  )
  const level = $derived(kanjiLevel(ch))
  const saved = $derived($myKanji.get(ch))
  const mastered = $derived(!!saved && mastery({ kind: 'kanji', k: withWords(saved, wordsOfKanji(ch, $myWords.values())) }) === 1)
  // Spoken readings: on'yomi in hiragana, kun'yomi without the dot and dash.
  const sayOn = () => speak((k?.on ?? []).map(kataToHira).join('、'))
  const sayKun = () => speak((k?.kun ?? []).map((r) => r.replace(/[.-]/g, '')).join('、'))

  async function openWord(word: string, reading: string, sense: string) {
    let senses = [sense]
    try {
      const e = await lookupEntry(word, reading)
      if (e?.senses.length) senses = e.senses
    } catch {
      // the short sense from the kanji data is enough
    }
    onword({ word, reading, senses })
  }
</script>

<div class="hero paper">
  {#if level}<div class="level"><Bookmark {level} /></div>{/if}
  <button type="button" class="round copy" aria-label="Copier le kanji" onclick={() => copyText(ch)}><CopyIcon text={ch} size={20} /></button>
  <KanjiTile {ch} size={196} paths={k?.p ?? []} {animate} look="bare" />
  {#if mastered}<div class="seal"><Seal size={42} /></div>{/if}
  <p class="mean">{k?.m?.slice(0, 4).join(', ') ?? (k === null ? 'Kanji rare, absent de KANJIDIC2' : '…')}</p>
  {#if facts}<p class="facts">{facts}</p>{/if}
</div>
{#if k !== undefined}<div class="addrow"><AddKanji {ch} info={k} {from} {context} {book} {scan} /></div>{/if}
{#if saved && onpages}<SeePage item={saved} {onpages} />{/if}
{#if error}<p class="small error">{error}</p>{/if}

{#if k?.on?.length}
  <div class="row">
    <span class="badge" lang="ja">音</span>
    <span class="rds" lang="ja">{k.on.join('、')}</span>
    {#if canSpeak()}<button type="button" class="round sm" aria-label="Écouter les lectures on" onclick={sayOn}><Icon name="speaker" size={18} /></button>{/if}
  </div>
{/if}
{#if k?.kun?.length}
  <div class="row">
    <span class="badge" lang="ja">訓</span>
    <span class="rds" lang="ja">{#each k.kun as r, i (i)}{i ? '、' : ''}{splitKun(r).stem}<span class="oku">{splitKun(r).oku}</span>{/each}</span>
    {#if canSpeak()}<button type="button" class="round sm" aria-label="Écouter les lectures kun" onclick={sayKun}><Icon name="speaker" size={18} /></button>{/if}
  </div>
{/if}

{#if k?.p?.length}
  <div class="sep">
    <span class="lbl">Ordre des traits</span><span class="line"></span>
    <button type="button" class="chip edge" onclick={() => animate++}><Icon name="play" size={12} /> Animer</button>
  </div>
  <Strokes paths={k.p} />
{/if}

{#if k?.w?.length}
  <div class="sep"><span class="lbl">Mots avec <span lang="ja">{ch}</span></span><span class="line"></span></div>
  <ul class="words">
    {#each k.w as [word, reading, sense] (word)}
      <li>
        <button type="button" onclick={() => openWord(word, reading, sense)}>
          <span class="w" lang="ja">{word}</span>
          <span class="r" lang="ja">{reading}</span>
          <span class="s" lang="en">{sense}</span>
          <Icon name="chevron" size={16} />
        </button>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .hero {
    position: relative; display: flex; flex-direction: column; align-items: center; margin-top: 12px; padding: 16px; border-radius: 5px;
    text-align: center; box-shadow: 0 5px 14px rgba(0, 0, 0, 0.35);
  }
  /* Slipped into the card: sticks out at the top. */
  .level { position: absolute; z-index: 1; top: -9px; right: 18px; }
  /* On the cream paper of both themes. */
  .copy { position: absolute; top: 12px; left: 12px; width: 42px; height: 42px; background: rgba(30, 27, 24, 0.08); color: var(--p-ink2); box-shadow: none; }
  .seal { position: absolute; top: 146px; right: 20px; }
  .mean { margin: 12px 0 0; font-size: 20px; font-weight: 700; line-height: 1.3; }
  .facts { margin: 4px 0 0; color: var(--p-ink2); font: 400 15.5px/1.38 var(--ui); }
  .addrow { display: grid; margin-top: 12px; }
  .addrow :global(.add) { height: 50px; justify-content: center; font-size: 20px; }
  .row { display: flex; align-items: center; gap: 12px; margin-top: 14px; }
  .badge {
    flex: none; width: 26px; height: 26px; border-radius: 6px; display: inline-flex; align-items: center; justify-content: center;
    background: var(--seal); color: var(--on-seal); font-size: 15px;
  }
  .rds { flex: 1 1 auto; font-size: 17px; line-height: 1.5; }
  .oku { color: var(--mute); }
  .round.sm { width: 36px; height: 36px; }
  .sep { display: flex; align-items: center; gap: 10px; margin: 24px 0 12px; }
  .sep .line { flex: 1; height: 1px; background: var(--line); }
  .chip {
    display: inline-flex; align-items: center; gap: 6px; height: 38px; padding: 0 14px; color: var(--ink); font: 400 17px/1 var(--head);
  }
  .words { list-style: none; margin: 0; padding: 0; }
  .words button {
    width: 100%; display: grid; grid-template-columns: auto 1fr auto; grid-template-areas: 'w r c' 's s c'; align-items: baseline;
    column-gap: 10px; padding: 10px 2px; border: 0; border-bottom: 1px solid var(--line); background: none; color: var(--ink); text-align: left;
  }
  .w { grid-area: w; font: 700 19px var(--jp); }
  .r { grid-area: r; font-size: 14px; color: var(--shu); }
  .s { grid-area: s; font-size: 14px; color: var(--ink2); }
  .words :global(svg) { grid-area: c; align-self: center; color: var(--mute); }
</style>
