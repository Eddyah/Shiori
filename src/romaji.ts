// Romaji typed in the quiz turned into hiragana as you type (« kanji » →
// かんじ), for those who answer with a Latin keyboard. Hepburn and
// Kunrei-shiki spellings, plus the usual keyboard ones (nn, xtsu, la…).

const V: Record<string, string> = { a: 'あ', i: 'い', u: 'う', e: 'え', o: 'お' }
const ROWS: Record<string, string> = {
  k: 'かきくけこ', g: 'がぎぐげご', s: 'さしすせそ', z: 'ざじずぜぞ', t: 'たちつてと', d: 'だぢづでど',
  n: 'なにぬねの', h: 'はひふへほ', b: 'ばびぶべぼ', p: 'ぱぴぷぺぽ', m: 'まみむめも', r: 'らりるれろ',
}
const T: Record<string, string> = { ...V }
for (const [c, kana] of Object.entries(ROWS)) [...'aiueo'].forEach((v, i) => (T[c + v] = kana[i]))
Object.assign(T, {
  ya: 'や', yu: 'ゆ', yo: 'よ', wa: 'わ', wo: 'を', wi: 'うぃ', we: 'うぇ',
  shi: 'し', chi: 'ち', tsu: 'つ', fu: 'ふ', ji: 'じ', zi: 'じ', si: 'し', ti: 'ち', tu: 'つ', hu: 'ふ',
  di: 'ぢ', du: 'づ', dzu: 'づ', fa: 'ふぁ', fi: 'ふぃ', fe: 'ふぇ', fo: 'ふぉ', va: 'ゔぁ', vi: 'ゔぃ', vu: 'ゔ', ve: 'ゔぇ', vo: 'ゔぉ',
  je: 'じぇ', she: 'しぇ', che: 'ちぇ', ti_: 'てぃ', thi: 'てぃ', dhi: 'でぃ', tsa: 'つぁ',
  '-': 'ー',
  xa: 'ぁ', xi: 'ぃ', xu: 'ぅ', xe: 'ぇ', xo: 'ぉ', la: 'ぁ', li: 'ぃ', lu: 'ぅ', le: 'ぇ', lo: 'ぉ',
  xya: 'ゃ', xyu: 'ゅ', xyo: 'ょ', lya: 'ゃ', lyu: 'ゅ', lyo: 'ょ', xtsu: 'っ', xtu: 'っ', ltsu: 'っ', ltu: 'っ',
})
// Contracted sounds: kya, sha, cha, ja…
const Y: Record<string, string> = { k: 'き', g: 'ぎ', n: 'に', h: 'ひ', b: 'び', p: 'ぴ', m: 'み', r: 'り', s: 'し', z: 'じ', t: 'ち', c: 'ち', d: 'ぢ', j: 'じ' }
for (const [c, i] of Object.entries(Y)) {
  T[c + 'ya'] = i + 'ゃ'
  T[c + 'yu'] = i + 'ゅ'
  T[c + 'yo'] = i + 'ょ'
}
Object.assign(T, { sha: 'しゃ', shu: 'しゅ', sho: 'しょ', cha: 'ちゃ', chu: 'ちゅ', cho: 'ちょ', ja: 'じゃ', ju: 'じゅ', jo: 'じょ' })
delete T.ti_

const LONGEST = 4
const prefixes = new Set<string>()
for (const k of Object.keys(T)) for (let i = 1; i < k.length; i++) prefixes.add(k.slice(0, i))

/**
 * Converts the romaji in `s` to hiragana. With `partial`, letters at the end
 * that may still become kana (« k », « sh », « n ») are left as typed.
 */
export function toKana(s: string, partial = false): string {
  const src = s.toLowerCase()
  let out = ''
  let i = 0
  while (i < src.length) {
    const c = src[i]
    const next = src[i + 1] ?? ''
    if (c === 'n') {
      // ん: « n » before a consonant or an apostrophe, « nn » (« onna » is
      // おんな: the second n starts な), and a final « n » once sent.
      if (next === "'") {
        out += 'ん'
        i += 2
        continue
      }
      if (next === 'n') {
        out += 'ん'
        i += /[aiueoy]/.test(src[i + 2] ?? '') ? 1 : 2
        continue
      }
      if (/[a-z]/.test(next) && !/[aiueoy]/.test(next)) {
        out += 'ん'
        i++
        continue
      }
      if (!next && !partial) {
        out += 'ん'
        i++
        continue
      }
    } else if ((/[bcdfghjkmpqrstvwxz]/.test(c) && next === c) || (c === 't' && next === 'c' && src[i + 2] === 'h')) {
      // Doubled consonant: っ (« kitte », « matcha »).
      out += 'っ'
      i++
      continue
    }
    let hit = ''
    for (let n = Math.min(LONGEST, src.length - i); n > 0 && !hit; n--) if (T[src.slice(i, i + n)]) hit = src.slice(i, i + n)
    if (hit) {
      out += T[hit]
      i += hit.length
      continue
    }
    if (partial && prefixes.has(src.slice(i))) return out + s.slice(i)
    out += s[i]
    i++
  }
  return out
}
