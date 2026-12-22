<script lang="ts">
  // A book of the history as a Japanese-bound cover (mockup validated by the
  // user on 2026-12-22): one of 6 colours, each with its motif, sewn on the
  // right, its title on a paper slip. A vermilion bookmark marks the « livre
  // en cours ». The cover is decoration: the title is written next to it.
  // `mini`: the small cover of a list (colour, motif and blank slip).
  import m0 from '../assets/patterns/asanoha.svg'
  import m1 from '../assets/patterns/seigaiha.svg'
  import m2 from '../assets/patterns/kikko.svg'
  import m3 from '../assets/patterns/shippo.svg'
  import m4 from '../assets/patterns/hishi.svg'
  import m5 from '../assets/patterns/yagasuri.svg'

  const MOTIFS = [m0, m1, m2, m3, m4, m5]
  let { title, look = 0, current = false, mini = false }: { title: string; look?: number; current?: boolean; mini?: boolean } = $props()
  const i = $derived(look % MOTIFS.length)
</script>

<span class={['cover', { mini }]} style:background="var(--c{i})">
  <span class={['motif', { wide: i === 0 }]} style:--m={`url("${MOTIFS[i]}")`} aria-hidden="true"></span>
  {#if !mini}<svg viewBox="0 0 18 120" preserveAspectRatio="none" aria-hidden="true"><path d="M7 0V120M7 12H18M7 44H18M7 76H18M7 108H18" /></svg>{/if}
  <span class="slip paper" aria-hidden="true">{#if !mini}<span lang="ja">{title}</span>{/if}</span>
  {#if current}<span class="now" role="img" aria-label="Livre en cours"></span>{/if}
</span>

<style>
  .cover {
    position: relative; isolation: isolate; display: block; width: 100%; aspect-ratio: 3 / 4; border-radius: 3px 5px 5px 3px; color: #f4eee1;
    box-shadow: 0 5px 12px rgba(0, 0, 0, 0.4), 3px 3px 0 -1px #d9ceb6, 4px 4px 0 -1px #8d8371;
  }
  .motif { position: absolute; inset: 0; border-radius: inherit; background: currentColor; opacity: 0.24; -webkit-mask: var(--m); mask: var(--m); }
  .motif.wide { -webkit-mask-size: 34px; mask-size: 34px; }
  svg { position: absolute; right: 0; top: 0; width: 15%; height: 100%; }
  path { stroke: currentColor; stroke-width: 1.1; fill: none; opacity: 0.85; }
  .slip {
    position: absolute; left: 9%; top: 7%; width: 24%; height: 66%; display: flex; justify-content: center; padding: 9px 0; border-radius: 1px;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35);
  }
  .slip span { writing-mode: vertical-rl; max-height: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 700 15px/1.15 var(--jp); }
  .now { position: absolute; top: -9px; right: 26%; width: 24px; height: 64px; background: var(--seal); clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 84%, 0 100%); }
  .mini { box-shadow: 0 2px 4px rgba(0, 0, 0, 0.35); }
  .mini .motif { opacity: 0.3; }
  .mini .motif.wide { -webkit-mask-size: 16px; mask-size: 16px; }
  .mini .slip { padding: 0; }
</style>
