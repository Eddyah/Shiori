// Words and kanji of the Carnet that the user masters (quiz), for two
// settings asked by the user on 2026-12-21, both off by default:
// - no furigana for a mastered word or for a kanji group whose kanji are all
//   mastered (on the image and in the panel's text);
// - mastered words left out of the panel's word list.
// Each setting has its own threshold (percentage of mastery, src/quiz.ts).
import { hasKanji, kataToHira } from '../kana'
import type { Token } from '../protocol'
import type { MyKanji, MyWord } from '../mywords'
import { mastery } from '../quiz'

export type Mastered = {
  words: { id: string; word: string; reading: string; pct: number }[] // with kanji, asked at least once
  byId: Map<string, number> // word id → mastery %
  kanji: Map<string, number> // kanji → mastery %
}

export function masteredFrom(words: Map<string, MyWord>, kanji: Map<string, MyKanji>): Mastered {
  const out: Mastered = { words: [], byId: new Map(), kanji: new Map() }
  for (const w of words.values()) {
    const m = mastery({ kind: 'word', w })
    if (m === null) continue
    const pct = Math.round(m * 100)
    out.byId.set(w.id, pct)
    if (hasKanji(w.word)) out.words.push({ id: w.id, word: w.word, reading: kataToHira(w.reading), pct })
  }
  for (const k of kanji.values()) {
    const m = mastery({ kind: 'kanji', k })
    if (m !== null) out.kanji.set(k.ch, Math.round(m * 100))
  }
  return out
}

/** What is mastered at `min` % or more, as a string: changes only when that set changes. */
export function signature(ms: Mastered, min: number) {
  const w = [...ms.byId].filter(([, p]) => p >= min).map(([id]) => id)
  const k = [...ms.kanji].filter(([, p]) => p >= min).map(([ch]) => ch)
  return `${w.sort().join(',')}/${k.sort().join('')}`
}

/** Per token, per code point of its surface: part of a word mastered at
 *  `min` % or more. A word is found as written (its reading must match when
 *  the text's tokens give one: 今日 きょう is not 今日 こんにち), or as the
 *  dictionary form of a conjugated token (食べた → 食べる). */
export function masteredMask(tokens: Token[], ms: Mastered, min: number): boolean[][] {
  const mask = tokens.map((t) => new Array<boolean>([...t.surface].length).fill(false))
  const words = ms.words.filter((w) => w.pct >= min)
  if (!words.length) return mask
  // Code points of the whole text, with the token and position of each.
  const chars: string[] = []
  const at: [number, number][] = []
  const startOf: number[] = []
  tokens.forEach((t, ti) => {
    startOf.push(chars.length)
    ;[...t.surface].forEach((c, ci) => {
      chars.push(c)
      at.push([ti, ci])
    })
  })
  const isStart = new Set(startOf)
  const mark = (a: number, b: number) => {
    for (let i = a; i < b; i++) mask[at[i][0]][at[i][1]] = true
  }
  for (const w of words) {
    const wc = [...w.word]
    for (let a = 0; a + wc.length <= chars.length; a++) {
      if (chars[a] !== wc[0] || wc.some((c, j) => chars[a + j] !== c)) continue
      const b = a + wc.length
      // On token boundaries, the tokens' reading must be the word's.
      if (isStart.has(a) && (isStart.has(b) || b === chars.length)) {
        const t0 = at[a][0]
        const t1 = b === chars.length ? tokens.length : at[b][0]
        const rs = tokens.slice(t0, t1).map((t) => t.reading)
        if (rs.every((r) => r) && kataToHira(rs.join('')) !== w.reading) continue
      }
      mark(a, b)
    }
    tokens.forEach((t, ti) => {
      if (t.base === w.word && t.surface !== w.word) mark(startOf[ti], startOf[ti] + [...t.surface].length)
    })
  }
  return mask
}

/** A furigana group (kanji `text` at code point `from` of token `ti`) to leave
 *  without furigana: inside a mastered word, or all its kanji mastered. */
export function rubyMastered(mask: boolean[][], ti: number, from: number, text: string, ms: Mastered, min: number) {
  const n = [...text].length
  if (mask[ti] && n && mask[ti].slice(from, from + n).every(Boolean)) return true
  const ks = [...text].filter((c) => hasKanji(c))
  return ks.length > 0 && ks.every((c) => (ms.kanji.get(c) ?? -1) >= min)
}
