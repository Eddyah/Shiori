<script lang="ts">
  // Vermilion seal 合格 (« passed ») on what is mastered at 100 % in the quiz
  // (mockup validated on 2026-12-22). Its two characters are stacked by hand
  // rather than with vertical writing; `flat` puts them side by side.
  let { size = 22, flat = false }: { size?: number; flat?: boolean } = $props()
</script>

<span class={['seal', { flat }]} style:--s="{size}px" role="img" aria-label="Maîtrisé"><i aria-hidden="true" lang="ja">合</i><i aria-hidden="true" lang="ja">格</i></span>

<style>
  .seal {
    flex: none; display: inline-flex; flex-direction: column; align-items: center; justify-content: center; width: var(--s); height: calc(var(--s) * 1.54);
    border-radius: calc(var(--s) * 0.16); background: var(--seal); color: var(--on-seal); transform: rotate(-4deg);
    box-shadow: inset 0 0 0 calc(var(--s) * 0.06) var(--seal), inset 0 0 0 calc(var(--s) * 0.1) rgba(244, 238, 225, 0.78);
  }
  .flat { flex-direction: row; width: calc(var(--s) * 1.54); height: var(--s); }
  i { font: 800 calc(var(--s) * 0.59) / 1.04 var(--jp); }
</style>
