// Numbers on the page hide no text (regression test 7, user's report of
// 2026-12-20: on a manga page with bubbles close together, the number at the
// top right corner of a bubble covered the neighbour's characters).
// Usage, after a test build (VITE_TEST=1 npm run build, vite preview :5200)
// and python3 scripts/test/gen-pages.py /tmp/synth:
//   node scripts/test/badges.cjs http://localhost:5200/
// For each page: bubble numbers drawn (sentence numbers of text mode sit on
// the previous 「。」 by design), and those that cover more than 3 points of a
// text box (should be 0). Screenshots /tmp/shots/badges-<page>.png (dpr 2).
const { chromium } = require('playwright')
const URL = process.argv[2]
const pages = (process.env.PAGES || 'packed,manga1,manga2,v1,h1,a4vert').split(',')
;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2 })
  const p = await ctx.newPage()
  await p.addInitScript(() => localStorage.setItem('shiori1.onboarded', '1')) // skip the first-launch presentation
  p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { process.exitCode = 1; console.log('CSP FAIL', m.text()) } }) // blocked by the CSP
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message))
  await p.addInitScript(() => localStorage.setItem('toumei-proto', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1, boxes: false, known: 0 })))
  await p.goto(URL)
  let bad = 0
  for (const [i, name] of pages.entries()) {
    const prev = await p.evaluate(() => document.getElementById('status').innerText)
    await p.setInputFiles(i ? '#photo' : '#photo-intro', `/tmp/synth/${name}.jpg`)
    await p.waitForFunction((prev) => { const s = document.getElementById('status').innerText; return /zones/.test(s) && s !== prev }, prev, { timeout: 240000 })
    await p.waitForTimeout(1500)
    // Close the panel so every number is drawn on the page alone.
    await p.click('#sheet-close').catch(() => {})
    await p.waitForTimeout(500)
    const { badges, texts } = await p.evaluate(() => window.__badges())
    const R = 6 // the smallest number; a full-size one is only kept where 9 fits
    const hits = badges.filter((q) => texts.some((t) => {
      const w = Math.min(q.x + R, t.x + t.w - 3) - Math.max(q.x - R, t.x + 3)
      const h = Math.min(q.y + R, t.y + t.h - 3) - Math.max(q.y - R, t.y + 3)
      return w > 0 && h > 0
    }))
    bad += hits.length
    console.log(`${name}: ${badges.length} numbers, ${hits.length} on text`, hits.length ? JSON.stringify(hits.map((q) => [Math.round(q.x), Math.round(q.y)])) : '')
    await p.screenshot({ path: `/tmp/shots/badges-${name}.png` })
  }
  console.log(bad ? `FAIL: ${bad} numbers on text` : 'OK: no number on text')
  await b.close()
})()
