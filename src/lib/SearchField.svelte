<script lang="ts">
  // Search field of the Carnet and Historique, with a cross that erases the
  // text (asked by the user on 2026-12-22). The cross shows only when there is
  // text; the keyboard stays as it was: open to type again, or closed.
  import Icon from './Icon.svelte'

  let { value = $bindable(''), placeholder }: { value?: string; placeholder: string } = $props()

  let input: HTMLInputElement
  let composing = false
  // Text just erased while a Japanese keyboard was still composing it: the
  // keyboard may hand it over once more when its composition is closed.
  let erased = ''

  function clear() {
    const typing = document.activeElement === input
    if (typing && composing) {
      const text = input.value
      erased = text
      setTimeout(() => erased === text && (erased = ''), 400)
      // Leaving the field closes the composition, else the keyboard would go
      // on from the text it still holds. Back within the same tap, which is
      // what iOS asks for to keep the keyboard open.
      input.blur()
      input.value = ''
      input.focus({ preventScroll: true })
    }
    composing = false
    input.value = ''
    value = ''
  }

  function late() {
    if (erased && input.value === erased) {
      input.value = ''
      value = ''
    }
    erased = ''
  }
</script>

<label class="search edge">
  <Icon name="search" size={18} />
  <input
    bind:this={input}
    type="search"
    bind:value
    {placeholder}
    aria-label={placeholder}
    autocomplete="off"
    autocapitalize="off"
    spellcheck="false"
    oncompositionstart={() => (composing = true)}
    oncompositionend={() => {
      composing = false
      late()
    }}
    oninput={late}
  />
  {#if value}
    <!-- Pressing it must not take the focus: the keyboard would close. -->
    <button type="button" class="clear" aria-label="Effacer la recherche" onpointerdown={(e) => e.preventDefault()} onmousedown={(e) => e.preventDefault()} onclick={clear}>
      <Icon name="close" size={18} />
    </button>
  {/if}
</label>
