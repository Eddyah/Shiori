// Reviews (v1 milestone 3): FSRS scheduling with ts-fsrs. A card exists for
// each saved word and kanji; without a review state it is new. Each day,
// cards that are due come first, then new cards up to the daily limit
// (setting « Nouvelles cartes par jour »), oldest saved first.
import { DefaultScheduler } from 'ts-fsrs'
import type { Card, MyKanji, MyWord } from './mywords'

export type Grade = 1 | 2 | 3 | 4 // À revoir, Difficile, Bien, Facile
export const GRADES: { g: Grade; label: string }[] = [
  { g: 1, label: 'À revoir' },
  { g: 2, label: 'Difficile' },
  { g: 3, label: 'Bien' },
  { g: 4, label: 'Facile' },
]

export type Item = { kind: 'word'; w: MyWord } | { kind: 'kanji'; k: MyKanji }
export const itemCard = (it: Item) => (it.kind === 'word' ? it.w.card : it.k.card)
export const itemKey = (it: Item) => (it.kind === 'word' ? `w:${it.w.id}` : `k:${it.k.ch}`)
const itemAdded = (it: Item) => (it.kind === 'word' ? it.w.added : it.k.added)

// The few ts-fsrs calls used here (its types are a union over FSRS versions).
type FsrsCard = Record<string, unknown> & { dueAt: Date }
type Scheduler = {
  newCard(o: { now: Date }): FsrsCard
  preview(o: { card: FsrsCard; now: Date }): Iterable<{ grade: number; card: FsrsCard }>
  review(o: { card: FsrsCard; grade: number; now: Date }): { card: FsrsCard }
}
let scheduler: Promise<Scheduler> | null = null
const getScheduler = () => (scheduler ??= DefaultScheduler({ enableFuzz: false }) as unknown as Promise<Scheduler>)

const startOfDay = (t: number) => {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

// Today's cards: due ones (most overdue first), then new ones.
export function todayQueue(words: Iterable<MyWord>, kanji: Iterable<MyKanji>, newPerDay: number, now = Date.now()): Item[] {
  const items: Item[] = [...[...words].map((w): Item => ({ kind: 'word', w })), ...[...kanji].map((k): Item => ({ kind: 'kanji', k }))]
  const today = startOfDay(now)
  const newToday = items.filter((it) => (itemCard(it)?.first ?? 0) >= today).length
  const due = items.filter((it) => itemCard(it) && itemCard(it)!.due <= now).sort((a, b) => itemCard(a)!.due - itemCard(b)!.due)
  const fresh = items
    .filter((it) => !itemCard(it))
    .sort((a, b) => itemAdded(a) - itemAdded(b))
    .slice(0, Math.max(0, newPerDay - newToday))
  return [...due, ...fresh]
}

// A card stored in IndexedDB keeps its Date fields; a new one is made on the fly.
async function fsrsCard(card: Card | undefined, now: Date) {
  const s = await getScheduler()
  return { s, c: card ? (card.fsrs as unknown as FsrsCard) : s.newCard({ now }) }
}

// Time until the card comes back for each answer, for the buttons.
export async function previewDelays(card: Card | undefined, now = new Date()): Promise<Record<Grade, string>> {
  const { s, c } = await fsrsCard(card, now)
  const out = {} as Record<Grade, string>
  for (const r of s.preview({ card: c, now })) {
    const g = r.grade as Grade
    if (g >= 1 && g <= 4) out[g] = delay(r.card.dueAt.getTime() - now.getTime())
  }
  return out
}

export async function answer(card: Card | undefined, g: Grade, now = new Date()): Promise<Card> {
  const { s, c } = await fsrsCard(card, now)
  const next = s.review({ card: c, grade: g, now }).card
  return { fsrs: { ...next }, due: next.dueAt.getTime(), first: card?.first ?? now.getTime() }
}

// « 1 min », « 10 min », « 3 h », « 2 j », « 3 mois », « 1 an ».
export function delay(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000))
  if (min < 60) return `${min} min`
  const h = Math.round(min / 60)
  if (h < 24) return `${h} h`
  const d = Math.round(h / 24)
  if (d < 31) return `${d} j`
  const mo = Math.round(d / 30.4)
  if (mo < 12) return `${mo} mois`
  const y = Math.round((d / 365) * 10) / 10
  return `${String(y).replace('.', ',')} an${y >= 2 ? 's' : ''}`
}
