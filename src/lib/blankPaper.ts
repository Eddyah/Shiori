/** On an <img> laid on paper: one that cannot be read leaves the paper blank,
 *  without Safari's « ? » (seen by the user on 2026-12-23), until another one
 *  loads in it. */
export function blankPaper(img: HTMLImageElement) {
  const show = () => (img.style.visibility = '')
  const hide = () => (img.style.visibility = 'hidden')
  img.addEventListener('load', show)
  img.addEventListener('error', hide)
  return () => {
    img.removeEventListener('load', show)
    img.removeEventListener('error', hide)
  }
}
