// Kanji data for the word and kanji sheets.
// - KANJIDIC2 (EDRDG, CC BY-SA 4.0): English meanings, on and kun readings,
//   stroke count, school grade, frequency, radical. Downloaded at build time
//   from the EDRDG, kept in .cache/ and renewed monthly like JMdict. The
//   French, Spanish and Portuguese meanings and the SKIP codes are not kept
//   (not under the same licence).
// - KanjiVG (Ulrich Apel, CC BY-SA 3.0): stroke order. A pinned release,
//   checked against its SHA-256.
// - JMdict (already downloaded by build-jmdict.mjs): common words written
//   with each kanji ("Mots avec 小"), JLPT words first (easiest level first,
//   data/jlpt-words.json), then by frequency.
//
// Output: public/kanji/NN.json, split by the code point of the kanji (the app
// only loads the shards it needs) and public/kanji/meta.json. Each shard:
//   { "小": { m: ["little", "small"], on: ["ショウ"], kun: ["ちい.さい", "こ-", "お-", "さ-"],
//            s: 3, g: 1, f: 114, r: "小", w: [["小説", "しょうせつ", "novel; story"], …],
//            p: ["M53.71,14.75c…", …] } }
// Fields are left out when unknown (no stroke data for a rare kanji…).
import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { access, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { gunzipSync } from 'node:zlib'
import { JMDICT_FILE } from './build-jmdict.mjs'

export const KANJI_SHARDS = 64
// Bump when the output format changes: forces a rebuild of public/kanji/.
const FORMAT = 2
const KANJIDIC = { url: 'http://ftp.edrdg.org/pub/Nihongo/kanjidic2.xml.gz', file: 'kanjidic2.xml.gz' }
const KANJIVG = {
  url: 'https://github.com/KanjiVG/kanjivg/releases/download/r20250816/kanjivg-20250816.xml.gz',
  file: 'kanjivg-20250816.xml.gz',
  sha256: 'b36579789775ea912d5e98356bf243f54fb953fa3b58a16c2d6995f252e2a3e2',
}
const WORDS_PER_KANJI = 8

const exists = (p) => access(p).then(() => true, () => false)
const decode = (s) =>
  s.replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[e])
const all = (block, tag) => [...block.matchAll(new RegExp(`<${tag}(?: [^>]*)?>([^<]*)</${tag}>`, 'g'))].map((m) => decode(m[1]))
const sha256 = async (file) => createHash('sha256').update(await readFile(file)).digest('hex')

async function download(url, dest) {
  if ((await exists(dest)) && (await stat(dest)).size > 0) return true
  await mkdir(path.dirname(dest), { recursive: true })
  const tmp = dest + '.part'
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(300000) })
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
    await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp))
    await rename(tmp, dest)
    return true
  } catch (e) {
    await rm(tmp, { force: true })
    console.warn(`Not downloaded (${url}): ${e.message}`)
    return false
  }
}

// Radical number (1 to 214) → the ideograph itself: the Kangxi radicals block
// (U+2F00…) maps to ordinary ideographs with NFKC.
const radical = (n) => String.fromCodePoint(0x2f00 + n - 1).normalize('NFKC')

/** KANJIDIC2 → { kanji: entry } and the file's date. */
export function parseKanjidic(xml) {
  const created = xml.match(/<date_of_creation>([^<]+)<\/date_of_creation>/)?.[1] ?? ''
  const out = {}
  for (const m of xml.matchAll(/<character>([\s\S]*?)<\/character>/g)) {
    const c = m[1]
    const literal = all(c, 'literal')[0]
    if (!literal) continue
    const e = {}
    // English meanings only: they are the <meaning> elements without m_lang.
    const meanings = [...c.matchAll(/<meaning>([^<]*)<\/meaning>/g)].map((x) => decode(x[1]))
    if (meanings.length) e.m = meanings.slice(0, 6)
    const on = [...c.matchAll(/<reading r_type="ja_on">([^<]*)<\/reading>/g)].map((x) => x[1])
    const kun = [...c.matchAll(/<reading r_type="ja_kun">([^<]*)<\/reading>/g)].map((x) => x[1])
    if (on.length) e.on = on
    if (kun.length) e.kun = kun
    const strokes = Number(all(c, 'stroke_count')[0])
    if (strokes) e.s = strokes
    const grade = Number(all(c, 'grade')[0])
    if (grade) e.g = grade
    const freq = Number(all(c, 'freq')[0])
    if (freq) e.f = freq
    const rad = Number(c.match(/<rad_value rad_type="classical">(\d+)<\/rad_value>/)?.[1])
    if (rad >= 1 && rad <= 214) e.r = radical(rad)
    out[literal] = e
  }
  return { created, kanji: out }
}

/** KanjiVG → { kanji: [path d of each stroke, in order] }. */
export function parseKanjivg(xml) {
  const out = {}
  for (const m of xml.matchAll(/<kanji id="kvg:kanji_([0-9a-f]+)">([\s\S]*?)<\/kanji>/g)) {
    const ch = String.fromCodePoint(parseInt(m[1], 16))
    const strokes = []
    for (const p of m[2].matchAll(/<path\b([^>]*)\/?>/g)) {
      const n = Number(p[1].match(/id="[^"]*-s(\d+)"/)?.[1])
      const d = p[1].match(/\sd="([^"]+)"/)?.[1]
      if (n && d) strokes.push([n, d.replace(/\s+/g, ' ').trim()])
    }
    if (!strokes.length) continue
    strokes.sort((a, b) => a[0] - b[0])
    out[ch] = strokes.map((s) => s[1])
  }
  return out
}

// Priority of a JMdict word: nfXX (rank in a newspaper corpus, by 500 words)
// first, then the other lists. Lower is better.
function priority(tags) {
  let best = 99
  for (const t of tags) {
    const nf = t.match(/^nf(\d\d)$/)
    const v = nf ? Number(nf[1]) : /^(news1|ichi1)$/.test(t) ? 24 : /^(spec1|spec2|gai1)$/.test(t) ? 30 : /^(news2|ichi2|gai2)$/.test(t) ? 60 : 99
    best = Math.min(best, v)
  }
  return best
}

const IS_KANJI = /[\u3400-\u9fff\uf900-\ufaff\u{20000}-\u{3134f}]/u

/** JMdict → { kanji: [[word, reading, sense], …] }, JLPT words first, then common words. */
export function relatedWords(xml, jlpt = {}) {
  const byKanji = new Map()
  for (const m of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const e = m[1]
    const kEls = [...e.matchAll(/<k_ele>([\s\S]*?)<\/k_ele>/g)].map((k) => ({ keb: all(k[1], 'keb')[0], pri: all(k[1], 'ke_pri') }))
    if (!kEls.length) continue
    const rEls = [...e.matchAll(/<r_ele>([\s\S]*?)<\/r_ele>/g)].map((r) => ({
      reb: all(r[1], 'reb')[0],
      restr: all(r[1], 're_restr'),
      nokanji: r[1].includes('<re_nokanji'),
    }))
    const sense = e.match(/<sense>([\s\S]*?)<\/sense>/)?.[1]
    const gloss = sense ? all(sense, 'gloss').slice(0, 2).join('; ') : ''
    if (!gloss) continue
    for (const { keb, pri } of kEls) {
      if (!keb) continue
      const score = priority(pri)
      if (score >= 99) continue // common words only
      const reading = rEls.find((r) => !r.nokanji && (!r.restr.length || r.restr.includes(keb)))?.reb
      if (!reading) continue
      for (const ch of new Set([...keb].filter((c) => IS_KANJI.test(c)))) {
        let list = byKanji.get(ch)
        if (!list) byKanji.set(ch, (list = []))
        // N5 → 0 … N1 → 4, not in the JLPT lists → 5.
        const lv = jlpt[keb]?.[reading] ?? jlpt[keb]?.[''] ?? 0
        list.push({ keb, reading, gloss, score, jlpt: lv ? 5 - lv : 5 })
      }
    }
  }
  const out = {}
  for (const [ch, list] of byKanji) {
    // Easiest JLPT level, then best ranked, then shortest.
    list.sort((a, b) => a.jlpt - b.jlpt || a.score - b.score || [...a.keb].length - [...b.keb].length)
    const seen = new Set()
    const words = []
    for (const w of list) {
      if (seen.has(w.keb)) continue
      seen.add(w.keb)
      words.push([w.keb, w.reading, w.gloss])
      if (words.length >= WORDS_PER_KANJI) break
    }
    out[ch] = words
  }
  return out
}

export async function buildKanji(root) {
  const cacheDir = path.join(root, '.cache')
  const out = path.join(root, 'public', 'kanji')
  const kdFile = path.join(cacheDir, KANJIDIC.file)
  const kvFile = path.join(cacheDir, KANJIVG.file)
  const jmFile = path.join(cacheDir, JMDICT_FILE)
  const okKd = await download(KANJIDIC.url, kdFile)
  const okKv = await download(KANJIVG.url, kvFile)
  if (!okKd || !okKv || !(await exists(jmFile))) {
    console.warn('Kanji data not built: KANJIDIC2, KanjiVG or JMdict missing.')
    return false
  }
  const kvHash = await sha256(kvFile)
  if (kvHash !== KANJIVG.sha256) {
    await rm(kvFile, { force: true })
    console.error(`KanjiVG: unexpected SHA-256 ${kvHash} (expected ${KANJIVG.sha256}).`)
    return false
  }

  const jlptFile = path.join(root, 'data', 'jlpt-words.json')
  const stamp = `${FORMAT}:${(await stat(kdFile)).mtimeMs}:${(await stat(jmFile)).mtimeMs}:${(await stat(jlptFile)).mtimeMs}:${KANJIVG.file}`
  const metaPath = path.join(out, 'meta.json')
  if (await exists(metaPath)) {
    const meta = JSON.parse(await readFile(metaPath, 'utf8'))
    if (meta.stamp === stamp && meta.shards === KANJI_SHARDS) return true
  }

  const { created, kanji } = parseKanjidic(gunzipSync(await readFile(kdFile)).toString('utf8'))
  const strokes = parseKanjivg(gunzipSync(await readFile(kvFile)).toString('utf8'))
  const words = relatedWords(gunzipSync(await readFile(jmFile)).toString('utf8'), JSON.parse(await readFile(jlptFile, 'utf8')))
  const shards = Array.from({ length: KANJI_SHARDS }, () => ({}))
  let withStrokes = 0
  for (const ch of new Set([...Object.keys(kanji), ...Object.keys(strokes)])) {
    const e = { ...(kanji[ch] ?? {}) }
    if (words[ch]?.length) e.w = words[ch]
    if (strokes[ch]) {
      e.p = strokes[ch]
      withStrokes++
    }
    shards[ch.codePointAt(0) % KANJI_SHARDS][ch] = e
  }
  const total = Object.keys(kanji).length
  // A parsing error (format change) must not ship empty sheets.
  if (total < 10000 || withStrokes < 6000) {
    console.error(`Kanji data looks wrong: ${total} KANJIDIC2 entries, ${withStrokes} with strokes.`)
    return false
  }
  await rm(out, { recursive: true, force: true })
  await mkdir(out, { recursive: true })
  for (let i = 0; i < KANJI_SHARDS; i++) await writeFile(path.join(out, `${i}.json`), JSON.stringify(shards[i]))
  await writeFile(
    metaPath,
    JSON.stringify({ created, kanjivg: KANJIVG.file.match(/\d{8}/)[0], stamp, shards: KANJI_SHARDS, kanji: total, strokes: withStrokes }),
  )
  console.log(`Kanji: ${total} KANJIDIC2 entries (${created}), ${withStrokes} with stroke order.`)
  return true
}
