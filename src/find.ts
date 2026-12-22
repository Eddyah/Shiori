// Search in the text of the scans (Historique), the same on the list and on
// the page it opens (asked by the user on 2026-12-22: a result opens on the
// bubble with the text searched).
import type { OcrItem } from './protocol'
import { kataToHira } from './kana'

/** Signs that count, with their place (in characters, not UTF-16 units):
 *  hiragana = katakana, small letters = capitals, full width = half width,
 *  blanks and line breaks left out. */
function signs(text: string): { s: string; at: number[] } {
  let s = ''
  const at: number[] = []
  let i = 0
  for (const ch of text) {
    const c = kataToHira(ch.normalize('NFKC').toLowerCase()).replace(/\s+/g, '')
    s += c
    for (let k = 0; k < c.length; k++) at.push(i)
    i++
  }
  return { s, at }
}

/** Pieces of `text` that match, as [from, to) in characters. */
export function findText(text: string, query: string): [number, number][] {
  const q = signs(query).s
  const out: [number, number][] = []
  if (!q) return out
  const { s, at } = signs(text)
  for (let i = s.indexOf(q); i >= 0; i = s.indexOf(q, i + q.length)) out.push([at[i], at[i + q.length - 1] + 1])
  return out
}

/** Does the text go on from line `a` to line `b`? The next column (on the left)
 *  or the next row (below), beside it and close; or the rest of the same line. */
function goesOn(a: OcrItem, b: OcrItem): boolean {
  const [p, q] = [a.box, b.box]
  const tall = (it: OcrItem) => ([...it.text].length < 2 ? null : it.box.height > it.box.width * 1.2)
  const [ta, tb] = [tall(a), tall(b)]
  if (ta !== null && tb !== null && ta !== tb) return false
  const next = (gap: number, size: number, common: number, short: number) => gap > -0.5 * size && gap < 1.5 * size && common > 0.3 * short
  const over = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0)
  const x = over(p.x, p.x + p.width, q.x, q.x + q.width)
  const y = over(p.y, p.y + p.height, q.y, q.y + q.height)
  const w = Math.max(p.width, q.width)
  const h = Math.max(p.height, q.height)
  const nx = Math.min(p.width, q.width)
  const ny = Math.min(p.height, q.height)
  if ((ta ?? tb) !== false && (next(p.x - q.x - q.width, w, y, ny) || next(q.y - p.y - p.height, w, x, nx))) return true
  return (ta ?? tb) !== true && (next(q.y - p.y - p.height, h, x, nx) || next(q.x - p.x - p.width, h, y, ny))
}

const cache = new WeakMap<OcrItem[], string[]>()
/** Is this text in the lines of a scan? In one line, or going on in the next
 *  ones: the scan keeps its lines as the OCR listed them, not in reading order. */
export function inLines(items: OcrItem[], query: string): boolean {
  const q = signs(query).s
  if (!q) return true
  let lines = cache.get(items)
  if (!lines) cache.set(items, (lines = items.map((it) => signs(it.text).s)))
  if (lines.some((l) => l.includes(q))) return true
  const rest = (from: number, i: number): boolean =>
    lines.some((l, j) => {
      if (j === i || !l) return false
      const left = q.length - from
      if (left <= l.length) return l.startsWith(q.slice(from)) && goesOn(items[i], items[j])
      return q.startsWith(l, from) && goesOn(items[i], items[j]) && rest(from + l.length, j)
    })
  return lines.some((l, i) => {
    for (let n = Math.min(l.length, q.length - 1); n > 0; n--) if (l.endsWith(q.slice(0, n)) && rest(n, i)) return true
    return false
  })
}
