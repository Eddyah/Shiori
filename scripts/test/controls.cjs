// Every control of the prototype must stay reachable in v1 (regression test 9,
// added on 2026-12-20 after v1 lost the visible « Photo » and « Tourner »).
// Usage: node scripts/test/controls.cjs http://localhost:5200/
// Needs /tmp/synth (gen-pages.py) and /tmp/vid/page.mjpeg (see again.cjs).
// Expected: photo → Photo, Caméra, Tourner, ✕ visible, no tab bar; Tourner
// reads again; live → Photo, Figer, Éteindre, tab bar; frozen → Photo,
// Reprendre, Éteindre, ✕.
// Prototype controls and where they are in v1: Démarrer la caméra and « ou
// choisir une photo » (home: « Ouvrir la caméra », « Photo »), Figer/Reprendre/Caméra, Photo and Tourner (bottom
// bar), Manga/Texte and close (panel), Texte de la bulle (word card), Mesures,
// Copier les mesures and every setting (Réglages, gear in Mots and Historique),
// Copier le rapport (home after a crash).
const { chromium } = require('playwright')
const URL = process.argv[2]
;(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=/tmp/vid/page.mjpeg'] })
  const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, hasTouch: true, permissions: ['camera'] })
  const p = await ctx.newPage()
  await p.addInitScript(() => localStorage.setItem('shiori1.onboarded', '1')) // skip the first-launch presentation
  p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { process.exitCode = 1; console.log('CSP FAIL', m.text()) } }) // blocked by the CSP
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message))
  await p.addInitScript(() => localStorage.setItem('toumei-proto', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1, boxes: false, known: 0 })))
  await p.goto(URL)
  const vis = async (sel) => (await p.locator(sel).count()) && (await p.isVisible(sel))
  const report = async (what) => {
    const r = {}
    for (const [k, sel] of Object.entries({ photo: '#bar label.tool', main: '#freeze', rotate: '#rotate', stop: '#stop-camera', close: '#close', tabbar: '.tabbar' })) r[k] = await vis(sel)
    console.log(what.padEnd(10), await p.evaluate(() => document.getElementById('stage').dataset.mode), JSON.stringify(r), JSON.stringify(await p.locator('#freeze').innerText()))
  }
  await p.setInputFiles('#photo-intro', '/tmp/synth/h1.jpg')
  await p.waitForFunction(() => /zones/.test(document.getElementById('status').innerText), null, { timeout: 240000 })
  await report('photo')
  await p.screenshot({ path: '/tmp/shots/controls-photo.png' })
  const prev = await p.evaluate(() => document.getElementById('status').innerText)
  await p.click('#rotate')
  await p.waitForFunction((prev) => { const s = document.getElementById('status').innerText; return /zones/.test(s) && s !== prev }, prev, { timeout: 240000 })
  await report('rotated')
  await p.click('#freeze'); await p.waitForTimeout(4000); await report('live')
  await p.screenshot({ path: '/tmp/shots/controls-live.png' })
  await p.click('#freeze'); await p.waitForTimeout(3000); await report('frozen')
  await p.screenshot({ path: '/tmp/shots/controls-frozen.png' })
  await b.close()
})()
