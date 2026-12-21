// The touched word is shown (asked 2026-12-21). Usage, after a test build
// (VITE_TEST=1 npm run build, npx vite preview --port 5200) and
// python3 scripts/test/gen-pages.py /tmp/synth:
//   node scripts/test/touched.cjs http://localhost:5200/
// Imported photos: on the sparse page, touching 駅 highlights 駅前 on the
// page (word sheet open); on a manga page, touching a kanji of a tight bubble
// highlights it on the page and its line in the panel. Closing the word
// sheet or touching elsewhere clears it. Screenshots in /tmp/shots/t-*.png: look at them.
const { chromium } = require('playwright')
const URL = process.argv[2]
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(60), ok ? 'ok' : 'FAIL') }
;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, hasTouch: true })
  const p = await ctx.newPage()
  await p.addInitScript(() => localStorage.setItem('shiori1.onboarded', '1')) // skip the first-launch presentation
  p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { process.exitCode = 1; console.log('CSP FAIL', m.text()) } }) // blocked by the CSP
  p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
  await p.addInitScript(() => localStorage.setItem('shiori1.settings', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1, boxes: false, known: 0, lens: 'auto', theme: 'dark' })))
  await p.goto(URL)
  const load = async (sel, f) => {
    const prev = await p.evaluate(() => document.getElementById('status').innerText)
    await p.setInputFiles(sel, f)
    await p.waitForFunction((prev) => { const s = document.getElementById('status').innerText; return /zones/.test(s) && s !== prev }, prev, { timeout: 240000 })
    await p.waitForTimeout(1500)
  }
  const tapChar = async (m, k) => {
    const ov = await p.evaluate(() => { const r = document.getElementById('overlay').getBoundingClientRect(); return [r.x, r.y] })
    const v = m.orient !== 'h' && m.r.h > m.r.w
    const x = v ? m.r.x + m.r.w / 2 : m.r.x + (m.r.w / m.n) * (k + 0.5)
    const y = v ? m.r.y + (m.r.h / m.n) * (k + 0.5) : m.r.y + m.r.h / 2
    await p.mouse.click(ov[0] + x, ov[1] + y)
    await p.waitForTimeout(1200)
  }
  await load('#photo-intro', '/tmp/synth/sparse.jpg')
  const m = await p.evaluate(() => window.__bubbles().flatMap((b) => b.members).find((m) => m.text.startsWith('駅')))
  await tapChar(m, 0)
  const t1 = await p.evaluate(() => window.__touched())
  check(`sparse: 駅 touched → ${JSON.stringify(t1)}`, t1 && t1.from === 0 && t1.to === 2 && t1.id === '駅前|えきまえ')
  await p.screenshot({ path: '/tmp/shots/t-sparse.png' })
  await p.locator('.sheet button[aria-label="Fermer"]').click(); await p.waitForTimeout(400)
  check('sparse: cleared once the word sheet is closed', !(await p.evaluate(() => window.__touched())) && (await p.locator('#sheet-text li.touched').count()) === 0)
  await p.locator('#sheet-text .words li').first().click(); await p.waitForTimeout(800)
  check('sparse: panel line marked while its sheet is open', (await p.locator('#sheet-text li.touched').count()) === 1)
  await p.locator('.sheet button[aria-label="Fermer"]').click(); await p.waitForTimeout(400)
  check('sparse: panel line cleared once the sheet is closed', (await p.locator('#sheet-text li.touched').count()) === 0)

  await load('#photo', '/tmp/synth/manga1.jpg')
  check('new photo clears it', !(await p.evaluate(() => window.__touched())))
  const t = await p.evaluate(() => {
    for (const b of window.__bubbles()) if (b.tight) for (const m of b.members) { const k = [...m.text].findIndex((c) => /[\u4e00-\u9fff]/.test(c)); if (k >= 0) return { m, k } }
  })
  await tapChar(t.m, t.k)
  const t2 = await p.evaluate(() => window.__touched())
  check(`manga: kanji of a tight bubble touched → ${JSON.stringify(t2)}`, t2 && t2.id && t2.from <= t.k && t.k < t2.to)
  check('manga: no word sheet (tight bubble: panel)', (await p.locator('.sheet[role=dialog]').count()) === 0)
  const lines = await p.locator('#sheet-text li.touched').allInnerTexts()
  check(`manga: its panel line marked ${JSON.stringify(lines)}`, lines.length === 1 && lines[0].startsWith(t2.id.split('|')[0]))
  await p.screenshot({ path: '/tmp/shots/t-manga.png' })
  const ov = await p.evaluate(() => { const r = document.getElementById('overlay').getBoundingClientRect(); return [r.x, r.y] })
  await p.mouse.click(ov[0] + 10, ov[1] + 10); await p.waitForTimeout(500)
  check('touching elsewhere clears it', !(await p.evaluate(() => window.__touched())))
  await b.close()
  console.log(bad ? `FAIL: ${bad} problem(s)` : 'OK')
})()
