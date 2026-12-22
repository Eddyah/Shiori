// Everything the app looks up, downloaded ahead so that it all works offline
// (asked by the user on 2026-12-21: word meanings went missing offline):
// JMdict shards, example sentences, the reading and English search indexes
// with their card table, and the kanji data, about 21 MB to download (more on the phone, where the
// files are kept unpacked). In the background once the app is ready, a few
// files at a time, paused while a page is being read; what is already there
// is not fetched again, so it picks up where it stopped. Each data version
// has its own cache (« shiori-data-<set>-<date> », shared with public/sw.js),
// and the older one is only removed once the new one is complete.
import { writable } from 'svelte/store'
import { dataVersion, ENGLISH_BUCKETS, READING_BUCKETS, SHARDS as WORD_SHARDS } from './dict'
import { SHARDS as KANJI_SHARDS } from './kanji'

export type OfflineState = {
  /** idle: not started; running; waiting: no network, will go on; ready; unsupported. */
  state: 'idle' | 'running' | 'waiting' | 'ready' | 'unsupported'
  done: number
  total: number
  /** Approximate megabytes downloaded so far, and in all (download size). */
  mb: number
  totalMb: number
}

// Download size of each kind of file (gzip; measured on the live site on
// 2026-12-21, the search files on 2026-12-22 after each card was written once):
// only used to show progress in megabytes.
const MB: Record<string, number> = { 'jmdict/': 6.7, 'jmdict/ex/': 3.0, 'jmdict/r/': 1.55, 'jmdict/en/': 1.9, 'jmdict/c/': 4.5, 'kanji/': 3.7 }
const TOTAL_MB = Object.values(MB).reduce((a, b) => a + b, 0)
const weight = (f: string) => {
  const dir = f.slice(0, f.lastIndexOf('/') + 1)
  return MB[dir] / COUNT[dir]
}
const COUNT: Record<string, number> = {}

export const offline = writable<OfflineState>({ state: 'idle', done: 0, total: 0, mb: 0, totalMb: TOTAL_MB })

const range = (n: number, dir: string) => Array.from({ length: n }, (_, i) => `${dir}${i}.json`)
type Meta = { created: string; format?: number; cards?: number }
// The number of card files is in meta.json (about 263).
const CARD_FILES = 263
const SETS = [
  {
    set: 'jmdict',
    meta: 'jmdict/meta.json',
    version: dataVersion,
    files: (m: Meta) => [
      ...range(WORD_SHARDS, 'jmdict/'),
      ...range(WORD_SHARDS, 'jmdict/ex/'),
      ...range(READING_BUCKETS, 'jmdict/r/'),
      ...range(ENGLISH_BUCKETS, 'jmdict/en/'),
      ...range(m.cards ?? 0, 'jmdict/c/'),
    ],
  },
  { set: 'kanji', meta: 'kanji/meta.json', version: (m: Meta) => m.created, files: () => range(KANJI_SHARDS, 'kanji/') },
]
const estimate = { created: '', cards: CARD_FILES }
let TOTAL = SETS.reduce((n, s) => n + s.files(estimate).length, 0)
for (const s of SETS) for (const f of s.files(estimate)) {
  const dir = f.slice(0, f.lastIndexOf('/') + 1)
  COUNT[dir] = (COUNT[dir] ?? 0) + 1
}
const PARALLEL = 4

// A page is being read: the download waits (src/scan/scanner.ts).
let reading = false
export function pauseDownload(on: boolean) {
  reading = on
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
let running = false

export async function downloadAll() {
  if (!('caches' in window)) return offline.set({ state: 'unsupported', done: 0, total: TOTAL, mb: 0, totalMb: TOTAL_MB })
  if (running) return
  running = true
  try {
    let done = 0
    let mb = 0
    let failed = 0
    const show = (state: OfflineState['state']) => offline.set({ state, done, total: TOTAL, mb, totalMb: TOTAL_MB })
    show('running')
    for (const s of SETS) {
      const { set, meta } = s
      let version: string
      let files: string[]
      try {
        const r = await fetch(new URL(meta, location.href).href)
        if (!r.ok) throw new Error(String(r.status))
        const m = (await r.json()) as Meta
        version = s.version(m)
        files = s.files(m)
        // The real number of card files.
        TOTAL += files.length - s.files(estimate).length
      } catch {
        failed += s.files(estimate).length
        continue
      }
      const name = `shiori-data-${set}-${version}`
      const cache = await caches.open(name)
      const have = new Set((await cache.keys()).map((r) => r.url))
      const keyOf = (f: string) => new URL(f, location.href).href
      const todo = files.filter((f) => !have.has(keyOf(f)))
      done += files.length - todo.length
      for (const f of files) if (!todo.includes(f)) mb += weight(f)
      show('running')
      let missing = 0
      const work = async () => {
        for (let f = todo.shift(); f; f = todo.shift()) {
          while (reading) await sleep(500)
          const key = keyOf(f)
          try {
            // Through the service worker, which keeps it in the same cache;
            // put here too in case the page is not controlled by it yet.
            const res = await fetch(`${key}?v=${encodeURIComponent(version)}`)
            if (!res.ok || res.headers.get('x-shiori-stale')) throw new Error(String(res.status))
            if (!(await cache.match(key))) await cache.put(key, res)
            else await res.body?.cancel()
            done++
            mb += weight(f)
          } catch {
            missing++
          }
          show('running')
        }
      }
      await Promise.all(Array.from({ length: PARALLEL }, work))
      failed += missing
      if (!missing) await dropOlder(set, name)
    }
    show(failed ? 'waiting' : 'ready')
  } finally {
    running = false
  }
}

/** The set's other versions, and copies kept in the app cache before. */
async function dropOlder(set: string, keep: string) {
  for (const n of await caches.keys()) if (n.startsWith(`shiori-data-${set}-`) && n !== keep) await caches.delete(n)
  const app = await caches.open('shiori-app')
  const old = new RegExp(`/${set}/(?:(?:ex|r|en|c)/)?\\d+\\.json`)
  for (const r of await app.keys()) if (old.test(new URL(r.url).pathname)) await app.delete(r)
}

/** Started a few seconds after launch; again when the network comes back,
 *  and every few minutes while something is missing. */
export function startOffline() {
  if (import.meta.env.DEV) return
  const go = () => void downloadAll()
  setTimeout(go, 4000)
  addEventListener('online', go)
  setInterval(() => {
    let state = ''
    offline.subscribe((s) => (state = s.state))()
    if (state === 'waiting' && navigator.onLine) go()
  }, 5 * 60 * 1000)
}
