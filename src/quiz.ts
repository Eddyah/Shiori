// Quiz on the saved words and kanji (replaces the FSRS reviews, asked by the
// user on 2026-12-21). A word is asked its reading or its meaning, a kanji
// its on'yomi, kun'yomi or meaning, at random among those it has. Readings
// are answered among 4 choices or typed (kana, or romaji turned into kana),
// as chosen at the start; meanings always among 4 choices. Each item keeps
// its last 5 results per kind of question; its mastery is their average.
import { hasKanji, kataToHira } from './kana'
import { kanjiInfo, kanjiLevel, kanjiOf } from './kanji'
import { JLPT_KANJI } from './jlpt'
import { soloKanji, wordsOfKanji, type MyKanji, type MyWord, type QuizResults } from './mywords'

export type QType = 'reading' | 'meaning' | 'on' | 'kun'
export type AnswerMode = 'choice' | 'typed' | 'mix'
export type Item = { kind: 'word'; w: MyWord } | { kind: 'kanji'; k: MyKanji }
export type Question = {
  item: Item
  type: QType
  typed: boolean
  /** Shown answer: the right choice, or the readings accepted when typed. */
  answer: string
  choices: string[] // 4 when not typed
  accept: string[] // typed: normalized readings accepted
}

export const KEEP = 5
export const itemKey = (it: Item) => (it.kind === 'word' ? `w:${it.w.id}` : `k:${it.k.ch}`)

export function types(it: Item): QType[] {
  if (it.kind === 'word') {
    const t: QType[] = []
    if (hasKanji(it.w.word) && it.w.reading) t.push('reading')
    if (it.w.senses.length) t.push('meaning')
    return t
  }
  const t: QType[] = []
  if (it.k.on.length) t.push('on')
  if (it.k.kun.length) t.push('kun')
  if (it.k.meanings.length) t.push('meaning')
  return t
}

/** 0 to 1, or null if never asked. A kind never asked counts 0: an item is
 *  only mastered once all its kinds of question are. */
export function mastery(it: Item): number | null {
  const q = it.kind === 'word' ? it.w.quiz : it.k.quiz
  const ts = types(it)
  if (!q || !ts.length || !ts.some((t) => q[t]?.length)) return null
  const per = ts.map((t) => {
    const r = q[t] ?? []
    return r.length ? r.reduce((a, b) => a + b, 0) / r.length : 0
  })
  return per.reduce((a, b) => a + b, 0) / per.length
}

// A one-kanji word filed with its kanji (soloKanji in src/mywords.ts): the
// kanji's question that matches a question of the word. Its meaning is the
// word's meaning; its on or kun reading is the word's reading when the word
// reads that way (今: kun いま = the word いま).
export function wordType(k: MyKanji, w: MyWord, type: QType): 'reading' | 'meaning' | null {
  if (type === 'meaning') return 'meaning'
  const r = normalize(w.reading)
  if (type === 'on' && k.on.some((o) => normalize(o) === r)) return 'reading'
  if (type === 'kun' && k.kun.some((o) => normalize(kunPlain(o)) === r || normalize(kunStem(o)) === r)) return 'reading'
  return null
}

/** The kanji with the word's earlier answers where the kanji has none of
 *  that kind yet, so that scores won before the two were merged count. */
export function withWords(k: MyKanji, words: MyWord[]): MyKanji {
  if (!words.length) return k
  const quiz: QuizResults = { ...(k.quiz ?? {}) }
  for (const t of ['on', 'kun', 'meaning'] as const) {
    if (quiz[t]?.length) continue
    for (const w of words) {
      const wt = wordType(k, w, t)
      const r = wt ? w.quiz?.[wt] : undefined
      if (r?.length) {
        quiz[t] = [...r]
        break
      }
    }
  }
  return { ...k, quiz }
}

/** Below this, an item is « à travailler » (so are those never asked). */
export const WEAK = 0.6
export const isWeak = (m: number | null) => m === null || m < WEAK

/** The words and kanji of the Carnet « à travailler », newest first; a one-kanji
 *  word filed with its kanji counts once. */
export function toWorkOn(words: Map<string, MyWord>, kanji: Map<string, MyKanji>): { words: MyWord[]; kanji: MyKanji[] } {
  const newest = (a: { added: number }, b: { added: number }) => b.added - a.added
  return {
    words: [...words.values()].filter((w) => !soloKanji(w, kanji) && isWeak(mastery({ kind: 'word', w }))).sort(newest),
    kanji: [...kanji.values()].filter((k) => isWeak(mastery({ kind: 'kanji', k: withWords(k, wordsOfKanji(k.ch, words.values())) }))).sort(newest),
  }
}

export function record(q: QuizResults | undefined, type: QType, ok: boolean): QuizResults {
  const next: QuizResults = {}
  for (const [k, v] of Object.entries(q ?? {})) next[k as QType] = [...(v ?? [])]
  next[type] = [...(next[type] ?? []), ok ? 1 : 0].slice(-KEEP)
  return next
}

const shuffle = <T>(a: T[]): T[] => {
  const b = [...a]
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[b[i], b[j]] = [b[j], b[i]]
  }
  return b
}
const pickOne = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)]

/** The items of a quiz: the weakest first, then those never asked, then the
 *  rest, with a little chance so that two quizzes differ. */
export function chooseItems(items: Item[], n: number): Item[] {
  const rank = (it: Item) => {
    const m = mastery(it)
    return (m === null ? 0.65 : m) + Math.random() * 0.15
  }
  return items
    .filter((it) => types(it).length)
    .map((it) => [rank(it), it] as const)
    .sort((a, b) => a[0] - b[0])
    .slice(0, n)
    .map(([, it]) => it)
}

// What is shown and compared.
export const kunLabel = (r: string) => r.replace(/-/g, '').replace(/\.(.+)$/, '($1)')
const kunPlain = (r: string) => r.replace(/[.-]/g, '')
const kunStem = (r: string) => r.replace(/-/g, '').split('.')[0]
export const normalize = (s: string) => kataToHira(s.normalize('NFKC')).replace(/[\s.・'’-]/g, '')
const meaningOf = (it: Item) => (it.kind === 'word' ? it.w.senses[0] ?? '' : it.k.meanings.slice(0, 3).join(', '))
const short = (s: string) => (s.length > 70 ? s.slice(0, 68).replace(/[ ,;]+\S*$/, '') + '…' : s)

// Plausible wrong readings of a word: voiced/unvoiced, long/short vowel, small つ.
const VOICE: Record<string, string> = {}
;['かが', 'きぎ', 'くぐ', 'けげ', 'こご', 'さざ', 'しじ', 'すず', 'せぜ', 'そぞ', 'ただ', 'ちぢ', 'つづ', 'てで', 'とど', 'はば', 'ひび', 'ふぶ', 'へべ', 'ほぼ'].forEach(
  ([a, b]) => ((VOICE[a] = b), (VOICE[b] = a)),
)
function variants(r: string): string[] {
  const out = new Set<string>()
  const cs = [...r]
  cs.forEach((c, i) => {
    if (VOICE[c]) out.add([...cs.slice(0, i), VOICE[c], ...cs.slice(i + 1)].join(''))
    if ((c === 'う' || c === 'い') && i > 0) out.add([...cs.slice(0, i), ...cs.slice(i + 1)].join(''))
    if (c === 'っ') out.add([...cs.slice(0, i), ...cs.slice(i + 1)].join(''))
    if (/[こそとのほもよろごぞどぼぽょ]/.test(c) && cs[i + 1] !== 'う') out.add([...cs.slice(0, i + 1), 'う', ...cs.slice(i + 1)].join(''))
    if (/[かきくさしすたちてはひまみ]/.test(c) && i > 0 && i < cs.length - 1 && cs[i - 1] !== 'っ') out.add([...cs.slice(0, i), 'っ', ...cs.slice(i)].join(''))
  })
  out.delete(r)
  return shuffle([...out])
}

/** Up to `n` distinct strings from `pools` (in order), none equal to a
 *  string of `avoid` (compared normalized). */
function fill(n: number, avoid: string[], ...pools: string[][]): string[] {
  const seen = new Set(avoid.map((a) => normalize(a).toLowerCase()))
  const out: string[] = []
  for (const pool of pools)
    for (const s of pool) {
      const k = normalize(s).toLowerCase()
      if (!s || seen.has(k)) continue
      seen.add(k)
      out.push(s)
      if (out.length >= n) return out
    }
  return out
}

// Fallback distractors when few words or kanji are saved: kanji of the same
// data shard (already loaded for the item), same JLPT level first, and the
// common words listed with the kanji.
const SHARDS = 64
async function neighbours(ch: string, level: number | null, max = 12) {
  const n = ch.codePointAt(0)! % SHARDS
  const all = ([5, 4, 3, 2, 1] as const).flatMap((l) => [...JLPT_KANJI[l]].map((c) => [c, l] as const))
  const same = all.filter(([c]) => c !== ch && c.codePointAt(0)! % SHARDS === n)
  same.sort((a, b) => Math.abs(a[1] - (level ?? 5)) - Math.abs(b[1] - (level ?? 5)) || Math.random() - 0.5)
  const infos = await Promise.all(same.slice(0, max).map(([c]) => kanjiInfo(c).catch(() => null)))
  return infos.filter((x) => x !== null)
}

async function relatedWords(word: string): Promise<[string, string, string][]> {
  const ks = kanjiOf(word)
  const infos = await Promise.all(ks.map((c) => kanjiInfo(c).catch(() => null)))
  const own = infos.flatMap((i) => i?.w ?? [])
  const more = ks.length ? (await neighbours(ks[0], kanjiLevel(ks[0]), 6)).flatMap((i) => i.w ?? []) : []
  return shuffle([...own, ...shuffle(more)]).filter(([w]) => w !== word)
}

export async function makeQuestion(it: Item, all: Item[], mode: AnswerMode, force?: QType): Promise<Question> {
  const ts = types(it)
  const type = force && ts.includes(force) ? force : pickOne(ts)
  const reading = type !== 'meaning'
  const typed = reading && (mode === 'typed' || (mode === 'mix' && Math.random() < 0.5))
  const others = shuffle(all.filter((o) => o.kind === it.kind && itemKey(o) !== itemKey(it)))
  const q: Question = { item: it, type, typed, answer: '', choices: [], accept: [] }

  if (it.kind === 'word') {
    const w = it.w
    if (type === 'reading') {
      q.answer = w.reading
      q.accept = [normalize(w.reading)]
      if (!typed) {
        const len = [...w.reading].length
        const own = others.map((o) => (o.kind === 'word' ? o.w.reading : '')).filter((r) => r && Math.abs([...r].length - len) <= 1)
        const rel = (await relatedWords(w.word)).map(([, r]) => r).filter((r) => Math.abs([...r].length - len) <= 2)
        q.choices = [w.reading, ...fill(3, [w.reading], variants(kataToHira(w.reading)).slice(0, 2), rel, own, variants(kataToHira(w.reading)))]
      }
    } else {
      q.answer = short(w.senses[0])
      const own = others.map((o) => short(meaningOf(o)))
      const rel = (await relatedWords(w.word)).map(([, , s]) => short(s))
      q.choices = [q.answer, ...fill(3, w.senses.map(short), own, rel)]
    }
  } else {
    const k = it.k
    const near = await neighbours(k.ch, k.level)
    if (type === 'on') {
      const right = pickOne(k.on)
      q.answer = typed ? k.on.join('、') : right
      q.accept = k.on.map(normalize)
      if (!typed) {
        const own = others.flatMap((o) => (o.kind === 'kanji' ? o.k.on.slice(0, 1) : []))
        q.choices = [right, ...fill(3, k.on, own, shuffle(near.flatMap((i) => i.on?.slice(0, 2) ?? [])))]
      }
    } else if (type === 'kun') {
      const right = pickOne(k.kun)
      q.answer = typed ? k.kun.map(kunLabel).join('、') : kunLabel(right)
      // Typed: the whole word (たべる) or the kanji's part alone (た).
      q.accept = [...new Set(k.kun.flatMap((r) => [normalize(kunPlain(r)), normalize(kunStem(r))]))]
      if (!typed) {
        const own = others.flatMap((o) => (o.kind === 'kanji' ? o.k.kun.slice(0, 1) : [])).map(kunLabel)
        q.choices = [kunLabel(right), ...fill(3, k.kun.map(kunLabel), own, shuffle(near.flatMap((i) => i.kun?.slice(0, 2) ?? [])).map(kunLabel))]
      }
    } else {
      q.answer = short(meaningOf(it))
      const own = others.map((o) => short(meaningOf(o)))
      q.choices = [q.answer, ...fill(3, [q.answer, ...k.meanings], own, near.map((i) => short((i.m ?? []).slice(0, 3).join(', '))))]
    }
  }
  if (!typed) q.choices = shuffle(q.choices)
  return q
}

/** Typed answer right? Katakana or hiragana alike, spaces ignored. */
export const checkTyped = (q: Question, input: string) => q.accept.includes(normalize(input))
