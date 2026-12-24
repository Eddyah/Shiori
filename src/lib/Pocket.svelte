<script lang="ts">
  // « Sans livre » of Historique → « Par livre » (mockup « Historique v4 »,
  // option B, chosen by the user on 2026-12-23; the dashed tile it replaces
  // looked empty): a raw paper pocket the size of a cover, the last scans
  // sticking out of it, their number in a vermilion plum blossom, a colour no
  // book has. As full with 1 scan as with 50. Decoration: what it says is
  // written next to it.
  import Blossom from './Blossom.svelte'
  import { blankPaper } from './blankPaper'
  import asanoha from '../assets/patterns/asanoha.svg'

  // `pages`: thumbnails, the latest first; `front`: a larger image of the latest.
  let { pages, front, count }: { pages: string[]; front?: string; count: number } = $props()
  // Left, top (% of the pocket) and angle of each page, the latest first.
  const FEW = [[16, 2, 0.6], [8, 7, -6], [24, 8, 6]]
  const MANY = [[16, 0, 0.4], [10.5, 4.5, -4], [21.5, 5, 4], [7.5, 10, -7], [24.5, 9.5, 7]]
  const places = $derived(count < 2 ? [[16, 4, -1.5]] : count < 10 ? FEW.slice(0, count) : MANY)
  const out = $derived(places.map((at, i) => ({ at, url: pages[i] })).filter((x) => x.url).reverse())
</script>

<span class="pocket" aria-hidden="true">
  <span class="back"></span>
  {#each out as { at: [x, y, r], url }, i (url)}
    <span class="page paper" style:left="{x}%" style:top="{y}%" style:transform="rotate({r}deg)">
      <!-- The thumbnail first: the larger image comes over it once decoded. -->
      <img src={url} alt="" {@attach blankPaper} />
      {#if front && i === out.length - 1}<img class="large" src={front} alt="" decoding="async" {@attach blankPaper} />{/if}
    </span>
  {/each}
  <svg class="front" viewBox="0 0 90 120"><path d="M0 52Q0 50 2 50.5L41 68Q45 69.8 49 68L88 50.5Q90 50 90 52V117.5Q90 120 87.5 120H2.5Q0 120 0 117.5Z" /></svg>
  <span class="print"><span style:--m={`url("${asanoha}")`}></span></span>
  <svg viewBox="0 0 90 120">
    <path class="crease" d="M1.5 119L43 86.5Q45 85 47 86.5L88.5 119" />
    <path class="rim" d="M1.5 53L41 70.7Q45 72.4 49 70.7L88.5 53" />
  </svg>
  <svg class="count" viewBox="-17 -17 34 34">
    <Blossom />
    <text y="4.9" class={{ l: count > 99 }}>{count}</text>
  </svg>
</span>

<style>
  .pocket { --kraft: #cdbb95; --kraft2: #a8966f; position: relative; isolation: isolate; display: block; width: 100%; aspect-ratio: 3 / 4; container-type: inline-size; }
  :global(:root[data-theme='light']) .pocket { --kraft: #d8c7a0; --kraft2: #b7a57c; }
  .back {
    position: absolute; inset: 18% 0 0; border-radius: 4px 4px 5px 5px; box-shadow: 0 5px 12px rgba(0, 0, 0, 0.4);
    background: url('../assets/patterns/washi-cream.svg') 0 0 / 320px, var(--kraft2);
  }
  .page {
    position: absolute; width: 68%; height: 68%; padding: 3cqw; border-radius: 2px; transform-origin: 50% 100%;
    box-shadow: 0 1.5px 5px rgba(0, 0, 0, 0.4), 0 0 0 0.5px rgba(60, 50, 35, 0.28);
  }
  img { display: block; width: 100%; height: 100%; border-radius: 1px; object-fit: cover; background: #e6e0d3; }
  .large { position: absolute; inset: 3cqw; width: calc(100% - 6cqw); height: calc(100% - 6cqw); background: none; }
  svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
  .front { fill: var(--kraft); filter: drop-shadow(0 -1.5px 2px rgba(0, 0, 0, 0.4)); }
  /* Fibres and motif, on the front only. */
  .print { position: absolute; inset: 0; border-radius: 0 0 5px 5px; clip-path: polygon(0 42%, 50% 58%, 100% 42%, 100% 100%, 0 100%); background: url('../assets/patterns/washi-cream.svg') 0 0 / 300px; }
  .print span { position: absolute; inset: 0; background: #7a6640; opacity: 0.26; -webkit-mask: var(--m) center top / 30px; mask: var(--m) center top / 30px; }
  .crease { fill: none; stroke: #5f4d2a; stroke-opacity: 0.5; stroke-width: 0.8; }
  .rim { fill: none; stroke: #fff; stroke-opacity: 0.35; stroke-width: 0.7; }
  .count { --petal: var(--seal); --edge: #e9e0cd; inset: auto; left: 35.5%; top: 61%; width: 29%; height: auto; aspect-ratio: 1; filter: drop-shadow(0 1.5px 2px rgba(0, 0, 0, 0.35)); }
  text { font: 800 14px var(--title); letter-spacing: -0.02em; fill: var(--on-seal); text-anchor: middle; }
  text.l { font-size: 11px; }
</style>
