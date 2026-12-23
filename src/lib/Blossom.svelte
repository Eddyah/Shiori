<svelte:options namespace="svg" />

<script lang="ts" module>
  // 5 petals and a heart, centred on 0,0, 29 wide. A fine line follows its edge.
  const petals = Array.from({ length: 5 }, (_, k) => {
    const a = -Math.PI / 2 + (k * Math.PI * 2) / 5
    return { x: 7.4 * Math.cos(a), y: 7.4 * Math.sin(a) }
  })
  const LAYERS = [['var(--petal)', 1.04], ['var(--edge)', 0.88], ['var(--petal)', 0.835]] as const
</script>

<script lang="ts">
  // The paper plum blossom of the ribbons and of the « Sans livre » pocket
  // (colours: --petal, --edge), to put in an <svg>.
</script>

{#each LAYERS as [fill, k]}
  <g style:fill={fill} transform="scale({k})">
    {#each petals as p}<circle cx={p.x} cy={p.y} r="7.1" />{/each}
    <circle r="9" />
  </g>
{/each}
