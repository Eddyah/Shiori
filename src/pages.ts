// The pages of the history with a word or kanji of the Carnet (« Vu dans 3
// pages »; mockup « Pages d'un mot v1 », option A, chosen by the user on
// 2026-12-22). Each page is laid out as it is on the scanner (its bubbles or
// sentences), without being shown nor read again: offline, pages scanned before
// count too.
import { hasKanji } from './kana'
import { firstLine, type ScanEntry } from './history'
import { firstSeen, pageOf } from './books'
import { findText } from './find'
import { around, placesOf, stem, stemsIn, type Passage, type Sought } from './occurrences'
import { scanner, type PageMark } from './scan/bridge'
import type { MyKanji, MyWord } from './mywords'

/** `own`: the page it was added from. `line`: the bubble or sentence with it
 *  (cut around it if it is long), [from, to) its place there. */
export type SeenPage = { id: string; own: boolean; line: Passage & { from: number; to: number }; mark: PageMark }

const flat = (s: string) => s.replace(/\s+/g, '')

/** The page it was added from first, then the others in the order they were
 *  first scanned. */
export async function pagesWith(item: MyWord | MyKanji, list: ScanEntry[], words: Iterable<MyWord>): Promise<SeenPage[]> {
  const api = await scanner
  const name = 'ch' in item ? item.ch : item.word
  const id = 'ch' in item ? undefined : item.id
  const all = [...words]
  const own = pageOf(item, list, all)
  // The bubble it was added from; a kanji saved before 2026-12-22 has its word's.
  const from = item.context ?? ('ch' in item && !item.scan ? all.find((w) => w.word === item.from)?.context : undefined)
  const context = flat(from ?? '')
  const isContext = (p: Passage) => !!context && flat(p.text) === context
  let what: Sought
  if ('ch' in item) what = { ch: item.ch }
  else {
    // Its reading in the dictionary and in the text may differ (にほん, にっぽん).
    const mine = own ? api.passages(own) : []
    const there = mine.filter(isContext).flatMap((p) => stemsIn(p, item.word))
    const stems = item.reading ? [stem(item.word, item.reading), ...there] : []
    what = { word: item.word, stems: [...new Set(stems)] }
  }
  const signs = [...name].filter((c) => hasKanji(c))
  const out: SeenPage[] = []
  for (const e of list) {
    const isOwn = e === own
    if (!isOwn && !signs.every((c) => e.text.includes(c))) continue
    const found = api.passages(e).flatMap((p) => {
      const [at] = placesOf(p, what)
      return at ? [{ p, at }] : []
    })
    const best = (isOwn && found.find((f) => isContext(f.p))) || found[0]
    if (best) {
      out.push({ id: e.id, own: isOwn, line: around(best.p, ...best.at), mark: { what, context: best.p.text, id } })
    } else if (isOwn) {
      // Read again since, without it: still the page it was added from.
      const text = from ?? firstLine(e.text)
      const [at] = findText(text, name)
      out.push({ id: e.id, own: true, line: { text, tokens: [], from: at?.[0] ?? 0, to: at?.[1] ?? 0 }, mark: { what, context: from, id } })
    }
  }
  const time = new Map(list.map((e) => [e.id, firstSeen(e)]))
  return out.sort((a, b) => Number(b.own) - Number(a.own) || time.get(a.id)! - time.get(b.id)!)
}
