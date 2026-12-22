<script lang="ts">
  // A kanji on a squared tile; « animate » draws its strokes one after the
  // other (KanjiVG), each in about half a second. `look`: the dark tile, a tile
  // of cream paper (Carnet), or only the squares, on the card of the kanji
  // sheet.
  let { ch, size = 72, paths = [], animate = 0, look = 'tile' }: { ch: string; size?: number; paths?: string[]; animate?: number; look?: 'tile' | 'paper' | 'bare' } = $props()
  const STROKE_S = 0.5
</script>

<span class={['tile', look, { onpaper: look !== 'tile' }]} style:width="{size}px" style:height="{size}px" lang="ja">
  <svg class="grid" viewBox="0 0 100 100" aria-hidden="true"><path d={look === 'bare' ? 'M50 1v98M1 50h98M1 1h98v98H1z' : 'M50 4v92M4 50h92'} /></svg>
  {#if animate && paths.length}
    {#key animate}
      <svg class="draw" viewBox="0 0 109 109" aria-label={ch}>
        {#each paths as d, i (i)}
          <path {d} pathLength="1" style:animation-delay="{i * STROKE_S}s" style:animation-duration="{STROKE_S}s" />
        {/each}
      </svg>
    {/key}
  {:else}
    <span class="ch" style:font-size="{Math.round(size * (look === 'bare' ? 0.88 : 0.74))}px">{ch}</span>
  {/if}
</span>

<style>
  .tile { position: relative; flex: none; display: inline-flex; align-items: center; justify-content: center; border-radius: 14px; background: var(--deep); color: var(--ink); }
  .grid { position: absolute; inset: 0; width: 100%; height: 100%; }
  .grid path { stroke: var(--line); stroke-width: 0.7; stroke-dasharray: 3 3; fill: none; }
  .ch { position: relative; font-family: var(--jp); line-height: 1; }
  .draw { position: relative; width: 88%; height: 88%; fill: none; stroke: var(--ink); stroke-width: 5; stroke-linecap: round; stroke-linejoin: round; }
  .onpaper { color: var(--p-ink); border-radius: 8px; }
  .onpaper .grid path { stroke: var(--p-line); }
  .onpaper .draw { stroke: var(--p-ink); }
  .paper { background: url('../../assets/patterns/washi-cream.svg') 0 0 / 320px, var(--paper); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3); }
  .bare { background: none; }
  .bare .ch { font-weight: 500; }
  .bare .draw { width: 96%; height: 96%; }
  /* Hidden until its turn (a zero-length dash would still show its round cap). */
  .draw path { stroke-dasharray: 1; stroke-dashoffset: 1; opacity: 0; animation-name: stroke; animation-timing-function: ease-out; animation-fill-mode: forwards; }
  @keyframes stroke { from { opacity: 1; stroke-dashoffset: 1; } to { opacity: 1; stroke-dashoffset: 0; } }
</style>
