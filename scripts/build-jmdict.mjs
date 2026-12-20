// Word dictionary (JMdict, EDRDG, CC BY-SA 4.0), English senses only.
// Source: the official JMdict_e.gz file from the EDRDG, downloaded at build time and
// kept in .cache/ (the CI renews it monthly). JMdict's French glosses
// are not under a free licence: JMdict_e does not contain them.
//
// Output: public/jmdict/NN.json, split by the first character of the word
// (the app only loads the shards it needs, kept offline by the
// service worker) and public/jmdict/meta.json (version date).
// Each shard: { "明日": [["あした、あす", 1, "tomorrow", "near future"], …] }
//   readings (separated by 、), 1 if common word, then up to 3 senses (at most 3 glosses each).
import { createWriteStream } from 'node:fs'
import { access, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { gunzipSync } from 'node:zlib'

export const SHARDS = 128
const SOURCE = 'http://ftp.edrdg.org/pub/Nihongo/JMdict_e.gz'
const COMMON = /^(news1|ichi1|spec1|spec2|gai1)$/

const exists = (p) => access(p).then(() => true, () => false)
const decode = (s) =>
  s.replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[e])
const all = (block, tag) => [...block.matchAll(new RegExp(`<${tag}(?: [^>]*)?>([^<]*)</${tag}>`, 'g'))].map((m) => decode(m[1]))

export async function buildJmdict(root) {
  const cacheDir = path.join(root, '.cache')
  const src = path.join(cacheDir, 'JMdict_e.gz')
  const out = path.join(root, 'public', 'jmdict')
  if (!(await exists(src)) || (await stat(src)).size === 0) {
    await mkdir(cacheDir, { recursive: true })
    const tmp = src + '.part'
    try {
      const res = await fetch(SOURCE, { signal: AbortSignal.timeout(300000) })
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
      await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp))
      await rename(tmp, src)
    } catch (e) {
      await rm(tmp, { force: true })
      console.warn(`JMdict not downloaded: ${e.message}`)
      return false
    }
  }
  const srcTime = (await stat(src)).mtimeMs
  const metaPath = path.join(out, 'meta.json')
  if (await exists(metaPath)) {
    const meta = JSON.parse(await readFile(metaPath, 'utf8'))
    if (meta.srcTime === srcTime && meta.shards === SHARDS) return true
  }

  const xml = gunzipSync(await readFile(src)).toString('utf8')
  const created = xml.match(/JMdict created: (\d{4}-\d{2}-\d{2})/)?.[1] ?? ''
  const shards = Array.from({ length: SHARDS }, () => ({}))
  let entries = 0
  let words = 0
  for (const m of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const e = m[1]
    const kEls = [...e.matchAll(/<k_ele>([\s\S]*?)<\/k_ele>/g)].map((k) => ({
      keb: all(k[1], 'keb')[0],
      common: all(k[1], 'ke_pri').some((p) => COMMON.test(p)),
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
    }))
    entries++
    for (const { keb, common } of kEls) {
      if (!keb) continue
      const readings = rEls.filter((r) => !r.nokanji && (!r.restr.length || r.restr.includes(keb)))
      const mine = senses
        .filter((s) => s.glosses.length && (!s.stagk.length || s.stagk.includes(keb)))
        .slice(0, 3)
        .map((s) => s.glosses.slice(0, 3).join('; '))
      if (!readings.length || !mine.length) continue
      const isCommon = common || readings.some((r) => r.common) ? 1 : 0
      const shard = shards[keb.codePointAt(0) % SHARDS]
      ;(shard[keb] ??= []).push([readings.map((r) => r.reb).join('、'), isCommon, ...mine])
      words++
    }
  }
  if (entries < 100000) throw new Error(`JMdict incomplete (${entries} entries)`)
  await rm(out, { recursive: true, force: true })
  await mkdir(out, { recursive: true })
  let bytes = 0
  for (let i = 0; i < SHARDS; i++) {
    const json = JSON.stringify(shards[i])
    bytes += json.length
    await writeFile(path.join(out, `${i}.json`), json)
  }
  await writeFile(metaPath, JSON.stringify({ created, shards: SHARDS, entries, words, srcTime }))
  console.log(`JMdict ${created}: ${entries} entries, ${words} kanji words, ${Math.round(bytes / 1e6)} MB in ${SHARDS} shards`)
  return true
}
