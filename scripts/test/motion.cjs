// Smooth transitions (asked by the user on 2026-12-21). Usage, after a build
// and npx vite preview --port 5200:
//   node scripts/test/motion.cjs http://localhost:5200/
// Tabs slide side by side (nothing fades, the scanner is
// hidden only once the next screen is in), sheets slide out instead of
// vanishing, a swipe down on a sheet closes it, a short one springs back.
// Screenshots mid-transition in /tmp/shots/m-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2]
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(56), ok ? 'ok' : 'FAIL') }
;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 1, hasTouch: true })
  const p = await ctx.newPage()
  await p.addInitScript(() => localStorage.setItem('shiori1.onboarded', '1')) // skip the first-launch presentation
  p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { process.exitCode = 1; console.log('CSP FAIL', m.text()) } }) // blocked by the CSP
  p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
  await p.addInitScript(() => localStorage.setItem('shiori1.settings', JSON.stringify({ theme: 'dark' })))
  await p.goto(URL)
  await p.evaluate(async () => {
    const db = await new Promise((res) => {
      const rq = indexedDB.open('shiori1', 3)
      rq.onupgradeneeded = () => { rq.result.createObjectStore('words', { keyPath: 'id' }); rq.result.createObjectStore('kanji', { keyPath: 'ch' }); rq.result.createObjectStore('scans', { keyPath: 'id' }); rq.result.createObjectStore('books', { keyPath: 'id' }) }
      rq.onsuccess = () => res(rq.result)
    })
    const tx = db.transaction('words', 'readwrite')
    tx.objectStore('words').put({ id: '電車|でんしゃ', word: '電車', reading: 'でんしゃ', senses: ['train'], level: 5, added: Date.now() })
    await new Promise((r) => (tx.oncomplete = r))
    db.close()
  })
  await p.reload()
  // Every frame of a change of tab: screens opaque, side by side, one way only,
  // in about 0.3 s (the user, 2026-12-23: no more screens mixed up by a fade).
  // dir: 1 = the next one comes from the right. scan: the scanner is one of the two.
  const turn = async (name, to, dir, scan) => {
    const seen = await p.evaluate(({ to, scan }) => new Promise((done) => {
      const at = [], t0 = performance.now(), stage = document.getElementById('stage')
      const tick = () => {
        const v = [...document.querySelectorAll('.view')].map((e) => ({ x: Math.round(e.getBoundingClientRect().left * 10) / 10, op: +getComputedStyle(e).opacity, z: +getComputedStyle(e).zIndex }))
        at.push({ t: performance.now() - t0, v, stage: getComputedStyle(stage).visibility === 'visible' })
        performance.now() - t0 < 800 ? requestAnimationFrame(tick) : done(at)
      }
      ;[...document.querySelectorAll('.tabbar .tab')].find((b) => b.textContent.includes(to)).click()
      requestAnimationFrame(tick)
    }), { to, scan })
    // The screen that slides over the other: the new one, or the one left for the scanner.
    const lead = (s) => s.v.reduce((a, b) => (!a || b.z > a.z ? b : a), null)
    const mid = seen.filter((s) => lead(s) && Math.abs(lead(s).x) > 0.5 && Math.abs(lead(s).x) < 429)
    const ms = mid.length ? Math.round(mid[mid.length - 1].t - mid[0].t) : 0
    check(`${name}: ${ms} ms, ${mid.length} frames`, ms > 150 && ms < 420 && mid.length > 4)
    check(`${name}: opaque, no fade`, seen.every((s) => s.v.every((x) => x.op === 1)))
    const xs = mid.map((s) => lead(s).x)
    const leaving = scan && to === 'Scanner'
    check(`${name}: from its side, one way only`, xs.every((x, i) => (leaving || Math.sign(x) === dir) && (!i || (leaving || dir < 0 ? x >= xs[i - 1] - 0.5 : x <= xs[i - 1] + 0.5))))
    check(`${name}: ${scan ? 'the scanner shows beside it' : 'both screens meanwhile'}`, mid.every((s) => (scan ? s.stage : s.v.length === 2)))
    const end = seen[seen.length - 1]
    check(`${name}: only one screen afterwards`, scan && to === 'Scanner' ? end.v.length === 0 && end.stage : end.v.length === 1 && end.v[0].x === 0 && !end.stage)
  }
  await turn('Scanner → Carnet', 'Carnet', 1, true)
  await turn('Carnet → Quiz', 'Quiz', 1, false)
  await turn('Quiz → Historique', 'Historique', 1, false)
  await turn('Historique → Carnet', 'Carnet', -1, false)
  await turn('Carnet → Scanner', 'Scanner', -1, true)
  await turn('Scanner → Historique', 'Historique', 1, true)
  await turn('Historique → Carnet, again', 'Carnet', -1, false)
  const open = async () => {
    await p.locator('.list li button').first().click()
    await p.waitForSelector('.sheet[role=dialog]')
    await p.waitForTimeout(600)
  }
  // Opening: slow enough to be followed (asked 2026-12-22), the sheet first,
  // then the kanji sheet that slides in over the word sheet.
  const ends = (sel) => p.evaluate((q) => Math.max(0, ...[...document.querySelectorAll(q)].flatMap((e) => e.getAnimations().map((a) => a.effect.getComputedTiming().endTime))), sel)
  await p.locator('.list li button').first().click()
  await p.waitForSelector('.sheet[role=dialog]')
  const up = await ends('.sheet')
  check(`sheet opens in ${up} ms`, up === 290)
  await p.waitForTimeout(600)
  await p.locator('.sheet').getByText('電', { exact: true }).first().click()
  await p.waitForSelector('.sheet[aria-label="Fiche du kanji"]')
  const side = await ends('.sheet .scroll > div')
  check(`word → kanji sheet in ${side} ms`, side >= 250 && side <= 320)
  await p.waitForTimeout(500)
  await p.locator('.sheet button[aria-label="Fermer"]').click()
  await p.waitForTimeout(100)
  check('✕: sheet slides out (still there after 100 ms)', (await p.locator('.sheet').count()) === 1)
  await p.screenshot({ path: '/tmp/shots/m-close.png' })
  await p.waitForTimeout(400)
  check('✕: sheet gone after the slide', (await p.locator('.sheet').count()) === 0)

  // Touch drags on the sheet's top bar (CDP touch events, as on the iPhone).
  const cdp = await ctx.newCDPSession(p)
  async function drag(dy, steps = 8, pause = 16) {
    const bar = await p.locator('.sheet .bar').boundingBox()
    const x = bar.x + 120, y = bar.y + bar.height / 2
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    for (let i = 1; i <= steps; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + (dy * i) / steps }] })
      await p.waitForTimeout(pause)
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  await open()
  await drag(50, 10, 40)
  await p.waitForTimeout(400)
  const tf = await p.evaluate(() => document.querySelector('.sheet')?.style.transform || 'none')
  check(`short slow drag: springs back (${tf})`, (await p.locator('.sheet').count()) === 1 && tf === 'none')
  // Slow drag of 90 pt, then let go: it leaves at the finger's speed and is
  // gone in about 0.27 s (0.11 s was too fast for the user, 2026-12-22), always
  // downwards and without a jump.
  await p.evaluate(() => { window.__slide = (q) => {
    const at = [], t0 = performance.now()
    const tick = () => {
      const e = document.querySelector(q), r = e?.getBoundingClientRect()
      if (!r?.height || performance.now() - t0 > 2500) return (window.__slid = at)
      at.push([performance.now() - t0, r.top])
      requestAnimationFrame(tick)
    }
    window.__slid = null
    tick()
  } })
  await drag(90, 10, 40)
  await p.evaluate(() => window.__slide('.sheet'))
  await p.waitForFunction(() => window.__slid)
  const slid = await p.evaluate(() => window.__slid)
  const gone = Math.round(slid[slid.length - 1][0])
  check(`slow drag past 70 pt: sheet slides out in ${gone} ms`, gone > 180 && gone < 430 && (await p.locator('.sheet').count()) === 0)
  check(`always downwards, slowly at first (${slid.length} frames)`, slid.every((x, i) => !i || x[1] >= slid[i - 1][1] - 0.5) && slid.filter((x) => x[0] < 60).every((x) => x[1] - slid[0][1] < 140))
  await open()
  await drag(260)
  await p.waitForTimeout(500)
  check('long drag down: sheet closed', (await p.locator('.sheet').count()) === 0)
  await open()
  await drag(70, 3, 10)
  await p.waitForTimeout(500)
  check('quick flick down: sheet closed', (await p.locator('.sheet').count()) === 0)

  // Content scrolled: a drag on the content scrolls it, does not close.
  await open()
  const sc = await p.locator('.sheet .scroll').boundingBox()
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: sc.x + 100, y: sc.y + 300 }] })
  for (let i = 1; i <= 8; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: sc.x + 100, y: sc.y + 300 - i * 20 }] }); await p.waitForTimeout(16) }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await p.waitForTimeout(400)
  check('drag up on the content: sheet stays', (await p.locator('.sheet').count()) === 1)

  // Settings slide in from the right.
  await p.locator('.sheet button[aria-label="Fermer"]').click()
  await p.waitForTimeout(400)
  await p.getByRole('button', { name: 'Réglages' }).click()
  await p.waitForTimeout(90)
  const tx = await p.evaluate(() => getComputedStyle(document.querySelector('.settings')).transform)
  check(`Réglages slide in (${tx})`, tx !== 'none')
  console.log(bad ? `${bad} FAIL` : 'ALL OK')
  await b.close()
  process.exit(bad ? 1 : 0)
})()
