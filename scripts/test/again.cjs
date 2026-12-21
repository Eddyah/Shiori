// Scan again and new photo, several times in a row (regression test 9, added
// on 2026-12-20 after v1 lost those buttons on a frozen image or a photo).
// Usage: node scripts/test/again.cjs http://localhost:5200/ v1
// Needs generated pages (python3 scripts/test/gen-pages.py /tmp/synth) and a
// fake camera clip made from one of them, e.g.
//   ffmpeg -loop 1 -i /tmp/synth/v1.jpg -t 20 -vf scale=1280:-2,format=yuvj420p -r 15 /tmp/vid/page.mjpeg
// Check: on every photo and frozen image the bar is visible with the photo
// button (camera or library) and « Caméra » / « Reprendre »; each step reaches
// the expected mode; no PAGEERROR. Screenshots go to /tmp/shots/.
const { chromium } = require('playwright')
const URL = process.argv[2], tag = process.argv[3]
;(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=/tmp/vid/page.mjpeg'] })
  const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 1, hasTouch: true, permissions: ['camera'] })
  const p = await ctx.newPage()
  await p.addInitScript(() => localStorage.setItem('shiori1.onboarded', '1')) // skip the first-launch presentation
  p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { process.exitCode = 1; console.log('CSP FAIL', m.text()) } }) // blocked by the CSP
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message))
  await p.addInitScript(() => localStorage.setItem('toumei-proto', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1, boxes: false, known: 0 })))
  await p.goto(URL)
  const mode = () => p.evaluate(() => document.getElementById('stage').dataset.mode)
  const state = async (what) => console.log(what.padEnd(28), 'mode', await mode(), '| bar', await p.isVisible('#bar'), '| photo btn', await p.isVisible('#bar label.tool'), '| main btn', JSON.stringify(await p.locator('#freeze').innerText()), '| tabbar', await p.locator('.tabbar').count())
  const photo = async (f, first) => {
    const prev = await p.evaluate(() => document.getElementById('status').innerText)
    if (!first) await p.click('#bar label.tool', { trial: true }) // must be clickable (not covered)
    await p.setInputFiles(first ? '#photo-intro' : '#photo', f)
    await p.waitForFunction((prev) => { const s = document.getElementById('status').innerText; return /zones/.test(s) && s !== prev }, prev, { timeout: 240000 })
    await p.waitForTimeout(1000)
  }
  await photo('/tmp/synth/manga1.jpg', true); await state('photo 1 (from intro)')
  await p.screenshot({ path: `/tmp/shots/${tag}-again-photo.png` })
  for (let i = 2; i <= 3; i++) { await photo(i === 2 ? '/tmp/synth/h2.jpg' : '/tmp/synth/manga2.jpg', false); await state(`photo ${i} (from photo)`) }
  await p.click('#freeze'); await p.waitForTimeout(4000); await state('Caméra -> live')
  for (let i = 1; i <= 2; i++) {
    await p.click('#freeze'); await p.waitForTimeout(3000); await state(`Figer ${i}`)
    if (i === 1) await p.screenshot({ path: `/tmp/shots/${tag}-again-frozen.png` })
    await photo('/tmp/synth/manga1.jpg', false); await state(`photo from frozen ${i}`)
    await p.click('#freeze'); await p.waitForTimeout(4000); await state(`back to live ${i}`)
  }
  await b.close()
})()
