// Pages that slide over the screen they were opened from: Réglages, then
// Avancé, Licences and the presentation (« pas naturel », « trop rapide » for
// the user, 2026-12-23: they were faded, both screens mixed up for a moment);
// Exporter opens in height. Usage, after a build and npx vite preview --port 5200:
//   node scripts/test/push.cjs http://localhost:5200/
// Each way, on every frame: the page is opaque, goes one way only, leaves no
// gap beside the screen below, in about half a second. Nothing moves with
// « Animations » off. Both themes. Screenshots half-way in /tmp/shots/push-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2]
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(74), ok ? 'ok' : 'FAIL') }

;(async () => {
  const b = await chromium.launch()
  for (const [theme, motion] of [['dark', true], ['light', true], ['dark', false]]) {
    const tag = motion ? theme : 'still'
    const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, hasTouch: true })
    const p = await ctx.newPage()
    p.setDefaultTimeout(6000)
    p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
    p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { bad++; console.log('CSP FAIL', m.text()) } })
    await p.addInitScript(({ theme, motion }) => {
      localStorage.setItem('shiori1.onboarded', '1')
      localStorage.setItem('shiori1.settings', JSON.stringify({ theme, motion }))
      // Every frame from the tap until the page has been still, or gone, 0.2 s.
      window.__watch = (page, under) => {
        window.__seen = null
        const at = [], t0 = performance.now()
        let same = 0, last = null
        const tick = () => {
          const e = document.querySelector(page), u = under && document.querySelector(under)
          const s = { t: performance.now() - t0, x: e ? e.getBoundingClientRect().left : null, op: e ? +getComputedStyle(e).opacity : 1, right: u ? u.getBoundingClientRect().right : innerWidth, shown: !u || getComputedStyle(u).visibility === 'visible' }
          at.push(s)
          same = last && last.x === s.x && (s.x === null || s.x === 0) ? same + 1 : 0
          last = s
          if ((same > 12 && at.some((q) => q.x !== null)) || s.t > 4000) window.__seen = at
          else requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      }
    }, { theme, motion })
    await p.goto(URL)
    await p.waitForTimeout(2500)
    // Its line in Réglages gets shorter once the dictionary is there: not during the test.
    await p.locator('.tabbar .tab', { hasText: 'Carnet' }).click()
    await p.getByRole('button', { name: 'Réglages' }).click()
    await p.locator('.settings', { hasText: 'Prêt' }).waitFor({ timeout: 90000 })
    await p.getByRole('button', { name: 'Retour' }).click()
    await p.waitForTimeout(900)

    async function way(name, page, under, back, tap) {
      await p.evaluate(([a, c]) => window.__watch(a, c), [page, under])
      await tap()
      if (motion) { await p.waitForTimeout(230); await p.screenshot({ path: `/tmp/shots/push-${theme}-${name.replace(/\W+/g, '_')}.png` }) }
      await p.waitForFunction(() => window.__seen, null, { timeout: 8000 })
      const seen = (await p.evaluate(() => window.__seen)).filter((s) => s.x !== null)
      const mid = seen.filter((s) => s.x > 0 && s.x < 429)
      if (!motion) return check(`${tag} ${name}: at once`, mid.length === 0)
      const ms = mid.length ? Math.round(mid[mid.length - 1].t - mid[0].t) : 0
      check(`${tag} ${name}: ${ms} ms, ${mid.length} frames`, ms > 280 && ms < 750 && mid.length > 5)
      check(`${tag} ${name}: opaque, one way only`, seen.every((s) => s.op === 1) && mid.every((s, i) => !i || (back ? s.x >= mid[i - 1].x - 0.5 : s.x <= mid[i - 1].x + 0.5)))
      check(`${tag} ${name}: no gap, screen below there all along`, mid.every((s) => s.right >= s.x - 0.5 && s.shown))
    }
    const btn = (name) => p.getByRole('button', { name })
    await p.locator('.tabbar .tab', { hasText: 'Carnet' }).click()
    await p.waitForTimeout(900)
    await way('Carnet to Réglages', '.settings', '.view', false, () => btn('Réglages').click())
    await way('Réglages to Carnet', '.settings', '.view', true, () => btn('Retour').click())
    await p.locator('.tabbar .tab', { hasText: 'Historique' }).click()
    await p.waitForTimeout(900)
    await way('Historique to Réglages', '.settings', '.view', false, () => btn('Réglages').first().click())

    for (const [what, sel, open, close] of [
      ['Avancé', '.advanced', /Réglages avancés/, 'Retour aux réglages'],
      ['Licences', '.licences', /Licences et sources/, /^Retour aux réglages|^Retour$/],
      ['présentation', '.onboarding', 'Revoir la présentation', 'Passer'],
    ]) {
      await btn(open).scrollIntoViewIfNeeded()
      const top = await p.locator('.settings').evaluate((e) => e.scrollTop)
      await way(`Réglages to ${what}`, sel, '.settings', false, () => btn(open).click())
      await way(`${what} to Réglages`, sel, '.settings', true, () => p.locator(sel).getByRole('button', { name: close }).click())
      check(`${tag} ${what}: gone, Réglages at the same place`, (await p.locator(sel).count()) === 0 && (await p.locator('.settings').evaluate((e) => e.scrollTop + e.getBoundingClientRect().left)) === top)
    }
    // Back in the middle of the way in: it turns round from there.
    if (motion) {
      await btn(/Réglages avancés/).click()
      await p.waitForTimeout(260)
      await p.locator('.advanced').getByRole('button').first().evaluate((e) => e.click())
      await p.waitForTimeout(900)
      check(`${tag} back while it opens: gone, Réglages in place`, (await p.locator('.advanced').count()) === 0 && (await p.locator('.settings').evaluate((e) => e.getBoundingClientRect().left)) === 0)
    }

    // Exporter: the two choices open and close in height.
    for (const open of [true, false]) {
      await p.evaluate(() => {
        window.__h = null
        const row = [...document.querySelectorAll('.settings .row')].find((r) => /Importer/.test(r.textContent)), at = [], t0 = performance.now()
        const y = () => row.offsetTop
        const tick = () => { at.push(y()); performance.now() - t0 < 700 ? requestAnimationFrame(tick) : (window.__h = at) }
        tick()
      })
      await btn(/^Exporter/).click()
      await p.waitForFunction(() => window.__h)
      const h = await p.evaluate(() => window.__h)
      const all = Math.abs(h[h.length - 1] - h[0]), steps = new Set(h).size
      const jump = Math.max(...h.map((v, i) => (i ? Math.abs(v - h[i - 1]) : 0)))
      check(`${tag} Exporter ${open ? 'opens' : 'closes'}: ${all} px in ${steps} steps, at most ${jump}`, all > 100 && (motion ? steps > 6 && h.every((v, i) => !i || (open ? v >= h[i - 1] : v <= h[i - 1])) : steps === 2))
    }
    await way('Réglages to Historique', '.settings', '.view', true, () => btn('Retour').click())
    check(`${tag} tab bar there, can be used again`, await p.locator('.tabbar').evaluate((e) => !e.inert && e.getBoundingClientRect().bottom === innerHeight))
    await ctx.close()
  }
  await b.close()
  console.log(bad ? `${bad} FAIL` : 'ALL OK')
  process.exit(bad ? 1 : 0)
})()
