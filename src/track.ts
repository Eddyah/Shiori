// Suivi du mouvement de la caméra entre deux images, pour que les furigana
// restent collés au texte quand la main bouge, sans attendre la lecture suivante.
// On compare des vignettes en niveaux de gris et on cherche le décalage
// (translation seule) qui les fait le mieux coïncider, du grossier au fin.

export type Thumb = { w: number; h: number; px: Float32Array }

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
  // On retire la luminosité moyenne : l'exposition automatique change d'une image à l'autre.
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

// Écart moyen entre cur(x, y) et ref(x - dx, y - dy) sur la zone commune.
function cost(ref: Thumb, cur: Thumb, dx: number, dy: number, margin: number) {
  const x0 = Math.max(margin, dx)
  const x1 = Math.min(cur.w - margin, ref.w + dx)
  const y0 = Math.max(margin, dy)
  const y1 = Math.min(cur.h - margin, ref.h + dy)
  if (x1 <= x0 || y1 <= y0) return Infinity
  const a = cur.px
  const b = ref.px
  let s = 0
  for (let y = y0; y < y1; y++) {
    let i = y * cur.w + x0
    let j = (y - dy) * ref.w + x0 - dx
    for (let x = x0; x < x1; x++) s += Math.abs(a[i++] - b[j++])
  }
  return s / ((x1 - x0) * (y1 - y0))
}

const COARSE_RANGE = 12

// Décalage du contenu de `ref` vers `cur`, en pixels de vignette.
// Recherche large sur la vignette réduite 4 fois, puis affinage à chaque niveau.
// `lost` vaut vrai si le mouvement est trop grand pour être suivi.
export function estimateShift(ref: Thumb, cur: Thumb, refHalf?: Thumb) {
  if (ref.w !== cur.w || ref.h !== cur.h) return { dx: 0, dy: 0, lost: true }
  const r1 = refHalf ?? half(ref)
  const c1 = half(cur)
  const r2 = half(r1)
  const c2 = half(c1)
  let best = { dx: 0, dy: 0, c: Infinity }
  const R = COARSE_RANGE
  for (let dy = -R; dy <= R; dy++)
    for (let dx = -R; dx <= R; dx++) {
      const c = cost(r2, c2, dx, dy, 2)
      if (c < best.c) best = { dx, dy, c }
    }
  const lost = Math.abs(best.dx) >= R || Math.abs(best.dy) >= R
  const refine = (a: Thumb, b: Thumb, cx: number, cy: number) => {
    let r = { dx: cx, dy: cy, c: Infinity }
    for (let dy = cy - 2; dy <= cy + 2; dy++)
      for (let dx = cx - 2; dx <= cx + 2; dx++) {
        const c = cost(a, b, dx, dy, 3)
        if (c < r.c) r = { dx, dy, c }
      }
    return r
  }
  const mid = refine(r1, c1, best.dx * 2, best.dy * 2)
  const fine = refine(ref, cur, mid.dx * 2, mid.dy * 2)
  // Précision sous le pixel : sommet de la parabole passant par les trois coûts voisins.
  const sub = (a: number, b: number, c: number) => {
    const d = a - 2 * b + c
    return d > 0 ? Math.max(-0.5, Math.min(0.5, (a - c) / (2 * d))) : 0
  }
  const sx = sub(cost(ref, cur, fine.dx - 1, fine.dy, 3), fine.c, cost(ref, cur, fine.dx + 1, fine.dy, 3))
  const sy = sub(cost(ref, cur, fine.dx, fine.dy - 1, 3), fine.c, cost(ref, cur, fine.dx, fine.dy + 1, 3))
  return { dx: fine.dx + sx, dy: fine.dy + sy, lost }
}

export { half as halfThumb }
