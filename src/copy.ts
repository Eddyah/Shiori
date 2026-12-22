// Copying a sentence of the panel, a word or a kanji (« Copier v1 », option A,
// chosen by the user on 2026-12-22): the plain text, without furigana, one
// sentence at a time, never a whole page.
import { writable } from 'svelte/store'

export type Copied = { text: string; ok: boolean }
/** What was just copied, for as long as the message shows. */
export const copied = writable<Copied | null>(null)
export const COPIED_MS = 2600

let timer: ReturnType<typeof setTimeout> | undefined
export function hideCopied() {
  clearTimeout(timer)
  copied.set(null)
}

/** To call within the tap: iOS only lets a page write to the clipboard then. */
export async function copyText(text: string) {
  let ok = true
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    ok = false
  }
  clearTimeout(timer)
  copied.set({ text, ok })
  timer = setTimeout(() => copied.set(null), COPIED_MS)
}
