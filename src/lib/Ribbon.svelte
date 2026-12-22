<script lang="ts">
  // The ribbon of Historique (mockups v1 to v3 validated by the user on
  // 2026-12-22): two soft tails, sewn on the right like the covers, with a
  // paper plum blossom. On a scan: the colour and motif of its book, the first
  // sign of the title in the blossom, or « + » without a book. On a cover
  // (`pages`): cream paper, the number of pages in a blossom of the book's
  // colour. Decoration: what it says is written or labelled next to it.
  import { MOTIFS } from './motifs'

  let { title, look = 0, pages }: { title?: string; look?: number; pages?: number } = $props()
  const i = $derived(look % MOTIFS.length)
  const sign = $derived(pages !== undefined ? String(pages) : title ? ([...title.trim()][0] ?? '').toUpperCase() : '+')
  const kind = $derived(pages !== undefined ? 'count' : title ? 'has' : 'no')
  // A plum blossom: 5 petals and a heart. A fine line follows its edge.
  const petals = Array.from({ length: 5 }, (_, k) => {
    const a = -Math.PI / 2 + (k * Math.PI * 2) / 5
    return { x: 7.4 * Math.cos(a), y: 7.4 * Math.sin(a) }
  })
  const LAYERS = [['var(--petal)', 1.04], ['var(--edge)', 0.88], ['var(--petal)', 0.835]] as const
  const TILE = [22, 20, 11, 14, 14, 12] // width of each motif, in points
</script>

<span class={['ribbon', kind]} style:--c={title || pages !== undefined ? `var(--c${i})` : undefined} aria-hidden="true">
  <span class="cloth"><span class="motif" style:--m={`url("${MOTIFS[i]}") center top / ${TILE[i]}px`}></span></span>
  <svg viewBox="0 0 34 84">
    <path class="seam" d="M30.2 0V75M30.2 9H34M30.2 22H34M30.2 35H34M30.2 48H34M30.2 61H34" />
    {#if kind === 'no'}
      <circle class="empty" cx="17" cy="36" r="12" />
    {:else}
      {#each LAYERS as [fill, k]}
        <g style:fill={fill} transform="translate(17 36) scale({k})">
          {#each petals as p}<circle cx={p.x} cy={p.y} r="7.1" />{/each}
          <circle r="9" />
        </g>
      {/each}
    {/if}
  </svg>
  <span class={['sign', { l: sign.length === 3, xl: sign.length > 3 }]} lang="ja">{sign}</span>
</span>

<style>
  .ribbon { position: relative; display: block; flex: none; width: 34px; height: 84px; color: #f4eee1; filter: drop-shadow(0 3px 3px rgba(0, 0, 0, 0.38)); }
  .cloth {
    position: absolute; inset: 0; background: linear-gradient(#0006, #0000 9px), var(--cloth);
    clip-path: path('M0 0H34V73Q34 82 27.5 77.6L20.5 72.8Q17 70.4 13.5 72.8L6.5 77.6Q0 82 0 73Z');
  }
  .motif { position: absolute; inset: 0; background: currentColor; opacity: 0.36; -webkit-mask: var(--m); mask: var(--m); }
  svg { position: absolute; inset: 0; width: 34px; height: 84px; overflow: visible; }
  .seam { fill: none; stroke: currentColor; stroke-width: 1; opacity: 0.8; }
  .empty { fill: none; stroke: currentColor; stroke-width: 1.4; }
  .sign { position: absolute; left: 0; right: 0; top: 21.5px; text-align: center; font: 800 17px/28px var(--title); letter-spacing: -0.02em; }
  .has { --cloth: var(--c); --petal: #f1e9d8; --edge: #b83a2a; }
  .has .sign { color: #1e1b18; }
  /* The covers' dark colours, lighter on a dark card. */
  :global(:root:not([data-theme='light'])) .has { --cloth: color-mix(in srgb, var(--c), #fff 10%); }
  .no { color: #8b8479; --cloth: #3a3733; }
  .no .motif { opacity: 0.18; }
  .no .sign { color: var(--ink2); }
  :global(:root[data-theme='light']) .no { color: #9a8d76; --cloth: #ece3d0; }
  /* Folded over the top edge of the cover. */
  .count { color: #8d7f63; --cloth: url('../assets/patterns/washi-cream.svg') 0 0 / 200px, #e9e0cd; --petal: var(--c); --edge: #e9e0cd; filter: drop-shadow(0 3px 3px rgba(0, 0, 0, 0.5)); }
  .count .cloth { border-radius: 3px 3px 0 0; background: linear-gradient(#fff3, #0000 5px, #0007 8px, #0000 16px), var(--cloth); }
  .count .sign { color: #f6efe0; font-size: 14px; }
  .count .sign.l { font-size: 11.5px; }
  .count .sign.xl { font-size: 9.5px; }
</style>
