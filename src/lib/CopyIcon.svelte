<script lang="ts">
  // Two sheets, or a tick for as long as the message says it is copied. A
  // correction or another sentence brings the sheets back: `text` is compared.
  import Icon from './Icon.svelte'
  import { copied } from '../copy'

  let { text, size }: { text?: string; size: number } = $props()
  const done = $derived(!!$copied?.ok && (text === undefined || $copied.text === text))
</script>

<span class={{ done }}><Icon name={done ? 'check' : 'copy'} {size} /></span>

<style>
  span { display: inline-flex; }
  .done { color: var(--ok); }
</style>
