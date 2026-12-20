// Slanted or curved lines (2026-12-20, page photographed at an angle): the
// worker rereads them straightened (rereadSlanted) and returns for each an
// upright box, as if the line were straight and centred at the same place,
// plus its real centre line in the image (path). The rest of the app
// (bubbles, furigana, panel) works on the upright box; only drawing the
// furigana and taps go through here to follow the real line.

/** Centre line in points (x, y), from the start to the end of the line, and cumulative length. */
export type Bend = { xs: number[]; ys: number[]; cum: number[]; vertical: boolean; s0: number; c0: number }

/**
 * path: centre line (x0, y0, x1, y1…) already mapped to the screen. box: upright
 * box on screen (the start of the line is its left edge, or its top for
 * a column; the centre line goes through its middle).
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

// Point of the centre line at distance s from the start, and its direction.
function at(b: Bend, s: number) {
  const n = b.cum.length
  let i = 0
  while (i < n - 2 && b.cum[i + 1] < s) i++
  const seg = b.cum[i + 1] - b.cum[i] || 1
  const t = (s - b.cum[i]) / seg // beyond the ends: extended as a straight line
  const dx = b.xs[i + 1] - b.xs[i]
  const dy = b.ys[i + 1] - b.ys[i]
  return { x: b.xs[i] + t * dx, y: b.ys[i] + t * dy, dir: Math.atan2(dy, dx) }
}

/**
 * A point of the upright box (x, y) mapped onto the real line: position and
 * rotation to apply to what is drawn there (relative to the upright box).
 */
export function bendPoint(b: Bend, x: number, y: number) {
  const s = (b.vertical ? y : x) - b.s0
  const t = (b.vertical ? x : y) - b.c0
  const p = at(b, s)
  const rot = p.dir - (b.vertical ? Math.PI / 2 : 0)
  // Offset across the line in the upright box, rotated like the line at that point.
  const ox = b.vertical ? t : 0
  const oy = b.vertical ? 0 : t
  return { x: p.x + ox * Math.cos(rot) - oy * Math.sin(rot), y: p.y + ox * Math.sin(rot) + oy * Math.cos(rot), rot }
}

/** The inverse: a point tapped on the image, mapped back into the upright box. */
export function unbendPoint(b: Bend, x: number, y: number) {
  // Nearest segment of the centre line.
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
  // v is counted to the right of the line's direction: downwards for a
  // row, to the left for a column.
  const s = b.s0 + best.s
  return b.vertical ? { x: b.c0 - best.t, y: s } : { x: s, y: b.c0 + best.t }
}
