// Tracking camera motion between two frames, so that furigana stay
// stuck to the text when the hand moves or comes closer, without waiting
// for the next read. We compare greyscale thumbnails and look for the
// shift and scale change (zoom when coming closer) that make them
// match best, from coarse to fine.
//
// Estimated transform, in thumbnail pixels, thumbnail centre c:
//   current point = s × (reference point − c) + c + (dx, dy)

export type Thumb = { w: number; h: number; px: Float32Array }
export type Pyramid = { l0: Thumb; l1: Thumb; l2: Thumb }
export type Motion = { s: number; dx: number; dy: number; lost: boolean }

export const THUMB_W = 192

let canvas: HTMLCanvasElement | null = null

export function grabThumb(el: CanvasImageSource, srcW: number, srcH: number): Thumb {
  const w = THUMB_W
  const h = Math.max(8, Math.round((THUMB_W * srcH) / srcW))
  canvas ??= document.createElement('canvas')
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(el, 0, 0, w, h)
  const data = ctx.getImageData(0, 0, w, h).data
  const px = new Float32Array(w * h)
  let sum = 0
  for (let i = 0; i < px.length; i++) {
    const v = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114
    px[i] = v
    sum += v
  }
  // Remove the mean brightness: auto exposure changes from one frame to the next.
  const mean = sum / px.length
  for (let i = 0; i < px.length; i++) px[i] -= mean
  return { w, h, px }
}

function half(t: Thumb): Thumb {
  const w = t.w >> 1
  const h = t.h >> 1
  const px = new Float32Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = 2 * y * t.w + 2 * x
      px[y * w + x] = (t.px[i] + t.px[i + 1] + t.px[i + t.w] + t.px[i + t.w + 1]) / 4
    }
  return { w, h, px }
}

export function pyramid(t: Thumb): Pyramid {
  const l1 = half(t)
  return { l0: t, l1, l2: half(l1) }
}

let rxs = new Int32Array(0)

// Mean difference between cur(x, y) and ref at the matching point (nearest neighbour),
// over the common area.
function cost(ref: Thumb, cur: Thumb, s: number, dx: number, dy: number, margin: number, step = 1) {
  const cx = (cur.w - 1) / 2
  const cy = (cur.h - 1) / 2
  const inv = 1 / s
  const x0 = margin
  const x1 = cur.w - margin
  if (rxs.length < x1 - x0) rxs = new Int32Array(x1 - x0)
  for (let x = x0; x < x1; x++) {
    const rx = Math.round((x - cx - dx) * inv + cx)
    rxs[x - x0] = rx >= 0 && rx < ref.w ? rx : -1
  }
  const a = cur.px
  const b = ref.px
  let sum = 0
  let n = 0
  for (let y = margin; y < cur.h - margin; y += step) {
    const ry = Math.round((y - cy - dy) * inv + cy)
    if (ry < 0 || ry >= ref.h) continue
    const row = y * cur.w
    const rrow = ry * ref.w
    for (let x = x0; x < x1; x++) {
      const rx = rxs[x - x0]
      if (rx < 0) continue
      sum += Math.abs(a[row + x] - b[rrow + rx])
      n++
    }
  }
  // Less than a third of overlap: comparison is meaningless.
  return n * 3 * step > (x1 - x0) * (cur.h - 2 * margin) ? sum / n : Infinity
}

// Vertex of the parabola through three neighbouring costs (sub-step precision).
function vertex(a: number, b: number, c: number) {
  const d = a - 2 * b + c
  return d > 0 && Number.isFinite(d) ? Math.max(-0.5, Math.min(0.5, (a - c) / (2 * d))) : 0
}

// Grey-level standard deviation under 2 (out of 255): plain image.
function flat(t: Thumb) {
  let v = 0
  for (let i = 0; i < t.px.length; i++) v += t.px[i] * t.px[i]
  return v / t.px.length < 4
}

const COARSE_RANGE = 12
const SCALE_STEP = 0.015

// Motion from `ref` to `cur`. `prior`: motion found at the previous frame
// against the same reference (it changes little from frame to frame), which
// lets us search around it rather than everywhere.
// `lost` is true if the motion is too large to track.
export function estimateMotion(ref: Pyramid, cur: Pyramid, prior: { s: number; dx: number; dy: number } = { s: 1, dx: 0, dy: 0 }): Motion {
  if (ref.l0.w !== cur.l0.w || ref.l0.h !== cur.l0.h) return { s: 1, dx: 0, dy: 0, lost: true }
  // Plain image (blank page, wall): nothing to track. Two plain images: we
  // call them still; only one: the view changed.
  const fa = flat(ref.l2)
  const fb = flat(cur.l2)
  if (fa || fb) return { s: 1, dx: 0, dy: 0, lost: fa !== fb }
  // Starting scale rounded to the grid: otherwise the estimate oscillates from
  // frame to frame around the true value (fake motion, still image).
  const sP = 1 + Math.round((prior.s - 1) / SCALE_STEP) * SCALE_STEP
  const R = COARSE_RANGE

  // 1. Coarse shift, on the thumbnail reduced 4 times: first around the
  // previous motion, then everywhere if the answer touches the window edge.
  const search = (cx: number, cy: number, r: number) => {
    let b = { dx: cx, dy: cy, c: Infinity }
    for (let dy = Math.max(-R, cy - r); dy <= Math.min(R, cy + r); dy++)
      for (let dx = Math.max(-R, cx - r); dx <= Math.min(R, cx + r); dx++) {
        const c = cost(ref.l2, cur.l2, sP, dx, dy, 2)
        if (c < b.c) b = { dx, dy, c }
      }
    return b
  }
  const px = Math.max(-R, Math.min(R, Math.round(prior.dx / 4)))
  const py = Math.max(-R, Math.min(R, Math.round(prior.dy / 4)))
  let best = search(px, py, 4)
  if (Math.abs(best.dx - px) >= 4 || Math.abs(best.dy - py) >= 4) best = search(0, 0, R)
  const lost = !Number.isFinite(best.c) || Math.abs(best.dx) >= R || Math.abs(best.dy) >= R

  // 2. Intermediate level: shift refined, then scale, then shift at that scale.
  let mid = { dx: best.dx * 2, dy: best.dy * 2, c: Infinity }
  for (let dy = best.dy * 2 - 1; dy <= best.dy * 2 + 1; dy++)
    for (let dx = best.dx * 2 - 1; dx <= best.dx * 2 + 1; dx++) {
      const c = cost(ref.l1, cur.l1, sP, dx, dy, 3)
      if (c < mid.c) mid = { dx, dy, c }
    }
  // Scale and shift searched together: a small zoom also moves the best shift.
  const byScale: number[] = []
  let mid2 = { k: 0, dx: mid.dx, dy: mid.dy, c: mid.c }
  for (let k = -1; k <= 1; k++) {
    let m = Infinity
    for (let dy = mid.dy - 1; dy <= mid.dy + 1; dy++)
      for (let dx = mid.dx - 1; dx <= mid.dx + 1; dx++) {
        const c = k === 0 && dx === mid.dx && dy === mid.dy ? mid.c : cost(ref.l1, cur.l1, sP * (1 + k * SCALE_STEP), dx, dy, 3)
        if (c < m) m = c
        if (c < mid2.c) mid2 = { k, dx, dy, c }
      }
    byScale.push(m)
  }
  // Vertex of the parabola if the best is in the middle; otherwise a whole step.
  const subS = mid2.k === 0 ? vertex(byScale[0], byScale[1], byScale[2]) : 0
  const s = sP * (1 + (mid2.k + subS) * SCALE_STEP)

  // 3. Full thumbnail (every other row): fine shift, sub-pixel precision.
  let fine = { dx: mid2.dx * 2, dy: mid2.dy * 2, c: Infinity }
  for (let dy = mid2.dy * 2 - 1; dy <= mid2.dy * 2 + 1; dy++)
    for (let dx = mid2.dx * 2 - 1; dx <= mid2.dx * 2 + 1; dx++) {
      const c = cost(ref.l0, cur.l0, s, dx, dy, 3, 2)
      if (c < fine.c) fine = { dx, dy, c }
    }
  const at = (dx: number, dy: number) => cost(ref.l0, cur.l0, s, dx, dy, 3, 2)
  const sx = vertex(at(fine.dx - 1, fine.dy), fine.c, at(fine.dx + 1, fine.dy))
  const sy = vertex(at(fine.dx, fine.dy - 1), fine.c, at(fine.dx, fine.dy + 1))
  return { s, dx: fine.dx + sx, dy: fine.dy + sy, lost }
}
