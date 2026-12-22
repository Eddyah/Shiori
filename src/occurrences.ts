// Where a word or kanji of the Carnet is in the text of a scanned page
// (« Vu dans 3 pages », asked by the user on 2026-12-22). From the words found
// when the page was read (kuromoji), so a conjugated one counts (忘れた for
// 忘れる) and another word written the same does not (今日 きょう / こんにち).
import type { Token } from './protocol'
import { kataToHira } from './kana'

/** A bubble or a sentence of a page: its text, lines joined, and its words
 *  (`start` counted in that text). */
export type Passage = { text: string; tokens: Token[] }

/** `stems`: the readings accepted for that word (`stem` below). */
export type Sought = { ch: string } | { word: string; stems: string[] }

/** Reading without the kana written at the end: わす for 忘れる as for 忘れた. */
export function stem(surface: string, reading: string): string {
  const s = [...kataToHira(surface)]
  const r = [...kataToHira(reading)]
  while (s.length && r.length && s[s.length - 1] === r[r.length - 1]) {
    s.pop()
    r.pop()
  }
  return r.join('')
}

const reads = (t: Token, word: string, stems: string[]) => !t.reading || !stems.length || word.endsWith('来る') || stems.includes(stem(t.surface, t.reading))

/** Its places in a passage, as [from, to) in characters. A word may be made of
 *  several pieces (仲 + 良く for 仲良い, or cut by the end of a line). */
export function placesOf({ text, tokens }: Passage, what: Sought): [number, number][] {
  const out: [number, number][] = []
  if ('ch' in what) {
    ;[...text].forEach((c, i) => c === what.ch && out.push([i, i + 1]))
    return out
  }
  const { word, stems } = what
  for (let i = 0; i < tokens.length; i++) {
    let head = ''
    for (let k = i; k < tokens.length && word.startsWith(head); k++) {
      const t = tokens[k]
      if ((head + t.surface === word || (t.base && head + t.base === word)) && (k > i || reads(t, word, stems))) {
        out.push([tokens[i].start, t.start + [...t.surface].length])
        i = k
        break
      }
      head += t.surface
    }
  }
  return out
}

/** Readings of that word in a passage, when it is there. */
export function stemsIn(p: Passage, word: string): string[] {
  return p.tokens.filter((t) => t.reading && (t.base === word || t.surface === word)).map((t) => stem(t.surface, t.reading))
}

/** The part of a long passage around [from, to), cut between words. */
export function around(p: Passage, from: number, to: number, before = 12, after = 24): Passage & { from: number; to: number } {
  const chars = [...p.text]
  if (chars.length <= before + (to - from) + after + 6) return { ...p, from, to }
  const starts = p.tokens.map((t) => t.start)
  const a = from <= before + 3 ? 0 : (starts.find((s) => s >= from - before) ?? from)
  const z = chars.length - to <= after + 3 ? chars.length : (starts.filter((s) => s <= to + after && s >= to).pop() ?? chars.length)
  const lead = a ? 1 : 0
  return {
    text: `${a ? '…' : ''}${chars.slice(a, z).join('')}${z < chars.length ? '…' : ''}`,
    tokens: p.tokens.filter((t) => t.start >= a && t.start + [...t.surface].length <= z).map((t) => ({ ...t, start: t.start - a + lead })),
    from: from - a + lead,
    to: to - a + lead,
  }
}
