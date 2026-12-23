// Page of a book swiped to the right: back to the books (asked 2026-12-23).
// Usage, after a build (npm run build, npx vite preview --port 5200):
//   node scripts/test/swipeback.cjs http://localhost:5200/ [dark|light]
// The page follows the finger over the books; let go early it comes back, past
// a third of the width or flicked it goes away and « Par livre » is there, with
// nothing that moves at the end. A scan under the finger does not open. Up and
// down scrolls, to the left does nothing. From the bottom of a long page: the
// books from their top, the title over them all along. Not while selecting
// pages or typing a title, nor in « Par jour ». From anywhere on the screen, a
// thumb a little askew too; « ‹ Livres » slides the page away the same way. Animations off: same end.
// A book opens the same way, in from the right; both in about half a second.
// Screenshots in /tmp/shots/swipeback-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2]
const theme = process.argv[3] || 'dark'
let bad = 0
const check = (what, ok, more = '') => { if (!ok) bad++; console.log(what.padEnd(74), ok ? 'ok' : 'FAIL', ok ? '' : more) }

;(async () => {
  const b = await chromium.launch()
  async function run(motion) {
    const tag = motion ? '' : 'no animations: '
    const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
    const p = await ctx.newPage()
    p.setDefaultTimeout(8000)
    p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { bad++; console.log('CSP FAIL', m.text()) } })
    p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
    await p.addInitScript(([theme, motion]) => {
      localStorage.setItem('shiori1.onboarded', '1')
      if (!localStorage.getItem('shiori1.settings')) localStorage.setItem('shiori1.settings', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1, theme, motion }))
    }, [theme, motion])
    await p.goto(URL)
    await p.evaluate(async () => {
      const c = document.createElement('canvas')
      c.width = 180; c.height = 240
      const g = c.getContext('2d'); g.fillStyle = '#ddd'; g.fillRect(0, 0, 180, 240)
      const pic = await new Promise((r) => c.toBlob(r, 'image/jpeg'))
      const db = await new Promise((res) => { const rq = indexedDB.open('shiori1'); rq.onsuccess = () => res(rq.result) })
      const tx = db.transaction(['scans', 'books'], 'readwrite')
      for (let i = 0; i < 7; i++) tx.objectStore('books').put({ id: `b${i}`, title: ['山田', '雪国', '坊っちゃん', 'こころ', '羅生門', '銀河', '猫'][i], created: 1000 - i, look: i % 6 })
      for (let i = 0; i < 16; i++) {
        const at = Date.now() - i * 60000, text = `雨が降ってきたね${i}`
        tx.objectStore('scans').put({ id: `${at.toString(36)}-t${i}`, at, source: 'photo', kind: 'texte', count: 1, text, image: pic, thumb: pic, w: 180, h: 240, readW: 180, readH: 240, items: [{ text, box: { x: 80, y: 20, width: 20, height: 200 }, confidence: 0.99 }], tokens: [[]], book: i < 12 ? 'b0' : i < 15 ? 'b1' : 'b2' })
      }
      await new Promise((r) => (tx.oncomplete = r))
      db.close()
    })
    await p.reload()
    const cdp = await ctx.newCDPSession(p)
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
    // A finger from (x, y), by (dx, dy) in `n` moves `wait` ms apart.
    async function swipe(x, y, dx, dy, { n = 12, wait = 16, hold = 120, up = true } = {}) {
      await touch('touchStart', x, y)
      for (let i = 1; i <= n; i++) { await touch('touchMove', x + (dx * i) / n, y + (dy * i) / n); await p.waitForTimeout(wait) }
      if (hold) await p.waitForTimeout(hold)
      if (up) await touch('touchEnd')
    }
    const at = () => p.evaluate(() => {
      const q = (s) => document.querySelector(`.view section.screen ${s}`)
      const y = (e) => (e ? Math.round(e.getBoundingClientRect().top) : null)
      const x = (e) => (e ? Math.round(e.getBoundingClientRect().left) : null)
      return {
        page: x(q('.page.swipes')), under: !!document.querySelector('.view section.screen.peek'), ghost: !!q('.ghost'), books: q('.under') && !document.querySelector('.view section.screen.peek') ? 0 : document.querySelectorAll('.view section.screen .books li').length,
        first: y(q('.books li')), title: y(q('.ghost h2') ?? q('#history-title')), top: Math.round(q('').scrollTop),
        wide: q('').scrollLeft !== 0 || document.documentElement.scrollWidth > innerWidth,
      }
    }).catch(() => null)
    const settled = () => p.waitForTimeout(750)
    const enter = async (t) => { await p.locator('.books button', { hasText: t }).click(); await p.waitForTimeout(800) }
    await p.locator('.tabbar .tab', { hasText: 'Historique' }).click(); await p.waitForTimeout(500)
    await p.locator('.tabs [role=tab]', { hasText: 'Par livre' }).click(); await p.waitForTimeout(500)
    const home = await at()

    await enter('雪国')
    if (motion) {
      // Held half way, then back into place.
      await swipe(120, 640, 130, 6, { up: false })
      let s = await at()
      check('the page follows the finger, over the books', s.page > 110 && s.page < 160 && s.under && s.books === 7, JSON.stringify(s))
      check('the screen itself does not slide sideways', !s.wide)
      await p.screenshot({ path: `/tmp/shots/swipeback-half-${theme}.png` })
      await touch('touchMove', 160, 646); await p.waitForTimeout(120); await touch('touchEnd'); await settled()
      s = await at()
      check('let go early: the page of the book is back in place', s.page === 18 && !s.under && s.books === 0, JSON.stringify(s))
    }
    // What went wrong on the iPhone (2026-12-23): the empty lower half of a short
    // page, a thumb that starts a little up or down, the books not ready in time.
    if (motion) {
      await p.getByRole('button', { name: 'Livres', exact: true }).click(); await settled()
      await enter('坊っちゃん')
      await p.evaluate(() => (document.querySelector('.view .under').dataset.same = '1'))
      const empty = await p.evaluate(() => { const l = [...document.querySelectorAll('.view .page .list')].pop().getBoundingClientRect(); return { y: l.bottom + 40, bar: document.querySelector('.tabbar').getBoundingClientRect().top } })
      check('the books under a short page do not make it scroll', await p.evaluate(() => { const e = document.querySelector('.view section.screen'); return e.scrollHeight <= e.clientHeight }))
      check('the short page leaves an empty part', empty.y < empty.bar, JSON.stringify(empty))
      await swipe(60, empty.y, 230, 6, { up: false })
      const e = await at()
      await touch('touchEnd'); await settled()
      check('swiped from the empty part below: the books', e.page > 180 && (await at()).books === 7, JSON.stringify(e))
      check('the books were ready beforehand', await p.evaluate(() => document.querySelector('.books').parentElement.dataset.same === '1'))
      await enter('雪国')
      // 6 pt up first, then to the right.
      await touch('touchStart', 80, 600)
      for (const [x, y] of [[81, 595], [83, 593], [90, 590], [115, 588], [160, 588], [220, 590], [290, 592]]) { await touch('touchMove', x, y); await p.waitForTimeout(16) }
      await touch('touchEnd'); await settled()
      check('a thumb that starts upwards: the books', (await at()).books === 7, JSON.stringify(await at()))
      await enter('雪国')
      // « ‹ Livres » slides the page away too, never an empty screen.
      const film = (what) => p.evaluate((what) => new Promise((res) => {
        const out = []; const t0 = performance.now()
        const step = () => {
          const page = document.querySelector('.view .page.swipes'), books = document.querySelector('.view .books')?.parentElement
          out.push([page ? Math.round(page.getBoundingClientRect().left) : null, books ? +getComputedStyle(books).opacity : 0, Math.round(performance.now() - t0), Math.round(document.querySelector('#history-title').getBoundingClientRect().top)])
          if (performance.now() - t0 < 900) requestAnimationFrame(step); else res(out)
        }
        ;(what === 'back' ? document.querySelector('.view .back') : [...document.querySelectorAll('.view .books button')].find((e) => e.textContent.includes(what))).click(); step()
      }), what)
      // Too fast for the user at 0.23 to 0.34 s: from the first to the last move.
      const long = (f) => { const m = f.filter(([x], i) => i && x !== null && x !== f[i - 1][0]); return m[m.length - 1][2] - m[0][2] }
      const f = await film('back')
      check('« ‹ Livres »: the page slides away', f.some(([x]) => x > 60 && x < 400) && f[f.length - 1][0] === null, JSON.stringify(f))
      check('« ‹ Livres »: the books show all along', f.every(([, o]) => o >= 0.3), JSON.stringify(f))
      check('« ‹ Livres »: about half a second', long(f) > 380 && long(f) < 620, long(f))
      const g = await film('雪国'), end = g.findIndex(([x]) => x === 18)
      check('a book opens: its page slides in from the right', g[0][0] > 400 && g.some(([x]) => x > 60 && x < 400) && end > 0 && g.slice(1).every(([x], i) => x <= g[i][0]), JSON.stringify(g))
      check('… over the books', g.slice(0, end).every(([, o]) => o >= 0.3), JSON.stringify(g))
      check('… in about half a second', long(g) > 400 && long(g) < 660, long(g))
      // From further down the books: up to the top meanwhile, without a jump.
      await film('back')
      await p.evaluate(() => document.querySelector('.view section.screen').scrollTo(0, 400)); await p.waitForTimeout(150)
      const y0 = await p.evaluate(() => Math.round(document.querySelector('#history-title').getBoundingClientRect().top))
      const h = await film('坊っちゃん'), jump = Math.max(...h.map(([, , , y], i) => Math.abs(y - (i ? h[i - 1][3] : y0))))
      const e2 = await at()
      check('from further down the books: the page at its top, no jump', y0 < -200 && jump < 120 && e2.page === 18 && e2.top === 0 && e2.title === home.title, JSON.stringify([y0, jump, e2]))
      await film('back'); await enter('雪国')
    }
    await swipe(60, 640, 230, 10, { up: false }) // starts on a scan
    const mid = await at()
    await touch('touchEnd'); await settled()
    let s = await at()
    check(`${tag}past a third: the books, no scan opened`, s && s.page === null && !s.under && s.books === 7 && s.top === 0, JSON.stringify(s))
    check(`${tag}the books are where they showed under the page`, s && s.first === mid.first && s.first === home.first && s.title === mid.title, JSON.stringify([mid, s, home]))
    check(`${tag}nothing left on them`, (await p.evaluate(() => { const e = document.querySelector('.books').parentElement; return !e.getAttribute('style') && !e.inert && !e.hasAttribute('aria-hidden') })))
    await enter('雪国')
    await swipe(200, 500, 90, 4, { n: 4, wait: 8, hold: 0 }); await settled()
    s = await at()
    check(`${tag}flicked: the books`, s?.books === 7 && s.page === null, JSON.stringify(s))

    // Long page.
    await enter('山田')
    await swipe(200, 700, -120, 8); await settled()
    check(`${tag}to the left: nothing`, (await at())?.page === 18)
    await swipe(200, 800, 12, -500); await settled()
    s = await at()
    check(`${tag}up: it scrolls`, s.page === 18 && s.top > 250 && !s.under, JSON.stringify(s))
    await p.evaluate(() => document.querySelector('.view section.screen').scrollTo(0, 700)); await p.waitForTimeout(150)
    await swipe(60, 500, 230, 10, { up: false })
    const deep = await at()
    if (motion) await p.screenshot({ path: `/tmp/shots/swipeback-deep-${theme}.png` })
    await touch('touchEnd'); await settled()
    s = await at()
    if (motion) await p.screenshot({ path: `/tmp/shots/swipeback-after-${theme}.png` })
    check(`${tag}from far down: books and title at the top, as they showed`, s.books === 7 && s.top === 0 && !s.ghost && deep.ghost && s.first === deep.first && s.title === deep.title && s.first === home.first, JSON.stringify([deep, s]))

    // Not while selecting, typing, or by day.
    await enter('山田')
    await p.getByRole('button', { name: 'Sélectionner' }).click(); await p.waitForTimeout(400)
    await swipe(60, 600, 250, 8); await settled()
    check(`${tag}selecting pages: stays`, (await at()).page === 18)
    await p.getByRole('button', { name: 'Livres', exact: true }).click(); await settled()
    check(`${tag}« ‹ Livres » while selecting ends it`, (await p.locator('.erase').count()) === 0 && (await at()).books === 7)
    await p.locator('.tabs [role=tab]', { hasText: 'Par jour' }).click(); await p.waitForTimeout(400)
    await swipe(60, 600, 250, 8); await settled()
    s = await at()
    check(`${tag}« Par jour »: nothing`, s && s.books === 0 && !s.under)
    await ctx.close()
  }
  await run(true)
  await run(false)
  await b.close()
  console.log(bad ? `${bad} FAIL` : 'all ok')
  process.exit(bad ? 1 : 0)
})()
