// Manga in an open book (the user's iPhone, 2026-12-24): bubble 1 came from the
// facing page, and the menu on a wall was mixed with the bubble in front of it.
// Usage, after a test build (VITE_TEST=1 npm run build, vite preview :5200)
// and python3 scripts/test/gen-pages.py /tmp/synth:
//   node scripts/test/facing.cjs http://localhost:5200/
// The facing page is left out, whichever side it is on; a photo of both pages
// keeps them both; every bubble is a bubble of its own, without the scenery.
const { chromium } = require('playwright')
const fs = require('fs')
const URL = process.argv[2] || 'http://localhost:5200/'
const plain = (t) => t.normalize('NFKC').replace(/[^\p{sc=Han}\p{sc=Hira}\p{sc=Kana}]/gu, '')
// Signs that differ between two texts (edit distance).
const apart = (a, b) => {
  let p = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const q = [i]
    for (let j = 1; j <= b.length; j++) q.push(Math.min(q[j - 1] + 1, p[j] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)))
    p = q
  }
  return p[b.length]
}
;(async () => {
  fs.mkdirSync('/tmp/shots', { recursive: true })
  const b = await chromium.launch()
  const p = await (await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2 })).newPage()
  await p.addInitScript(() => localStorage.setItem('shiori1.onboarded', '1')) // skip the first-launch presentation
  p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { process.exitCode = 1; console.log('CSP FAIL', m.text()) } }) // blocked by the CSP
  p.on('pageerror', (e) => { process.exitCode = 1; console.log('PAGEERROR', e.message) })
  await p.addInitScript(() => localStorage.setItem('toumei-proto', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1, boxes: false, known: 0 })))
  await p.goto(URL)
  for (const [i, name] of ['facing', 'facingright', 'both'].entries()) {
    await p.evaluate(() => (document.getElementById('status').innerText = ''))
    await p.setInputFiles(i ? '#photo' : '#photo-intro', `/tmp/synth/${name}.jpg`)
    await p.waitForFunction(() => /zones|impossible/.test(document.getElementById('status').innerText), null, { timeout: 240000 })
    const read = await p.evaluate(() => window.__bubbles().map((x) => x.text))
    const lines = fs.readFileSync(`/tmp/synth/${name}.txt`, 'utf8').split('\n')
    // One sign misread at most, or the edge of the bubble taken for one.
    const there = (t) => read.some((r) => apart(plain(r), plain(t)) <= 1)
    const wrong = []
    for (const l of lines) {
      if (l[0] === '~') continue
      const facing = l[0] === '!'
      const text = facing ? l.slice(1) : l
      if (!facing || name === 'both') { if (!there(text)) wrong.push(`missing or mixed: ${text}`) }
      else if (read.some((r) => plain(r).includes(text.slice(0, 3)) || plain(r).includes(text.slice(-3)))) wrong.push(`facing page read: ${text}`)
    }
    if (wrong.length) process.exitCode = 1
    console.log(`${wrong.length ? 'FAIL' : 'ok  '} ${name}: ${read.length} bubbles${wrong.map((w) => `\n     ${w}`).join('')}${wrong.length ? `\n     read: ${read.join(' | ')}` : ''}`)
    await p.screenshot({ path: `/tmp/shots/${name}.png` })
  }
  await b.close()
})()
