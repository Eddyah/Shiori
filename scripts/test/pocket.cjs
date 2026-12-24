// « Sans livre » as a paper pocket (mockup « Historique v4 », option B, chosen
// by the user on 2026-12-23) and its page.
// Usage, after a build (npm run build, npx vite preview --port 5200):
//   node scripts/test/pocket.cjs http://localhost:5200/ [dark|light]
// « Par livre » with 1, 4, 37 and 120 scans without a book: the pocket is the
// size of a cover, its pages hardly go past its sides, their number is in the blossom. Its page:
// « Ranger ces pages » ticks them all, nothing can be erased from there; the
// scans left ticked go into the book picked, the pocket follows; the last one
// goes straight to the books, then the pocket is empty and leaves the shelf.
// Screenshots in /tmp/shots/pocket-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2]
const theme = process.argv[3] || 'dark'
require('fs').mkdirSync('/tmp/shots', { recursive: true })
let bad = 0
const check = (what, ok, more = '') => { if (!ok) { bad++; process.exitCode = 1 } console.log(what.padEnd(74), ok ? 'ok' : 'FAIL', ok ? '' : more) }

;(async () => {
  const b = await chromium.launch()
  const open = async (n, width = 430) => {
    const ctx = await b.newContext({ viewport: { width, height: 932 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
    const p = await ctx.newPage()
    p.setDefaultTimeout(8000)
    p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) check(`CSP ${m.text()}`, false) })
    p.on('pageerror', (e) => check(`PAGEERROR ${e.message}`, false))
    await p.addInitScript((theme) => {
      localStorage.setItem('shiori1.onboarded', '1')
      localStorage.setItem('shiori1.settings', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1, theme }))
    }, theme)
    await p.goto(URL)
    await p.evaluate(async (n) => {
      // Pages drawn here: vertical text, one of the five lying down.
      const draw = (i, side) => {
        const flat = i % 5 === 1, c = document.createElement('canvas')
        c.width = flat ? side : side * 0.75; c.height = flat ? side * 0.75 : side
        const g = c.getContext('2d'), s = c.height / 22
        g.fillStyle = '#4a3a2c'; g.fillRect(0, 0, c.width, c.height)
        g.fillStyle = ['#efe8d8', '#f6f1e6', '#e9dcc0'][i % 3]; g.fillRect(c.width * 0.07, c.height * 0.05, c.width * 0.88, c.height * 0.9)
        g.fillStyle = '#38322b'; g.font = `${s * 0.9}px serif`
        const text = [...'朝の光が窓から入ってきた。猫はまだ眠っている。駅までの道は静かで、']
        for (let x = c.width * 0.86, k = i; x > c.width * 0.12; x -= s * 1.6) for (let y = 2; y < 19; y++) g.fillText(text[k++ % text.length], x, y * s + s)
        return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8))
      }
      const db = await new Promise((res) => { const rq = indexedDB.open('shiori1'); rq.onsuccess = () => res(rq.result) })
      const list = []
      for (let i = 0; i < n + 3; i++) {
        const at = Date.now() - i * 60000, text = `朝の光が窓から入ってきた${i}`
        list.push({ id: `${at.toString(36)}-t${i}`, at, source: 'photo', kind: 'texte', count: 1, text, image: await draw(i, 1600), thumb: await draw(i, 240), w: 180, h: 240, readW: 180, readH: 240, items: [{ text, box: { x: 80, y: 20, width: 20, height: 200 }, confidence: 0.99 }], tokens: [[]], ...(i < n ? {} : { book: 'b0' }) })
      }
      const tx = db.transaction(['scans', 'books'], 'readwrite')
      for (let i = 0; i < 3; i++) tx.objectStore('books').put({ id: `b${i}`, title: ['山田', '雪国', '銀河'][i], created: 1000 - i, look: [0, 1, 2][i] })
      list.forEach((e) => tx.objectStore('scans').put(e))
      await new Promise((r) => (tx.oncomplete = r))
      db.close()
    }, n)
    await p.reload()
    await p.locator('.tabbar .tab', { hasText: 'Historique' }).click(); await p.waitForTimeout(500)
    await p.locator('.tabs [role=tab]', { hasText: 'Par livre' }).click(); await p.waitForTimeout(700)
    return p
  }
  const shots = (n) => `/tmp/shots/pocket-${theme}-${n}.png`
  const number = (p) => p.locator('.pocket .count text').first().textContent()
  const books = (p) => p.evaluate(async () => {
    const db = await new Promise((res) => { const rq = indexedDB.open('shiori1'); rq.onsuccess = () => res(rq.result) })
    const list = await new Promise((res) => { const rq = db.transaction('scans').objectStore('scans').getAll(); rq.onsuccess = () => res(rq.result) })
    db.close()
    return list.map((e) => e.book ?? '')
  })

  for (const [n, pages, width] of [[1, 1, 430], [4, 3, 430], [37, 5, 430], [120, 5, 375]]) {
    const p = await open(n, width)
    const m = await p.evaluate(() => {
      const r = (e) => e.getBoundingClientRect(), k = document.querySelector('.books .pocket'), c = r(document.querySelector('.books .cover')), q = r(k)
      const out = [...k.querySelectorAll('.page')].map(r)
      return {
        same: Math.abs(q.width - c.width) < 1 && Math.abs(q.height - c.height) < 1,
        over: Math.max(...out.map((x) => Math.max(q.left - x.left, x.right - q.right, q.top - x.top, x.bottom - q.bottom))),
        pages: out.length, loaded: [...k.querySelectorAll('img')].every((i) => i.complete && i.naturalWidth > 0),
        sharp: k.querySelector('.large')?.naturalHeight, wide: document.documentElement.scrollWidth > innerWidth,
      }
    })
    check(`${n}: the size of a cover, ${pages} page(s) out of it, ${n} in the blossom`, m.same && m.pages === pages && (await number(p)) === String(n), JSON.stringify(m))
    check(`${n}: its pages hardly go past its sides (${m.over.toFixed(1)} pt at most), all drawn, the front one sharp`, m.over <= 9 && m.loaded && m.sharp === 1600 && !m.wide, JSON.stringify(m))
    await p.locator('.books li').last().scrollIntoViewIfNeeded(); await p.waitForTimeout(200)
    await p.screenshot({ path: shots(n) })
    if (n !== 4) { await p.context().close(); continue }

    await p.locator('.books button', { hasText: 'Sans livre' }).click(); await p.waitForTimeout(600)
    check('its page: the pocket, « 4 scans à ranger », « Ranger ces pages »', (await number(p)) === '4' && /4 scans à ranger/.test(await p.locator('.bookinfo').innerText()) && (await p.getByRole('button', { name: 'Ranger ces pages' }).count()) === 1)
    await p.screenshot({ path: shots('page') })
    await p.getByRole('button', { name: 'Ranger ces pages' }).click(); await p.waitForTimeout(600)
    const bar = async () => (await p.locator('.erase button').allInnerTexts()).map((t) => t.trim()).join('/')
    check('touched: all ticked, nothing to delete', (await p.locator('.open.picked').count()) === 4 && (await bar()) === 'Ranger 4 pages dans un livre', await bar())
    await p.screenshot({ path: shots('sort') })
    await p.getByRole('button', { name: 'Tout décocher' }).click()
    check('« Tout décocher », then « Tout cocher »', (await p.locator('.open.picked').count()) === 0 && (await p.locator('.erase .seal').isDisabled()) && (await p.locator('.scans .link', { hasText: 'Tout cocher' }).count()) === 1)
    await p.getByRole('button', { name: 'Tout cocher' }).click()
    await p.locator('.list .open').nth(1).click()
    await p.getByRole('button', { name: 'Ranger 3 pages dans un livre' }).click(); await p.waitForTimeout(500)
    await p.locator('.sheet button, [role=dialog] button').filter({ hasText: '雪国' }).click(); await p.waitForTimeout(900)
    check('3 of them in 雪国, 1 left in the pocket', (await books(p)).filter((x) => x === 'b1').length === 3 && (await number(p)) === '1' && (await p.locator('.list li').count()) === 1)
    // « Sélectionner » is as before: it can delete.
    await p.getByRole('button', { name: 'Sélectionner' }).click(); await p.waitForTimeout(400)
    check('« Sélectionner »: nothing ticked, « Supprimer » and « Tout supprimer »', (await p.locator('.open.picked').count()) === 0 && /Supprimer\/Tout supprimer/.test(await bar()), await bar())
    await p.getByRole('button', { name: 'OK', exact: true }).click(); await p.waitForTimeout(400)
    await p.getByRole('button', { name: 'Ranger cette page' }).click(); await p.waitForTimeout(500)
    check('the last one: straight to the books', (await p.locator('.erase').count()) === 0 && (await p.getByText('Ranger cette page dans').count()) === 1)
    await p.locator('.sheet button, [role=dialog] button').filter({ hasText: '銀河' }).click(); await p.waitForTimeout(900)
    check('all filed: said so, an empty pocket, no button', !(await books(p)).includes('') && (await p.getByText('Toutes tes pages sont dans un livre.').count()) === 1 && (await number(p)) === '0' && (await p.locator('.pocket .page').count()) === 0 && (await p.getByRole('button', { name: /^Ranger/ }).count()) === 0)
    await p.screenshot({ path: shots('empty') })
    await p.getByRole('button', { name: 'Livres', exact: true }).click(); await p.waitForTimeout(500)
    check('no more « Sans livre » on the shelf', (await p.locator('.books .pocket').count()) === 0 && (await p.locator('.books li').count()) === 3)
    await p.context().close()
  }
  console.log(bad ? `${bad} FAIL` : 'ALL OK')
  await b.close()
})()
