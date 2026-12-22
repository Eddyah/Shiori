// Launch screen « Le marque-page » and the « Animations » setting. Usage,
// after a build and npx vite preview --port 5200:
//   node scripts/test/launch.cjs http://localhost:5200/
// Played at a cold launch (dev.launch: test scripts skip it otherwise), ends
// in about 2.6 s with the logo exactly on the home screen's, the name gone as
// the logo leaves (sliding, it crossed the logo), both themes; not after a reload in the same session; never with « Animations »
// off or reduced motion; a tap skips to the end; at the very first launch it
// fades over the presentation. Réglages → Animations sets class `still`.
// Screenshots in /tmp/shots/launch-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2]
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(66), ok ? 'ok' : 'FAIL') }

async function open(b, { theme = 'dark', motion = true, reduce = false, onboarded = true, launch = true } = {}) {
  const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 1, hasTouch: true, reducedMotion: reduce ? 'reduce' : 'no-preference' })
  const p = await ctx.newPage()
  p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
  p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { bad++; console.log('CSP FAIL', m.text()) } })
  await p.addInitScript(({ theme, motion, onboarded, launch }) => {
    localStorage.setItem('shiori1.settings', JSON.stringify({ theme, motion }))
    if (onboarded) localStorage.setItem('shiori1.onboarded', '1')
    if (launch) localStorage.setItem('dev.launch', '1')
    // Last place of the launch logo, and whether the name was seen away from
    // its place or still there with the logo halfway, frame by frame.
    let nameAt = 0
    let from = 0
    let crossed = false
    window.__launch = { seen: false, end: 0 }
    const t0 = performance.now()
    const spy = () => {
      const l = document.querySelector('.launch')
      if (l) {
        const r = l.querySelector('.box').getBoundingClientRect()
        const n = l.querySelector('.name').getBoundingClientRect()
        const o = Number(l.querySelector('.name').style.opacity)
        if (o === 1) { nameAt = n.left; from = r.width }
        if (from && o > 0 && (Math.abs(n.left - nameAt) > 1 || r.width < from * 0.6)) crossed = true
        window.__launch = { seen: true, end: 0, box: [r.left, r.top, r.width], name: o, shown: !!from, crossed }
      } else if (window.__launch.seen && !window.__launch.end) window.__launch.end = performance.now() - t0
      requestAnimationFrame(spy)
    }
    requestAnimationFrame(spy)
  }, { theme, motion, onboarded, launch })
  await p.goto(URL)
  return { ctx, p }
}

;(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] })
  for (const theme of ['dark', 'light']) {
    const { ctx, p } = await open(b, { theme })
    check(`${theme}: launch screen shown`, (await p.locator('.launch').count()) === 1)
    const paper = await p.waitForFunction(() => { const w = document.querySelector('.launch .washi'); return w?.style.opacity === '1' && getComputedStyle(w).backgroundImage }, null, { timeout: 3000 }).then((h) => h.jsonValue(), () => '')
    check(`${theme}: dark washi behind it, faded in`, /washi-launch/.test(paper))
    for (const at of [450, 1000, 1500, 2150]) {
      await p.waitForTimeout(at - (at === 450 ? 0 : [450, 1000, 1500, 2150][[450, 1000, 1500, 2150].indexOf(at) - 1]))
      await p.screenshot({ path: `/tmp/shots/launch-${theme}-${at}.png` })
    }
    await p.locator('.launch').waitFor({ state: 'detached', timeout: 4000 }).catch(() => {})
    const L = await p.evaluate(() => window.__launch)
    check(`${theme}: gone after ${Math.round(L.end)} ms (2.4 to 3.4 s)`, L.end > 2400 && L.end < 3400)
    const home = await p.evaluate(() => {
      const r = document.querySelector('#intro .logo').getBoundingClientRect()
      return { box: [r.left, r.top, r.width] }
    })
    const near = (a, c, d = 2) => a.every((v, i) => Math.abs(v - c[i]) <= d)
    check(`${theme}: logo ends on the home logo ${L.box.map(Math.round)} / ${home.box.map(Math.round)}`, near(L.box, home.box))
    check(`${theme}: name shown, then gone before the logo reaches its place`, L.shown && L.name === 0 && !L.crossed)
    await p.screenshot({ path: `/tmp/shots/launch-${theme}-home.png` })
    await p.reload()
    await p.waitForTimeout(300)
    check(`${theme}: not again after a reload (same session)`, (await p.locator('.launch').count()) === 0)
    await ctx.close()
  }

  {
    const { ctx, p } = await open(b, { motion: false })
    await p.waitForTimeout(200)
    check('Animations off: no launch screen', (await p.locator('.launch').count()) === 0)
    check('Animations off: root has class still', await p.evaluate(() => document.documentElement.classList.contains('still')))
    await ctx.close()
  }
  {
    const { ctx, p } = await open(b, { reduce: true })
    await p.waitForTimeout(200)
    check('reduced motion: no launch screen, class still', (await p.locator('.launch').count()) === 0 && await p.evaluate(() => document.documentElement.classList.contains('still')))
    await ctx.close()
  }
  {
    const { ctx, p } = await open(b, { launch: false })
    await p.waitForTimeout(200)
    check('test scripts (webdriver, no dev.launch): no launch screen', (await p.locator('.launch').count()) === 0)
    await ctx.close()
  }
  {
    const { ctx, p } = await open(b)
    await p.waitForTimeout(500)
    await p.evaluate(() => addEventListener('pointerdown', () => { const t = performance.now(); const f = () => document.querySelector('.launch') ? requestAnimationFrame(f) : (window.__skip = performance.now() - t); f() }, { capture: true, once: true }))
    await p.mouse.click(215, 700)
    await p.locator('.launch').waitFor({ state: 'detached', timeout: 2000 }).catch(() => {})
    const skip = Math.round(await p.evaluate(() => window.__skip || 0))
    check(`a tap skips to the end (gone ${skip} ms after it)`, skip > 0 && skip < 1000)
    // The setting in Réglages.
    check('animations on by default: no class still', !(await p.evaluate(() => document.documentElement.classList.contains('still'))))
    await p.locator('.tabbar button', { hasText: 'Carnet' }).click()
    await p.locator('button[aria-label="Réglages"]').first().click()
    const box = p.getByRole('switch', { name: /Animations/ })
    await box.waitFor({ timeout: 3000 })
    check('Réglages: « Animations » on', (await box.getAttribute('aria-checked')) === 'true')
    await box.click()
    check('switched off: class still, saved', await p.evaluate(() => document.documentElement.classList.contains('still') && JSON.parse(localStorage.getItem('shiori1.settings')).motion === false))
    await p.screenshot({ path: '/tmp/shots/launch-setting.png' })
    await box.click()
    check('checked again: class still gone', !(await p.evaluate(() => document.documentElement.classList.contains('still'))))
    await ctx.close()
  }
  {
    const { ctx, p } = await open(b, { onboarded: false })
    await p.locator('.launch').waitFor({ state: 'detached', timeout: 4000 }).catch(() => {})
    const L = await p.evaluate(() => window.__launch)
    check(`first launch: fades over the presentation (${Math.round(L.end)} ms)`, L.seen && L.end > 2000 && (await p.locator('.onboarding').count()) === 1)
    await ctx.close()
  }
  await b.close()
  console.log(bad ? `${bad} FAIL` : 'ALL OK')
  process.exit(bad ? 1 : 0)
})()
