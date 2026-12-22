<script lang="ts">
  // A Japanese sentence with its furigana always (whatever the reading
  // settings), and the word asked for highlighted, from `from` to `to`
  // (code points; nothing if they are the same).
  import { hasKanji, kataToHira, splitFurigana } from '../../kana'
  import type { Token } from '../../protocol'

  let { text, tokens, from, to }: { text: string; tokens?: Token[]; from: number; to: number } = $props()

  type Part = { text: string; ruby: string | null; hl: boolean }
  // Runs of parts, highlighted or not: one highlight box for the whole word.
  type Run = { hl: boolean; parts: Part[] }
  const runsOf = (parts: Part[]): Run[] =>
    parts.reduce<Run[]>((runs, p) => {
      const last = runs.at(-1)
      if (last && last.hl === p.hl) last.parts.push(p)
      else runs.push({ hl: p.hl, parts: [p] })
      return runs
    }, [])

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

  const runs = $derived(runsOf(partsOf(text, tokens, from, to)))
</script>

{#snippet parts(list: Part[])}{#each list as p, k (k)}{#if p.ruby}<ruby>{p.text}<rt>{p.ruby}</rt></ruby>{:else}{p.text}{/if}{/each}{/snippet}

{#each runs as run, j (j)}{#if run.hl}<span class="hl">{@render parts(run.parts)}</span>{:else}{@render parts(run.parts)}{/if}{/each}

<style>
  rt { font-size: 0.5em; color: var(--shu); }
  .hl { background: color-mix(in srgb, var(--seal) 24%, transparent); border-radius: 4px; padding: 0 2px; margin: 0 -2px; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
</style>
