// Slanted columns of a novel (the user's iPhone, 2026-12-24: the panel took
// 1.9 s). Read once more straightened, every one of them gave "..."; the big
// boxes left were then read a third time, and whole sentences were missing.
// Usage, after a test build (VITE_TEST=1 npm run build, vite preview :5200)
// and python3 scripts/test/gen-pages.py /tmp/synth:
//   node scripts/test/slanted.cjs http://localhost:5200/
// Each page: the printed text is found in order (95 % at least), nothing from
// the facing page, columns reread straight and no zone reread after them.
const { chromium } = require('playwright')
const fs = require('fs')
const URL = process.argv[2] || 'http://localhost:5200/'
const pages = (process.env.PAGES || 'slant1,slant2,slantbook').split(',')
const plain = (t) => t.normalize('NFKC').replace(/[\s、。,.]/g, '')
// Signs of a found in b in the same order (longest common subsequence).
const common = (a, b) => {
  let p = new Array(b.length + 1).fill(0)
  for (const x of a) {
    const q = [0]
    for (let j = 1; j <= b.length; j++) q.push(x === b[j - 1] ? p[j - 1] + 1 : Math.max(p[j], q[j - 1]))
    p = q
  }
  return p[b.length]
}
;(async () => {
  const b = await chromium.launch()
  const p = await (await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2 })).newPage()
  await p.addInitScript(() => localStorage.setItem('shiori1.onboarded', '1')) // skip the first-launch presentation
  p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { process.exitCode = 1; console.log('CSP FAIL', m.text()) } }) // blocked by the CSP
  p.on('pageerror', (e) => { process.exitCode = 1; console.log('PAGEERROR', e.message) })
  await p.addInitScript(() => localStorage.setItem('toumei-proto', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1, boxes: false, known: 0 })))
  await p.goto(URL)
  for (const [i, name] of pages.entries()) {
    await p.evaluate(() => (document.getElementById('status').innerText = ''))
    await p.setInputFiles(i ? '#photo' : '#photo-intro', `/tmp/synth/${name}.jpg`)
    await p.waitForFunction(() => /zones|impossible/.test(document.getElementById('status').innerText), null, { timeout: 240000 })
    const { read, status } = await p.evaluate(() => ({ read: window.__sentences().map((s) => s.text).join(''), status: document.getElementById('status').innerText }))
    const detect = await p.evaluate(() => window.__runs().at(-1).detect)
    const want = plain(fs.readFileSync(`/tmp/synth/${name}.txt`, 'utf8'))
    const share = common(want, plain(read)) / want.length
    const facing = (read.match(/[隣頁別]/g) || []).length
    const ok = share >= 0.95 && !facing && /lignes penchées relues/.test(detect) && !/relu penché/.test(detect)
    if (!ok) process.exitCode = 1
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${(share * 100).toFixed(1)} % of the text, ${facing} signs of the facing page · ${status} · ${detect}`)
    await p.screenshot({ path: `/tmp/shots/${name}.png` })
  }
  await b.close()
})()
