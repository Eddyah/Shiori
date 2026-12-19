// Placement des furigana d'une colonne (ou d'une ligne) dans la place libre.
//
// Chaque groupe de kanji reçoit sa lecture à côté de lui : à droite d'une
// colonne, au-dessus d'une ligne. On cherche la plus grande taille de texte
// pour laquelle toutes les lectures tiennent : dans l'espace libre avant la
// colonne voisine, sans se chevaucher entre elles et sans glisser en face d'un
// autre kanji. Si même la plus petite taille lisible ne tient pas, la colonne
// est « serrée » : ses furigana iront dans le panneau du bas.

export type Rect = { x: number; y: number; w: number; h: number }
/** Groupe de kanji : position (en caractères depuis le début de la zone), longueur, lecture. */
export type Seg = { from: number; len: number; ruby: string }
/** Un caractère de furigana : position du coin haut gauche (colonne) ou du milieu bas (ligne). */
export type Glyph = { c: string; x: number; y: number }

/** Plus petite taille de furigana jugée lisible sur l'écran du téléphone (points). */
export const MIN_RUBY = 7
const MAX_RUBY = 18

/** Taille la plus grande possible a priori pour cette zone (avant de vérifier que tout tient). */
export function maxRubySize(r: Rect, n: number, vertical: boolean, room: number) {
  const cell = (vertical ? r.h : r.w) / Math.max(1, n)
  const thick = vertical ? r.w : r.h
  return Math.min(MAX_RUBY, Math.min(cell, thick) * 0.5, room * 0.9)
}

/**
 * Place les lectures à la taille `size`, ou rend null si elles ne tiennent pas
 * le long de la zone (sauf avec `strict` à false : on les place quand même).
 */
export function layoutRuby(r: Rect, n: number, vertical: boolean, segs: Seg[], size: number, strict = true): Glyph[] | null {
  const start = vertical ? r.y : r.x
  const length = vertical ? r.h : r.w
  const cell = length / Math.max(1, n)
  const step = size // les kana sont aussi larges que hauts
  const gap = size * 0.2
  const slack = cell * 0.4 // débord permis au-delà des bouts de la zone
  const maxShift = cell * 0.6 // écart permis entre une lecture et son kanji
  const spans = segs.map((s) => {
    const m = [...s.ruby].length
    const l = m * step
    const want = start + (s.from + s.len / 2) * cell - l / 2
    return { m, l, want, at: want }
  })
  // Pousser vers la fin les lectures qui se chevauchent, puis revenir en arrière
  // si la dernière dépasse le bout de la zone.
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

/** Plus grande taille (par pas de 0,5) où tout tient, entre MIN_RUBY et `max` ; null sinon. */
export function fitRuby(r: Rect, n: number, vertical: boolean, segs: Seg[], max: number): number | null {
  if (!segs.length) return max
  for (let size = Math.floor(max * 2) / 2; size >= MIN_RUBY; size -= 0.5) {
    if (layoutRuby(r, n, vertical, segs, size)) return size
  }
  return null
}
