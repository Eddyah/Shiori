<script lang="ts">
  // Examples at the bottom of the word sheet (asked by the user on
  // 2026-12-21, plan validated): first the sentence or bubble where the word
  // was found, « Vu dans tes pages » (her wording), if it has 6 Japanese
  // signs or more; then up to 3 sentences of Tatoeba linked to the word's
  // senses (JMdict_e_examp, CC BY 2.0 FR), with their English. Furigana
  // always (whatever the reading settings), the word highlighted.
  import Sentence from './Sentence.svelte'
  import { lookupExamples } from '../../dict'
  import { japaneseCount } from '../../history'
  import { scanner } from '../../scan/bridge'
  import type { Token } from '../../protocol'

  let { word, reading, context }: { word: string; reading: string; context?: string } = $props()

  type Item = { own: boolean; text: string; tokens?: Token[]; from: number; to: number; en: string }
  let items = $state<Item[]>([])
  let tatoeba = $state(false)

  // Code-point range of `needle` in `text`, or of a token whose dictionary form is the word.
  function find(text: string, needles: string[], tokens: Token[] | undefined): [number, number] {
    for (const nd of needles) {
      const i = nd ? text.indexOf(nd) : -1
      if (i >= 0) {
        const a = [...text.slice(0, i)].length
        return [a, a + [...nd].length]
      }
    }
    const tk = tokens?.find((t) => t.base === word)
    return tk ? [tk.start, tk.start + [...tk.surface].length] : [-1, -1]
  }

  $effect(() => {
    const w = word
    const r = reading
    const own = (context ?? '').replace(/\s+/g, '')
    items = []
    tatoeba = false
    let live = true
    void (async () => {
      const ex = await lookupExamples(w, r).catch(() => [])
      const mine = japaneseCount(own) >= 6 && !ex.some((x) => x.ja === own) ? own : ''
      const texts = [...(mine ? [mine] : []), ...ex.map((x) => x.ja)]
      if (!texts.length || !live) return
      const tokens = await (await scanner).tokenize(texts).catch(() => [] as Token[][])
      if (!live) return
      const out: Item[] = []
      texts.forEach((t, i) => {
        const x = mine ? ex[i - 1] : ex[i]
        const ownOne = !!mine && i === 0
        const [from, to] = find(t, ownOne ? [w] : [x?.form ?? '', w], tokens[i])
        out.push({ own: ownOne, text: t, tokens: tokens[i], from, to, en: ownOne ? '' : (x?.en ?? '') })
      })
      items = out
      tatoeba = ex.length > 0
    })()
    return () => {
      live = false
    }
  })
</script>

{#if items.length}
  <div class="sep"><span class="lbl">{items.length === 1 ? 'Exemple' : 'Exemples'}</span><span class="line"></span></div>
  {#each items as it, i (i)}
    <div class="ex card">
      {#if it.own}<p class="tag">Vu dans tes pages</p>{/if}
      <p class="ja" lang="ja"><Sentence text={it.text} tokens={it.tokens} from={it.from} to={it.to} /></p>
      {#if it.en}<p class="en" lang="en">{it.en}</p>{/if}
    </div>
  {/each}
  {#if tatoeba}<p class="src">Phrases d’exemple : Tatoeba (CC BY 2.0 FR).</p>{/if}
{/if}

<style>
  .sep { display: flex; align-items: center; gap: 10px; margin: 22px 0 12px; }
  .sep .line { flex: 1; height: 1px; background: var(--line); }
  .ex { padding: 12px 14px; margin-bottom: 10px; }
  .tag { margin: 0 0 4px; color: var(--shu); font: 400 15.5px/1.38 var(--ui); }
  .ja { margin: 0; font: 500 19px/2 var(--jp); color: var(--ink); }
  .en { margin: 4px 0 0; font-size: 14px; line-height: 1.4; color: var(--ink2); }
  .src { margin: 2px 0 0; text-align: center; color: var(--mute); font: 400 15px/1.38 var(--ui); }
</style>
