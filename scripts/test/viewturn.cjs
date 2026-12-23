// « Par jour » / « Par livre » in Historique (2026-12-23: the user found the
// change unnatural, and « Sélectionner » came and went by itself in the title).
// Usage, after a build (npm run build, npx vite preview --port 5200):
//   node scripts/test/viewturn.cjs http://localhost:5200/ [dark|light]
// The two lists slide side by side, never an empty screen, and the paper label
// of the tabs with them, in about half a second. « Sélectionner » is with the
// list by day and moves with it; the title does not change. From far down a
// list, no jump; from a book's page, the list by day. Animations off: at once.
// Screenshots in /tmp/shots/viewturn-*.png.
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
      for (let i = 0; i < 3; i++) tx.objectStore('books').put({ id: `b${i}`, title: ['山田', '雪国', 'こころ'][i], created: 1000 - i, look: i })
      for (let i = 0; i < 40; i++) {
        const at = Date.now() - i * 60000, text = `雨が降ってきたね${i}`
        tx.objectStore('scans').put({ id: `${at.toString(36)}-t${i}`, at, source: 'photo', kind: 'texte', count: 1, text, image: pic, thumb: pic, w: 180, h: 240, readW: 180, readH: 240, items: [{ text, box: { x: 80, y: 20, width: 20, height: 200 }, confidence: 0.99 }], tokens: [[]], book: ['b0', 'b1', 'b2', ''][i % 4] })
      }
      await new Promise((r) => (tx.oncomplete = r))
      db.close()
    })
    await p.reload()
    await p.locator('.tabbar .tab', { hasText: 'Historique' }).click(); await p.waitForTimeout(600)
    // Frame by frame: where the two lists, the label of the tabs, the title and
    // « Sélectionner » are.
    const film = (tab) => p.evaluate((tab) => new Promise((res) => {
      const out = [], t0 = performance.now(), q = (s) => document.querySelector(`.view section.screen ${s}`)
      const x = (e) => (e ? Math.round(e.getBoundingClientRect().left) : null)
      const step = () => {
        const books = q('.books'), days = q('.scans'), m = getComputedStyle(q('.tabs'), '::before').transform
        out.push({
          t: Math.round(performance.now() - t0), days: x(days), books: books && +getComputedStyle(books.parentElement).opacity > 0.9 && +getComputedStyle(books).opacity > 0.9 ? x(books) : null,
          label: m === 'none' ? 0 : Math.round(new DOMMatrix(m).e), y: Math.round(q('#history-title').getBoundingClientRect().top),
          head: q('.screen-head').innerText, button: x(q('.text-btn')), wide: q('').scrollLeft || document.documentElement.scrollWidth > innerWidth,
        })
        if (performance.now() - t0 < 900) requestAnimationFrame(step); else res(out)
      }
      const tabs = [...document.querySelectorAll('.view .tabs [role=tab]')].find((e) => e.textContent.includes(tab))
      tabs.click(); step()
    }), tab)
    const seen = (x) => x !== null && Math.abs(x) < 430
    const long = (f, k) => { const m = f.filter((s, i) => i && s[k] !== null && f[i - 1][k] !== null && s[k] !== f[i - 1][k]); return m.length ? m[m.length - 1].t - m[0].t : 0 }
    const say = (f) => JSON.stringify(f.map((s) => [s.t, s.days, s.books, s.label, s.y]))
    const HEAD = await p.locator('.view .screen-head').innerText()
    check(`${tag}« Sélectionner » is with the list, not in the title`, !/Sélectionner/.test(HEAD) && (await p.locator('.scans .text-btn').count()) === 1)
    if (motion) await p.screenshot({ path: `/tmp/shots/viewturn-days-${theme}.png` })

    for (const [tab, come, go, way] of [['Par livre', 'books', 'days', 1], ['Par jour', 'days', 'books', -1]]) {
      const f = await film(tab), end = f[f.length - 1]
      check(`${tag}${tab}: there at the end, the other list gone`, end[come] === 18 && end[go] === null, say(f))
      check(`${tag}${tab}: never an empty screen`, f.every((s) => seen(s.days) || seen(s.books)), say(f))
      check(`${tag}${tab}: the title does not change`, f.every((s) => s.head === HEAD && s.y === f[0].y && !s.wide), say(f))
      check(`${tag}${tab}: nothing left on the list`, await p.evaluate(() => [...document.querySelectorAll('.view .area > .shelved, .view .area > .page')].map((e) => [e.className, e.getAttribute('style'), e.inert]).filter(([c, s, i]) => s || i || /under|gone/.test(c))).then((l) => (l.length && console.log(JSON.stringify(l)), !l.length)))
      if (!motion) { check(`${tag}${tab}: at once`, f[1][come] === 18 && f[1][go] === null, say(f)); continue }
      const both = f.filter((s) => s.days !== null && s.books !== null && Math.abs(s[go] - 18) > 20 && Math.abs(s[come] - 18) > 20)
      check(`${tab}: side by side all the way`, both.length > 5 && both.every((s) => Math.abs(s.books - s.days - 430) <= 20), say(f))
      check(`${tab}: the way of the tabs`, f.slice(1).every((s, i) => s[come] === null || f[i][come] === null || way * (s[come] - f[i][come]) <= 0), say(f))
      const l = long(f, come), t = long(f, 'label')
      check(`${tab}: about half a second, the label with it`, l > 330 && l < 600 && Math.abs(l - t) < 130, `${l} ${t}`)
      check(`${tab}: « Sélectionner » moves with its list`, f.every((s) => s.days === null ? s.button === null : s.button - s.days > 200), JSON.stringify(f.map((s) => [s.days, s.button])))
    }

    // The tab not selected has a thin frame, the label covers the other exactly.
    for (const tab of ['Par livre', 'Par jour']) {
      await p.locator('.tabs [role=tab]', { hasText: tab }).click(); await p.waitForTimeout(800)
      const l = await p.evaluate(() => {
        const box = document.querySelector('.view .tabs'), on = box.querySelector('[aria-selected=true]'), off = box.querySelector('[aria-selected=false]')
        const c = getComputedStyle(box, '::before'), left = box.getBoundingClientRect().left + (c.transform === 'none' ? 0 : new DOMMatrix(c.transform).e), r = on.getBoundingClientRect()
        const frame = (e) => +getComputedStyle(e, '::before').opacity
        return { at: Math.abs(left - r.left) + Math.abs(parseFloat(c.width) - r.width), on: frame(on), off: frame(off) }
      })
      check(`${tag}${tab}: label on its tab, a frame around the other only`, l.at < 1 && l.on === 0 && l.off > 0.4, JSON.stringify(l))
    }

    // From far down the list by day: the books, without a jump.
    await p.evaluate(() => document.querySelector('.view section.screen').scrollTo(0, 900)); await p.waitForTimeout(150)
    const f = await film('Par livre'), end = f[f.length - 1]
    check(`${tag}from far down: the books, the title back on screen`, end.books === 18 && end.days === null && end.y > -500, say(f))
    if (motion) check('from far down: no jump', Math.max(...f.slice(1).map((s, i) => Math.abs(s.y - f[i].y))) < 250, say(f))
    await p.evaluate(() => document.querySelector('.view section.screen').scrollTo(0, 0))
    // From a book's page: the list by day.
    await p.locator('.books button', { hasText: '雪国' }).click(); await p.waitForTimeout(900)
    check(`${tag}a book's page has « Sélectionner » above its pages`, (await p.locator('.scans .text-btn').count()) === 1 && (await p.locator('.scans .open').count()) === 10)
    if (motion) await p.screenshot({ path: `/tmp/shots/viewturn-book-${theme}.png` })
    await p.locator('.view .text-btn').click(); await p.waitForTimeout(400)
    await film('Par jour')
    check(`${tag}from a book, selecting: the list by day, no longer selecting`, (await p.locator('.scans .open').count()) === 40 && (await p.locator('.erase').count()) === 0 && (await p.locator('.view .text-btn').innerText()) === 'Sélectionner')
    // Touched twice quickly: no mix.
    await p.locator('.tabs [role=tab]', { hasText: 'Par livre' }).click()
    await p.locator('.tabs [role=tab]', { hasText: 'Par jour' }).click(); await p.waitForTimeout(1500)
    const s = await p.evaluate(() => ({ sel: document.querySelector('.view .tabs [aria-selected=true]').textContent, days: !!document.querySelector('.view .scans'), books: !!document.querySelector('.view .books') }))
    check(`${tag}two quick touches: the last one wins`, s.days && !s.books && /jour/.test(s.sel), JSON.stringify(s))
    await ctx.close()
  }
  await run(true)
  await run(false)
  await b.close()
  console.log(bad ? `${bad} FAIL` : 'all ok')
  process.exit(bad ? 1 : 0)
})()
