<script lang="ts">
  // JLPT level of a kanji as a bookmark slipped into its paper card (asked by
  // the user on 2026-12-22): its colour and its traditional motif change from
  // N5 to N1. Motifs: scripts/gen-patterns.py.
  import n5 from '../../assets/patterns/yagasuri.svg'
  import n4 from '../../assets/patterns/seigaiha.svg'
  import n3 from '../../assets/patterns/shippo.svg'
  import n2 from '../../assets/patterns/hishi.svg'
  import n1 from '../../assets/patterns/kikko.svg'

  const MOTIF: Record<number, string> = { 5: n5, 4: n4, 3: n3, 2: n2, 1: n1 }
  let { level }: { level: number } = $props()
</script>

<span class="mark" role="img" aria-label="Niveau JLPT N{level}">
  <span class={['in', { dark: level === 4 }]} style:background="var(--b{level})" aria-hidden="true">
    <span class="motif" style:--m={`url("${MOTIF[level]}")`}></span>
    <b>N{level}</b>
  </span>
</span>

<style>
  .mark { display: block; width: 46px; height: 104px; filter: drop-shadow(0 3px 3px rgba(0, 0, 0, 0.35)); }
  .in {
    position: relative; display: block; height: 100%; padding-top: 50px; text-align: center; color: #f4eee1;
    clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 86%, 0 100%);
  }
  .in.dark { color: #1e1b18; }
  .motif { position: absolute; inset: 0 0 58px; background: currentColor; opacity: 0.42; -webkit-mask: var(--m) center top; mask: var(--m) center top; }
  b { font: 800 21px/1.1 var(--title); }
</style>
