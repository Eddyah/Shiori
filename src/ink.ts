// Où est vraiment l'encre dans le cadre d'une ligne lue par l'OCR.
//
// Les cadres de l'OCR débordent du texte (marges ajoutées pour bien lire les
// bords), et pas toujours de façon égale des deux côtés. Pour poser chaque
// furigana en face du bon kanji et mesurer la place libre entre deux colonnes,
// on cherche dans l'image la bande d'encre de la ligne : son épaisseur en
// travers, et où le texte commence et finit le long de la ligne.

export type InkRect = { x: number; y: number; w: number; h: number }

/**
 * `rgba` : pixels du cadre (largeur `w`, hauteur `h`). `vertical` : colonne,
 * ligne, ou null si on ne sait pas (un seul caractère). Rend la boîte de
 * l'encre, relative au cadre, ou null si rien ne se détache du fond.
 */
export function inkBox(rgba: Uint8ClampedArray, w: number, h: number, vertical: boolean | null): InkRect | null {
  if (w < 3 || h < 3) return null
  // Fond = luminosité la plus fréquente ; l'encre s'en écarte nettement
  // (texte noir sur blanc comme texte blanc sur fond sombre).
  const lum = new Uint8Array(w * h)
  const hist = new Uint32Array(256)
  for (let i = 0; i < w * h; i++) {
    const v = (rgba[i * 4] * 77 + rgba[i * 4 + 1] * 150 + rgba[i * 4 + 2] * 29) >> 8
    lum[i] = v
    hist[v]++
  }
  let bg = 0
  for (let v = 1; v < 256; v++) if (hist[v] > hist[bg]) bg = v
  const ink = new Uint8Array(w * h)
  let any = false
  for (let i = 0; i < w * h; i++) {
    if (Math.abs(lum[i] - bg) > 70) {
      ink[i] = 1
      any = true
    }
  }
  if (!any) return null

  // Bande d'encre en travers de la ligne, autour du milieu du cadre (les
  // marges de l'OCR attrapent parfois le bord de la colonne voisine).
  const across = (vert: boolean) => {
    const len = vert ? w : h
    const prof = new Uint32Array(len)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ink[y * w + x]) prof[vert ? x : y]++
    const mid = Math.floor(len / 2)
    // Point d'encre le plus proche du milieu.
    let seed = -1
    for (let d = 0; d <= mid && seed < 0; d++) {
      if (mid - d >= 0 && prof[mid - d]) seed = mid - d
      else if (mid + d < len && prof[mid + d]) seed = mid + d
    }
    if (seed < 0) return null
    const tol = Math.max(1, Math.round(len * 0.06)) // petits trous dans un trait
    let a = seed
    let b = seed
    for (let i = seed, gap = 0; i >= 0 && gap <= tol; i--) {
      if (prof[i]) {
        a = i
        gap = 0
      } else gap++
    }
    for (let i = seed, gap = 0; i < len && gap <= tol; i++) {
      if (prof[i]) {
        b = i
        gap = 0
      } else gap++
    }
    return [a, b + 1] as const
  }
  // Étendue le long de la ligne, dans la bande trouvée.
  const along = (vert: boolean, a: number, b: number) => {
    const len = vert ? h : w
    let first = -1
    let last = -1
    for (let i = 0; i < len; i++) {
      let hit = false
      for (let j = a; j < b && !hit; j++) hit = ink[vert ? i * w + j : j * w + i] === 1
      if (hit) {
        if (first < 0) first = i
        last = i
      }
    }
    return first < 0 ? null : ([first, last + 1] as const)
  }

  if (vertical === null) {
    // Un seul caractère : boîte de l'encre autour du milieu dans les deux sens.
    const cx = across(true)
    const cy = across(false)
    if (!cx || !cy) return null
    return { x: cx[0], y: cy[0], w: cx[1] - cx[0], h: cy[1] - cy[0] }
  }
  const band = across(vertical)
  if (!band) return null
  const ext = along(vertical, band[0], band[1])
  if (!ext) return null
  return vertical
    ? { x: band[0], y: ext[0], w: band[1] - band[0], h: ext[1] - ext[0] }
    : { x: ext[0], y: band[0], w: ext[1] - ext[0], h: band[1] - band[0] }
}

/**
 * Y a-t-il un trait (bord de bulle, bord de case, pli entre deux pages) entre
 * deux lignes voisines ? `rgba` : pixels de la bande qui les sépare (largeur
 * `w`, hauteur `h`), prise sur leur longueur commune. `vertical` : deux
 * colonnes côte à côte (bande haute et étroite) ; sinon deux lignes l'une
 * au-dessus de l'autre. Il y a un trait si presque toutes les rangées de la
 * bande (dans le sens des lignes) contiennent de l'encre : un trait la
 * traverse de bout en bout, même en biais ou en courbe, alors que l'espace
 * entre deux colonnes d'une même bulle est presque vide.
 */
export function wallBetween(rgba: Uint8ClampedArray, w: number, h: number, vertical: boolean, bg: number): boolean {
  if (w < 1 || h < 4) return false
  const len = vertical ? h : w
  const across = vertical ? w : h
  if (len < 4) return false
  let hit = 0
  for (let i = 0; i < len; i++) {
    for (let j = 0; j < across; j++) {
      const p = (vertical ? i * w + j : j * w + i) * 4
      const v = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8
      if (Math.abs(v - bg) > 70) {
        hit++
        break
      }
    }
  }
  return hit >= len * 0.85
}

/** Luminosité la plus fréquente : le fond (papier de la bulle). */
export function background(rgba: Uint8ClampedArray): number {
  const hist = new Uint32Array(256)
  for (let p = 0; p < rgba.length; p += 4) hist[(rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8]++
  let bg = 0
  for (let v = 1; v < 256; v++) if (hist[v] > hist[bg]) bg = v
  return bg
}
