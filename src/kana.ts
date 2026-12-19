// Outils sur les kana et les kanji, et répartition des furigana.

// Kanji du plan de base et des extensions (𠮟, 𩸽…), plus 々 〆 〇 ヵ ヶ.
// Les positions sont comptées en caractères (points de code), pas en unités UTF-16.
const KANJI = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u{20000}-\u{323af}々〆〇ヵヶ]/u

export const hasKanji = (s: string) => KANJI.test(s)

export const kataToHira = (s: string) =>
  s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))

export type Segment = { text: string; start: number; ruby: string | null }

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Répartit la lecture d'un mot entre ses groupes de kanji.
 * 食べる + たべる donne 食(た) べる ; 取り扱い + とりあつかい donne 取(と) り 扱(あつか) い.
 * Si la lecture ne colle pas aux kana du mot, toute la lecture va sur le mot entier.
 */
export function splitFurigana(surface: string, reading: string): Segment[] {
  if (!reading || !hasKanji(surface)) return [{ text: surface, start: 0, ruby: null }]
  const parts: { text: string; kanji: boolean }[] = []
  for (const ch of surface) {
    const k = KANJI.test(ch)
    const last = parts[parts.length - 1]
    if (last && last.kanji === k) last.text += ch
    else parts.push({ text: ch, kanji: k })
  }
  const pattern = parts.map((p) => (p.kanji ? '(.+?)' : `(${escape(kataToHira(p.text))})`)).join('')
  const m = new RegExp(`^${pattern}$`).exec(reading)
  if (!m) return [{ text: surface, start: 0, ruby: reading }]
  let start = 0
  return parts.map((p, i) => {
    const seg = { text: p.text, start, ruby: p.kanji ? m[i + 1] : null }
    start += [...p.text].length
    return seg
  })
}
