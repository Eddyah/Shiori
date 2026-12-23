// A page of the history opens and goes back smoothly (asked by the user on
// 2026-12-23). Usage, after a build, npx vite preview --port 5200 and
// python3 scripts/test/gen-pages.py /tmp/synth:
//   node scripts/test/opening.cjs http://localhost:5200/ [dark|light]
// From Historique and from the home screen: the page is laid out before the list
// starts to fade, the fade lasts 0.42 s, the panel comes after; ✕ leaves a
// picture of the page under the list (no black), or goes dark before the home
// screen, then nothing is left behind.
// Two pages touched at once, ✕ during the opening, « Animations » off.
const { chromium } = require('playwright')
const URL = process.argv[2], theme = process.argv[3] || 'dark'
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(66), ok ? 'ok' : 'FAIL') }
;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 1, hasTouch: true })
  const p = await ctx.newPage()
  p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { bad++; console.log('CSP FAIL', m.text()) } }) // blocked by the CSP
  p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
  await p.addInitScript((theme) => {
    localStorage.setItem('shiori1.onboarded', '1') // skip the first-launch presentation
    if (!localStorage.getItem('shiori1.settings')) localStorage.setItem('shiori1.settings', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1, theme }))
  }, theme)
  await p.goto(URL)
  for (const [i, f] of ['manga1', 'v1'].entries()) {
    const prev = await p.locator('#status').innerText()
    await p.setInputFiles(i ? '#photo' : '#photo-intro', `/tmp/synth/${f}.jpg`)
    await p.waitForFunction((x) => { const s = document.getElementById('status').innerText; return /zones/.test(s) && s !== x }, prev, { timeout: 240000 })
    await p.waitForTimeout(1500) // the scan is written after the read
  }
  await p.reload()
  await p.waitForSelector('#intro:not([hidden])')

  // Each frame from a tap on: opacity of what goes or comes back, page there, panel, ghost.
  const film = async (what, act, ms = 1500) => {
    await p.evaluate((what) => {
      const s = (window.__film = [])
      let t0 = 0
      addEventListener('click', () => (t0 = performance.now()), { capture: true, once: true })
      const seen = (e) => !!e && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility === 'visible'
      const step = () => {
        if (window.__film !== s) return
        const e = document.querySelector(what)
        const still = document.getElementById('still'), sheet = document.getElementById('sheet')
        const ghost = document.querySelector('.page-ghost')
        if (t0) s.push({
          t: performance.now() - t0,
          list: seen(e) ? +getComputedStyle(e).opacity : 0,
          lasts: e ? Math.max(0, ...e.getAnimations().map((a) => a.effect.getComputedTiming().endTime)) : 0,
          page: seen(still) && still.width > 0,
          panel: seen(sheet) ? +getComputedStyle(sheet).opacity : 0,
          ghost: ghost ? +getComputedStyle(ghost).opacity : 0,
          veil: document.querySelector('.camera-veil') ? +getComputedStyle(document.querySelector('.camera-veil')).opacity : 0,
        })
        requestAnimationFrame(step)
      }
      step()
    }, what)
    await act()
    await p.waitForTimeout(ms)
    return p.evaluate(() => { const s = window.__film; window.__film = null; return s })
  }
  const opening = (name, s) => {
    const fade = s.filter((f) => f.list < 0.99)
    const lasts = Math.max(...s.map((f) => f.lasts))
    check(`${name}: page there before the list fades`, s.some((f) => f.list > 0.99 && f.page) && fade.every((f) => f.page))
    check(`${name}: fades in ${lasts} ms`, lasts === 420)
    check(`${name}: the panel comes after`, s.filter((f) => f.list > 0.9).every((f) => f.panel < 0.1) && s.at(-1).panel === 1)
  }
  // Once gone, the list or home screen does not come back.
  const gone = (s) => { const i = s.findIndex((f) => f.list < 0.02); return i > 0 && s.slice(i).every((f) => f.list < 0.02) }
  const clean = () => p.evaluate(() => !document.querySelector('.page-ghost, .camera-veil') && !document.getElementById('stage').dataset.paging && document.getElementById('intro').dataset.leaving === undefined)
  const close = () => p.locator('#topbar button').first().click()
  const mode = () => p.evaluate(() => document.getElementById('stage').dataset.mode)

  // Historique.
  await p.locator('.tabbar .tab', { hasText: 'Historique' }).click()
  await p.waitForTimeout(500)
  const row = (t) => p.locator('.view li button', { hasText: t }).first()
  let s = await film('.view', () => row(/Manga/).click())
  opening('Historique', s)
  check('Historique: gone for good', gone(s))
  check('Historique: nothing left behind', await clean())
  s = await film('.view', close)
  check('back to Historique: no black', s.filter((f) => f.list < 0.3).every((f) => f.page || f.ghost > 0.3))
  check('back to Historique: list there, nothing left behind', s.at(-1).list === 1 && (await clean()))

  // Two pages touched at once: the last one, once.
  await p.evaluate(() => document.querySelectorAll('.view li button').forEach((b) => /Manga|Livre|Texte/.test(b.innerText) && b.click()))
  await p.waitForTimeout(900)
  check('two pages touched at once: one opens', (await mode()) === 'photo' && (await p.locator('.view').count()) === 0 && (await clean()))
  await close()
  await p.waitForTimeout(700)

  // Home screen.
  await p.locator('.tabbar .tab', { hasText: 'Scanner' }).click()
  await p.waitForTimeout(500)
  const last = p.locator('#intro button', { hasText: 'Reprendre' }).first()
  s = await film('#intro', () => last.click())
  opening('home screen', s)
  check('home screen: gone for good', gone(s))
  check('home screen: nothing left behind', (await clean()) && !(await p.locator('#intro').isVisible()))
  s = await film('#intro', close)
  // Goes dark over the page, then the home screen comes up (`goDark`), whole, with nothing else over it.
  const dark = s.findIndex((f) => f.list > 0)
  check('back to the home screen: goes dark over the page', s.slice(0, dark).filter((f) => f.veil > 0.05 && f.veil < 0.95 && f.page).length >= 4)
  check('back to the home screen: shown only once dark, whole', dark > 0 && s[dark].veil > 0.98 && s.slice(dark).every((f) => f.list === 1 && !f.ghost && f.panel < 0.01))
  check('back to the home screen: nothing left behind', (await clean()) && (await p.locator('#intro').isVisible()))
  // ✕ while it is still opening.
  await last.click()
  await p.waitForFunction(() => document.getElementById('intro').dataset.leaving !== undefined)
  await p.waitForTimeout(100)
  await p.evaluate(() => document.querySelector('#topbar button').click())
  await p.waitForTimeout(700)
  check('✕ during the opening: home screen whole again', (await clean()) && (await p.evaluate(() => getComputedStyle(document.getElementById('intro')).opacity === '1')) && (await last.isVisible()))
  await last.click()
  await p.waitForTimeout(700)
  check('… and the page opens again', (await mode()) === 'photo')
  await close()

  // « Animations » off: at once, both ways.
  await p.evaluate(() => localStorage.setItem('shiori1.settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('shiori1.settings')), motion: false })))
  await p.reload()
  await p.waitForSelector('#intro:not([hidden])')
  await p.locator('.tabbar .tab', { hasText: 'Historique' }).click()
  await row(/Manga/).click()
  await p.waitForFunction(() => document.getElementById('stage').dataset.mode === 'photo' && !document.querySelector('.view'))
  check('animations off: nothing moves', await p.evaluate(() => !document.getElementById('still').getAnimations().length && !document.getElementById('sheet').getAnimations().length))
  await close()
  await p.waitForSelector('.view')
  check('animations off: no picture left on the way back', await clean())
  await b.close()
  console.log(bad ? `${bad} FAIL` : 'ALL OK')
  process.exitCode = bad ? 1 : process.exitCode
})()
