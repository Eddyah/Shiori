// Word dictionary (JMdict, EDRDG, CC BY-SA 4.0), English senses only.
// Source: the official JMdict_e_examp.gz file from the EDRDG (JMdict_e plus
// the Tatoeba example sentences linked to each sense), downloaded at build
// time and kept in .cache/ (the CI renews it monthly). JMdict's French
// glosses are not under a free licence: JMdict_e does not contain them.
//
// Output: public/jmdict/NN.json, split by the first character of the word
// (the app only loads the shards it needs, kept offline by the
// service worker) and public/jmdict/meta.json (version date).
// Each shard: { "明日": [["あした、あす", 1, "tomorrow", "near future"], …] }
//   readings (separated by 、), 1 if common word, then up to 3 senses (at most 3 glosses each).
// Examples (Tatoeba, CC BY 2.0 FR, word sheet): public/jmdict/ex/NN.json, same
// shards: { "明日": [["あした、あす", ["明日", "明日は雨だ。", "It will rain tomorrow."], …]] }
//   per entry: its readings, then up to EXAMPLES sentences (form of the word
//   used in the sentence, Japanese, English), from its first senses.
// Search indexes (Carnet search): public/jmdict/r/ and en/, see
// build-search.mjs.
import { createWriteStream } from 'node:fs'
import { access, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { gunzipSync } from 'node:zlib'
import { buildSearchIndex, priority } from './build-search.mjs'

export const SHARDS = 128
export const JMDICT_FILE = 'JMdict_e_examp.gz'
const SOURCE = `http://ftp.edrdg.org/pub/Nihongo/${JMDICT_FILE}`
export const EXAMPLES = 3
// Bump when the output changes.
const FORMAT = 4
const COMMON = /^(news1|ichi1|spec1|spec2|gai1)$/

const exists = (p) => access(p).then(() => true, () => false)
const decode = (s) =>
  s.replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[e])
const all = (block, tag) => [...block.matchAll(new RegExp(`<${tag}(?: [^>]*)?>([^<]*)</${tag}>`, 'g'))].map((m) => decode(m[1]))

// Previous source, without the example links: used if the new one cannot be
// downloaded (word meanings still built, no example sentences).
const PLAIN_FILE = 'JMdict_e.gz'

// The JMdict file in the cache: with examples if there, else the plain one.
export async function jmdictFile(cacheDir) {
  for (const f of [JMDICT_FILE, PLAIN_FILE]) {
    const p = path.join(cacheDir, f)
    if ((await exists(p)) && (await stat(p)).size > 0) return p
  }
  return null
}

async function download(dest) {
  const tmp = dest + '.part'
  // ftp.edrdg.org sometimes drops connections: a few tries, further apart.
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(SOURCE, { signal: AbortSignal.timeout(300000) })
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
      await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp))
      await rename(tmp, dest)
      return true
    } catch (e) {
      await rm(tmp, { force: true })
      const why = `${e.message}${e.cause ? ` (${e.cause.code ?? e.cause.message ?? e.cause})` : ''}`
      if (attempt >= 2) {
        console.warn(`${JMDICT_FILE} not downloaded: ${why}`)
        return false
      }
      const wait = 15000 * 2 ** attempt
      console.warn(`${JMDICT_FILE} download failed: ${why}, retrying in ${wait / 1000} s`)
      await new Promise((r) => setTimeout(r, wait))
    }
  }
}

export async function buildJmdict(root) {
  const cacheDir = path.join(root, '.cache')
  const out = path.join(root, 'public', 'jmdict')
  const wanted = path.join(cacheDir, JMDICT_FILE)
  if (!(await exists(wanted)) || (await stat(wanted)).size === 0) {
    await mkdir(cacheDir, { recursive: true })
    await download(wanted)
  }
  const src = await jmdictFile(cacheDir)
  if (!src) {
    console.warn('JMdict not available.')
    return false
  }
  const withExamples = src === wanted
  if (withExamples) await rm(path.join(cacheDir, PLAIN_FILE), { force: true })
  else console.warn(`::warning::${JMDICT_FILE} could not be downloaded: word meanings built from ${PLAIN_FILE}, no example sentences in this build.`)
  const srcTime = (await stat(src)).mtimeMs
  const metaPath = path.join(out, 'meta.json')
  if (await exists(metaPath)) {
    const meta = JSON.parse(await readFile(metaPath, 'utf8'))
    if (meta.srcTime === srcTime && meta.shards === SHARDS && meta.format === FORMAT) return true
  }

  const xml = gunzipSync(await readFile(src)).toString('utf8')
  const { created, shards, exShards, entries, words, examples, prio } = parseJmdict(xml)
  if (entries < 100000) throw new Error(`JMdict incomplete (${entries} entries)`)
  if (withExamples && examples < 10000) throw new Error(`JMdict: too few example sentences (${examples}), is it JMdict_e_examp?`)
  await rm(out, { recursive: true, force: true })
  await mkdir(out, { recursive: true })
  let bytes = 0
  for (let i = 0; i < SHARDS; i++) {
    const json = JSON.stringify(shards[i])
    bytes += json.length
    await writeFile(path.join(out, `${i}.json`), json)
  }
  await mkdir(path.join(out, 'ex'), { recursive: true })
  let exBytes = 0
  for (let i = 0; i < SHARDS; i++) {
    const json = JSON.stringify(exShards[i])
    exBytes += json.length
    await writeFile(path.join(out, 'ex', `${i}.json`), json)
  }
  const jlpt = JSON.parse(await readFile(path.join(root, 'data', 'jlpt-words.json'), 'utf8'))
  const search = await writeSearchIndex(out, shards, jlpt, prio)
  await writeFile(metaPath, JSON.stringify({ created, shards: SHARDS, entries, words, examples, ...search, format: FORMAT, srcTime }))
  console.log(`JMdict ${created}: ${entries} entries, ${words} kanji words, ${Math.round(bytes / 1e6)} MB in ${SHARDS} shards; ${examples} examples, ${Math.round(exBytes / 1e6)} MB; search: ${search.readings} readings, ${search.english} English words`)
  return true
}

// Search indexes (build-search.mjs): public/jmdict/r/, en/ and the card
// table c/ (its number of files goes into meta.json as `cards`).
export async function writeSearchIndex(out, shards, jlpt, prio) {
  const { rd, en, cards, readings, english } = buildSearchIndex(shards, jlpt, prio)
  if (readings < 100000 || english < 20000) throw new Error(`JMdict search index too small (${readings} readings, ${english} English words)`)
  for (const [dir, list] of [['r', rd], ['en', en], ['c', cards]]) {
    await rm(path.join(out, dir), { recursive: true, force: true })
    await mkdir(path.join(out, dir), { recursive: true })
    for (let i = 0; i < list.length; i++) await writeFile(path.join(out, dir, `${i}.json`), JSON.stringify(list[i]))
  }
  return { readings, english, cards: cards.length }
}

// Entries of JMdict's XML → word shards and example shards.
export function parseJmdict(xml) {
  const created = xml.match(/JMdict created: (\d{4}-\d{2}-\d{2})/)?.[1] ?? ''
  const shards = Array.from({ length: SHARDS }, () => ({}))
  const exShards = Array.from({ length: SHARDS }, () => ({}))
  let entries = 0
  let words = 0
  let examples = 0
  const prio = new Map()
  for (const m of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const e = m[1]
    const kEls = [...e.matchAll(/<k_ele>([\s\S]*?)<\/k_ele>/g)].map((k) => ({
      keb: all(k[1], 'keb')[0],
      common: all(k[1], 'ke_pri').some((p) => COMMON.test(p)),
      prio: priority(all(k[1], 'ke_pri')),
    }))
    if (!kEls.length) continue
    const rEls = [...e.matchAll(/<r_ele>([\s\S]*?)<\/r_ele>/g)].map((r) => ({
      reb: all(r[1], 'reb')[0],
      restr: all(r[1], 're_restr'),
      nokanji: r[1].includes('<re_nokanji'),
      common: all(r[1], 're_pri').some((p) => COMMON.test(p)),
    }))
    const senses = [...e.matchAll(/<sense>([\s\S]*?)<\/sense>/g)].map((s) => ({
      stagk: all(s[1], 'stagk'),
      glosses: all(s[1], 'gloss'),
      examples: [...s[1].matchAll(/<example>([\s\S]*?)<\/example>/g)]
        .map((x) => ({
          form: all(x[1], 'ex_text')[0] ?? '',
          ja: decode(x[1].match(/<ex_sent xml:lang="jpn">([^<]*)<\/ex_sent>/)?.[1] ?? ''),
          en: decode(x[1].match(/<ex_sent xml:lang="eng">([^<]*)<\/ex_sent>/)?.[1] ?? ''),
        }))
        .filter((x) => x.ja && x.en),
    }))
    entries++
    for (const { keb, common, prio: pr } of kEls) {
      if (!keb) continue
      prio.set(keb, Math.min(prio.get(keb) ?? 99, pr))
      const readings = rEls.filter((r) => !r.nokanji && (!r.restr.length || r.restr.includes(keb)))
      const own = senses.filter((s) => !s.stagk.length || s.stagk.includes(keb))
      const mine = own
        .filter((s) => s.glosses.length)
        .slice(0, 3)
        .map((s) => s.glosses.slice(0, 3).join('; '))
      if (!readings.length || !mine.length) continue
      const isCommon = common || readings.some((r) => r.common) ? 1 : 0
      const n = keb.codePointAt(0) % SHARDS
      ;(shards[n][keb] ??= []).push([readings.map((r) => r.reb).join('、'), isCommon, ...mine])
      words++
      // Examples of the first senses, each sentence once; written with this
      // kanji spelling if it has some (else the word's form in the sentence).
      const seen = new Set()
      const ex = []
      for (const s of own) {
        for (const x of s.examples) {
          if (ex.length >= EXAMPLES * 3 || seen.has(x.ja)) continue
          seen.add(x.ja)
          ex.push([x.form, x.ja, x.en])
        }
      }
      const withKeb = ex.filter((x) => x[1].includes(keb))
      const pick = [...withKeb, ...ex.filter((x) => !x[1].includes(keb))].slice(0, EXAMPLES)
      if (pick.length) {
        ;(exShards[n][keb] ??= []).push([readings.map((r) => r.reb).join('、'), ...pick])
        examples += pick.length
      }
    }
  }
  return { created, shards, exShards, entries, words, examples, prio }
}
