// Parked camera (2026-12-21): in a home-screen app, iOS asks for the camera
// permission again at each new getUserMedia after the camera stopped. Leaving
// the live view must park the stream, and going back must reuse it without a
// new request. Usage, after a build (npm run build, npx vite preview --port
// 5200), generated pages (python3 scripts/test/gen-pages.py /tmp/synth) and the
// fake camera clip of again.cjs (/tmp/vid/page.mjpeg):
//   node scripts/test/camera.cjs http://localhost:5200/   (test build, VITE_TEST=1)
// Counts the getUserMedia calls: Figer then Reprendre, another
// tab and back, a scan reopened from the history then ✕ and the Scanner tab:
// no new call, the same track comes back and frames play. Parked, the stream
// stays on the video element, paused: never set again on it (detached and
// attached again, iOS drew the camera in a 300 pt box, 2026-12-22). Taking a photo stops
// the camera for real (the iOS camera needs it): closing the photo shows
// « Ouvrir la caméra » (no call until it is tapped), then one new call.
// « Éteindre » (2026-12-22): on the live view the camera really stops, the scan
// screen offers « Ouvrir la caméra », and neither another tab nor coming back to
// the app opens it again; on a frozen image the image stays and the camera
// parked behind it stops; tapped while the camera opens, that start is dropped
// and the next one works. It goes dark, then the home screen comes up (2026-12-23):
// the camera stops behind the opaque veil, also when the tab is left meanwhile;
// at once with « Animations » off.
const { chromium } = require('playwright')
const URL = process.argv[2]
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(60), ok ? 'ok' : 'FAIL') }
;(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=/tmp/vid/page.mjpeg'] })
  const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 1, hasTouch: true, permissions: ['camera'] })
  const p = await ctx.newPage()
  await p.addInitScript(() => localStorage.setItem('shiori1.onboarded', '1')) // skip the first-launch presentation
  p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { process.exitCode = 1; console.log('CSP FAIL', m.text()) } }) // blocked by the CSP
  p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
  await p.addInitScript(() => {
    localStorage.setItem('shiori1.settings', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1 }))
    const md = navigator.mediaDevices
    const gum = md.getUserMedia.bind(md)
    window.__gum = 0
    window.__tracks = []
    window.__srcSets = 0
    const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'srcObject')
    Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', { get: d.get, set(v) { if (v) window.__srcSets++; d.set.call(this, v) }, configurable: true })
    md.getUserMedia = async (c) => {
      window.__gum++
      const s = await gum(c)
      window.__tracks.push(s.getVideoTracks()[0])
      return s
    }
  })
  await p.goto(URL)
  const mode = () => p.evaluate(() => document.getElementById('stage').dataset.mode)
  const gum = () => p.evaluate(() => window.__gum)
  // The video plays the stream again: same track as the first one opened.
  const playing = () => p.waitForFunction(() => {
    const v = document.getElementById('video')
    return v.srcObject && v.videoWidth > 0 && v.style.opacity === '' && !v.paused
  }, null, { timeout: 20000 }).then(() => true, () => false)
  const sameTrack = () => p.evaluate(() => document.getElementById('video').srcObject?.getVideoTracks()[0] === window.__tracks[window.__tracks.length - 1])
  const parkedLive = () => p.evaluate(() => {
    const v = document.getElementById('video')
    const t = window.__tracks[window.__tracks.length - 1]
    return v.srcObject?.getVideoTracks()[0] === t && v.paused && v.style.opacity === '0' && t.readyState === 'live'
  })
  const srcSets = () => p.evaluate(() => window.__srcSets)
  const tab = (name) => p.locator('.tabbar .tab', { hasText: name }).click()

  await p.click('#start')
  check('camera opens', await playing())
  const first = await gum()
  check(`one or two requests to open (${first})`, first >= 1 && first <= 2)
  const sets = await srcSets()

  await p.click('#freeze')
  await p.waitForTimeout(1500)
  check(`Figer: frozen (${await mode()})`, (await mode()) === 'frozen')
  check('Figer: camera parked, not stopped', await parkedLive())
  await p.click('#freeze')
  check('Reprendre: camera plays again', await playing())
  check('Reprendre: same stream, no new request', (await gum()) === first && (await sameTrack()))

  await tab('Carnet')
  await p.waitForTimeout(800)
  check('other tab: camera parked', await parkedLive())
  await tab('Scanner')
  check('back to Scanner: camera plays again', await playing())
  check('back to Scanner: no new request', (await gum()) === first && (await sameTrack()))
  check(`parked and taken back twice: stream never set again (${sets} → ${await srcSets()})`, (await srcSets()) === sets)
  const box = await p.evaluate(() => { const r = document.getElementById('video').getBoundingClientRect(); return [r.width, r.height, innerWidth, innerHeight] })
  check(`video fills the screen (${box.join(' ')})`, box[0] === box[2] && box[1] === box[3])

  // Photo: the camera really stops (iOS camera), so one new request after.
  // (Headless, the picker is cancelled at once and the camera reopens: look
  // at the track that was live before it.)
  const before = await p.evaluate(() => window.__tracks.length - 1)
  await p.dispatchEvent('#photo', 'click')
  await p.waitForTimeout(300)
  check('photo picker: camera stopped for real', await p.evaluate((i) => window.__tracks[i].readyState === 'ended', before))
  const prev = await p.evaluate(() => document.getElementById('status').innerText)
  await p.setInputFiles('#photo', '/tmp/synth/manga1.jpg')
  await p.waitForFunction((prev) => { const s = document.getElementById('status').innerText; return /zones/.test(s) && s !== prev }, prev, { timeout: 240000 })
  await p.waitForTimeout(1500)
  // Each frame from the tap on.
  const film = async (ms, id = 'stop-camera') => {
    await p.evaluate((id) => {
      const s = (window.__film = [])
      const t0 = performance.now()
      const step = () => {
        if (window.__film !== s) return
        const v = document.querySelector('.camera-veil'), h = document.getElementById('intro')
        s.push({ t: performance.now() - t0, veil: v ? +getComputedStyle(v).opacity : 0, home: getComputedStyle(h).display === 'none' ? 0 : +getComputedStyle(h).opacity, photo: document.getElementById('still').width > 0 && !document.getElementById('still').hidden, on: window.__tracks.some((t) => t.readyState === 'live') })
        requestAnimationFrame(step)
      }
      document.getElementById(id).click()
      step()
    }, id)
    await p.waitForTimeout(ms)
    return p.evaluate(() => { const s = window.__film; window.__film = null; return s })
  }
  // The camera was stopped for the picker: closing the photo does not open
  // it by itself (iOS would ask out of the blue), « Ouvrir la caméra » does.
  // It goes dark first, like « Éteindre » (« ça va trop vite », the user, 2026-12-23).
  let f = await film(900, 'close')
  let shown = f.findIndex((x) => x.home > 0)
  check('closed photo: goes dark over the photo', f.slice(0, shown).filter((x) => x.veil > 0.05 && x.veil < 0.95 && x.photo).length >= 4)
  check('closed photo: home screen only once dark, whole at once', shown > 0 && f[shown].veil > 0.98 && f.slice(shown).every((x) => x.home === 1))
  check('closed photo: home screen comes up gently', f.slice(shown).filter((x) => x.veil > 0.05 && x.veil < 0.95).length >= 4)
  check(`closed photo: done in ${Math.round(f.findLast((x) => x.veil > 0).t)} ms`, f.findLast((x) => x.veil > 0).t < 750 && (await p.locator('.camera-veil').count()) === 0)
  check(`after a photo: camera off, button shown (${await mode()})`, (await mode()) === 'off' && (await p.isVisible('#start')))
  check('after a photo: no request without a tap', (await gum()) === first)
  await p.click('#start')
  check('« Ouvrir la caméra »: camera opens', await playing())
  await p.waitForTimeout(400) // the home screen fades out
  check('« Ouvrir la caméra »: button gone', !(await p.isVisible('#start')))
  const second = await gum()
  check(`« Ouvrir la caméra »: one new request (${first} → ${second})`, second > first)

  // History: reopen a scan, ✕, then the Scanner tab.
  await tab('Historique')
  await p.waitForTimeout(800)
  await p.locator('.list li').first().click()
  await p.waitForTimeout(1500)
  check(`history scan reopened (${await mode()})`, (await mode()) === 'photo')
  check('history scan: camera parked', await parkedLive())
  await p.click('#close')
  await p.waitForTimeout(800)
  await tab('Scanner')
  check('Scanner after history: camera plays again', await playing())
  check('Scanner after history: no new request', (await gum()) === second && (await sameTrack()))

  // « Éteindre » on the live view.
  const lastEnded = () => p.evaluate(() => window.__tracks.every((t) => t.readyState === 'ended') && !document.getElementById('video').srcObject)
  const off = async () => (await mode()) === 'off' && (await p.isVisible('#start'))
  let calls = await gum()
  check('live: « Éteindre » shown', await p.isVisible('#stop-camera'))
  await p.screenshot({ path: '/tmp/shots/stop-live.png' })
  f = await film(900)
  shown = f.findIndex((x) => x.home > 0)
  check('« Éteindre »: goes dark over the running camera', f.slice(0, shown).filter((x) => x.veil > 0.05 && x.veil < 0.95 && x.on).length >= 4)
  check('« Éteindre »: home screen only once dark, whole at once', shown > 0 && f[shown].veil > 0.99 && f.slice(shown).every((x) => x.home === 1 && !x.on))
  check('« Éteindre »: home screen comes up gently', f.slice(shown).filter((x) => x.veil > 0.05 && x.veil < 0.95).length >= 4)
  check(`« Éteindre »: done in ${Math.round(f.findLast((x) => x.veil > 0).t)} ms`, f.findLast((x) => x.veil > 0).t < 750)
  check('« Éteindre »: nothing left behind', (await p.locator('.camera-veil').count()) === 0 && (await p.evaluate(() => !document.getElementById('intro').style.transition)))
  check('« Éteindre »: camera stopped for real', await lastEnded())
  check('« Éteindre »: « Ouvrir la caméra » shown, « Éteindre » gone', (await off()) && !(await p.isVisible('#stop-camera')))
  await p.screenshot({ path: '/tmp/shots/stop-off.png' })
  for (const t of ['Carnet', 'Quiz', 'Historique']) {
    await tab(t)
    await p.waitForTimeout(500)
    await tab('Scanner')
    await p.waitForTimeout(700)
  }
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await p.waitForTimeout(500)
  check('off: tabs and coming back do not open it', (await off()) && (await gum()) === calls && (await lastEnded()))
  // A scan reopened from the history, then closed: still off.
  await tab('Historique')
  await p.waitForTimeout(800)
  await p.locator('.list li').first().click()
  await p.waitForTimeout(1200)
  check('off: no « Éteindre » on a scan', (await mode()) === 'photo' && !(await p.isVisible('#stop-camera')))
  await p.click('#close')
  await p.waitForTimeout(800)
  await tab('Scanner')
  await p.waitForTimeout(700)
  check('off: still off after a scan of the history', (await off()) && (await gum()) === calls)
  await p.click('#start')
  check('off: « Ouvrir la caméra » opens it again', (await playing()) && (await gum()) > calls && (await p.isVisible('#stop-camera')))

  // On a frozen image: the image stays, the parked camera stops.
  await p.waitForTimeout(1500)
  await p.click('#freeze')
  await p.waitForTimeout(1500)
  calls = await gum()
  check('frozen: « Éteindre » shown, camera parked', (await p.isVisible('#stop-camera')) && (await parkedLive()))
  await p.screenshot({ path: '/tmp/shots/stop-frozen.png' })
  await p.click('#stop-camera')
  await p.waitForTimeout(300)
  check('frozen: camera stopped, image kept, button gone', (await lastEnded()) && (await mode()) === 'frozen' && (await p.isVisible('#still')) && !(await p.isVisible('#stop-camera')))
  await p.click('#close')
  await p.waitForTimeout(500)
  check('frozen then ✕: camera off, no request', (await off()) && (await gum()) === calls)

  // Stopped while it opens, then opened again at once.
  await p.evaluate(() => { document.getElementById("start").click(); document.getElementById('stop-camera').click() })
  check('stopped while opening: off', await off())
  await p.waitForTimeout(3000)
  check('stopped while opening: nothing left running', (await lastEnded()) && (await off()))
  await p.evaluate(() => { document.getElementById("start").click(); document.getElementById('stop-camera').click(); document.getElementById("start").click() })
  check('opened again at once: camera plays', (await playing()) && (await mode()) === 'live' && (await sameTrack()))
  check('opened again at once: a single camera runs', await p.evaluate(() => window.__tracks.filter((t) => t.readyState === 'live').length === 1))

  // Another tab touched while it goes dark: off, not parked.
  await p.evaluate(() => document.getElementById('stop-camera').click())
  await p.waitForTimeout(60)
  await p.evaluate(() => [...document.querySelectorAll('.tabbar .tab')].find((t) => /Carnet/.test(t.innerText)).click())
  await p.waitForTimeout(700)
  check('tab left meanwhile: camera stopped, not parked', (await lastEnded()) && (await p.locator('.camera-veil').count()) === 0)
  await tab('Scanner')
  await p.waitForTimeout(700)
  check('tab left meanwhile: home screen on return', await off())

  // The camera cannot open, asked from a photo with its panel open: the home
  // screen says so, without the panel over it, and nothing runs (2026-12-24).
  await p.setInputFiles('#photo-intro', '/tmp/synth/sparse.jpg')
  await p.waitForFunction(() => window.__bubbles().some((b) => !b.tight), null, { timeout: 60000 })
  await p.waitForTimeout(1500)
  if (await p.isVisible('#sheet')) await p.click('#sheet-close')
  await p.waitForTimeout(500)
  const at = await p.evaluate(() => { const r = window.__bubbles().find((b) => !b.tight).members[0].r, o = document.getElementById('overlay').getBoundingClientRect(); return [o.left + r.x + r.w / 2, o.top + r.y + r.h - 3] })
  await p.mouse.click(...at)
  await p.waitForTimeout(700)
  // A kanji touched opens its word sheet over the panel.
  const word = p.getByRole('dialog', { name: 'Fiche du mot' })
  if (await word.count()) await word.getByRole('button', { name: 'Fermer' }).first().click()
  await p.waitForTimeout(500)
  check('refused: a bubble touched on the photo, panel open', (await mode()) === 'photo' && (await p.isVisible('#sheet')))
  await p.evaluate(() => {
    const md = navigator.mediaDevices
    window.__open = md.getUserMedia
    md.getUserMedia = async () => { throw new DOMException('The operation was aborted.', 'AbortError') }
    document.getElementById('freeze').click()
  })
  await p.waitForTimeout(1000)
  const said = await p.locator('#intro-error').innerText()
  check(`refused: said on the home screen (${said.slice(0, 60)}…)`, (await off()) && (await p.isVisible('#intro-error')) && /aborted\. Vérifie/.test(said))
  check('refused: panel closed, camera off', !(await p.isVisible('#sheet')) && (await lastEnded()))
  await p.evaluate(() => { navigator.mediaDevices.getUserMedia = window.__open })
  await p.click('#start')
  check('refused: opens the next time', (await playing()) && (await mode()) === 'live' && !(await p.isVisible('#intro-error')))
  await p.waitForTimeout(500)

  // « Animations » off: at once.
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('shiori1.settings')); window.__off = JSON.stringify({ ...s, motion: false }) })
  await p.addInitScript((v) => localStorage.setItem('shiori1.settings', v), await p.evaluate(() => window.__off))
  await p.reload()
  await p.click('#start')
  check('« Animations » off: camera opens', await playing())
  await p.waitForTimeout(500)
  f = await film(300)
  check('« Animations » off: home screen at once, camera stopped', f.every((x) => x.veil === 0 && x.home === 1) && (await lastEnded()) && (await off()))

  console.log(bad ? `${bad} FAIL` : 'ALL OK')
  await b.close()
  process.exit(bad ? 1 : 0)
})()
