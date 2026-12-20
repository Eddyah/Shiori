// Lignes penchées ou courbées (2026-12-20, page photographiée de biais) : le
// worker les relit remises droites (rereadSlanted) et rend pour chacune un
// cadre droit, comme si la ligne était droite et centrée au même endroit,
// plus sa ligne médiane réelle dans l'image (path). Tout le reste de l'app
// (bulles, furigana, panneau) travaille sur le cadre droit ; seuls le dessin
// des furigana et le toucher passent par ici pour suivre la vraie ligne.

/** Ligne médiane en points (x, y), du début à la fin de la ligne, et longueur cumulée. */
export type Bend = { xs: number[]; ys: number[]; cum: number[]; vertical: boolean; s0: number; c0: number }

/**
 * path : ligne médiane (x0, y0, x1, y1…) déjà ramenée à l'écran. box : cadre
 * droit à l'écran (le début de la ligne est son bord gauche, ou son haut pour
 * une colonne ; la ligne médiane passe par son milieu).
 */
export function makeBend(path: number[], vertical: boolean, box: { x: number; y: number; w: number; h: number }): Bend | undefined {
  if (path.length < 4) return undefined
  const xs: number[] = []
  const ys: number[] = []
  const cum: number[] = []
  for (let i = 0; i + 1 < path.length; i += 2) {
    const x = path[i]
    const y = path[i + 1]
    cum.push(xs.length ? cum[cum.length - 1] + Math.hypot(x - xs[xs.length - 1], y - ys[ys.length - 1]) : 0)
    xs.push(x)
    ys.push(y)
  }
  return { xs, ys, cum, vertical, s0: vertical ? box.y : box.x, c0: vertical ? box.x + box.w / 2 : box.y + box.h / 2 }
}

// Point de la ligne médiane à la distance s du début, et sa direction.
function at(b: Bend, s: number) {
  const n = b.cum.length
  let i = 0
  while (i < n - 2 && b.cum[i + 1] < s) i++
  const seg = b.cum[i + 1] - b.cum[i] || 1
  const t = (s - b.cum[i]) / seg // hors des bouts : prolongée en ligne droite
  const dx = b.xs[i + 1] - b.xs[i]
  const dy = b.ys[i + 1] - b.ys[i]
  return { x: b.xs[i] + t * dx, y: b.ys[i] + t * dy, dir: Math.atan2(dy, dx) }
}

/**
 * Un point du cadre droit (x, y) ramené sur la vraie ligne : position et
 * rotation à appliquer à ce qui est dessiné là (par rapport au cadre droit).
 */
export function bendPoint(b: Bend, x: number, y: number) {
  const s = (b.vertical ? y : x) - b.s0
  const t = (b.vertical ? x : y) - b.c0
  const p = at(b, s)
  const rot = p.dir - (b.vertical ? Math.PI / 2 : 0)
  // Décalage en travers dans le cadre droit, tourné comme la ligne à cet endroit.
  const ox = b.vertical ? t : 0
  const oy = b.vertical ? 0 : t
  return { x: p.x + ox * Math.cos(rot) - oy * Math.sin(rot), y: p.y + ox * Math.sin(rot) + oy * Math.cos(rot), rot }
}

/** L'inverse : un point touché sur l'image, ramené dans le cadre droit. */
export function unbendPoint(b: Bend, x: number, y: number) {
  // Segment de la ligne médiane le plus proche.
  let best = { d: Infinity, s: 0, t: 0 }
  for (let i = 0; i + 1 < b.xs.length; i++) {
    const dx = b.xs[i + 1] - b.xs[i]
    const dy = b.ys[i + 1] - b.ys[i]
    const L = Math.hypot(dx, dy) || 1
    const ux = dx / L
    const uy = dy / L
    const u = (x - b.xs[i]) * ux + (y - b.ys[i]) * uy
    const v = -(x - b.xs[i]) * uy + (y - b.ys[i]) * ux
    const off = u < 0 && i > 0 ? -u : u > L && i < b.xs.length - 2 ? u - L : 0
    const d = Math.abs(v) + off
    if (d < best.d) best = { d, s: b.cum[i] + u, t: v }
  }
  // v est compté vers la droite de la direction de la ligne : en bas pour une
  // ligne, à gauche pour une colonne.
  const s = b.s0 + best.s
  return b.vertical ? { x: b.c0 - best.t, y: s } : { x: s, y: b.c0 + best.t }
}
