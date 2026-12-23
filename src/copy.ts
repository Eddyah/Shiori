// Copying a sentence of the panel, a word or a kanji (« Copier v1 », option A,
// chosen by the user on 2026-12-22): the plain text, without furigana, one
// sentence at a time, never a whole page.
import { writable } from 'svelte/store'

/** `said`: any other short message, shown as it is. */
export type Copied = { text: string; ok: boolean; said?: boolean }
/** What was just copied, for as long as the message shows. */
export const copied = writable<Copied | null>(null)
export const COPIED_MS = 2600
export const SAID_MS = 7000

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
  show({ text, ok }, COPIED_MS)
}

/** Another message in the same place, long enough to be read. */
export const say = (text: string) => show({ text, ok: true, said: true }, SAID_MS)

function show(c: Copied, time: number) {
  clearTimeout(timer)
  copied.set(c)
  timer = setTimeout(() => copied.set(null), time)
}
