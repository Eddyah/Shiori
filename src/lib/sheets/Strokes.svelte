<script lang="ts">
  // Stroke order from KanjiVG (109 × 109 view box): one small frame per
  // stroke, earlier strokes in grey, the new one in vermilion with a dot where
  // the brush starts. On cream paper in both themes (2026-12-22).
  let { paths }: { paths: string[] } = $props()
  const start = (d: string) => d.match(/^M\s*([-\d.]+)[ ,]+([-\d.]+)/)?.slice(1).map(Number) ?? [0, 0]
</script>

<div class="frames">
  {#each paths as _, k (k)}
    <svg class="paper" viewBox="0 0 109 109" aria-label="Trait {k + 1}">
      <path class="grid" d="M54.5 0v109M0 54.5h109" />
      {#each paths.slice(0, k) as d, i (i)}<path class="done" {d} />{/each}
      <path class="now" d={paths[k]} />
      <circle cx={start(paths[k])[0]} cy={start(paths[k])[1]} r="4.5" />
      <text x="5" y="16">{k + 1}</text>
    </svg>
  {/each}
</div>

<style>
  .frames { display: grid; grid-template-columns: repeat(auto-fill, minmax(78px, 1fr)); gap: 8px; }
  svg { width: 100%; aspect-ratio: 1; border-radius: 8px; fill: none; stroke-linecap: round; stroke-linejoin: round; }
  .grid { stroke: var(--p-line); stroke-width: 0.8; stroke-dasharray: 3 3; }
  .done { stroke: #6b6358; stroke-width: 4; opacity: 0.55; }
  .now { stroke: var(--p-shu); stroke-width: 4.5; }
  circle { fill: var(--p-shu); }
  text { fill: #6b6358; font: 700 11px var(--ui); }
</style>
