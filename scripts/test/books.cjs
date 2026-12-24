// Books of the history (asked 2026-12-21). Usage, after a test build
// (VITE_TEST=1 npm run build, npx vite preview --port 5200) and
// python3 scripts/test/gen-pages.py /tmp/synth:
//   node scripts/test/books.cjs http://localhost:5200/ [light]
// A new scan is in no book (asked 2026-12-22: no more « livre en cours », one
// kept by an earlier version is dropped); « Ranger » at the top right of the
// photo → new book « Tsubasa »: the page goes into it with the words added
// before, those added after too, and the next photo is loose again. A photo
// left loose, with words added from it: they follow
// their page when it is filed or taken out (asked 2026-12-22), and those of
// pages filed before that at the next launch. Historique « Par
// livre »: the book (2 pages, 1 word added), « Sans livre » (1); its page;
// the loose scan filed from its bookmark in « Par jour », with
// « Sélectionner » → « Ranger », with « Ajouter des pages » on the book's page
// and from the scan reopened; rename; Carnet filter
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
  let pages = 0
  async function read(trigger, isNew = true) {
    const prev = await status()
    await trigger()
    await p.waitForFunction((prev) => { const s = document.getElementById('status').innerText; return /zones/.test(s) && s !== prev }, prev, { timeout: 240000 })
    // The scan is written after the read (each photo here is a new page).
    if (isNew) pages++
    for (let i = 0; i < 50 && (await all('scans')).length < pages; i++) await p.waitForTimeout(200)
    await p.waitForTimeout(500)
  }
  const all = (store) => p.evaluate((store) => new Promise((res) => {
    const rq = indexedDB.open('shiori1')
    rq.onsuccess = () => { const g = rq.result.transaction(store).objectStore(store).getAll(); g.onsuccess = () => { res(g.result); rq.result.close() } }
  }), store)
  const sb = p.locator('#scan-book')
  const closed = async () => { await p.waitForTimeout(700); return (await p.locator('.layer').count()) === 0 }

  await read(() => p.setInputFiles('#photo-intro', '/tmp/synth/sparse.jpg'))
  check(`photo: in no book, « Ranger » (${await sb.innerText()})`, /Ranger/.test(await sb.innerText()) && !(await all('scans'))[0].book)
  const apart = async () => { const [a, b] = [await p.locator('#topbar > *').last().boundingBox(), await sb.boundingBox()]; return a.x + a.width <= b.x }
  check('« Photo » and « Ranger » do not overlap', await apart())

  // Words saved from a page that is still loose.
  async function save(ch, related) {
    const m = await p.evaluate((ch) => window.__bubbles().flatMap((b) => b.members.map((m) => ({ ...m, vertical: b.vertical }))).find((m) => m.text.includes(ch)), ch)
    const ov = await p.evaluate(() => { const r = document.getElementById('overlay').getBoundingClientRect(); return [r.x, r.y] })
    const at = ([...m.text].indexOf(ch) + 0.5) / m.n
    await p.mouse.click(ov[0] + m.r.x + m.r.w * (m.vertical ? 0.5 : at), ov[1] + m.r.y + m.r.h * (m.vertical ? at : 0.5))
    // Running text: the words are in the panel, under their sentence.
    const line = p.locator('.words li', { hasText: ch }).first()
    await p.waitForSelector(`.sheet[role=dialog], .words li:has-text("${ch}")`, { timeout: 10000 }); await p.waitForTimeout(800)
    if (!(await p.locator('.sheet[role=dialog]').count())) await line.click()
    await p.waitForSelector('.sheet[role=dialog]', { timeout: 10000 }); await p.waitForTimeout(800)
    await p.getByRole('button', { name: 'Ajouter au carnet' }).click(); await p.waitForTimeout(300)
    await p.getByRole('button', { name: `Ajouter ${ch} au carnet` }).click(); await p.waitForTimeout(300)
    if (!related) return void (await close())
    // A word of the kanji's sheet: from that page too, but not in its text.
    await p.locator('.sheet .kanji .link').first().click(); await p.waitForTimeout(1200)
    await p.locator('.sheet .words button', { hasText: related }).first().click(); await p.waitForTimeout(1000)
    await p.getByRole('button', { name: 'Ajouter au carnet' }).click(); await p.waitForTimeout(300)
    await close()
  }
  async function close() { await p.locator('.sheet button[aria-label="Fermer"]').click(); await p.waitForTimeout(600) }
  await save('学', '大学')
  const saved = async () => [...(await all('words')), ...(await all('kanji'))]
  let items = await saved()
  check(`学校, 学 and 大学 (from the kanji's sheet) added, in no book (${items.map((x) => x.word ?? x.ch)})`, items.length === 3 && items.every((x) => !x.book))

  // Filed from the scan screen, into a new book.
  await sb.click(); await p.waitForTimeout(700)
  await p.screenshot({ path: `/tmp/shots/books-picker-${theme}.png` })
  await p.getByLabel('Titre du nouveau livre').fill('Tsubasa')
  await p.getByRole('button', { name: 'Créer' }).click(); await closed()
  const [book] = await all('books')
  let sc = await all('scans')
  check(`filed into the new book (${await sb.innerText()})`, book?.title === 'Tsubasa' && /Tsubasa/.test(await sb.innerText()) && sc.length === 1 && sc[0].book === book.id)
  items = await saved()
  check('every word and kanji added before went into it', items.length === 3 && items.every((x) => x.book === book.id))
  await save('友')
  items = await saved()
  check(`those added after too (${items.map((x) => x.word ?? x.ch)})`, items.length === 5 && items.every((x) => x.book === book.id))
  await p.screenshot({ path: `/tmp/shots/books-filed-${theme}.png` })

  // The next page is in no book, even with a « livre en cours » kept by an
  // earlier version.
  await p.evaluate((id) => localStorage.setItem('shiori1.book', id), book.id)
  await p.reload(); await p.waitForTimeout(500)
  await read(() => p.setInputFiles('#photo-intro', '/tmp/synth/manga1.jpg'))
  sc = await all('scans')
  check(`next photo: in no book (${await sb.innerText()})`, sc.length === 2 && sc.filter((e) => e.book).length === 1 && /Ranger/.test(await sb.innerText()))
  check('the old « livre en cours » is forgotten', (await p.evaluate(() => localStorage.getItem('shiori1.book'))) === null)
  await sb.click(); await p.waitForTimeout(700)
  await p.locator('.picker button', { hasText: 'Tsubasa' }).click(); await closed()
  check('filed into the same book', (await all('scans')).every((e) => e.book === book.id))
  // A page of the book scanned again: the same scan, still in its book.
  await read(() => p.setInputFiles('#photo', '/tmp/synth/sparse.jpg'), false)
  check(`page scanned again: still in its book (${await sb.innerText()})`, (await all('scans')).length === 2 && /Tsubasa/.test(await sb.innerText()))
  await read(() => p.setInputFiles('#photo', '/tmp/synth/h2.jpg'))
  sc = await all('scans')
  check('then a photo without a book', sc.length === 3 && sc.filter((e) => !e.book).length === 1)
  // A word saved from it: no book yet. Its sentence is on no other page.
  await save('手')
  const letter = async () => [(await all('words')).find((w) => w.word === '手紙')?.book ?? null, (await all('kanji')).find((k) => k.ch === '手')?.book ?? null]
  const school = async () => [(await all('words')).find((w) => w.word === '学校')?.book ?? null, (await all('kanji')).find((k) => k.ch === '学')?.book ?? null]
  const both = (l, v) => l.every((x) => x === v)
  check('手紙 and 手 saved from it, without a book', (await all('words')).length === 4 && both(await letter(), null) && !!(await all('kanji')).find((k) => k.ch === '手').context)

  // Historique, by book.
  await p.locator('#close').click(); await p.waitForTimeout(500)
  await p.locator('.tabbar .tab', { hasText: 'Historique' }).click(); await p.waitForTimeout(600)
  await p.getByRole('tab', { name: /Par livre/ }).click(); await p.waitForTimeout(400)
  const shelf = await p.locator('.books li').allInnerTexts()
  check(`Par livre: Tsubasa (2 pages, 3 mots ajoutés), Sans livre (1) ${JSON.stringify(shelf.map((t) => t.replace(/\s+/g, ' ')))}`, shelf.length === 2 && /Tsubasa/.test(shelf[0]) && /2 pages/.test(shelf[0]) && /3 mots ajoutés/.test(shelf[0]) && /Sans livre/.test(shelf[1]) && /1 scan/.test(shelf[1]))
  check('its cover: colour kept in the database, title on the slip',
    (await all('books'))[0].look === 0 && /Tsubasa/.test(await p.locator('.books .cover .slip').textContent()))
  check('its ribbon: 2, the number of pages', (await p.locator('.books .cover .sign').allInnerTexts()).join() === '2')
  await p.screenshot({ path: `/tmp/shots/books-shelf-${theme}.png` })
  await p.locator('.books li').first().click(); await p.waitForTimeout(400)
  check('its page: 2 scans', (await p.locator('section.screen ul.list:not(.books) li').count()) === 2)
  check('no more « livre en cours »', (await p.getByText(/livre en cours/i).count()) === 0)
  // Renommer and Supprimer are behind « … », in the same sheet as a cover held (a small menu
  // until 2026-12-24), which closes on a tap elsewhere.
  const more = p.getByRole('button', { name: 'Renommer ou supprimer le livre' })
  check('Renommer and Supprimer only in the sheet', (await p.locator('.booksheet').count()) === 0 && (await p.getByText(/^(Renommer|Supprimer)/).count()) === 0)
  await more.click(); await p.waitForTimeout(300)
  await p.screenshot({ path: `/tmp/shots/books-menu-${theme}.png` })
  check('« … »: Renommer, Supprimer le livre', (await p.locator('.booksheet .card button').allInnerTexts()).map((t) => t.trim()).join() === 'Renommer,Supprimer le livre')
  await p.mouse.click(200, 60); await p.waitForTimeout(500)
  check('a tap elsewhere closes it', (await p.locator('.booksheet').count()) === 0)
  await more.click()
  await p.getByRole('button', { name: 'Renommer', exact: true }).click()
  // Renommer did nothing on the iPhone (2026-12-22): no keyboard, and the field
  // went away as soon as it was emptied. Typed key by key, as there.
  const title = p.getByLabel('Nouveau titre')
  check('the field has the focus, the keyboard opens', await title.evaluate((e) => e === document.activeElement))
  const old = (await title.inputValue()).length
  for (let i = 0; i < old; i++) await p.keyboard.press('Backspace')
  check('emptied, the field stays', (await title.count()) === 1 && (await title.inputValue()) === '')
  await p.getByRole('button', { name: 'OK', exact: true }).click(); await p.waitForTimeout(500)
  check('OK with no title: the book keeps its own', (await title.count()) === 0 && (await p.locator('.booktitle').innerText()).length === old)
  await more.click()
  await p.getByRole('button', { name: 'Renommer', exact: true }).click()
  for (let i = 0; i < old; i++) await p.keyboard.press('Backspace')
  await p.keyboard.type('Tsubasa 1')
  await p.getByRole('button', { name: 'OK', exact: true }).click(); await p.waitForTimeout(500)
  check('renamed', /Tsubasa 1/.test(await p.locator('.booktitle').innerText()))
  await p.screenshot({ path: `/tmp/shots/books-page-${theme}.png` })

  // The loose scan, filed in every way (mockup validated on 2026-12-22).
  await p.getByRole('button', { name: 'Livres' }).click(); await p.waitForTimeout(300)
  await p.getByRole('tab', { name: 'Par jour' }).click(); await p.waitForTimeout(1100) // touched while the page slides away
  check('Par jour: a ribbon on each scan, « T » on the 2 of Tsubasa, « + » on the loose one', (await p.locator('.list .mark').count()) === 3 && (await p.locator('.list .mark.has').count()) === 2 && (await p.locator('.list .sign').allInnerTexts()).sort().join() === '+,T,T')
  await p.screenshot({ path: `/tmp/shots/books-days-${theme}.png` })
  const bookOfLoose = async () => (await all('scans')).find((e) => e.id === loose.id).book ?? null
  // The bookmark: the sheet covers the tab bar, reads and closes entirely.
  const loose = (await all('scans')).find((e) => !e.book)
  const rows = p.locator('section.screen ul.list li .open')
  const texts = await p.locator('section.screen ul.list li .t').allInnerTexts()
  const firstLine = loose.text.split('\n').find((l) => /[\u3040-\u30ff\u3400-\u9fff]/.test(l))
  const at = texts.findIndex((t) => t === firstLine)
  await p.locator('.list .mark').nth(at).click(); await p.waitForTimeout(700)
  await p.screenshot({ path: `/tmp/shots/books-mark-${theme}.png` })
  check('bookmark → « Ranger cette page dans », above the tab bar, « Aucun livre » ticked', (await p.locator('.bottom h2').innerText()) === 'Ranger cette page dans' &&
    (await p.evaluate(() => { const r = document.querySelector('.picker .new').getBoundingClientRect(); return !!document.elementFromPoint(r.x + 20, r.y + r.height / 2)?.closest('.picker') })) &&
    (await p.locator('.picker button[aria-pressed=true]').innerText()).trim() === 'Aucun livre')
  await p.locator('.picker button', { hasText: 'Tsubasa 1' }).click()
  check('the sheet is gone, the app still there', (await closed()) && (await p.locator('.tabbar').count()) === 1)
  check('filed from its bookmark, now filled', (await bookOfLoose()) === book.id && (await p.locator('.list .mark.has').count()) === 3)
  check('its word and kanji followed into the book', both(await letter(), book.id))
  // Swiped down: closes, nothing filed.
  await p.locator('.list .mark').nth(at).click(); await p.waitForTimeout(700)
  await p.evaluate(async () => {
    const el = document.querySelector('.bottom .bar'); const r = el.getBoundingClientRect()
    const fire = (t, y) => { const c = new Touch({ identifier: 1, target: el, clientX: 200, clientY: y }); el.dispatchEvent(new TouchEvent(t, { bubbles: true, cancelable: true, touches: t === 'touchend' ? [] : [c], changedTouches: [c] })) }
    fire('touchstart', r.y + 10)
    for (let i = 1; i <= 8; i++) { fire('touchmove', r.y + 10 + i * 15); await new Promise((f) => setTimeout(f, 16)) }
    fire('touchend', r.y + 130)
  })
  check('swiped down: closed, still in its book', (await closed()) && (await bookOfLoose()) === book.id)
  // Out of the book, from the scan reopened: its button at the top right.
  await rows.nth(at).click(); await p.waitForTimeout(1200)
  check(`scan reopened: its book at the top right (${await sb.innerText()})`, /Tsubasa 1/.test(await sb.innerText()))
  check('✕ and the book do not overlap', await apart())
  await p.screenshot({ path: `/tmp/shots/books-opened-${theme}.png` })
  await sb.click(); await p.waitForTimeout(700)
  await p.screenshot({ path: `/tmp/shots/books-opened-picker-${theme}.png` })
  await p.locator('.picker button', { hasText: 'Aucun livre' }).click()
  check('« Aucun livre » from the scan reopened: « Ranger » again', (await closed()) && (await bookOfLoose()) === null && /Ranger/.test(await sb.innerText()))
  check('its word and kanji left the book, those of the other page stayed', both(await letter(), null) && both(await school(), book.id))
  await p.locator('#close').click(); await p.waitForTimeout(700)
  // « Ajouter des pages » on the book's page.
  await p.getByRole('tab', { name: /Par livre/ }).click(); await p.waitForTimeout(300)
  await p.locator('.books li').first().click(); await p.waitForTimeout(300)
  await p.getByRole('button', { name: 'Ajouter des pages' }).click(); await p.waitForTimeout(700)
  const sheet = p.locator('.bottom')
  check('« Ajouter des pages »: only the loose scan, nothing to add yet', (await sheet.locator('li').count()) === 1 && (await sheet.locator('.add').isDisabled()))
  await sheet.getByRole('button', { name: /Tout cocher/ }).click(); await p.waitForTimeout(150)
  await p.screenshot({ path: `/tmp/shots/books-add-${theme}.png` })
  await sheet.getByRole('button', { name: 'Ajouter 1 page' }).click()
  check(`added (${await p.locator('.note').innerText()})`, (await closed()) && (await bookOfLoose()) === book.id && /1 page ajoutée/.test(await p.locator('.note').innerText()) && /3 pages/.test(await p.locator('.bookinfo .m').innerText()))
  await p.screenshot({ path: `/tmp/shots/books-added-${theme}.png` })
  await p.getByRole('button', { name: 'Ajouter des pages' }).click(); await p.waitForTimeout(700)
  check('no page left: said so', /déjà dans un livre/.test(await sheet.innerText()))
  await sheet.getByRole('button', { name: 'Fermer' }).click(); await closed()
  // « Sélectionner »: two pages at once out of the book, then into it.
  await p.getByRole('button', { name: 'Livres' }).click(); await p.waitForTimeout(300)
  await p.getByRole('tab', { name: 'Par jour' }).click(); await p.waitForTimeout(300)
  const two = async (choice) => {
    await p.getByRole('button', { name: 'Sélectionner' }).click(); await p.waitForTimeout(200)
    await rows.nth(at).click(); await rows.nth((at + 1) % 3).click()
    await p.screenshot({ path: `/tmp/shots/books-select-${theme}.png` })
    await p.getByRole('button', { name: 'Ranger 2 pages dans un livre' }).click(); await p.waitForTimeout(700)
    const title = await p.locator('.bottom h2').innerText()
    await p.locator('.picker button', { hasText: choice }).click(); await closed()
    return title
  }
  check('« Sélectionner » → « Ranger 2 pages »', (await two('Aucun livre')) === 'Ranger ces 2 pages dans' && (await all('scans')).filter((e) => !e.book).length === 2)
  await two('Tsubasa 1')
  sc = await all('scans')
  check('« Ranger »: the loose scan is in the book now', sc.every((e) => e.book === book.id))
  check('every word and kanji with them', both(await letter(), book.id) && both(await school(), book.id))

  // On the book's page a page is taken out of the book, never erased (asked on
  // 2026-12-22), and its words stay in the Carnet; nothing jumps.
  await p.getByRole('tab', { name: /Par livre/ }).click(); await p.waitForTimeout(300)
  await p.locator('.books li').first().click(); await p.waitForTimeout(500)
  const film = (q, prop, click) => p.evaluate(async ([q, prop, click]) => {
    const at = [], size = () => document.querySelector(q)?.getBoundingClientRect()[prop] ?? null
    const b = [...document.querySelectorAll('section.screen button, .erase button')].find((e) => e.textContent.trim() === click)
    const t0 = performance.now()
    b.click()
    while (performance.now() - t0 < 700) { await new Promise(requestAnimationFrame); at.push([performance.now() - t0, size()]) }
    const end = at[at.length - 1][1]
    return Math.round(at.find(([, v]) => v === end)[0])
  }, [q, prop, click])
  const opens = await film('.list .check', 'width', 'Sélectionner')
  check(`« Sélectionner » opens softly (${opens} ms)`, opens > 250 && opens < 550)
  check('no « Supprimer » on the page of a book', (await p.getByRole('button', { name: /^(Tout s|S)upprimer/ }).count()) === 0 && (await p.getByRole('button', { name: 'Ranger dans un autre livre' }).count()) === 1)
  await rows.first().click(); await p.waitForTimeout(300)
  await p.screenshot({ path: `/tmp/shots/books-takeout-${theme}.png` })
  const folds = await film('section.screen ul.list', 'height', 'Retirer 1 page du livre')
  check(`the page leaves the list softly (${folds} ms)`, folds > 250 && folds < 600)
  sc = await all('scans')
  check(`taken out of the book, still in the history (${await p.locator('.note').innerText()})`, sc.length === 3 && sc.filter((e) => !e.book).length === 1 && (await rows.count()) === 2)
  check('its words are still in the Carnet, in no book', (await all('words')).length === 4 && both(await letter(), null) && both(await school(), book.id))
  await p.getByRole('button', { name: 'Ajouter des pages' }).click(); await p.waitForTimeout(700)
  await sheet.getByRole('button', { name: /Tout cocher/ }).click(); await p.waitForTimeout(150)
  await sheet.getByRole('button', { name: 'Ajouter 1 page' }).click(); await closed()

  // Pages filed before words followed them (2026-12-22): caught up once, at
  // the next launch. Then a word had no book nor scan, and a kanji no
  // sentence either.
  const put = (edit) => p.evaluate((edit) => new Promise((res) => {
    const rq = indexedDB.open('shiori1')
    rq.onsuccess = () => {
      const t = rq.result.transaction(['words', 'kanji'], 'readwrite')
      const [w, k] = [t.objectStore('words'), t.objectStore('kanji')]
      if (edit === 'old') {
        w.getAll().onsuccess = (e) => {
          for (const { book: _, scan: __, ...x } of e.target.result) x.context ? w.put(x) : w.delete(x.id)
          const l = e.target.result.find((x) => x.word === '手紙')
          w.put({ ...l, scan: undefined, id: '猫|ねこ', word: '猫', reading: 'ねこ', book: 'another' })
        }
        k.getAll().onsuccess = (e) => { for (const { book: _, context: __, scan: ___, ...x } of e.target.result) k.put(x) }
      } else w.delete('猫|ねこ')
      t.oncomplete = () => { rq.result.close(); res() }
    }
  }), edit)
  await put('old')
  await p.evaluate(() => localStorage.removeItem('shiori1.itemsfiled'))
  check('(books taken off the words, as before)', both(await letter(), null) && both(await school(), null))
  await p.reload()
  await p.waitForFunction(() => localStorage.getItem('shiori1.itemsfiled') === '1', null, { timeout: 15000 })
  check('next launch: words and kanji of the filed pages have their book', both(await letter(), book.id) && both(await school(), book.id))
  check('a word of another book is left alone', (await all('words')).find((w) => w.word === '猫').book === 'another')
  await put('clean')
  await p.reload(); await p.waitForTimeout(800)

  // Carnet: filter by book.
  await p.locator('.tabbar .tab', { hasText: 'Carnet' }).click(); await p.waitForTimeout(500)
  await p.getByRole('button', { name: /^Trier et filtrer/ }).click(); await p.waitForTimeout(600)
  await p.locator('.bottom [role=radio]', { hasText: book.title }).click()
  await p.locator('.bottom .foot .seal').click(); await p.waitForTimeout(500)
  check('Carnet filtered by book: 学校, 友達 and 手紙', (await p.locator('section.screen ul.list li').count()) === 3)
  await p.screenshot({ path: `/tmp/shots/books-carnet-${theme}.png` })

  // Export and import are in Réglages → Mes données (off Historique since 2026-12-22).
  const openSettings = async () => { await p.locator('section.screen button[aria-label="Réglages"]').last().click(); await p.locator('.settings').waitFor(); await p.waitForTimeout(500) }
  const closeSettings = async () => { await p.locator('.settings button[aria-label="Retour"]').click(); await p.locator('.settings').waitFor({ state: 'detached' }) }
  async function importFile(file, wait = /./) {
    await openSettings()
    await p.setInputFiles('.settings input[type=file]', file)
    const said = p.locator('.settings .note[role=status], .settings .note.error').filter({ hasText: wait })
    await said.waitFor({ timeout: 30000 })
    const text = await said.innerText()
    await closeSettings()
    return text
  }
  // Export, delete, import.
  await p.locator('.tabbar .tab', { hasText: 'Historique' }).click(); await p.waitForTimeout(500)
  await openSettings()
  await p.getByRole('button', { name: /Exporter/ }).click()
  const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: /Sans les images/ }).click()])
  const file = `/tmp/books-export-${theme}.json`
  await dl.saveAs(file)
  await closeSettings()
  const j = JSON.parse(fs.readFileSync(file, 'utf8'))
  check('export: the book, scans and word with their book', j.books?.length === 1 && j.scans.every((e) => e.book === book.id) && j.words.length === 3 && j.words.every((w) => w.book === book.id))
  await p.getByRole('tab', { name: /Par livre/ }).click(); await p.waitForTimeout(300)
  await p.locator('.books li').first().click(); await p.waitForTimeout(300)
  await more.click()
  await p.getByRole('button', { name: 'Supprimer le livre', exact: true }).click(); await p.waitForTimeout(500)
  await p.screenshot({ path: `/tmp/shots/books-delete-${theme}.png` })
  await p.locator('.bottom').getByRole('button', { name: 'Supprimer', exact: true }).click(); await p.waitForTimeout(600)
  sc = await all('scans')
  check('book deleted: scans and word stay, without a book', (await all('books')).length === 0 && sc.length === 3 && sc.every((e) => !e.book) && both(await letter(), null) && both(await school(), null))
  const said = await importFile(file, /Importé/)
  check(`import: the book is back (${said})`, (await all('books')).length === 1 && /1 livre/.test(said))
  fs.rmSync(file)
  await b.close()
  console.log(bad ? `FAIL: ${bad} problem(s)` : 'ALL OK')
  process.exit(bad ? 1 : 0)
})()
