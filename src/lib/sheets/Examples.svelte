<script lang="ts">
  // Examples at the bottom of the word sheet (asked by the user on
  // 2026-12-21, plan validated): first the sentence or bubble where the word
  // was found, « Vu dans tes pages » (her wording), if it has 6 Japanese
  // signs or more; then up to 3 sentences of Tatoeba linked to the word's
  // senses (JMdict_e_examp, CC BY 2.0 FR), with their English. Furigana
  // always (whatever the reading settings), the word highlighted.
  import { hasKanji, kataToHira, splitFurigana } from '../../kana'
  import { lookupExamples } from '../../dict'
  import { japaneseCount } from '../../history'
  import { scanner } from '../../scan/bridge'
  import type { Token } from '../../protocol'

  let { word, reading, context }: { word: string; reading: string; context?: string } = $props()

  type Part = { text: string; ruby: string | null; hl: boolean }
  // Runs of parts, highlighted or not: one highlight box for the whole word.
  type Run = { hl: boolean; parts: Part[] }
  type Item = { own: boolean; runs: Run[]; en: string }
  const runsOf = (parts: Part[]): Run[] =>
    parts.reduce<Run[]>((runs, p) => {
      const last = runs.at(-1)
      if (last && last.hl === p.hl) last.parts.push(p)
      else runs.push({ hl: p.hl, parts: [p] })
      return runs
    }, [])
  let items = $state<Item[]>([])
  let tatoeba = $state(false)

  // Pieces of a sentence with their furigana; [hs, he) highlighted (code points).
  function partsOf(text: string, tokens: Token[] | undefined, hs: number, he: number): Part[] {
    const chars = [...text]
    const parts: Part[] = []
    const push = (from: number, to: number, ruby: string | null) => {
      if (to > from) parts.push({ text: chars.slice(from, to).join(''), ruby, hl: from < he && to > hs })
    }
    // Without the dictionary: plain text, the highlight kept.
    if (!tokens?.length) {
      push(0, Math.max(0, hs), null)
      push(Math.max(0, hs), Math.max(0, he), null)
      push(Math.max(0, he), chars.length, null)
      return parts
    }
    let at = 0
    for (const tk of tokens) {
      const start = tk.start
      const n = [...tk.surface].length
      if (start > at) push(at, start, null)
      const segs = hasKanji(tk.surface) && tk.reading ? splitFurigana(tk.surface, kataToHira(tk.reading)) : [{ text: tk.surface, start: 0, ruby: null }]
      for (const seg of segs) {
        const from = start + seg.start
        const to = from + [...seg.text].length
        // Split plain text at the highlight's edges; a group with furigana stays whole.
        if (seg.ruby) push(from, to, seg.ruby)
        else for (const [a, b] of [[from, Math.min(to, Math.max(from, hs))], [Math.max(from, hs), Math.min(to, he)], [Math.max(from, Math.min(to, he)), to]]) if (b > a) push(a, b, null)
      }
      at = start + n
    }
    if (at < chars.length) push(at, chars.length, null)
    return parts
  }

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
        const [hs, he] = find(t, ownOne ? [w] : [x?.form ?? '', w], tokens[i])
        out.push({ own: ownOne, runs: runsOf(partsOf(t, tokens[i], hs, he)), en: ownOne ? '' : (x?.en ?? '') })
      })
      items = out
      tatoeba = ex.length > 0
    })()
    return () => {
      live = false
    }
  })
</script>

{#snippet parts(list: Part[])}{#each list as p, k (k)}{#if p.ruby}<ruby>{p.text}<rt>{p.ruby}</rt></ruby>{:else}{p.text}{/if}{/each}{/snippet}

{#if items.length}
  <div class="sep"><span class="lbl">{items.length === 1 ? 'Exemple' : 'Exemples'}</span><span class="line"></span></div>
  {#each items as it, i (i)}
    <div class="ex card">
      {#if it.own}<p class="tag">Vu dans tes pages</p>{/if}
      <p class="ja" lang="ja">{#each it.runs as run, j (j)}{#if run.hl}<span class="hl">{@render parts(run.parts)}</span>{:else}{@render parts(run.parts)}{/if}{/each}</p>
      {#if it.en}<p class="en" lang="en">{it.en}</p>{/if}
    </div>
  {/each}
  {#if tatoeba}<p class="src">Phrases d’exemple : Tatoeba (CC BY 2.0 FR).</p>{/if}
{/if}

<style>
  .sep { display: flex; align-items: center; gap: 10px; margin: 22px 0 12px; }
  .sep .line { flex: 1; height: 1px; background: var(--line); }
  .ex { padding: 12px 14px; margin-bottom: 10px; border-radius: 16px; }
  .tag { margin: 0 0 4px; font-size: 12px; font-weight: 700; letter-spacing: 0.04em; color: var(--shu); }
  .ja { margin: 0; font: 500 19px/2 var(--jp); color: var(--ink); }
  rt { font-size: 0.5em; color: var(--shu); }
  .hl { background: color-mix(in srgb, var(--seal) 24%, transparent); border-radius: 4px; padding: 0 2px; margin: 0 -2px; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
  .en { margin: 4px 0 0; font-size: 14px; line-height: 1.4; color: var(--ink2); }
  .src { margin: 2px 0 0; text-align: center; font-size: 12px; color: var(--mute); }
</style>
