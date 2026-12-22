// Export and import in one file (v1 milestone 4, plan validated 2026-12-20):
// saved words and kanji with their quiz results, settings, and the scan
// history, with its images or only their thumbnails, and the books (scans,
// words and kanji keep their `book`; an older app ignores them). A JSON file the user
// keeps (Files, AirDrop…): nothing is sent anywhere.
import { get } from 'svelte/store'
import { settings, DEFAULTS, type Settings } from './lib/settings'
import { importItems, loadMyWords, myKanji, myWords, type MyKanji, type MyWord } from './mywords'
import { loadScans, MAX_SCANS, putScan, scans, type ScanEntry } from './history'
import { books, catchUpItems, importBooks, loadBooks, type Book } from './books'

const APP = 'shiori'
const FORMAT = 1

type ScanOut = Omit<ScanEntry, 'image' | 'thumb'> & { image?: string; thumb: string }

const toDataUrl = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result as string)
    r.onerror = () => reject(r.error)
    r.readAsDataURL(b)
  })
const fromDataUrl = async (u: string) => (await fetch(u)).blob()

/** Approximate size of the export, in bytes. */
export function exportSize(images: boolean): number {
  return get(scans).reduce((a, s) => a + s.thumb.size * 1.37 + (images ? s.image.size * 1.37 : 0) + 4000, 20000)
}

/** The whole export, built piece by piece (one string per scan, not one
 *  huge string: lighter on the phone's memory). */
export async function exportBlob(images: boolean): Promise<Blob> {
  await Promise.all([loadMyWords(), loadScans(), loadBooks()])
  const head = {
    app: APP,
    format: FORMAT,
    exported: new Date().toISOString(),
    settings: get(settings),
    words: [...get(myWords).values()],
    kanji: [...get(myKanji).values()],
    books: get(books),
  }
  const parts: string[] = [JSON.stringify(head).slice(0, -1), ',"scans":[']
  let first = true
  for (const s of get(scans)) {
    const { image, thumb, ...rest } = s
    const out: ScanOut = { ...rest, thumb: await toDataUrl(thumb) }
    if (images) out.image = await toDataUrl(image)
    parts.push((first ? '' : ',') + JSON.stringify(out))
    first = false
  }
  parts.push(']}')
  return new Blob(parts, { type: 'application/json' })
}

export const exportName = () => `yomishiori-${new Date().toISOString().slice(0, 10)}.json`

/** Hands the file to the user: the iPhone's share sheet (« Enregistrer dans
 *  Fichiers »), else a download. */
export async function saveFile(blob: Blob, name: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], name, { type: 'application/json' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return 'shared'
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled'
      // Share refused (no user gesture left…): fall back to a download.
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return 'downloaded'
}

export type ImportReport = { words: number; kanji: number; scans: number; known: number; books: number; settings: boolean }

/** Reads an export: adds what is missing (words, kanji, scans), keeps what
 *  is already here, and takes the file's settings. */
export async function importFile(file: File): Promise<ImportReport> {
  let data: {
    app?: string
    format?: number
    settings?: Partial<Settings>
    words?: MyWord[]
    kanji?: MyKanji[]
    books?: Book[]
    scans?: ScanOut[]
  }
  try {
    data = JSON.parse(await file.text())
  } catch {
    throw new Error('ce fichier n’est pas un export de Yomishiori')
  }
  if (data?.app !== APP || typeof data.format !== 'number') throw new Error('ce fichier n’est pas un export de Yomishiori')
  if (data.format > FORMAT) throw new Error('export d’une version plus récente de Yomishiori : mets l’app à jour')
  const nBooks = await importBooks(Array.isArray(data.books) ? data.books : [])
  const added = await importItems(Array.isArray(data.words) ? data.words : [], Array.isArray(data.kanji) ? data.kanji : [])
  await loadScans()
  const have = new Set(get(scans).map((s) => s.id))
  let nScans = 0
  let known = 0
  // Newest first, so the cap keeps the most recent ones.
  const list = (Array.isArray(data.scans) ? data.scans : []).filter((s) => s && typeof s.id === 'string').sort((a, b) => b.at - a.at)
  for (const s of list.slice(0, MAX_SCANS)) {
    if (have.has(s.id)) {
      known++
      continue
    }
    const { image, thumb, ...rest } = s
    const thumbBlob = await fromDataUrl(thumb)
    // Exported without images: the thumbnail stands in (blurry, but the
    // furigana still find their place).
    const imageBlob = image ? await fromDataUrl(image) : thumbBlob
    let w = rest.w
    let h = rest.h
    if (!image) {
      const b = await createImageBitmap(thumbBlob)
      w = b.width
      h = b.height
      b.close()
    }
    await putScan({ ...rest, w, h, image: imageBlob, thumb: thumbBlob })
    nScans++
  }
  // A backup made before words followed their page into a book.
  await catchUpItems()
  let took = false
  if (data.settings && typeof data.settings === 'object') {
    const keep = Object.fromEntries(Object.entries(data.settings).filter(([k]) => k in DEFAULTS))
    settings.update((s) => ({ ...s, ...keep }))
    took = true
  }
  return { ...added, scans: nScans, known, books: nBooks, settings: took }
}
