// Layout of the scan screens (regression test 11, asked on 2026-12-21: the
// bottom strip was fixed for the camera but still there on an imported photo).
// Usage: node scripts/test/layout.cjs http://localhost:5200/
// Needs generated pages (python3 scripts/test/gen-pages.py /tmp/synth) and the
// fake camera clip of again.cjs (/tmp/vid/page.mjpeg).
// For each theme and for a normal and a short home-screen viewport (iOS 26–27
// bug: page shorter than the screen by the status bar), opens an imported
// photo, a second photo from the bottom bar, the live camera and a frozen
// image. Checks: the bottom bar reaches the bottom of the page on a photo and
// a frozen image, the panel sits above it, the tab bar reaches the bottom
// live, the short viewport gets class cut-viewport. Screenshots in
// /tmp/shots/layout-*.png: look at them.
const { chromium } = require('playwright')
const URL = process.argv[2]
;(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=/tmp/vid/page.mjpeg'] })
  let bad = 0
  for (const theme of ['dark', 'light'])
    for (const [vp, h, standalone] of [['normal', 932, false], ['short', 870, true]]) {
      const tag = `${theme}-${vp}`
      const ctx = await b.newContext({ viewport: { width: 430, height: h }, screen: { width: 430, height: 932 }, deviceScaleFactor: 1, hasTouch: true, permissions: ['camera'] })
      const p = await ctx.newPage()
      await p.addInitScript(() => localStorage.setItem('shiori1.onboarded', '1')) // skip the first-launch presentation
      p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { process.exitCode = 1; console.log('CSP FAIL', m.text()) } }) // blocked by the CSP
      p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
      await p.addInitScript(([s, theme]) => {
        if (s) Object.defineProperty(navigator, 'standalone', { get: () => true })
        localStorage.setItem('shiori1.settings', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1, boxes: false, known: 0, lens: 'macro', theme }))
      }, [standalone, theme])
      await p.goto(URL)
      const rect = (s) => p.evaluate((s) => { const e = document.querySelector(s); if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)] }, s)
      const check = (what, ok) => { if (!ok) bad++; console.log(tag.padEnd(13), what.padEnd(40), ok ? 'ok' : 'FAIL') }
      const read = async (sel, f) => {
        const prev = await p.evaluate(() => document.getElementById('status').innerText)
        await p.setInputFiles(sel, f)
        await p.waitForFunction((prev) => { const s = document.getElementById('status').innerText; return /zones/.test(s) && s !== prev }, prev, { timeout: 240000 })
        await p.waitForTimeout(1500)
      }
      const flush = async (what) => {
        const bar = await rect('#bar'), sheet = await rect('#sheet')
        check(`${what}: bar at the bottom ${JSON.stringify(bar)}`, bar && bar[1] === h)
        if (sheet && sheet[1] > sheet[0]) check(`${what}: panel above the bar ${JSON.stringify(sheet)}`, sheet[1] <= bar[0])
      }
      check(`cut-viewport class = ${standalone}`, (await p.evaluate(() => document.documentElement.classList.contains('cut-viewport'))) === standalone)
      await read('#photo-intro', '/tmp/synth/manga1.jpg'); await flush('imported photo')
      // Dark over the image in both themes, like « Photo » and « Tourner » (white in the light theme for a few hours on 2026-12-24).
      const colours = await p.evaluate(() => ['#close', '#bar .tool .round'].map((s) => getComputedStyle(document.querySelector(s)).backgroundColor))
      check('imported photo: ✕ as dark as the other buttons', colours[0] === colours[1])
      await p.screenshot({ path: `/tmp/shots/layout-${tag}-photo.png` })
      await read('#photo', '/tmp/synth/h2.jpg'); await flush('second photo')
      await p.click('#freeze'); await p.waitForTimeout(4000)
      const tabbar = await rect('.tabbar')
      check(`live: tab bar at the bottom ${JSON.stringify(tabbar)}`, tabbar && tabbar[1] === h)
      await p.screenshot({ path: `/tmp/shots/layout-${tag}-live.png` })
      await p.click('#freeze'); await p.waitForTimeout(3000); await flush('frozen image')
      await p.screenshot({ path: `/tmp/shots/layout-${tag}-frozen.png` })
      await ctx.close()
    }
  await b.close()
  console.log(bad ? `FAIL: ${bad} problem(s)` : 'OK')
})()
