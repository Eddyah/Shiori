// JLPT level of words, from Jonathan Waller's vocabulary lists (CC BY,
// https://www.tanos.co.uk/jlpt/) as kept up to date by the "Open Anki JLPT"
// project (https://github.com/jamsinclair/open-anki-jlpt-decks, MIT).
//
// Run by hand (`node scripts/build-jlpt-words.mjs`) when the lists change; the
// result, data/jlpt-words.json, is committed and copied to public/ at build.
// Format: { "今日": { "きょう": 5, "こんにち": 3 } } (only words written with
// kanji; when a word is in several lists, the easiest level wins).
import { writeFile } from 'node:fs/promises'
import path from 'node:path'

const REF = process.env.JLPT_REF ?? 'main'
const BASE = `https://raw.githubusercontent.com/jamsinclair/open-anki-jlpt-decks/${REF}/src/`
const KANJI = /[\u3400-\u9fff\uf900-\ufaff\u{20000}-\u{2ffff}々]/u

// Minimal CSV reader (quoted fields may contain commas).
function parseCsv(text) {
  const rows = []
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue
    const cells = []
    let cur = ''
    let quoted = false
    for (let i = 0; i < line.length; i++) {
      const c = line[i]
      if (quoted) {
        if (c === '"' && line[i + 1] === '"') { cur += '"'; i++ }
        else if (c === '"') quoted = false
        else cur += c
      } else if (c === '"') quoted = true
      else if (c === ',') { cells.push(cur); cur = '' }
      else cur += c
    }
    cells.push(cur)
    rows.push(cells)
  }
  return rows
}

// 「～(て) しまう」, 「パート (タイム)」: drop the notes in brackets and the tildes.
const clean = (s) => s.replace(/\([^)]*\)|（[^）]*）/g, '').replace(/[～〜\s]/g, '')
const variants = (s) => s.split(/[;；]/).map(clean).filter(Boolean)

const out = {}
let count = 0
for (const level of [5, 4, 3, 2, 1]) {
  const res = await fetch(`${BASE}n${level}.csv`)
  if (!res.ok) throw new Error(`n${level}.csv: HTTP ${res.status}`)
  const [head, ...rows] = parseCsv(await res.text())
  const ie = head.indexOf('expression')
  const ir = head.indexOf('reading')
  for (const row of rows) {
    const readings = variants(row[ir] ?? '')
    for (const word of variants(row[ie] ?? '')) {
      if (!KANJI.test(word)) continue
      const entry = (out[word] ??= {})
      for (const r of readings.length ? readings : ['']) {
        if (entry[r] === undefined) { entry[r] = level; count++ }
      }
    }
  }
}
const sorted = Object.fromEntries(Object.keys(out).sort().map((k) => [k, out[k]]))
const dest = path.resolve(import.meta.dirname, '..', 'data', 'jlpt-words.json')
await writeFile(dest, JSON.stringify(sorted) + '\n')
console.log(`${Object.keys(sorted).length} words, ${count} readings -> ${dest}`)
