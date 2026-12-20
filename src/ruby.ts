// Placement of a column's (or a row's) furigana in the free space.
//
// Each kanji group gets its reading next to it: to the right of a
// column, above a row. We look for the largest text size at which
// all readings fit: in the free space before the neighbouring column,
// without overlapping each other and without sliding next to another
// kanji. If even the smallest readable size does not fit, the column
// is "tight": its furigana go to the bottom panel.

export type Rect = { x: number; y: number; w: number; h: number }
/** Kanji group: position (in characters from the start of the zone), length, reading. */
export type Seg = { from: number; len: number; ruby: string }
/** One furigana character: position of the top-left corner (column) or of the bottom middle (row). */
export type Glyph = { c: string; x: number; y: number }

/** Smallest furigana size deemed readable on the phone screen (points). */
export const MIN_RUBY = 7
const MAX_RUBY = 18

/** Largest size possible a priori for this zone (before checking that everything fits). */
export function maxRubySize(r: Rect, n: number, vertical: boolean, room: number) {
  const cell = (vertical ? r.h : r.w) / Math.max(1, n)
  const thick = vertical ? r.w : r.h
  return Math.min(MAX_RUBY, Math.min(cell, thick) * 0.5, room * 0.9)
}

/**
 * Places the readings at size `size`, or returns null if they do not fit
 * along the zone (unless `strict` is false: they are placed anyway).
 */
export function layoutRuby(r: Rect, n: number, vertical: boolean, segs: Seg[], size: number, strict = true): Glyph[] | null {
  const start = vertical ? r.y : r.x
  const length = vertical ? r.h : r.w
  const cell = length / Math.max(1, n)
  const step = size // kana are as wide as they are tall
  const gap = size * 0.2
  const slack = cell * 0.4 // overflow allowed beyond the ends of the zone
  const maxShift = cell * 0.6 // gap allowed between a reading and its kanji
  const spans = segs.map((s) => {
    const m = [...s.ruby].length
    const l = m * step
    const want = start + (s.from + s.len / 2) * cell - l / 2
    return { m, l, want, at: want }
  })
  // Push overlapping readings towards the end, then move back
  // if the last one goes past the end of the zone.
  for (let i = 0; i < spans.length; i++) {
    const s = spans[i]
    s.at = Math.max(s.want, i > 0 ? spans[i - 1].at + spans[i - 1].l + gap : -Infinity, start - slack)
  }
  for (let i = spans.length - 1; i >= 0; i--) {
    const s = spans[i]
    const limit = i < spans.length - 1 ? spans[i + 1].at - gap - s.l : start + length + slack - s.l
    s.at = Math.min(s.at, limit)
  }
  for (let i = 0; strict && i < spans.length; i++) {
    const s = spans[i]
    if (s.at < start - slack - 0.5) return null
    if (s.at + s.l > start + length + slack + 0.5) return null
    if (Math.abs(s.at - s.want) > maxShift) return null
    if (i > 0 && s.at < spans[i - 1].at + spans[i - 1].l + gap - 0.5) return null
  }
  const glyphs: Glyph[] = []
  segs.forEach((seg, i) => {
    ;[...seg.ruby].forEach((c, j) => {
      const along = spans[i].at + j * step
      glyphs.push(vertical ? { c, x: r.x + r.w + 1, y: along } : { c, x: along + step / 2, y: r.y - 1 })
    })
  })
  return glyphs
}

/** Largest size (in steps of 0.5) where everything fits, between MIN_RUBY and `max`; null otherwise. */
export function fitRuby(r: Rect, n: number, vertical: boolean, segs: Seg[], max: number): number | null {
  if (!segs.length) return max
  for (let size = Math.floor(max * 2) / 2; size >= MIN_RUBY; size -= 0.5) {
    if (layoutRuby(r, n, vertical, segs, size)) return size
  }
  return null
}
