// Export and import as the screens run them (Historique, Réglages): the
// backup itself is src/backup.ts; this adds the French messages shown after.
import { get } from 'svelte/store'
import { exportBlob, exportName, importFile, saveFile } from '../backup'
import { scans } from '../history'
import { myWords } from '../mywords'

export const mb = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} Ko` : `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0).replace('.', ',')} Mo`)
export const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? 's' : ''}`

/** Builds and hands over the export file. The message to show, or null if
 *  the share sheet was dismissed. Errors come back as « Export impossible … ». */
export async function runExport(images: boolean): Promise<string | null> {
  try {
    const blob = await exportBlob(images)
    const how = await saveFile(blob, exportName())
    if (how === 'cancelled') return null
    return `Export prêt (${mb(blob.size)}) : ${get(myWords).size} mots, ${get(scans).length} scans${images ? ' avec leurs images' : ', miniatures seulement'}.`
  } catch (e) {
    throw new Error(`Export impossible : ${e instanceof Error ? e.message : String(e)}`)
  }
}

/** Imports a backup file; the report to show. */
export async function runImport(file: File): Promise<string> {
  try {
    const r = await importFile(file)
    const bits = [plural(r.words, 'mot'), `${r.kanji} kanji`, plural(r.scans, 'scan'), ...(r.books ? [plural(r.books, 'livre')] : [])]
    return `Importé : ${bits.join(', ')}.${r.known ? ` ${plural(r.known, 'scan')} déjà là.` : ''}${r.settings ? ' Réglages repris.' : ''}`
  } catch (e) {
    throw new Error(`Import impossible : ${e instanceof Error ? e.message : String(e)}`)
  }
}
