// Deleting books from « Par livre » (asked by the user on 2026-12-23).
// Usage, after a build (npm run build, npx vite preview --port 5200):
//   node scripts/test/delbooks.cjs http://localhost:5200/ [dark|light]
// A finger held on a cover opens Renommer / Supprimer le livre (nothing else
// opens when it leaves; a scroll or a short tap does not open it, « Sans livre »
// has none); « Sélectionner » ticks several books, asks, deletes them at once.
// Scans, words and kanji stay, without a book; « Annuler » puts everything back
// where it was, except a page filed elsewhere meanwhile. Animations off too.
// Screenshots in /tmp/shots/delbooks-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2]
const theme = process.argv[3] || 'dark'
require('fs').mkdirSync('/tmp/shots', { recursive: true })
let bad = 0
const check = (what, ok, more = '') => { if (!ok) bad++; console.log(what.padEnd(78), ok ? 'ok' : 'FAIL', ok ? '' : more) }
const TITLES = ['山田くんと夏', '雪国', 'こころ', '銀河鉄道の夜', 'Tsubasa']

;(async () => {
  const b = await chromium.launch()
  async function run(motion, width = 430, height = 932) {
    const tag = motion ? (width < 430 ? `${width} pt: ` : '') : 'no animations: '
    const ctx = await b.newContext({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
    const p = await ctx.newPage()
    p.setDefaultTimeout(8000)
    p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) check(`CSP ${m.text()}`, false) })
    p.on('pageerror', (e) => check(`PAGEERROR ${e.message}`, false))
    await p.addInitScript(([theme, motion]) => {
      localStorage.setItem('shiori1.onboarded', '1')
      localStorage.setItem('shiori1.itemsfiled', '1')
      if (!localStorage.getItem('shiori1.settings')) localStorage.setItem('shiori1.settings', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1, theme, motion }))
    }, [theme, motion])
    await p.goto(URL)
    await p.evaluate(async (TITLES) => {
      const c = document.createElement('canvas')
      c.width = 180; c.height = 240
      const g = c.getContext('2d'); g.fillStyle = '#e6e0d3'; g.fillRect(0, 0, 180, 240)
      const pic = await new Promise((r) => c.toBlob(r, 'image/jpeg'))
      const db = await new Promise((res) => { const rq = indexedDB.open('shiori1'); rq.onsuccess = () => res(rq.result) })
      const tx = db.transaction(['scans', 'books', 'words', 'kanji'], 'readwrite')
      TITLES.forEach((title, i) => tx.objectStore('books').put({ id: `b${i}`, title, created: 1000 - i, look: i }))
      for (let i = 0; i < 18; i++) {
        const at = Date.now() - i * 60000, text = `雨が降ってきたね${i}`, id = `${at.toString(36)}-t${i}`, book = i % 6 < 5 ? `b${i % 6}` : undefined
        tx.objectStore('scans').put({ id, at, source: 'photo', kind: 'texte', count: 1, text, image: pic, thumb: pic, w: 180, h: 240, readW: 180, readH: 240, items: [{ text, box: { x: 80, y: 20, width: 20, height: 200 }, confidence: 0.99 }], tokens: [[]], ...(book && { book }) })
        tx.objectStore('words').put({ id: `雨${i}|あめ`, word: `雨${i}`, reading: 'あめ', senses: ['rain'], added: at, context: text, scan: id, ...(book && { book }), quiz: { reading: [1], meaning: [1, 0] } })
        if (i < 5) tx.objectStore('kanji').put({ ch: [...'山雪心銀夜'][i], meanings: ['x'], on: [], kun: [], added: at, context: text, scan: id, book })
      }
      await new Promise((r) => (tx.oncomplete = r))
      db.close()
    }, TITLES)
    await p.reload()
    const all = () => p.evaluate(async () => {
      const db = await new Promise((res) => { const rq = indexedDB.open('shiori1'); rq.onsuccess = () => res(rq.result) })
      const get = (s) => new Promise((res) => { const rq = db.transaction(s).objectStore(s).getAll(); rq.onsuccess = () => res(rq.result) })
      const [books, scans, words, kanji] = await Promise.all(['books', 'scans', 'words', 'kanji'].map(get))
      db.close()
      return { books: books.map((b) => `${b.id} ${b.title} ${b.look}`).sort(), scans: scans.map((e) => `${e.id} ${e.book ?? '-'}`).sort(), words: words.map((w) => `${w.id} ${w.book ?? '-'} ${JSON.stringify(w.quiz)}`).sort(), kanji: kanji.map((k) => `${k.ch} ${k.book ?? '-'}`).sort() }
    })
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
    const inBook = (s, id) => [...s.scans, ...s.words, ...s.kanji].filter((x) => x.split(' ')[1] === id).length
    const cdp = await ctx.newCDPSession(p)
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
    const tile = (t) => p.locator('.books button', { hasText: t })
    const middle = async (t) => { await tile(t).evaluate((e) => e.scrollIntoView({ block: 'center' })); const r = await tile(t).boundingBox(); return [r.x + r.width / 2, r.y + 60] }
    async function hold(t, ms = 700, dy = 0) {
      const [x, y] = await middle(t)
      await touch('touchStart', x, y)
      for (let i = 1; dy && i <= 6; i++) { await p.waitForTimeout(30); await touch('touchMove', x, y + (dy * i) / 6) }
      await p.waitForTimeout(ms)
      await touch('touchEnd')
      await p.waitForTimeout(500)
    }
    const sheet = p.locator('.bottom')
    const names = async () => (await p.locator('.books .bt').allInnerTexts()).join()
    const shot = (n) => p.screenshot({ path: `/tmp/shots/delbooks-${n}${width < 430 ? width : ''}-${theme}.png` })
    const wide = () => p.evaluate(() => document.documentElement.scrollWidth > innerWidth)

    await p.locator('.tabbar .tab', { hasText: 'Historique' }).click(); await p.waitForTimeout(500)
    await p.locator('.tabs [role=tab]', { hasText: 'Par livre' }).click(); await p.waitForTimeout(900)
    const START = await all()
    if (motion) await shot('shelf')
    const bar = await p.evaluate(() => [...document.querySelectorAll('.shelfbar button')].map((e) => { const r = e.getBoundingClientRect(); return [r.top, r.height, r.left, r.right, e.scrollWidth - e.clientWidth] }))
    check(`${tag}« Nouveau livre » and « Sélectionner » on one line`, bar.length === 2 && Math.abs(bar[0][0] - bar[1][0]) < 1 && bar.every((x) => x[1] === 44) && bar[0][3] < bar[1][2] && bar.every((x) => x[4] <= 0) && !(await wide()), JSON.stringify(bar))

    // Held: the sheet, and nothing behind it.
    await hold('雪国')
    check(`${tag}cover held: Renommer, Supprimer le livre`, (await sheet.count()) === 1 && (await sheet.locator('.card button').allInnerTexts()).map((t) => t.trim()).join() === 'Renommer,Supprimer le livre' && (await sheet.locator('h2').innerText()) === '雪国')
    check(`${tag}the book itself did not open`, (await p.locator('.bookhead').count()) === 0)
    if (motion) await shot('held')
    await sheet.getByRole('button', { name: 'Renommer' }).click()
    const field = p.getByLabel('Nouveau titre')
    check(`${tag}Renommer: the field has the focus`, await field.evaluate((e) => e === document.activeElement))
    if (motion) { await p.waitForTimeout(200); await shot('rename') }
    await field.fill('雪国 2')
    await p.getByRole('button', { name: 'OK', exact: true }).click(); await p.waitForTimeout(500)
    check(`${tag}renamed, the sheet closed`, (await sheet.count()) === 0 && /雪国 2/.test(await names()) && (await all()).books.includes('b1 雪国 2 1'))
    // Deleted from the sheet, then brought back.
    const BEFORE = await all()
    await hold('雪国 2')
    await sheet.getByRole('button', { name: 'Supprimer le livre' }).click(); await p.waitForTimeout(450)
    check(`${tag}Supprimer asks first`, /restent, sans livre/.test(await sheet.innerText()) && same(await all(), BEFORE))
    if (motion) await shot('ask')
    await sheet.getByRole('button', { name: 'Annuler' }).click(); await p.waitForTimeout(200)
    await sheet.getByRole('button', { name: 'Supprimer le livre' }).click(); await p.waitForTimeout(450)
    await sheet.getByRole('button', { name: 'Supprimer', exact: true }).click(); await p.waitForTimeout(800)
    let now = await all()
    check(`${tag}deleted: 3 scans, 3 words and a kanji stay, in no book`, now.books.length === 4 && !/雪国/.test(await names()) && inBook(now, 'b1') === 0 && now.scans.length === 18 && now.words.length === 18 && now.kanji.length === 5, JSON.stringify(now))
    check(`${tag}« 1 livre supprimé », « Sans livre » has its 3 scans more`, /1 livre supprimé/.test(await p.locator('.undo').innerText()) && /6 scans/.test(await tile('Sans livre').innerText()))
    await p.locator('.undo button').click(); await p.waitForTimeout(700)
    check(`${tag}« Annuler »: the book, its scans, words and kanji as they were`, same(await all(), BEFORE), JSON.stringify(await all()))
    check(`${tag}and at its place`, (await names()) === '山田くんと夏,雪国 2,こころ,銀河鉄道の夜,Tsubasa,Sans livre', await names())

    // Not a hold: a tap, a scroll, « Sans livre ».
    if (motion && width === 430) {
      await hold('こころ', 0, -120)
      check('a scroll does not open it', (await sheet.count()) === 0 && (await p.locator('.bookhead').count()) === 0)
      await p.evaluate(() => document.querySelector('.view section.screen').scrollTo(0, 0)); await p.waitForTimeout(200)
      await hold('こころ', 120); await p.waitForTimeout(500)
      check('a tap opens the book', (await sheet.count()) === 0 && (await p.locator('.booktitle').innerText()) === 'こころ')
      await p.getByRole('button', { name: 'Livres' }).click(); await p.waitForTimeout(900)
      await tile('こころ').click({ button: 'right' }); await p.waitForTimeout(500)
      check('a right click opens the sheet too', (await sheet.count()) === 1)
      await sheet.getByRole('button', { name: 'Fermer' }).click(); await p.waitForTimeout(500)
      await tile('Tsubasa').scrollIntoViewIfNeeded()
      await hold('Sans livre'); await p.waitForTimeout(500)
      check('« Sans livre » has no such menu', (await sheet.count()) === 0)
      if (await p.locator('.bookhead').count()) { await p.getByRole('button', { name: 'Livres' }).click(); await p.waitForTimeout(900) }
      await p.evaluate(() => document.querySelector('.view section.screen').scrollTo(0, 0))
    }

    // « Sélectionner »: several at once.
    const pick = p.locator('.shelfbar .label')
    await pick.click(); await p.waitForTimeout(500)
    check(`${tag}« Sélectionner »: a circle on each cover, nothing to delete yet`, (await p.locator('.books .check').count()) === 5 && (await p.locator('.erase .seal').isDisabled()) && (await tile('Sans livre').isDisabled()))
    await tile('山田').tap()
    await hold('こころ') // slow taps count too, and open nothing
    await tile('銀河').tap(); await tile('雪国').tap(); await tile('雪国').tap(); await p.waitForTimeout(300)
    check(`${tag}ticked and unticked: 3 books`, (await p.locator('.books button[aria-pressed=true]').count()) === 3 && (await p.locator('.erase .seal').innerText()).trim() === 'Supprimer 3 livres' && (await sheet.count()) === 0)
    if (motion) await shot('select')
    await p.locator('.erase .seal').click(); await p.waitForTimeout(250)
    check(`${tag}it asks first`, /Supprimer ces 3 livres\s\?\s[\s\S]*Leurs scans et leurs mots restent, sans livre\./.test(await p.locator('.bottom').innerText()) && same(await all(), BEFORE))
    if (motion) await shot('confirm')
    // Frame by frame: the covers left move to their places.
    const film = await p.evaluate(() => new Promise((res) => {
      const out = [], t0 = performance.now()
      const step = () => {
        const e = [...document.querySelectorAll('.books li')].find((x) => /Tsubasa/.test(x.textContent)), r = e.getBoundingClientRect()
        out.push([Math.round(performance.now() - t0), Math.round(r.left), Math.round(r.top)])
        if (performance.now() - t0 < 700) requestAnimationFrame(step); else res(out)
      }
      document.querySelector('.bottom .btn.seal').click(); step()
    }))
    const steps = new Set(film.map((s) => `${s[1]},${s[2]}`)).size
    check(`${tag}the covers left ${motion ? 'slide' : 'go at once'} to their places`, motion ? steps > 6 : steps <= 2, JSON.stringify(film))
    for (let i = 0; i < 20 && ['b0', 'b2', 'b3'].some((id) => inBook(now, id)); i++) { await p.waitForTimeout(150); now = await all() }
    now = await all()
    check(`${tag}3 books deleted, every scan, word and kanji still there`, now.books.length === 2 && ['b0', 'b2', 'b3'].every((id) => !inBook(now, id)) && now.scans.length === 18 && now.words.length === 18 && now.kanji.length === 5 && (await names()) === '雪国 2,Tsubasa,Sans livre', await names())
    check(`${tag}no longer selecting, « 3 livres supprimés »`, (await p.locator('.erase').count()) === 0 && (await p.locator('.books .check').count()) === 0 && /3 livres supprimés/.test(await p.locator('.undo').innerText()))
    if (motion) await shot('undo')
    // Selecting again meanwhile: « Annuler » above the buttons.
    await pick.click(); await p.waitForTimeout(600)
    const [u, e] = [await p.locator('.undo').boundingBox(), await p.locator('.erase').boundingBox()]
    check(`${tag}selecting again: « Annuler » does not cover the buttons`, u.y + u.height <= e.y, JSON.stringify([u, e]))
    await p.locator('.undo button').click(); await p.waitForTimeout(700)
    check(`${tag}« Annuler »: all 3 back with what was in them`, same(await all(), BEFORE), JSON.stringify(await all()))

    // Every book, then a page filed elsewhere before « Annuler ».
    if (motion && width === 430) {
      await p.locator('.shelfbar .link', { hasText: 'Tout cocher' }).click(); await p.waitForTimeout(150)
      check('« Tout cocher »: 5 books', /Supprimer 5 livres/.test(await p.locator('.erase').innerText()))
      await p.locator('.shelfbar .link', { hasText: 'Tout décocher' }).click()
      await tile('山田').tap()
      await p.locator('.erase .seal').click(); await p.waitForTimeout(450)
      check('one book: « ce livre »', /Supprimer ce livre\s\?\s[\s\S]*Ses scans/.test(await p.locator('.bottom').innerText()))
      await p.locator('.bottom').getByRole('button', { name: 'Annuler' }).click(); await p.waitForTimeout(400)
      check('« Annuler »: still ticked, nothing deleted', /Supprimer 1 livre/.test(await p.locator('.erase').innerText()) && (await all()).books.length === 5)
      await p.locator('.erase .seal').click(); await p.waitForTimeout(450)
      await p.locator('.bottom .btn.seal').click(); await p.waitForTimeout(500)
      const id = START.scans.find((s) => / b0$/.test(s)).split(' ')[0]
      await p.locator('.tabs [role=tab]', { hasText: 'Par jour' }).click(); await p.waitForTimeout(700)
      await p.locator('.list .mark').first().click(); await p.waitForTimeout(500)
      await p.locator('.picker button', { hasText: 'Tsubasa' }).click(); await p.waitForTimeout(500)
      await p.locator('.undo button').click(); await p.waitForTimeout(600)
      now = await all()
      const filed = now.scans.filter((s) => / b4$/.test(s)).length
      check('a page filed elsewhere meanwhile stays there', filed === 4 && now.scans.filter((s) => / b0$/.test(s)).length === 2 && now.books.length === 5, `${id} ${JSON.stringify(now.scans)}`)
      // From the book's own page, « … »: « Annuler » too.
      await p.locator('.tabs [role=tab]', { hasText: 'Par livre' }).click(); await p.waitForTimeout(700)
      await tile('こころ').tap(); await p.waitForTimeout(900)
      const then = await all()
      await p.getByRole('button', { name: 'Renommer ou supprimer le livre' }).click()
      await p.getByRole('button', { name: 'Supprimer le livre', exact: true }).click(); await p.waitForTimeout(450)
      await p.locator('.bottom').getByRole('button', { name: 'Supprimer', exact: true }).click(); await p.waitForTimeout(600)
      check('from « … »: deleted, back on the books', (await all()).books.length === 4 && (await p.locator('.books li').count()) === 5)
      await p.locator('.undo button').click(); await p.waitForTimeout(600)
      check('« Annuler » brings it back', same(await all(), then))
      // None left.
      await pick.click(); await p.waitForTimeout(400)
      await p.locator('.shelfbar .link', { hasText: 'Tout cocher' }).click()
      await p.locator('.erase .seal').click(); await p.waitForTimeout(450)
      await p.locator('.bottom .btn.seal').click(); await p.waitForTimeout(700)
      check('every book deleted: « Aucun livre », no « Sélectionner »', /Aucun livre pour l’instant/.test(await p.locator('.shelved').innerText()) && (await pick.count()) === 0)
      await p.waitForTimeout(6800)
      check('« Annuler » goes away after 7 s', (await p.locator('.undo').count()) === 0)
    }
    check(`${tag}nothing wider than the screen`, !(await wide()))
    await ctx.close()
  }
  await Promise.all([run(true), run(false)])
  await Promise.all([run(true, 375, 667), run(true, 320, 568)])
  await b.close()
  console.log(bad ? `${bad} FAIL` : 'all ok')
  process.exit(bad ? 1 : 0)
})()
