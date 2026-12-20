// Suivi du mouvement de la caméra entre deux images, pour que les furigana
// restent collés au texte quand la main bouge ou s'approche, sans attendre la
// lecture suivante. On compare des vignettes en niveaux de gris et on cherche
// le décalage et le changement d'échelle (zoom quand on s'approche) qui les
// font le mieux coïncider, du grossier au fin.
//
// Transformation estimée, en pixels de vignette, centre c de la vignette :
//   point actuel = s × (point de référence − c) + c + (dx, dy)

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

export function pyramid(t: Thumb): Pyramid {
  const l1 = half(t)
  return { l0: t, l1, l2: half(l1) }
}

let rxs = new Int32Array(0)

// Écart moyen entre cur(x, y) et ref au point correspondant (plus proche voisin),
// sur la zone commune.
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
  // Moins d'un tiers de recouvrement : comparaison sans valeur.
  return n * 3 * step > (x1 - x0) * (cur.h - 2 * margin) ? sum / n : Infinity
}

// Sommet de la parabole passant par trois coûts voisins (précision sous le pas).
function vertex(a: number, b: number, c: number) {
  const d = a - 2 * b + c
  return d > 0 && Number.isFinite(d) ? Math.max(-0.5, Math.min(0.5, (a - c) / (2 * d))) : 0
}

// Écart type des niveaux de gris sous 2 (sur 255) : image unie.
function flat(t: Thumb) {
  let v = 0
  for (let i = 0; i < t.px.length; i++) v += t.px[i] * t.px[i]
  return v / t.px.length < 4
}

const COARSE_RANGE = 12
const SCALE_STEP = 0.015

// Mouvement de `ref` vers `cur`. `prior` : mouvement trouvé à l'image d'avant
// par rapport à la même référence (il change peu d'une image à l'autre), ce
// qui permet de chercher autour plutôt que partout.
// `lost` vaut vrai si le mouvement est trop grand pour être suivi.
export function estimateMotion(ref: Pyramid, cur: Pyramid, prior: { s: number; dx: number; dy: number } = { s: 1, dx: 0, dy: 0 }): Motion {
  if (ref.l0.w !== cur.l0.w || ref.l0.h !== cur.l0.h) return { s: 1, dx: 0, dy: 0, lost: true }
  // Image unie (page blanche, mur) : rien à suivre. Deux images unies : on
  // les dit immobiles ; une seule : la vue a changé.
  const fa = flat(ref.l2)
  const fb = flat(cur.l2)
  if (fa || fb) return { s: 1, dx: 0, dy: 0, lost: fa !== fb }
  // Échelle de départ arrondie à la grille : sinon l'estimation oscille d'une
  // image à l'autre autour de la vraie valeur (faux mouvements, image immobile).
  const sP = 1 + Math.round((prior.s - 1) / SCALE_STEP) * SCALE_STEP
  const R = COARSE_RANGE

  // 1. Décalage grossier, sur la vignette réduite 4 fois : d'abord autour du
  // mouvement précédent, puis partout si la réponse touche le bord de la fenêtre.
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

  // 2. Niveau intermédiaire : décalage affiné, puis échelle, puis décalage à cette échelle.
  let mid = { dx: best.dx * 2, dy: best.dy * 2, c: Infinity }
  for (let dy = best.dy * 2 - 1; dy <= best.dy * 2 + 1; dy++)
    for (let dx = best.dx * 2 - 1; dx <= best.dx * 2 + 1; dx++) {
      const c = cost(ref.l1, cur.l1, sP, dx, dy, 3)
      if (c < mid.c) mid = { dx, dy, c }
    }
  // Échelle et décalage cherchés ensemble : un petit zoom déplace aussi le meilleur décalage.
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
  // Sommet de la parabole si le meilleur est au milieu ; sinon un pas entier.
  const subS = mid2.k === 0 ? vertex(byScale[0], byScale[1], byScale[2]) : 0
  const s = sP * (1 + (mid2.k + subS) * SCALE_STEP)

  // 3. Pleine vignette (une ligne sur deux) : décalage fin, précision sous le pixel.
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
