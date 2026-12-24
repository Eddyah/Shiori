// Réglages and its pages swiped to the right: back one level (asked by the user
// on 2026-12-23, as a book's page in Historique). Usage, after a build and
// npx vite preview --port 5200:
//   node scripts/test/swipeoff.cjs http://localhost:5200/
// The page follows the finger over the screen below, which moves in step; let go
// early it comes back, past a third of the width or flicked it goes away without
// sliding out a second time, and what is below is in place, at the same scroll.
// Nothing under the finger is touched. Up, down and to the left: nothing goes
// back. The presentation: from its first screen only. Both themes, animations
// off too. Screenshots in /tmp/shots/swipeoff-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2]
let bad = 0
const check = (what, ok, more = '') => { if (!ok) bad++; console.log(what.padEnd(78), ok ? 'ok' : 'FAIL', ok ? '' : JSON.stringify(more)) }

async function run(b, theme, motion) {
  const tag = motion ? theme : 'still'
  const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, hasTouch: true, isMobile: true })
  const p = await ctx.newPage()
  p.setDefaultTimeout(8000)
  p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
  p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { bad++; console.log('CSP FAIL', m.text()) } })
  await p.addInitScript(({ theme, motion }) => {
    localStorage.setItem('shiori1.onboarded', '1')
    if (!localStorage.getItem('shiori1.settings')) localStorage.setItem('shiori1.settings', JSON.stringify({ theme, motion }))
  }, { theme, motion })
  await p.goto(URL)
  await p.waitForTimeout(2000)
  const cdp = await ctx.newCDPSession(p)
  const touch = (type, x, y, at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }], ...(at && { timestamp: at }) })
  async function swipe(x, y, dx, dy, { n = 12, wait = 16, hold = 120, up = true } = {}) {
    // A flick (no hold) carries its own times: on a busy machine the moves arrive
    // too far apart to be one (the app wants a move in the last 80 ms).
    const t0 = Date.now() / 1000, at = (i) => (hold ? undefined : t0 + (i * (wait + 4)) / 1000)
    await touch('touchStart', x, y, at(0))
    for (let i = 1; i <= n; i++) { await touch('touchMove', x + (dx * i) / n, y + (dy * i) / n, at(i)); await p.waitForTimeout(wait) }
    if (hold) await p.waitForTimeout(hold)
    if (up) await touch('touchEnd', 0, 0, at(n + 1))
  }
  // Late frames (busy machine): also wait for the end of what still slides.
  const settled = async () => {
    await p.waitForTimeout(800)
    await p.waitForFunction(() => !document.getAnimations().some((a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime < 2000), null, { timeout: 4000 }).catch(() => {})
  }
  const left = (sel) => p.evaluate((sel) => { const e = document.querySelector(sel); return e && Math.round(e.getBoundingClientRect().left) }, sel)
  const clean = (sel) => p.evaluate((sel) => { const e = document.querySelector(sel); return !e.style.transform && !e.style.transition && !e.style.pointerEvents }, sel)
  // Where the page is on each frame, from the finger lifted.
  const film = (sel) => p.evaluate((sel) => {
    window.__at = []
    const t0 = performance.now()
    const tick = () => { const e = document.querySelector(sel); window.__at.push(e ? Math.round(e.getBoundingClientRect().left) : null); if (performance.now() - t0 < 800) requestAnimationFrame(tick) }
    tick()
  }, sel)
  const btn = (name) => p.getByRole('button', { name })
  const stored = () => p.evaluate(() => localStorage.getItem('shiori1.settings'))

  // One page, over `under`, swiped in every way.
  async function page(name, sel, under, open) {
    const say = (s) => `${tag} ${name}: ${s}`
    await open(); await settled()
    check(say('open'), (await left(sel)) === 0)
    const before = await stored()
    await swipe(90, 500, 100, 5, { up: false })
    const x = await left(sel), u = await left(under)
    check(say('follows the finger, the screen below in step'), x > 75 && x < 105 && u < -40 && u > -65, [x, u])
    if (motion) await p.screenshot({ path: `/tmp/shots/swipeoff-${theme}-${sel.slice(1)}.png` })
    await touch('touchEnd'); await settled()
    check(say('let go early, back in place'), (await left(sel)) === 0 && (await left(under)) === -70 && (await clean(sel)) && (await clean(under)), [await left(sel), await left(under)])
    await swipe(300, 500, -200, 5); await settled()
    if (sel === '.onboarding') {
      check(say('to the left, its second screen'), (await p.locator('.onboarding .count').innerText()).startsWith('2'))
      await swipe(100, 500, 200, 5); await settled()
      check(say('to the right there, its first screen again'), (await left(sel)) === 0 && (await p.locator('.onboarding .count').innerText()).startsWith('1'))
    } else {
      check(say('to the left, nothing'), (await left(sel)) === 0)
      await swipe(200, 700, 10, -300); await settled()
      check(say('up, it scrolls'), (await left(sel)) === 0 && (await p.locator(sel).evaluate((e) => e.scrollTop)) > 150)
    }
    // (The offline dictionary's bar may go away meanwhile, and shorten Réglages.)
    const top = await p.evaluate((u) => { const e = document.querySelector(u); return (e.querySelector('.screen') ?? e).scrollTop }, under)
    await swipe(80, 600, 230, 12, { up: false })
    await film(sel)
    await touch('touchEnd'); await settled()
    const f = await p.evaluate(() => window.__at)
    const mid = f.filter((x) => x !== null)
    check(say('past a third, goes away, once'), f[f.length - 1] === null && mid.every((x, i) => !i || x >= mid[i - 1]) && (!motion || mid.length > 6), f)
    check(say('the screen below in place, same scroll, nothing left on it'), (await left(under)) === 0 && (await clean(under)) && (await p.evaluate((u) => { const e = document.querySelector(u); return (e.querySelector('.screen') ?? e).scrollTop }, under)) === top, [await left(under), await p.evaluate((u) => { const e = document.querySelector(u); return (e.querySelector('.screen') ?? e).scrollTop }, under), top])
    check(say('nothing touched under the finger'), (await stored()) === before)
    await open(); await settled()
    await swipe(200, 500, 90, 4, { n: 4, wait: 8, hold: 0 }); await settled()
    check(say('flicked, goes away'), (await left(sel)) === null && (await left(under)) === 0)
    // The button still slides it out.
    await open(); await settled()
    await film(sel)
    await p.locator(sel).getByRole('button', { name: sel === '.onboarding' ? 'Passer' : /^Retour/ }).click(); await settled()
    const g = (await p.evaluate(() => window.__at)).filter((x) => x > 20 && x < 420)
    check(say('its button works as before'), (await left(sel)) === null && (await left(under)) === 0 && (motion ? g.length > 5 : g.length === 0), g)
  }

  for (const t of ['Carnet', 'Historique']) {
    await p.locator('.tabbar .tab', { hasText: t }).click(); await settled()
    await page(`Réglages over ${t}`, '.settings', '.view', () => btn('Réglages').first().click())
    check(`${tag} ${t}: tab bar there`, await p.locator('.tabbar').evaluate((e) => !e.inert))
  }
  await btn('Réglages').first().click(); await settled()
  for (const [name, sel, open] of [['Avancé', '.advanced', /Réglages avancés/], ['Licences', '.licences', /Licences et sources/], ['présentation', '.onboarding', 'Revoir la présentation']]) {
    await btn(open).scrollIntoViewIfNeeded()
    await page(name, sel, '.settings', () => btn(open).click())
    check(`${tag} ${name}: one level only`, (await left('.settings')) === 0)
  }
  await ctx.close()

  // First launch: the presentation has nothing to go back to.
  if (theme === 'dark' && motion) {
    const c = await b.newContext({ viewport: { width: 430, height: 932 }, hasTouch: true, isMobile: true })
    const q = await c.newPage()
    await q.goto(URL); await q.waitForSelector('.onboarding'); await q.waitForTimeout(1500)
    const s = await c.newCDPSession(q)
    await s.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 80, y: 500 }] })
    for (let i = 1; i <= 10; i++) { await s.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 80 + i * 25, y: 500 }] }); await q.waitForTimeout(16) }
    await s.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await q.waitForTimeout(700)
    check('first launch: the presentation stays', await q.evaluate(() => document.querySelector('.onboarding')?.getBoundingClientRect().left === 0))
    await c.close()
  }
}
;(async () => {
  require('fs').mkdirSync('/tmp/shots', { recursive: true })
  const b = await chromium.launch()
  await Promise.all([run(b, 'dark', true), run(b, 'light', true), run(b, 'dark', false)])
  await b.close()
  console.log(bad ? `${bad} FAIL` : 'ALL OK')
  process.exit(bad ? 1 : 0)
})()
