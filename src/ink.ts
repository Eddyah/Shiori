// Where the ink really is inside the box of a line read by the OCR.
//
// OCR boxes overflow the text (margins added to read the edges well),
// and not always evenly on both sides. To put each furigana next to the
// right kanji and measure the free space between two columns, we look in
// the image for the line's ink band: its thickness across the line, and
// where the text starts and ends along the line.

export type InkRect = { x: number; y: number; w: number; h: number }

/**
 * `rgba`: pixels of the box (width `w`, height `h`). `vertical`: column,
 * row, or null if unknown (a single character). Returns the ink box,
 * relative to the box, or null if nothing stands out from the background.
 */
export function inkBox(rgba: Uint8ClampedArray, w: number, h: number, vertical: boolean | null): InkRect | null {
  if (w < 3 || h < 3) return null
  // Background = most frequent brightness; ink clearly differs from it
  // (black text on white as well as white text on a dark background).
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

  // Ink band across the line, around the middle of the box (the OCR
  // margins sometimes catch the edge of the neighbouring column).
  const across = (vert: boolean) => {
    const len = vert ? w : h
    const prof = new Uint32Array(len)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ink[y * w + x]) prof[vert ? x : y]++
    const mid = Math.floor(len / 2)
    // Ink point closest to the middle.
    let seed = -1
    for (let d = 0; d <= mid && seed < 0; d++) {
      if (mid - d >= 0 && prof[mid - d]) seed = mid - d
      else if (mid + d < len && prof[mid + d]) seed = mid + d
    }
    if (seed < 0) return null
    const tol = Math.max(1, Math.round(len * 0.06)) // small gaps in a stroke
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
  // Extent along the line, within the band found.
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
    // A single character: ink box around the middle in both directions.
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
 * Is there a stroke (bubble edge, panel edge, fold between two pages) between
 * two neighbouring lines? `rgba`: pixels of the band separating them (width
 * `w`, height `h`), taken over their common length. `vertical`: two
 * columns side by side (tall narrow band); otherwise two rows one above
 * the other. There is a stroke if almost every row of the band (along the
 * lines) contains ink: a stroke crosses it from end to end, even slanted or
 * curved, whereas the space between two columns of the same bubble is
 * almost empty.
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

/**
 * Does a stroke run through that area from one end to the other (`vertical`:
 * from top to bottom, else from left to right), whatever way it goes and even
 * with characters on both sides of it? Unlike wallBetween, for two pieces of
 * text with no empty band between them: a word of the scenery whose foot is
 * hidden by a bubble, right above the text of that bubble (menu on a wall,
 * 2026-12-24). The area must be wider than the characters: none of their own
 * strokes goes from one end to the other.
 */
export function strokeThrough(rgba: Uint8ClampedArray, w: number, h: number, vertical: boolean): boolean {
  const len = vertical ? h : w
  const across = vertical ? w : h
  if (len < 8 || across < 3) return false
  const bg = background(rgba)
  const dark = new Uint8Array(len * across)
  let n = 0
  for (let i = 0; i < len; i++)
    for (let j = 0; j < across; j++) {
      const p = (vertical ? i * w + j : j * w + i) * 4
      if (bg - ((rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8) > 50) n += dark[i * across + j] = 1
    }
  // A dark or densely hatched drawing: nothing can be told.
  if (n > 0.45 * len * across) return false
  // Way through with the fewest light pixels, two pixels aside at most at each step.
  let cost = new Float32Array(across)
  for (let i = 0; i < len; i++) {
    const next = new Float32Array(across)
    for (let j = 0; j < across; j++) {
      let best = Infinity
      for (let k = Math.max(0, j - 2); k <= Math.min(across - 1, j + 2); k++) best = Math.min(best, cost[k])
      next[j] = best + 1 - dark[i * across + j]
    }
    cost = next
  }
  return Math.min(...cost) <= 0.06 * len
}

/** Most frequent brightness: the background (bubble paper). */
export function background(rgba: Uint8ClampedArray): number {
  const hist = new Uint32Array(256)
  for (let p = 0; p < rgba.length; p += 4) hist[(rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8]++
  let bg = 0
  for (let v = 1; v < 256; v++) if (hist[v] > hist[bg]) bg = v
  return bg
}
