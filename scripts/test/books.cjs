// Books of the history (asked 2026-12-21). Usage, after a test build
// (VITE_TEST=1 npm run build, npx vite preview --port 5200) and
// python3 scripts/test/gen-pages.py /tmp/synth:
//   node scripts/test/books.cjs http://localhost:5200/ [light]
// A photo read with no book; « Aucun livre » on the scan screen → new book
// « Tsubasa »: it becomes the book in progress and the scan on screen goes
// into it; a word added from it keeps the book; the next photo goes into it;
// back to « Aucun livre », the next one has no book. Historique « Par
// livre »: the book (2 pages, 1 word added), « Sans livre » (1); its page;
// « Modifier » → « Ranger » the loose scan into it; rename; Carnet filter
// by book; export carries the books; deleting the book keeps scans and
// words (without a book); import brings it back. Screenshots in
// /tmp/shots/books-*.png.
const fs = require('fs')
const { chromium } = require('playwright')
const URL = process.argv[2]
const theme = process.argv[3] === 'light' ? 'light' : 'dark'
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(70), ok ? 'ok' : 'FAIL') }
;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, hasTouch: true, acceptDownloads: true })
  const p = await ctx.newPage()
  await p.addInitScript(() => localStorage.setItem('shiori1.onboarded', '1')) // skip the first-launch presentation
  p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { bad++; console.log('CSP FAIL', m.text()) } })
  p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
  await p.addInitScript((theme) => {
    if (!localStorage.getItem('shiori1.settings')) localStorage.setItem('shiori1.settings', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1, theme }))
  }, theme)
  await p.goto(URL)
  const status = () => p.evaluate(() => document.getElementById('status').innerText)
  async function read(trigger) {
    const prev = await status()
    await trigger()
    await p.waitForFunction((prev) => { const s = document.getElementById('status').innerText; return /zones/.test(s) && s !== prev }, prev, { timeout: 240000 })
    await p.waitForTimeout(1500) // the scan is written after the read
  }
  const all = (store) => p.evaluate((store) => new Promise((res) => {
    const rq = indexedDB.open('shiori1')
    rq.onsuccess = () => { const g = rq.result.transaction(store).objectStore(store).getAll(); g.onsuccess = () => { res(g.result); rq.result.close() } }
  }), store)
  const chip = p.locator('#book-chip')

  await read(() => p.setInputFiles('#photo-intro', '/tmp/synth/sparse.jpg'))
  check(`scan screen: « Aucun livre » (${await chip.innerText().catch(() => '')})`, /Aucun livre/.test(await chip.innerText()))
  await chip.click(); await p.waitForTimeout(400)
  await p.getByLabel('Titre du nouveau livre').fill('Tsubasa')
  await p.screenshot({ path: `/tmp/shots/books-picker-${theme}.png` })
  await p.getByRole('button', { name: 'Créer' }).click(); await p.waitForTimeout(800)
  const [book] = await all('books')
  check(`book created, now in progress (${await chip.innerText()})`, book?.title === 'Tsubasa' && /Tsubasa/.test(await chip.innerText()))
  let sc = await all('scans')
  check('the scan on screen went into it', sc.length === 1 && sc[0].book === book.id)
  await p.screenshot({ path: `/tmp/shots/books-chip-${theme}.png` })

  // A word saved from that scan keeps the book.
  const m = await p.evaluate(() => window.__bubbles().flatMap((b) => b.members).find((m) => m.text.includes('学')))
  const ov = await p.evaluate(() => { const r = document.getElementById('overlay').getBoundingClientRect(); return [r.x, r.y] })
  await p.mouse.click(ov[0] + m.r.x + m.r.w / 2, ov[1] + m.r.y + (m.r.h / m.n) * ([...m.text].indexOf('学') + 0.5))
  await p.waitForSelector('.sheet[role=dialog]', { timeout: 10000 }); await p.waitForTimeout(800)
  await p.getByRole('button', { name: 'Ajouter au carnet' }).click(); await p.waitForTimeout(300)
  await p.getByRole('button', { name: 'Ajouter 学 au carnet' }).click(); await p.waitForTimeout(300)
  await p.locator('.sheet button[aria-label="Fermer"]').click(); await p.waitForTimeout(500)
  const words = await all('words')
  const kanji = await all('kanji')
  check('word and kanji added from it keep the book', words[0]?.book === book.id && kanji[0]?.book === book.id)

  await read(() => p.setInputFiles('#photo', '/tmp/synth/manga1.jpg'))
  sc = await all('scans')
  check('next photo goes into the book in progress', sc.length === 2 && sc.every((e) => e.book === book.id))
  await chip.click(); await p.waitForTimeout(400)
  await p.locator('.picker button', { hasText: 'Aucun livre' }).click(); await p.waitForTimeout(400)
  check('« Aucun livre » picked', /Aucun livre/.test(await chip.innerText()) && sc.every((e) => e.book === book.id))
  await read(() => p.setInputFiles('#photo', '/tmp/synth/h2.jpg'))
  sc = await all('scans')
  check('then a photo without a book', sc.length === 3 && sc.filter((e) => !e.book).length === 1)

  // Historique, by book.
  await p.locator('#close').click(); await p.waitForTimeout(500)
  await p.locator('.tabbar .tab', { hasText: 'Historique' }).click(); await p.waitForTimeout(600)
  await p.getByRole('tab', { name: /Par livre/ }).click(); await p.waitForTimeout(400)
  const shelf = await p.locator('.books li').allInnerTexts()
  check(`Par livre: Tsubasa (2 pages, 1 mot ajouté), Sans livre (1) ${JSON.stringify(shelf.map((t) => t.replace(/\s+/g, ' ')))}`, shelf.length === 2 && /Tsubasa/.test(shelf[0]) && /2 pages/.test(shelf[0]) && /1 mot ajouté/.test(shelf[0]) && /Sans livre/.test(shelf[1]) && /1 scan/.test(shelf[1]))
  check('its cover: colour kept in the database, title on the slip, no bookmark (not in progress)',
    (await all('books'))[0].look === 0 && /Tsubasa/.test(await p.locator('.books .cover .slip').textContent()) && (await p.locator('.books .cover .now').count()) === 0)
  await p.screenshot({ path: `/tmp/shots/books-shelf-${theme}.png` })
  await p.locator('.books li').first().click(); await p.waitForTimeout(400)
  check('its page: 2 scans', (await p.locator('section.screen ul.list:not(.books) li').count()) === 2)
  await p.getByRole('button', { name: 'En faire le livre en cours' }).click(); await p.waitForTimeout(200)
  check('« Livre en cours » from its page', await p.getByRole('button', { name: 'Livre en cours' }).isVisible())
  await p.getByRole('button', { name: 'Renommer' }).click()
  await p.getByLabel('Nouveau titre').fill('Tsubasa 1')
  await p.getByRole('button', { name: 'OK', exact: true }).click(); await p.waitForTimeout(300)
  check('renamed', /Tsubasa 1/.test(await p.locator('.booktitle').innerText()))
  await p.screenshot({ path: `/tmp/shots/books-page-${theme}.png` })

  check('bookmark on the cover of the book in progress', (await p.locator('.bookcover [aria-label="Livre en cours"]').count()) === 1)

  // « Modifier » → « Ranger » the loose scan.
  await p.getByRole('button', { name: 'Livres' }).click(); await p.waitForTimeout(300)
  await p.getByRole('tab', { name: 'Par jour' }).click(); await p.waitForTimeout(300)
  check('Par jour: a ribbon in the book\'s colour on its 2 scans, none on the loose one', (await p.locator('.photo').count()) === 3 && (await p.locator('.photo .ribbon').count()) === 2)
  await p.getByRole('button', { name: 'Modifier' }).click(); await p.waitForTimeout(200)
  const loose = (await all('scans')).find((e) => !e.book)
  const rows = p.locator('section.screen ul.list li button')
  const texts = await p.locator('section.screen ul.list li .t').allInnerTexts()
  const firstLine = loose.text.split('\n').find((l) => /[\u3040-\u30ff\u3400-\u9fff]/.test(l))
  await rows.nth(texts.findIndex((t) => t === firstLine)).click()
  await p.getByRole('button', { name: /Ranger \(1\)/ }).click(); await p.waitForTimeout(400)
  await p.locator('.picker button', { hasText: 'Tsubasa 1' }).click(); await p.waitForTimeout(600)
  sc = await all('scans')
  check('« Ranger »: the loose scan is in the book now', sc.every((e) => e.book === book.id))

  // Carnet: filter by book.
  await p.locator('.tabbar .tab', { hasText: 'Carnet' }).click(); await p.waitForTimeout(500)
  await p.getByLabel('Filtrer par livre').selectOption(book.id); await p.waitForTimeout(300)
  check('Carnet filtered by book: 学校', (await p.locator('section.screen ul.list li').count()) === 1)
  await p.screenshot({ path: `/tmp/shots/books-carnet-${theme}.png` })

  // Export, delete, import.
  await p.locator('.tabbar .tab', { hasText: 'Historique' }).click(); await p.waitForTimeout(500)
  await p.getByRole('button', { name: 'Exporter' }).click()
  const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: /Sans les images/ }).click()])
  const file = '/tmp/books-export.json'
  await dl.saveAs(file)
  const j = JSON.parse(fs.readFileSync(file, 'utf8'))
  check('export: the book, scans and word with their book', j.books?.length === 1 && j.scans.every((e) => e.book === book.id) && j.words[0].book === book.id)
  await p.getByRole('tab', { name: /Par livre/ }).click(); await p.waitForTimeout(300)
  await p.locator('.books li').first().click(); await p.waitForTimeout(300)
  await p.getByRole('button', { name: 'Supprimer', exact: true }).first().click(); await p.waitForTimeout(200)
  await p.locator('.confirm').getByRole('button', { name: 'Supprimer' }).click(); await p.waitForTimeout(600)
  sc = await all('scans')
  check('book deleted: scans and word stay, without a book', (await all('books')).length === 0 && sc.length === 3 && sc.every((e) => !e.book) && !(await all('words'))[0].book)
  check('book in progress cleared', (await p.evaluate(() => localStorage.getItem('shiori1.book'))) === null)
  await p.setInputFiles('.io input[type=file]', file)
  await p.waitForFunction(() => /Importé/.test(document.querySelector('.note')?.textContent || ''), null, { timeout: 30000 })
  check(`import: the book is back (${await p.locator('.note').innerText()})`, (await all('books')).length === 1 && /1 livre/.test(await p.locator('.note').innerText()))
  fs.rmSync(file)
  await b.close()
  console.log(bad ? `FAIL: ${bad} problem(s)` : 'ALL OK')
  process.exit(bad ? 1 : 0)
})()
