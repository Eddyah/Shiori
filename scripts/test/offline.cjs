// Offline dictionary (asked 2026-12-21: word meanings went missing offline).
// Usage, after a test build (VITE_TEST=1 npm run build, npx vite preview
// --port 5200) and python3 scripts/test/gen-pages.py /tmp/synth:
//   node scripts/test/offline.cjs http://localhost:5200/
// Needs every data file in public/ at build time (jmdict/, jmdict/ex/, r/,
// en/, kanji/: copy them from the live site for a local build).
// 1. Online, the app downloads all 1600 data files in the background into
//    « shiori-data-<set>-<date> »; Réglages shows the progress, then « Prêt ».
// 2. Offline, after a reload: a page is read and every word of the panel has
//    its meaning; the search finds a word never looked up before.
// 3. One shard missing offline (学): the other words are still listed, with
//    the note « Sens indisponibles hors ligne… ».
// 4. A file the new data version lacks comes from the older version's cache
//    offline (the old dictionary is kept until the new one is complete), and
//    the older version is removed once the new one is complete.
// Screenshots in /tmp/shots/off-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2]
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(64), ok ? 'ok' : 'FAIL') }
;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, hasTouch: true })
  const p = await ctx.newPage()
  await p.addInitScript(() => {
    localStorage.setItem('shiori1.onboarded', '1')
    if (!localStorage.getItem('shiori1.settings')) localStorage.setItem('shiori1.settings', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1 }))
  })
  p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { bad++; console.log('CSP FAIL', m.text()) } })
  p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
  require('fs').mkdirSync('/tmp/shots', { recursive: true })

  await p.goto(URL)
  await p.waitForFunction(() => navigator.serviceWorker?.controller || navigator.serviceWorker?.ready.then(() => true), null, { timeout: 20000 })
  const counts = () => p.evaluate(async () => {
    const out = {}
    for (const n of await caches.keys()) if (n.startsWith('shiori-data-')) out[n] = (await (await caches.open(n)).keys()).length
    return out
  })
  // Réglages while it downloads.
  await p.locator('.tabbar .tab', { hasText: 'Carnet' }).click(); await p.waitForTimeout(400)
  await p.getByRole('button', { name: 'Réglages' }).click()
  await p.waitForSelector('.off-line')
  await p.waitForFunction(() => /Téléchargement/.test(document.querySelector('.off-line')?.innerText ?? ''), null, { timeout: 30000 })
  await p.locator('.off-line').scrollIntoViewIfNeeded()
  const during = await p.locator('.off-line').innerText()
  await p.locator('.off-line').screenshot({ path: '/tmp/shots/off-running.png' })
  check(`Réglages during the download (${during.replace(/\s+/g, ' ')})`, /Téléchargement : \d+ Mo sur 21 Mo/.test(during) && /\d+ %/.test(during))
  const t0 = Date.now()
  await p.waitForFunction(() => /Prêt/.test(document.querySelector('.off-line')?.innerText ?? ''), null, { timeout: 300000 })
  const secs = ((Date.now() - t0) / 1000).toFixed(0)
  await p.locator('.off-line').screenshot({ path: '/tmp/shots/off-ready.png' })
  const meta = await p.evaluate(async () => (await fetch('jmdict/meta.json')).json())
  const want = 1536 + meta.cards
  const c = await counts()
  const jm = Object.entries(c).find(([n]) => n.startsWith('shiori-data-jmdict-'))
  const kj = Object.entries(c).find(([n]) => n.startsWith('shiori-data-kanji-'))
  check(`all files cached (${JSON.stringify(c)}, ${secs} s more)`, jm?.[1] === want && kj?.[1] === 64 && Object.keys(c).length === 2)
  check('Réglages says « Prêt »', /Tous les mots, sans internet/.test(await p.locator('.off-line').innerText()))

  // 2. Offline after a reload (one online visit first, as on the phone: the
  // page and the app's files are cached by the service worker from then on).
  await p.reload(); await p.waitForTimeout(3000)
  await ctx.setOffline(true)
  await p.reload()
  await p.waitForTimeout(1000)
  await p.waitForSelector('#photo-intro', { state: 'attached', timeout: 20000 })
  const prev = await p.evaluate(() => document.getElementById('status').innerText)
  await p.setInputFiles('#photo-intro', '/tmp/synth/sparse.jpg')
  await p.waitForFunction((prev) => { const s = document.getElementById('status').innerText; return /zones/.test(s) && s !== prev }, prev, { timeout: 240000 })
  const ov = await p.evaluate(() => { const r = document.getElementById('overlay').getBoundingClientRect(); return [r.x, r.y] })
  const m = await p.evaluate(() => window.__bubbles().flatMap((b) => b.members).find((m) => m.text.includes('駅')))
  await p.mouse.click(ov[0] + m.r.x + m.r.w / 2, ov[1] + m.r.y + m.r.h / m.n / 2)
  await p.waitForSelector('.sheet[role=dialog]', { timeout: 10000 })
  const sheet = await p.locator('.sheet[role=dialog]').innerText()
  check('offline: word sheet has its English meaning', /station/i.test(sheet))
  const panel = async () => p.evaluate(() => ({
    words: [...document.querySelectorAll('#sheet-text .words li')].map((l) => l.innerText.replace(/\s+/g, ' ')),
    note: document.getElementById('sheet-note').hidden ? '' : document.getElementById('sheet-note').textContent,
  }))
  let w = await panel()
  check(`offline: panel lists meanings (${w.words.length} words, note « ${w.note} »)`, w.words.length >= 2 && w.words.every((l) => /[a-z]/i.test(l)) && !w.note)

  // 3. One shard missing (the one of 学) while offline.
  const gone = await p.evaluate(async () => {
    const n = '学'.codePointAt(0) % 128
    let removed = 0
    for (const name of await caches.keys()) {
      const c = await caches.open(name)
      for (const r of await c.keys()) if (new URL(r.url).pathname.endsWith(`/jmdict/${n}.json`)) removed += +(await c.delete(r))
    }
    return removed
  })
  await p.reload()
  await p.waitForSelector('#photo-intro', { state: 'attached', timeout: 20000 })
  const prev2 = await p.evaluate(() => document.getElementById('status').innerText)
  await p.setInputFiles('#photo-intro', '/tmp/synth/sparse.jpg')
  await p.waitForFunction((prev) => { const s = document.getElementById('status').innerText; return /zones/.test(s) && s !== prev }, prev2, { timeout: 240000 })
  // Open the panel through a tap on the bubble's text (not a word).
  await p.waitForTimeout(800)
  const m2 = await p.evaluate(() => window.__bubbles().flatMap((b) => b.members).find((m) => m.text.includes('学')))
  const k = [...m2.text].indexOf('は')
  await p.mouse.click(ov[0] + m2.r.x + m2.r.w / 2, ov[1] + m2.r.y + (m2.r.h / m2.n) * (k + 0.5))
  await p.waitForTimeout(1500)
  w = await panel()
  await p.screenshot({ path: '/tmp/shots/off-missing.png' })
  check(`shard missing (${gone} removed): other words kept (${w.words.join(' / ')})`, gone >= 1 && w.words.length >= 1 && !w.words.some((l) => l.startsWith('学校')))
  check(`… with the note (« ${w.note} »)`, /hors ligne/.test(w.note))

  // 4. Older version kept as a fallback, then removed once complete.
  await ctx.setOffline(false)
  const fall = await p.evaluate(async () => {
    const n = '学'.codePointAt(0) % 128
    const url = new URL(`jmdict/${n}.json`, location.href).href
    const old = await caches.open('shiori-data-jmdict-1999-01-01')
    await old.put(url, new Response('{"学校":[["がっこう",1,"OLD"]]}', { headers: { 'content-type': 'application/json' } }))
    return url
  })
  await ctx.setOffline(true)
  const got = await p.evaluate(async (url) => {
    const meta = await (await fetch(new URL('jmdict/meta.json', location.href))).json()
    const r = await fetch(`${url}?v=${encodeURIComponent(meta.format ? `${meta.created}.${meta.format}` : meta.created)}`)
    return { text: await r.text(), stale: r.headers.get('x-shiori-stale') }
  }, fall)
  check('offline: a missing file comes from the older version', /OLD/.test(got.text) && got.stale === '1')
  await ctx.setOffline(false)
  // A new background pass (as at the next launch) fills the hole, then drops the old version.
  await p.reload()
  await p.waitForFunction(async (want) => {
    const names = await caches.keys()
    if (names.includes('shiori-data-jmdict-1999-01-01')) return false
    const jm = names.find((n) => n.startsWith('shiori-data-jmdict-'))
    return jm && (await (await caches.open(jm)).keys()).length === want
  }, want, { timeout: 120000, polling: 1000 }).then(() => check('complete again, older version removed', true), () => check('complete again, older version removed', false))
  await b.close()
  console.log(bad ? `${bad} FAILED` : 'ALL OK')
  process.exit(bad ? 1 : 0)
})()
