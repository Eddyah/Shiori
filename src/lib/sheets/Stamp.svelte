<script lang="ts">
  // JLPT level, drawn like a small seal stamp (mockup « Écrans de l'app »),
  // in the colour of its level (2026-12-22).
  let { level, size = 42 }: { level: number | null; size?: number } = $props()
</script>

{#if level}
  <span class="stamp" style:width="{size}px" style:height="{size}px" style:color="var(--l{level})" aria-label="Niveau JLPT N{level}">
    <small>JLPT</small><b>N{level}</b>
  </span>
{/if}

<style>
  .stamp {
    flex: none; display: inline-flex; flex-direction: column; align-items: center; justify-content: center;
    border: 1.5px solid; border-radius: 2px; transform: rotate(3deg); line-height: 1;
  }
  small { font: 700 7.5px/1 -apple-system, 'Hiragino Sans', system-ui, sans-serif; letter-spacing: 0.06em; }
  b { font: 800 15px/1.05 var(--title); }
</style>
