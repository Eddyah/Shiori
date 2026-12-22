// Search indexes of the word dictionary (Carnet search, « Dans le
// dictionnaire », asked by the user on 2026-12-21), built from the JMdict
// word shards (see build-jmdict.mjs), English glosses only:
// - public/jmdict/r/N.json: by reading. Bucket of the reading's first two
//   kana (in hiragana), READING_BUCKETS files: { "がっこう": [card, …] }.
// - public/jmdict/en/N.json: by English word of the first two senses.
//   Bucket of the word's first three letters (the whole word if shorter),
//   ENGLISH_BUCKETS files: { "school": [card, …] }, at most EN_CAP cards
//   per word: those that have it in their first gloss first (the gloss
//   being only that word breaks ties), then first sense, second sense.
// Within these, and for readings: words of the JLPT lists (N5 first), then
// by frequency (JMdict priority tags of that spelling), then the shortest.
// A card is "word|reading|1 if common|first gloss" (gloss cut at 48 signs).
// Each card is written once (asked by the user on 2026-12-22, to make the
// offline download lighter): public/jmdict/c/N.json holds CARD_CHUNK cards
// each, sorted by reading (a reading search then loads one or two of them),
// and both indexes list card numbers: card n is in c/⌊n / CARD_CHUNK⌋.json,
// at n % CARD_CHUNK.
// The app (src/dict.ts, searchDictionary) uses the same bucket function.

export const READING_BUCKETS = 256
export const ENGLISH_BUCKETS = 1024
export const CARD_CHUNK = 1024
const EN_CAP = 50
const STOP = new Set('a an the to of in on at for by with be is as or and from into up out someone something sb sth etc'.split(' '))

// Same as `bucket` in src/dict.ts.
export function bucket(key, n) {
  let h = 0
  for (const c of key) h = (Math.imul(h, 31) + c.codePointAt(0)) >>> 0
  return h % n
}
export const kataToHira = (s) => s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
export const readingKey = (r) => [...kataToHira(r)].slice(0, 2).join('')
export const englishKey = (w) => w.slice(0, 3)
// English words of a gloss, as the app splits a query.
export const englishWords = (s) =>
  s
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .split(/[^a-z0-9'-]+/)
    .map((w) => w.replace(/^['-]+|['-]+$/g, ''))
    .filter((w) => w.length > 1 && !STOP.has(w))

// Priority of a JMdict spelling from its ke_pri tags: nfXX (rank in a
// newspaper corpus, by 500 words) first, then the other lists. Lower is
// better. (Same scale as in build-kanji.mjs.)
export function priority(tags) {
  let best = 99
  for (const t of tags) {
    const nf = t.match(/^nf(\d\d)$/)
    const v = nf ? Number(nf[1]) : /^(news1|ichi1)$/.test(t) ? 24 : /^(spec1|spec2|gai1)$/.test(t) ? 30 : /^(news2|ichi2|gai2)$/.test(t) ? 60 : 99
    best = Math.min(best, v)
  }
  return best
}

// shards: the word shards, { 学校: [["がっこう", 1, "school", …], …] } each.
// jlpt: data/jlpt-words.json ({ word: { reading: level } }): words of the
// JLPT lists come first, the easiest levels first.
// prio: Map spelling → priority() of its own tags (rare spellings such as
// 喰う share the entry's « common » flag with 食う); without it, common words
// count as 24.
export function buildSearchIndex(shards, jlpt = {}, prio = null) {
  const byReading = new Map()
  const byWord = new Map()
  const add = (map, key, card) => {
    let list = map.get(key)
    if (!list) map.set(key, (list = []))
    list.push(card)
  }
  for (const shard of shards) {
    for (const [word, list] of Object.entries(shard)) {
      for (const raw of list) {
        const readings = raw[0].split('、')
        const common = raw[1]
        const gloss = (raw[2] ?? '').split('; ')[0].slice(0, 48)
        // Rank of the spelling: JLPT level (N5 first), then frequency.
        const level = Math.max(...readings.map((r) => jlpt[word]?.[r] ?? 0))
        const freq = prio ? (prio.get(word) ?? 99) : common ? 24 : 99
        const weight = (level ? 6 - level : 9) * 100 + freq
        for (const r of new Set(readings.map(kataToHira))) {
          const lv = jlpt[word]?.[r] ?? 0
          add(byReading, r, { word, reading: r, common, gloss, weight: (lv ? 6 - lv : 9) * 100 + freq })
        }
        // How well the word matches an English term: the first gloss is
        // the term itself (« to eat » for eat), the term is in it, in the
        // first sense, in the second.
        const first = englishWords(gloss.replace(/^to /, ''))
        const sense1 = new Set(englishWords(raw[2] ?? ''))
        for (const w of new Set(raw.slice(2, 4).flatMap(englishWords))) {
          const rank = first.length === 1 && first[0] === w ? 3 : first.includes(w) ? 2 : sense1.has(w) ? 1 : 0
          add(byWord, w, { word, reading: readings[0], common, gloss, rank, weight })
        }
      }
    }
  }
  const order = (a, b) => a.weight - b.weight || [...a.word].length - [...b.word].length
  const str = (c) => `${c.word}|${c.reading}|${c.common}|${c.gloss.replace(/\|/g, '/')}`
  const tier = (r) => (r >= 2 ? 2 : r)
  const byRank = (a, b) => tier(b.rank) - tier(a.rank) || a.weight - b.weight || b.rank - a.rank || order(a, b)
  const rdLists = [...byReading].map(([r, list]) => [r, list.sort(order).map(str)])
  const enLists = [...byWord].map(([w, list]) => [w, list.sort(byRank).slice(0, EN_CAP).map(str)])
  // The card table: every card used, once, by reading then spelling.
  const unique = [...new Set([...rdLists, ...enLists].flatMap(([, l]) => l))]
  const sortKey = (c) => {
    const [word, reading] = c.split('|')
    return kataToHira(reading) + '\u0000' + word
  }
  const keyed = unique.map((c) => [sortKey(c), c]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0))
  const id = new Map(keyed.map(([, c], i) => [c, i]))
  const cards = []
  for (let i = 0; i < keyed.length; i += CARD_CHUNK) cards.push(keyed.slice(i, i + CARD_CHUNK).map(([, c]) => c))
  const rd = Array.from({ length: READING_BUCKETS }, () => ({}))
  for (const [r, list] of rdLists) rd[bucket(readingKey(r), READING_BUCKETS)][r] = list.map((c) => id.get(c))
  const en = Array.from({ length: ENGLISH_BUCKETS }, () => ({}))
  for (const [w, list] of enLists) en[bucket(englishKey(w), ENGLISH_BUCKETS)][w] = list.map((c) => id.get(c))
  return { rd, en, cards, readings: byReading.size, english: byWord.size }
}
