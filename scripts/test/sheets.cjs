// Word and kanji sheets (regression test 10). Usage, after a test build
// (VITE_TEST=1 npm run build, npx vite preview --port 5200) and
// python3 scripts/test/gen-pages.py /tmp/synth:
//   node scripts/test/sheets.cjs http://localhost:5200/ [dark|light]
// Taps 駅 on the sparse page: word sheet (駅前, えきまえ, meaning, 2 kanji),
// kanji sheet, « Animer », next kanji, a related word, back, close, then a
// line of the bottom panel. Screenshots in /tmp/shots/s-*.png (mkdir -p /tmp/shots).
const { chromium } = require('playwright')
const URL = process.argv[2], theme = process.argv[3] || 'dark'
;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, hasTouch: true })
  const p = await ctx.newPage()
  await p.addInitScript(() => localStorage.setItem('shiori1.onboarded', '1')) // skip the first-launch presentation
  p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { process.exitCode = 1; console.log('CSP FAIL', m.text()) } }) // blocked by the CSP
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message))
  p.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text()) })
  await p.addInitScript((theme) => { localStorage.setItem('toumei-proto', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1, boxes: false, known: 0 })); localStorage.setItem('shiori1.settings', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1, boxes: false, known: 0, lens: 'auto', theme })) }, theme)
  await p.goto(URL)
  await p.setInputFiles('#photo-intro', '/tmp/synth/sparse.jpg')
  await p.waitForFunction(() => /zones/.test(document.getElementById('status').innerText), null, { timeout: 240000 })
  await p.waitForTimeout(1500)
  const ov = await p.evaluate(() => { const r = document.getElementById('overlay').getBoundingClientRect(); return [r.x, r.y] })
  const m = await p.evaluate(() => window.__bubbles().flatMap((b) => b.members).find((m) => m.text.startsWith('駅')))
  await p.mouse.click(ov[0] + m.r.x + m.r.w / 2, ov[1] + m.r.y + m.r.h * 0.5 / m.n)
  await p.waitForSelector('.sheet[role=dialog]', { timeout: 10000 })
  await p.waitForTimeout(1200)
  await p.screenshot({ path: `/tmp/shots/s-word-${theme}.png` })
  console.log('word sheet:', (await p.locator('.sheet .scroll').innerText()).replace(/\n+/g, ' | ').slice(0, 400))
  await p.locator('.sheet .kanji button.top').first().click()
  await p.waitForTimeout(1500)
  await p.screenshot({ path: `/tmp/shots/s-kanji-${theme}.png` })
  console.log('kanji sheet:', (await p.locator('.sheet .scroll').innerText()).replace(/\n+/g, ' | ').slice(0, 500))
  await p.locator('.sheet .chip').click(); await p.waitForTimeout(700)
  await p.screenshot({ path: `/tmp/shots/s-anim-${theme}.png`, clip: { x: 0, y: 60, width: 430, height: 260 } })
  await p.locator('.sheet button[aria-label="Kanji suivant"]').click(); await p.waitForTimeout(1000)
  console.log('next:', await p.locator('.sheet .where').innerText())
  await p.locator('.sheet .words button').first().click(); await p.waitForTimeout(1200)
  console.log('related word:', (await p.locator('.sheet .scroll').innerText()).replace(/\n+/g, ' | ').slice(0, 200))
  await p.locator('.sheet button[aria-label="Retour"]').click(); await p.waitForTimeout(500)
  console.log('back to:', await p.locator('.sheet .where').innerText())
  await p.locator('.sheet button[aria-label="Fermer"]').click(); await p.waitForTimeout(500)
  console.log('closed:', await p.locator('.sheet[role=dialog]').count(), 'panel visible', await p.isVisible('#sheet'))
  // panel line opens the sheet
  await p.locator('#sheet-text .words li').first().click(); await p.waitForTimeout(1000)
  console.log('from panel:', (await p.locator('.sheet .scroll').innerText()).split('\n')[0])
  await p.screenshot({ path: `/tmp/shots/s-panel-${theme}.png` })
  await b.close()
})()
