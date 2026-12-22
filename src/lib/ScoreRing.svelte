<script lang="ts">
  // Brush circle around the quiz score (mockup validated on 2026-12-22): it
  // closes with the score, complete when every answer is right. Drawn as a
  // filled shape, thick where the brush lands and thin where it leaves.
  import type { Snippet } from 'svelte'
  let { part, children }: { part: number; children: Snippet } = $props()

  function brush(f: number): string {
    const N = 90
    const outer: string[] = []
    const inner: string[] = []
    for (let i = 0; i <= N; i++) {
      const t = i / N
      const a = -Math.PI / 2 + 0.12 + 2 * Math.PI * f * t
      // Uneven edge, the same at each display.
      const rough = Math.sin(i * 12.9898) * 0.5
      const w = (10.5 * (1 - t) ** 0.55 + 3.2) * Math.min(1, 0.55 + t * 15) + rough
      const r = 66 + 2 * Math.sin(a * 2)
      const at = (d: number) => `${((r + d) * Math.cos(a)).toFixed(1)} ${((r + d) * Math.sin(a)).toFixed(1)}`
      outer.push(at(w / 2))
      inner.unshift(at(-w / 2))
    }
    return `M${[...outer, ...inner].join('L')}Z`
  }
</script>

<div class="ring">
  {#if part > 0}<svg viewBox="-80 -80 160 160" aria-hidden="true"><path d={brush(Math.min(1, part))} /></svg>{/if}
  {@render children()}
</div>

<style>
  .ring { position: relative; width: 176px; height: 176px; display: flex; align-items: center; justify-content: center; }
  svg { position: absolute; inset: 0; width: 100%; height: 100%; fill: var(--seal); }
</style>
