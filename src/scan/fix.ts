// Correcting what the app misread (« Correction v2 », option A, chosen by the
// user on 2026-12-22): the pure part, without the page or the database.
//
// A correction changes the reading of the page itself (the lines of the scan),
// so that everything after it follows: furigana, meanings, search in the
// history. Each one is also kept as a small rule (what was read, what is
// printed, the characters around), to be put back when the same page is
// scanned again and the reader makes the same mistake.
import { hasKanji, kataToHira } from '../kana'
import type { OcrItem, Token } from '../protocol'

/** Characters of a line replaced (`now` empty: taken off), or the reading of
 *  a word (`word` as written on the page, `base` its dictionary form, `said`
 *  the dictionary's reading, `reading` the one of `word`). left, right: the
 *  characters around, in the text as it was then. */
export type Fix =
  | { kind: 'text'; old: string; now: string; left: string; right: string }
  | { kind: 'reading'; word: string; base: string; said: string; reading: string; left: string; right: string }
export type TextFix = Extract<Fix, { kind: 'text' }>
export type ReadingFix = Extract<Fix, { kind: 'reading' }>

const AROUND = 6

/** A character of the text shown: its line, and its place in that line. */
export type CharRef = { i: number; idx: number; c: string }

/** Replaces each character `refs[k]` by `cells[k]` (the same, another one,
 *  nothing, or several when a skipped one is added next to it). Returns the
 *  new lines, those not concerned untouched, and the rules to keep. */
export function applyCells(items: OcrItem[], refs: CharRef[], cells: string[]): { items: OcrItem[]; changed: number[]; fixes: TextFix[] } {
  const out = [...items]
  const fixes: TextFix[] = []
  const byLine = new Map<number, { idx: number; cell: string }[]>()
  refs.forEach((r, k) => {
    if (cells[k] !== r.c) byLine.set(r.i, [...(byLine.get(r.i) ?? []), { idx: r.idx, cell: cells[k] }])
  })
  for (const [i, edits] of byLine) {
    let line = items[i]
    let shift = 0
    for (const e of edits.sort((a, b) => a.idx - b.idx)) {
      const at = e.idx + shift
      const chars = [...line.text]
      fixes.push({ kind: 'text', old: chars[at], now: e.cell, left: chars.slice(Math.max(0, at - AROUND), at).join(''), right: chars.slice(at + 1, at + 1 + AROUND).join('') })
      line = replaceIn(line, at, 1, e.cell)
      shift += [...e.cell].length - 1
    }
    out[i] = line
  }
  return { items: out, changed: [...byLine.keys()], fixes }
}

// The character replaced goes first among the alternatives of the new one: a
// wrong correction is corrected back in one touch.
function replaceIn(line: OcrItem, at: number, n: number, now: string): OcrItem {
  const chars = [...line.text]
  const next: OcrItem = { ...line, confidence: 1, fixed: true }
  if (line.alts) {
    const alts = [...line.alts]
    const before = chars.slice(at, at + n).join('') + (alts[at] ?? '')
    alts.splice(at, n, ...[...now].map((c) => [...new Set(before)].filter((x) => x !== c).join('')))
    next.alts = alts
  }
  chars.splice(at, n, ...now)
  next.text = chars.join('')
  return next
}

// How well the surroundings of place `at` (a gap of `n` characters) match:
// characters equal from the place outwards, the end of a line counting as one.
function around(chars: string[], at: number, n: number, left: string[], right: string[]) {
  let l = 0
  while (l < left.length && at - 1 - l >= 0 && chars[at - 1 - l] === left[left.length - 1 - l]) l++
  if (l === left.length && left.length < AROUND && at - l === 0) l++
  let r = 0
  while (r < right.length && at + n + r < chars.length && chars[at + n + r] === right[r]) r++
  if (r === right.length && right.length < AROUND && at + n + r === chars.length) r++
  return { l, r }
}

const is = (chars: string[], at: number, what: string[]) => what.every((c, k) => chars[at + k] === c)

/** Puts kept corrections back on a new reading of the same page: where the
 *  same mistake is found, or another misreading at the very same place. A
 *  character now read right is left alone. */
export function applyFixes(items: OcrItem[], fixes: Fix[]): { items: OcrItem[]; changed: number[] } {
  const out = [...items]
  const changed = new Set<number>()
  for (const f of fixes) {
    if (f.kind !== 'text') continue
    const old = [...f.old]
    const now = [...f.now]
    const left = [...f.left]
    const right = [...f.right]
    let best: { i: number; at: number; score: number } | null = null
    out.forEach((it, i) => {
      const chars = [...it.text]
      for (let at = 0; at + old.length <= chars.length; at++) {
        const same = is(chars, at, old)
        const { l, r } = around(chars, at, old.length, left, right)
        // The same mistake: two neighbours are enough (or all there are); a
        // character added or taken off moves the text, so on both sides.
        // Another mistake: both sides must match clearly, and it must not
        // already be the right character.
        const ok = same ? l + r >= 2 && (now.length === old.length || (l > 0 && r > 0)) : now.length > 0 && l >= 2 && r >= 2 && !is(chars, at, now)
        if (!ok) continue
        if (same && now.length > old.length) {
          // The skipped character may be read by now, after or before this one.
          const done = [at, at + old.length - now.length].some((a) => {
            if (a < 0 || !is(chars, a, now)) return false
            const n = around(chars, a, now.length, left, right)
            return n.l + n.r >= l + r
          })
          if (done) continue
        }
        const score = l + r + (same ? 100 : 0)
        if (!best || score > best.score) best = { i, at, score }
      }
    })
    const b = best as { i: number; at: number } | null
    if (!b) continue
    out[b.i] = replaceIn(out[b.i], b.at, old.length, f.now)
    changed.add(b.i)
  }
  return { items: out, changed: [...changed] }
}

/** Readings chosen by hand, put on the words of a text (a line, a bubble). */
export function applyReadings(text: string, tokens: Token[], fixes: Fix[]): Token[] {
  const chars = [...text]
  let out = tokens
  for (const f of fixes) {
    if (f.kind !== 'reading') continue
    const word = [...f.word]
    for (let at = 0; at + word.length <= chars.length; at++) {
      if (!is(chars, at, word)) continue
      // The same two neighbours on each side, unless the text is cut there (a
      // line of the bubble).
      const { l, r } = around(chars.filter((c) => c !== '\n'), at - chars.slice(0, at).filter((c) => c === '\n').length, word.length, [...f.left], [...f.right])
      if (l < Math.min(2, at, [...f.left].length) || r < Math.min(2, chars.length - at - word.length, [...f.right].length)) continue
      const from = out.findIndex((t) => t.start === at)
      let to = from
      while (to >= 0 && to < out.length && out[to].start < at + word.length) to++
      if (from < 0 || out[to - 1].start + [...out[to - 1].surface].length !== at + word.length) continue
      out = [...out.slice(0, from), { surface: f.word, reading: f.reading, base: f.base, start: at, said: f.said }, ...out.slice(to)]
    }
  }
  return out
}

/** The rule for a reading chosen for the word at `at` in `text`. */
export function readingFix(text: string, at: number, word: string, base: string, said: string, reading: string): ReadingFix {
  const n = [...word].length
  const chars = [...text]
  const flat = (cs: string[]) => cs.filter((c) => c !== '\n')
  return { kind: 'reading', word, base, said, reading, left: flat(chars.slice(0, at)).slice(-AROUND).join(''), right: flat(chars.slice(at + n)).slice(0, AROUND).join('') }
}

/** Reading of a word as written on the page, from the reading of its
 *  dictionary form (辛い からい, 辛かっ → からかっ); null if it does not follow
 *  from the spelling (来る). */
export function readingAs(base: string, said: string, surface: string): string | null {
  const said_ = kataToHira(said)
  if (base === surface) return said_
  const b = [...base]
  let cut = b.length
  while (cut > 0 && !hasKanji(b[cut - 1])) cut--
  const stem = b.slice(0, cut).join('')
  const tail = kataToHira(b.slice(cut).join(''))
  if (!stem || !surface.startsWith(stem) || !said_.endsWith(tail) || said_.length <= tail.length) return null
  return said_.slice(0, said_.length - tail.length) + kataToHira(surface.slice(stem.length))
}

/** A sentence typed again, laid on the old one: one cell per old character
 *  (see applyCells). Fewest changes (edit distance). */
export function cellsOf(old: string[], typed: string[]): string[] {
  const n = old.length
  const m = typed.length
  const d = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i ? (j ? 0 : i) : j)))
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++) d[i][j] = Math.min(d[i - 1][j - 1] + (old[i - 1] === typed[j - 1] ? 0 : 1), d[i - 1][j] + 1, d[i][j - 1] + 1)
  const cells: string[] = Array(n).fill('')
  let i = n
  let j = m
  let added = '' // typed characters waiting for the old one before them
  while (i > 0) {
    if (j > 0 && d[i][j] === d[i - 1][j - 1] + (old[i - 1] === typed[j - 1] ? 0 : 1)) {
      cells[i - 1] = typed[j - 1] + added
      added = ''
      i--
      j--
    } else if (j > 0 && d[i][j] === d[i][j - 1] + 1) added = typed[--j] + added
    else {
      cells[i - 1] = added
      added = ''
      i--
    }
  }
  if (n) cells[0] = typed.slice(0, j).join('') + added + cells[0]
  return cells
}

/** Alternatives of a line read again, laid on the line kept: only where the
 *  two readings go together, and none if they have too little in common. */
export function altsFrom(kept: string, again: string, alts: string[]): string[] {
  const old = [...kept]
  const now = [...again]
  const cells = cellsOf(old, now)
  const out: string[] = []
  let at = 0
  let same = 0
  for (const [k, cell] of cells.entries()) {
    const c = [...cell]
    // Added characters come after the one they were laid on.
    out.push(c.length ? [...new Set([c[0], ...(alts[at] ?? '')])].filter((x) => x !== old[k]).join('') : '')
    if (c[0] === old[k]) same++
    at += c.length
  }
  return same * 2 >= old.length ? out : old.map(() => '')
}
