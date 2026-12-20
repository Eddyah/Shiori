// Redressement d'une page photographiée de biais (2026-12-20). Un livre
// penché donne des colonnes en biais : le cadre droit de l'OCR autour d'une
// colonne attrape un bout de la colonne voisine et de ses furigana, et la
// lecture mélange les deux (« 問間 » au lieu de « 化粧 »). On mesure l'angle
// des lignes de texte sur une petite image, puis on tourne l'image avant de
// la lire, et c'est l'image redressée qui est affichée.

// Angle (en degrés, sens horaire) dont il faut tourner l'image pour que ses
// lignes ou colonnes de texte soient droites ; 0 si l'image est déjà droite ou
// si rien ne se dégage nettement (dessin, photo sans texte).
export function measureSkew(source: CanvasImageSource, w: number, h: number): number {
  const side = 480
  const s = Math.min(1, side / Math.max(w, h))
  const tw = Math.max(1, Math.round(w * s))
  const th = Math.max(1, Math.round(h * s))
  const c = new OffscreenCanvas(tw, th)
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(source, 0, 0, tw, th)
  const px = ctx.getImageData(0, 0, tw, th).data
  // Luminance et fond local (moyenne sur 15 px, image intégrale) : un point est
  // de l'encre s'il est nettement plus sombre que ce qui l'entoure.
  const lum = new Float32Array(tw * th)
  for (let i = 0; i < lum.length; i++) lum[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]
  const W = tw + 1
  const integ = new Float64Array(W * (th + 1))
  for (let y = 0; y < th; y++) {
    let row = 0
    for (let x = 0; x < tw; x++) {
      row += lum[y * tw + x]
      integ[(y + 1) * W + x + 1] = integ[y * W + x + 1] + row
    }
  }
  const r = 7
  const xs: number[] = []
  const ys: number[] = []
  for (let y = 0; y < th; y++) {
    const y0 = Math.max(0, y - r)
    const y1 = Math.min(th, y + r + 1)
    for (let x = 0; x < tw; x++) {
      const x0 = Math.max(0, x - r)
      const x1 = Math.min(tw, x + r + 1)
      const sum = integ[y1 * W + x1] - integ[y0 * W + x1] - integ[y1 * W + x0] + integ[y0 * W + x0]
      const mean = sum / ((x1 - x0) * (y1 - y0))
      if (lum[y * tw + x] < mean * 0.78 && mean > 60) {
        xs.push(x - tw / 2)
        ys.push(y - th / 2)
      }
    }
  }
  if (xs.length < 300) return 0
  const diag = Math.ceil(Math.hypot(tw, th))
  const bins = new Float64Array(diag + 2)
  // Netteté de la projection des points d'encre (ceux de idx) sur un axe tourné
  // de deg degrés : grande quand des lignes de texte tombent dans les mêmes cases.
  const score = (idx: number[], deg: number, cols: boolean) => {
    const t = (deg * Math.PI) / 180
    const cos = Math.cos(t)
    const sin = Math.sin(t)
    bins.fill(0)
    for (const i of idx) {
      // Coordonnée après rotation de l'image de deg (sens horaire).
      const v = cols ? xs[i] * cos - ys[i] * sin : xs[i] * sin + ys[i] * cos
      bins[Math.round(v + diag / 2)]++
    }
    let s2 = 0
    for (let i = 0; i < bins.length; i++) s2 += bins[i] * bins[i]
    return s2
  }
  const bestAngle = (idx: number[], cols: boolean, from = -15, to = 15, step = 0.5) => {
    let best = { deg: 0, s: 0 }
    for (let d = from; d <= to + 1e-9; d += step) {
      const v = score(idx, d, cols)
      if (v > best.s) best = { deg: Math.round(d * 10) / 10, s: v }
    }
    return best
  }
  const all = xs.map((_, i) => i)
  // Colonnes (texte vertical) ou lignes (horizontal). Une page photographiée de
  // biais ou bombée n'a pas le même angle partout : les colonnes s'écartent en
  // éventail de gauche à droite, les lignes de haut en bas. On mesure l'angle
  // sur chaque tiers de la page (dans le sens de l'éventail) ; s'ils ne
  // s'accordent pas, tourner toute l'image en arrangerait une partie et
  // abîmerait le reste : on n'y touche pas. Le profil des lignes d'un texte
  // vertical (ou l'inverse) donne aussi des angles faux qui ne s'accordent pas.
  let pick = { deg: 0, gain: 0, cols: true }
  for (const cols of [true, false]) {
    const whole = bestAngle(all, cols)
    const gain = whole.s / score(all, 0, cols)
    if (gain < 1.15 || Math.abs(whole.deg) < 1 || Math.abs(whole.deg) > 6) continue
    const along = cols ? xs : ys
    const span = cols ? tw : th
    let regions = 0
    let agree = true
    for (let k = 0; k < 3; k++) {
      const lo = -span / 2 + (k * span) / 3
      const idx = all.filter((i) => along[i] >= lo && along[i] < lo + span / 3)
      if (idx.length < 150) continue
      regions++
      if (Math.abs(bestAngle(idx, cols).deg - whole.deg) > 1.5) agree = false
    }
    if (agree && regions >= 2 && gain > pick.gain) pick = { deg: whole.deg, gain, cols }
  }
  if (!pick.gain) return 0
  // Affinage au dixième de degré autour de l'angle retenu.
  const fine = bestAngle(all, pick.cols, pick.deg - 0.5, pick.deg + 0.5, 0.1)
  return Math.abs(fine.deg) < 1 ? 0 : fine.deg
}

// Image tournée de deg degrés autour de son centre, même taille ; les coins
// découverts sont remplis de la couleur du fond de l'écran.
export async function rotateBitmap(source: CanvasImageSource, w: number, h: number, deg: number): Promise<ImageBitmap> {
  const c = new OffscreenCanvas(w, h)
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#111'
  ctx.fillRect(0, 0, w, h)
  ctx.translate(w / 2, h / 2)
  ctx.rotate((deg * Math.PI) / 180)
  ctx.translate(-w / 2, -h / 2)
  ctx.drawImage(source, 0, 0, w, h)
  const b = await createImageBitmap(c)
  c.width = 0
  c.height = 0
  return b
}

// Angle d'un morceau de page (quelques colonnes, ou quelques lignes si cols est
// faux) : même mesure que measureSkew, sans exiger l'accord de toute la page.
// 0 si rien ne se dégage. Sert à relire droit une zone penchée (2026-12-20).
export function localSkew(source: CanvasImageSource, w: number, h: number, cols: boolean): number {
  const side = 360
  const s = Math.min(1, side / Math.max(w, h))
  const tw = Math.max(1, Math.round(w * s))
  const th = Math.max(1, Math.round(h * s))
  const c = new OffscreenCanvas(tw, th)
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(source, 0, 0, tw, th)
  const px = ctx.getImageData(0, 0, tw, th).data
  let mean = 0
  const lum = new Float32Array(tw * th)
  for (let i = 0; i < lum.length; i++) {
    lum[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]
    mean += lum[i]
  }
  mean /= lum.length
  const xs: number[] = []
  const ys: number[] = []
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) if (lum[y * tw + x] < mean * 0.7) { xs.push(x - tw / 2); ys.push(y - th / 2) }
  if (xs.length < 80) return 0
  const diag = Math.ceil(Math.hypot(tw, th))
  const bins = new Float64Array(diag + 2)
  const score = (deg: number) => {
    const t = (deg * Math.PI) / 180
    const cos = Math.cos(t)
    const sin = Math.sin(t)
    bins.fill(0)
    for (let i = 0; i < xs.length; i++) bins[Math.round((cols ? xs[i] * cos - ys[i] * sin : xs[i] * sin + ys[i] * cos) + diag / 2)]++
    let s2 = 0
    for (let i = 0; i < bins.length; i++) s2 += bins[i] * bins[i]
    return s2
  }
  let best = { deg: 0, s: score(0) }
  const zero = best.s
  for (let d = -10; d <= 10; d += 0.5) {
    const v = score(d)
    if (v > best.s) best = { deg: d, s: v }
  }
  for (let d = best.deg - 0.4; d <= best.deg + 0.4; d += 0.1) {
    const v = score(d)
    if (v > best.s) best = { deg: Math.round(d * 10) / 10, s: v }
  }
  return best.s >= zero * 1.08 ? best.deg : 0
}
