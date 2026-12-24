// The binding of an open book on a manga page: the page aimed at fills the
// photo, the facing one shows as a strip at its edge. (The user, 2026-12-24:
// bubble 1 of her page was the facing page's. The rule for novels, `otherPage`
// in src/scan/scanner.ts, starts from a block of text, which a manga lacks.)
// What gives a binding away: the pages sink into it, so the lines printed
// across them (panel edges, mostly) go down to it on its left and up again on
// its right. Within one page they go on straight past a panel edge, or bend the
// other way, since a page bulges. Two checks on top of that: a stroke follows
// it (shadow, page edge or panel edge) and it runs through no text.
// Seen from right above, the lines do not bend: nothing is found and the facing
// page is read, rather than risk a bubble of the page aimed at.
// Pure functions: no canvas here.

export type Gray = { data: Uint8ClampedArray | Uint8Array; w: number; h: number }
export type Rect = { x: number; y: number; width: number; height: number }

// Width of the image given to findBinding; the sizes below are in its pixels.
export const BINDING_WIDTH = 480
// Widest strip taken for a facing page: beyond, both pages are meant.
export const STRIP = 0.35
const EDGE = 12
const BEND = 20 // degrees between the lines of the two sides
const SOLID = 0.7 // share of the height along which the stroke is there
const HELD = 0.5 // see holds
const CONTRAST = 14 // difference of grey that counts as a stroke
const NEAR = 5 // lines looked at on each side, from NEAR to FAR
const FAR = 45
const LEANS = [-0.3, -0.24, -0.18, -0.12, -0.06, 0, 0.06, 0.12, 0.18, 0.24, 0.3] // dx / dy
const BINS = 60 // slopes from -60 to 60 degrees
const REACH = 9 // the stroke is looked for this far from the straight line

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)

function blur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const r = Math.ceil(sigma * 2.5)
  const k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)))
  const sum = k.reduce((a, b) => a + b, 0)
  const mid = new Float32Array(w * h)
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const inside = x >= r && x < w - r
      let s = 0
      for (let i = -r; i <= r; i++) s += k[i + r] * src[y * w + (inside ? x + i : clamp(x + i, 0, w - 1))]
      mid[y * w + x] = s / sum
    }
  for (let y = 0; y < h; y++)
    for (let i = -r; i <= r; i++) {
      const from = clamp(y + i, 0, h - 1) * w
      const f = k[i + r] / sum
      for (let x = 0; x < w; x++) out[y * w + x] += f * mid[from + x]
    }
  return out
}

// Mean over 2 r + 1 pixels, along the rows then down the columns, for each r:
// three of them make a wide blur, much faster than `blur`.
function boxes(src: Float32Array, w: number, h: number, rs: number[]): Float32Array {
  let a = src
  for (const r of rs) {
    const b = new Float32Array(w * h)
    for (let y = 0; y < h; y++) {
      const o = y * w
      let s = 0
      for (let x = -r; x <= r; x++) s += a[o + clamp(x, 0, w - 1)]
      for (let x = 0; x < w; x++) {
        b[o + x] = s
        s += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)]
      }
    }
    const c = new Float32Array(w * h)
    const sum = new Float64Array(w)
    for (let y = -r; y <= r; y++) for (let x = 0, o = clamp(y, 0, h - 1) * w; x < w; x++) sum[x] += b[o + x]
    const n = (2 * r + 1) ** 2
    for (let y = 0; y < h; y++) {
      const o = y * w
      const add = Math.min(h - 1, y + r + 1) * w
      const drop = Math.max(0, y - r) * w
      for (let x = 0; x < w; x++) {
        c[o + x] = sum[x] / n
        sum[x] += b[add + x] - b[drop + x]
      }
    }
    a = c
  }
  return a
}

// The clear lines that are not steep: x, y and slope (as a bin, + = goes down to
// the right) of each of their pixels.
function printedLines(g: Float32Array, w: number, h: number) {
  const a = blur(g, w, h, 1)
  const xx = new Float32Array(w * h)
  const yy = new Float32Array(w * h)
  const xy = new Float32Array(w * h)
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x
      const gx = a[p - w + 1] + 2 * a[p + 1] + a[p + w + 1] - a[p - w - 1] - 2 * a[p - 1] - a[p + w - 1]
      const gy = a[p + w - 1] + 2 * a[p + w] + a[p + w + 1] - a[p - w - 1] - 2 * a[p - w] - a[p - w + 1]
      xx[p] = gx * gx
      yy[p] = gy * gy
      xy[p] = gx * gy
    }
  const [sx, sy, sxy] = [xx, yy, xy].map((m) => boxes(m, w, h, [2, 3, 3]))
  const xs: number[] = []
  const ys: number[] = []
  const bins: number[] = []
  for (let p = 0; p < w * h; p++) {
    const sum = sx[p] + sy[p]
    if (sum < 1600 || Math.hypot(sx[p] - sy[p], 2 * sxy[p]) < 0.8 * sum) continue
    const across = (Math.atan2(2 * sxy[p], sx[p] - sy[p]) * 90) / Math.PI
    const slope = across > 0 ? across - 90 : across + 90
    if (Math.abs(slope) >= 60) continue
    xs.push(p % w)
    ys.push((p / w) | 0)
    bins.push(Math.floor(((slope + 60) * BINS) / 120))
  }
  return { xs, ys, bins }
}

type Line = { bend: number; x: number; lean: number }

// Straight lines, x + lean · (y - h / 2), on both sides of which the printed
// lines bend as at a binding, the sharpest bend first.
function bends(lines: ReturnType<typeof printedLines>, w: number, h: number, x0: number, x1: number): Line[] {
  const out: Line[] = []
  for (const lean of LEANS) {
    // Slopes counted by column of the image leaned the other way, then summed
    // up from the left.
    const c = new Int32Array((w + 1) * BINS)
    lines.xs.forEach((x, i) => {
      const at = Math.round(x - lean * (lines.ys[i] - h / 2))
      if (at >= 0 && at < w) c[(at + 1) * BINS + lines.bins[i]]++
    })
    for (let i = BINS; i < c.length; i++) c[i] += c[i - BINS]
    // Middle slope between two columns, null with too little to tell.
    const middle = (from: number, to: number): number | null => {
      from = clamp(from, 0, w)
      to = clamp(to, 0, w)
      if (to - from < 6) return null
      let n = 0
      for (let b = 0; b < BINS; b++) n += c[to * BINS + b] - c[from * BINS + b]
      if (n < 0.4 * h || n < 0.04 * (to - from) * h) return null
      let seen = 0
      let b = -1
      while (seen < n / 2) {
        b++
        seen += c[to * BINS + b] - c[from * BINS + b]
      }
      return ((b + 0.5) * 120) / BINS - 60
    }
    for (let x = x0; x < x1; x += 3) {
      const l = middle(x - FAR, x - NEAR + 1)
      const r = l === null ? null : middle(x + NEAR, x + FAR)
      if (l !== null && r !== null && l - r >= BEND) out.push({ bend: l - r, x, lean })
    }
  }
  return out.sort((a, b) => b.bend - a.bend)
}

// The stroke that follows a line from top to bottom: its x at each row, and the
// share of the height where it is there without a break.
function stroke(g: Float32Array, w: number, h: number, line: Line): { x: number[]; solid: number } {
  const n = 2 * REACH + 1
  const left = (y: number) => Math.round(line.x + line.lean * (y - h / 2)) - REACH
  const at = (x: number, y: number) => g[clamp(y - 1, 0, h - 1) * w + x] + g[y * w + x] + g[clamp(y + 1, 0, h - 1) * w + x]
  const on = new Float32Array(n * h)
  for (let y = 0; y < h; y++)
    for (let i = 0; i < n; i++) {
      const x = left(y) + i
      if (x < 2 || x >= w - 2) continue
      const d = Math.max(Math.abs(at(x + 1, y) - at(x - 1, y)), Math.abs(at(x + 2, y) - at(x - 2, y))) / 3
      on[y * n + i] = Math.min(1, d / CONTRAST)
    }
  // Best way down, one pixel aside at most from one row to the next.
  const sum = on.slice()
  const from = new Int8Array(n * h)
  for (let y = 1; y < h; y++)
    for (let i = 0; i < n; i++) {
      const up = (y - 1) * n + i
      let best = sum[up]
      let k = 0
      if (i > 0 && sum[up - 1] - 0.12 > best) [best, k] = [sum[up - 1] - 0.12, -1]
      if (i < n - 1 && sum[up + 1] - 0.12 > best) [best, k] = [sum[up + 1] - 0.12, 1]
      sum[y * n + i] += best
      from[y * n + i] = k
    }
  let i = 0
  for (let j = 1; j < n; j++) if (sum[(h - 1) * n + j] > sum[(h - 1) * n + i]) i = j
  const x = new Array<number>(h)
  const there = new Array<number>(h)
  for (let y = h - 1; y >= 0; y--) {
    x[y] = left(y) + i
    there[y] = on[y * n + i]
    i += from[y * n + i]
  }
  // Longest run, short gaps included.
  let top = 0
  let run = 0
  let start = 0
  let long = 0
  there.forEach((v, y) => {
    if (run <= 0) [run, start] = [0, y]
    run += v - SOLID
    if (run > top) [top, long] = [run, y + 1 - start]
  })
  return { x, solid: long / h }
}

// How well the bend holds all the way down (0 to 1): a line that leaves the
// binding has the same page on both sides at one end. Quarters of the height
// with too few printed lines do not count.
function holds(lines: ReturnType<typeof printedLines>, x: number[]): number {
  const h = x.length
  const c = [0, 1, 2, 3].map(() => [new Int32Array(BINS), new Int32Array(BINS)])
  lines.xs.forEach((px, i) => {
    const y = lines.ys[i]
    const d = px - x[y]
    if (Math.abs(d) >= NEAR && Math.abs(d) < FAR) c[Math.floor((4 * y) / h)][d < 0 ? 0 : 1][lines.bins[i]]++
  })
  const middle = (bins: Int32Array) => {
    const n = bins.reduce((a, b) => a + b, 0)
    let seen = 0
    return n < 0.1 * h ? null : (bins.findIndex((v) => (seen += v) >= n / 2) * 120) / BINS
  }
  let sum = 0
  let n = 0
  for (const [l, r] of c) {
    const [a, b] = [middle(l), middle(r)]
    if (a === null || b === null) continue
    sum += clamp((a - b) / BEND, 0, 1)
    n++
  }
  return n ? sum / n : 0
}

// How badly the line parts the printed lines of that side of the image: mean gap
// between the slope of each and the middle slope of its page. Always counted on
// the same lines, so that two places for the binding can be compared.
function misfit(lines: ReturnType<typeof printedLines>, x: number[]): number {
  const c = [new Int32Array(BINS), new Int32Array(BINS)]
  lines.xs.forEach((px, i) => c[px < x[lines.ys[i]] ? 0 : 1][lines.bins[i]]++)
  let sum = 0
  for (const bins of c) {
    const n = bins.reduce((a, b) => a + b, 0)
    let seen = 0
    const middle = bins.findIndex((v) => (seen += v) >= n / 2)
    bins.forEach((v, b) => (sum += v * Math.min(15, Math.abs(b - middle))))
  }
  return sum / Math.max(1, lines.xs.length)
}

// Does the line go through that text? (Not merely along its edge.)
function through(x: number[], t: Rect): boolean {
  const from = clamp(Math.round(t.y), 0, x.length)
  const to = clamp(Math.round(t.y + t.height), 0, x.length)
  let hit = 0
  for (let y = from; y < to; y++) if (x[y] > t.x + 0.2 * t.width && x[y] < t.x + 0.8 * t.width) hit++
  return to > from && hit > 0.2 * (to - from)
}

/**
 * The binding of the strip at that side of the photo, if there is one: its x at
 * each row. `texts`: the boxes of the text read for sure, in the same pixels.
 */
export function findBinding(img: Gray, side: 'left' | 'right', texts: Rect[] = []): number[] | null {
  const { h } = img
  // Only that side of the image is worked on.
  const strip = Math.round(img.w * STRIP)
  const w = Math.min(img.w, strip + FAR + 12)
  const off = side === 'left' ? 0 : img.w - w
  const g = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = img.data[y * img.w + x + off]
  const [x0, x1] = side === 'left' ? [EDGE, strip] : [w - strip, w - EDGE]
  const tried: Line[] = []
  let best: number[] | null = null
  let least = Infinity
  const lines = printedLines(g, w, h)
  for (const line of bends(lines, w, h, x0, x1)) {
    if (tried.some((t) => Math.abs(t.x - line.x) < 7 && Math.abs(t.lean - line.lean) < 0.07)) continue
    if (tried.push(line) > 24) break
    // Several lines show the bend: the binding is the one that parts them best.
    const s = stroke(g, w, h, line)
    if (s.solid < SOLID) continue
    if (holds(lines, s.x) < HELD) continue
    const bad = misfit(lines, s.x)
    if (bad >= least) continue
    const x = s.x.map((v) => v + off)
    if (!texts.some((t) => through(x, t))) [best, least] = [x, bad]
  }
  return best
}
