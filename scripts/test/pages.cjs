// Going back to one's pages (asked by the user on 2026-12-22). Usage, after a
// test build (VITE_TEST=1 npm run build, npx vite preview --port 5200) and
// python3 scripts/test/gen-pages.py /tmp/synth:
//   node scripts/test/pages.cjs http://localhost:5200/ [light]
// « Voir la page » on the sheet of a word or kanji of the Carnet: its page opens
// with the word marked, ✕ goes back to the same sheet and the same list; no
// button on the scanner, for a word not saved, or once the scan is erased.
// Pages of a book swiped sideways (the next one on the right, on the left for a vertical book):
// « Page 2 / 3 », the furigana of the new page, the ends resist, a short swipe,
// a vertical one and a touch taken over by the iPhone go back, no swipe on a
// zoomed image nor on a scan without a book, ✕ goes back to the book.
// « Annuler » for 7 s after taking a word or kanji out of the Carnet: it comes
// back with its mastery, also when « Ajouter » is touched meanwhile.
// Screenshots in /tmp/shots/pages-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2]
const theme = process.argv[3] === 'light' ? 'light' : 'dark'
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(70), ok ? 'ok' : 'FAIL') }
;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, hasTouch: true })
  const p = await ctx.newPage()
  p.setDefaultTimeout(8000)
  p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { bad++; console.log('CSP FAIL', m.text()) } })
  p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
  await p.addInitScript((theme) => {
    localStorage.setItem('shiori1.onboarded', '1')
    if (!localStorage.getItem('shiori1.settings')) localStorage.setItem('shiori1.settings', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1, theme }))
  }, theme)
  const shot = (name) => p.screenshot({ path: `/tmp/shots/pages-${name}-${theme}.png` })
  const all = (store) => p.evaluate((store) => new Promise((res) => {
    const rq = indexedDB.open('shiori1')
    rq.onsuccess = () => { const g = rq.result.transaction(store).objectStore(store).getAll(); g.onsuccess = () => { res(g.result.map(({ image, thumb, ...x }) => x)); rq.result.close() } }
  }), store)
  // Changes the records of a store: the given fields (null: taken off), for
  // one key or all; `gone`: that record erased.
  const edit = (store, fields, only, gone) => p.evaluate(([store, fields, only, gone]) => new Promise((res) => {
    const rq = indexedDB.open('shiori1')
    rq.onsuccess = () => {
      const tx = rq.result.transaction(store, 'readwrite')
      const s = tx.objectStore(store)
      const c = s.openCursor()
      c.onsuccess = () => { const r = c.result; if (!r) return; const v = { ...r.value, ...fields }; for (const k in fields) if (fields[k] === null) delete v[k]; if (r.key === gone) r.delete(); else if (!only || r.key === only) r.update(v); r.continue() }
      tx.oncomplete = () => { rq.result.close(); res() }
    }
  }), [store, fields, only, gone])
  const state = () => p.evaluate(() => ({ ...window.__shiori(), touched: window.__touched(), text: window.__bubbles().map((b) => b.text).join('|'), turn: !document.getElementById('turn').hidden, tf: document.getElementById('still').style.transform }))
  const pill = async () => (await p.locator('#topbar .pill').innerText()).trim()
  const sheet = p.locator('.sheet[role=dialog]')
  const tabbar = (name) => p.locator('.tabbar .tab', { hasText: name }).click()

  // Real touches (CDP), a few moves then let go; `hold`: without letting go.
  // Their times are given, so that a busy machine does not slow the finger.
  const cdp = await ctx.newCDPSession(p)
  const touch = (type, pts, timestamp) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })), timestamp })
  async function swipe(dx, dy = 0, { step = 16, hold = false, x = 215, y = 300 } = {}) {
    const t0 = Date.now() / 1000
    await touch('touchStart', [[x, y]], t0)
    for (let i = 1; i <= 8; i++) { await touch('touchMove', [[x + (dx * i) / 8, y + (dy * i) / 8]], t0 + (i * step) / 1000); await p.waitForTimeout(step) }
    if (hold) return
    await touch('touchEnd', [], t0 + (8 * step + (step > 30 ? 120 : 10)) / 1000)
    await p.waitForTimeout(600)
  }

  // Three pages, a word and its kanji saved from the first one.
  await p.goto(URL)
  const pages = [['#photo-intro', 'sparse'], ['#photo', 'manga1'], ['#photo', 'h2']]
  for (const [i, [input, name]] of pages.entries()) {
    await p.setInputFiles(input, `/tmp/synth/${name}.jpg`)
    for (let k = 0; k < 600 && (await all('scans')).length <= i; k++) await p.waitForTimeout(200)
    await p.waitForTimeout(600)
    if (i) continue
    const m = await p.evaluate(() => window.__bubbles().flatMap((b) => b.members.map((m) => ({ ...m, vertical: b.vertical }))).find((m) => m.text.includes('学')))
    const at = ([...m.text].indexOf('学') + 0.5) / m.n
    await p.mouse.click(m.r.x + m.r.w * (m.vertical ? 0.5 : at), m.r.y + m.r.h * (m.vertical ? at : 0.5))
    await p.waitForSelector('.sheet[role=dialog], .words li:has-text("学")'); await p.waitForTimeout(800)
    if (!(await sheet.count())) await p.locator('.words li', { hasText: '学' }).first().click()
    await sheet.waitFor(); await p.waitForTimeout(800)
    await p.getByRole('button', { name: 'Ajouter au carnet' }).click()
    await p.getByRole('button', { name: 'Ajouter 学 au carnet' }).click(); await p.waitForTimeout(400)
    check('on the scanner: no « Voir la page »', (await p.getByRole('button', { name: 'Voir la page' }).count()) === 0)
    await p.locator('.sheet button[aria-label="Fermer"]').click(); await p.waitForTimeout(500)
  }
  const scans = (await all('scans')).sort((a, b) => a.at - b.at)
  check(`3 pages in the history, 1 word, 1 kanji`, scans.length === 3 && (await all('words')).length === 1 && (await all('kanji')).length === 1)
  // All three in one book, with a mastery for the word and the kanji.
  await p.evaluate(() => new Promise((res) => { const rq = indexedDB.open('shiori1'); rq.onsuccess = () => { const tx = rq.result.transaction('books', 'readwrite'); tx.objectStore('books').put({ id: 'bk', title: 'Tsubasa', created: 1, look: 1 }); tx.oncomplete = () => { rq.result.close(); res() } } }))
  await edit('scans', { book: 'bk' })
  await edit('words', { book: 'bk', quiz: { reading: [1, 1], meaning: [1, 1] } })
  await edit('kanji', { book: 'bk', quiz: { on: [1], meaning: [1] } })
  await p.reload(); await p.waitForTimeout(800)
  const word = (await all('words'))[0]
  const texts = scans.map((e) => e.text)

  // ---- « Voir la page »
  await tabbar('Carnet'); await p.waitForTimeout(500)
  await p.locator('.search input').fill('school'); await p.waitForTimeout(700)
  await p.locator('.list button', { hasText: word.word }).first().click(); await sheet.waitFor(); await p.waitForTimeout(600)
  const see = p.getByRole('button', { name: 'Voir la page' })
  check(`sheet of ${word.word}: « Voir la page »`, (await see.count()) === 1)
  await shot('sheet')
  await see.click(); await p.waitForTimeout(1000)
  let s = await state()
  check(`its page opens, ${word.word} marked (${JSON.stringify(s.touched)})`, s.mode === 'photo' && s.scene && !!s.touched && s.touched.id === word.id && texts[0].includes(s.touched.text))
  check(`« Page 1 / 3 » (${await pill()}), ✕ « revenir au carnet »`, (await pill()) === 'Page 1 / 3' && /carnet/.test(await p.locator('#close').getAttribute('aria-label')))
  await shot('word')
  await p.locator('#close').click(); await p.waitForTimeout(900)
  check('✕: back on the sheet of the word, same search', (await sheet.locator('h2').first().innerText()) === word.word && (await p.locator('.search input').inputValue()) === 'school')
  await p.locator('.sheet button[aria-label="Fermer"]').click(); await p.waitForTimeout(500)
  await p.locator('.search input').fill(''); await p.getByRole('tab', { name: /Kanji/ }).click(); await p.waitForTimeout(300)
  await p.locator('.list button').first().click(); await sheet.waitFor(); await p.waitForTimeout(700)
  await see.click(); await p.waitForTimeout(900)
  s = await state()
  check(`sheet of 学: its page, 学 marked`, s.mode === 'photo' && !!s.touched && [...s.touched.text][s.touched.from] === '学')
  await p.locator('#close').click(); await p.waitForTimeout(900)
  check('✕: back on the kanji sheet, Kanji tab', (await p.locator('.sheet[aria-label="Fiche du kanji"]').count()) === 1 && (await p.getByRole('tab', { name: /Kanji/ }).getAttribute('aria-selected')) === 'true')

  // ---- « Annuler » after taking out
  const undo = p.locator('.undo')
  await p.getByRole('button', { name: '学 est dans le carnet' }).click(); await p.waitForTimeout(500)
  check(`kanji taken out: « ${(await undo.innerText()).replace(/\s+/g, ' ')} »`, (await all('kanji')).length === 0 && /学 retiré du carnet/.test(await undo.innerText()))
  await shot('undo-sheet')
  await undo.getByRole('button').click(); await p.waitForTimeout(500)
  let k = (await all('kanji'))[0]
  check('« Annuler »: it is back with its mastery, page and book', k?.quiz?.on?.length === 1 && k.book === 'bk' && k.scan === scans[0].id && (await undo.count()) === 0)
  await p.locator('.sheet button[aria-label="Fermer"]').click(); await p.waitForTimeout(500)
  await p.getByRole('tab', { name: /Mots/ }).click(); await p.waitForTimeout(300)
  const openWord = async () => { await p.locator('.list button').first().click(); await sheet.waitFor(); await p.waitForTimeout(600) }
  await openWord()
  const inIt = p.getByRole('button', { name: 'Dans le carnet', exact: true })
  await inIt.click(); await p.waitForTimeout(300)
  check('word taken out', (await all('words')).length === 0 && (await see.count()) === 0)
  await p.getByRole('button', { name: 'Ajouter au carnet' }).click(); await p.waitForTimeout(500)
  check('added again at once: the same entry, mastery kept, no more « Annuler »', JSON.stringify((await all('words'))[0]) === JSON.stringify(word) && (await undo.count()) === 0)
  await inIt.click(); await p.getByRole('button', { name: '学 est dans le carnet' }).click(); await p.waitForTimeout(500)
  check('word and kanji taken out in a row: « 2 retirés du carnet »', /2 retirés du carnet/.test(await undo.innerText()))
  await p.locator('.sheet button[aria-label="Fermer"]').click(); await p.waitForTimeout(500)
  check('« Annuler » still there once the sheet is closed', (await undo.count()) === 1)
  await shot('undo-list')
  await undo.getByRole('button').click(); await p.waitForTimeout(500)
  check('both back', (await all('words'))[0]?.quiz?.meaning?.length === 2 && (await all('kanji')).length === 1)
  await openWord(); await inIt.click(); await p.waitForTimeout(6000)
  const at6 = await undo.count()
  await p.waitForTimeout(1900)
  check('left alone: still there after 6 s, gone after 7 s, the word too', at6 === 1 && (await undo.count()) === 0 && (await all('words')).length === 0)
  await p.locator('.sheet button[aria-label="Fermer"]').click(); await p.waitForTimeout(400)

  // ---- Swiping the pages of the book
  await tabbar('Historique'); await p.waitForTimeout(500)
  await p.getByRole('tab', { name: /Par livre/ }).click(); await p.waitForTimeout(400)
  await p.locator('.books li').first().click(); await p.waitForTimeout(500)
  await p.locator('section.screen .list .open').nth(1).click(); await p.waitForTimeout(900)
  const same = async (i) => { const t = (await state()).text.replace(/\s/g, ''); return !!t && texts[i].split('\n').some((l) => l.length > 3 && t.includes(l.replace(/\s/g, ''))) }
  check(`page 2 of the book (${await pill()})`, (await pill()) === 'Page 2 / 3' && (await same(1)))
  // Vertical text: the finger goes right for the next page; else left.
  const vertical = (list) => list.flatMap((e) => e.items).reduce((n, i) => n + (i.text.length < 3 ? 0 : i.box.height > i.box.width ? i.text.length : -i.text.length), 0)
  const next = vertical(scans) > 0 ? 260 : -260
  check('these 3 pages are mostly horizontal, the manga page alone vertical', next < 0 && vertical([scans[1]]) > 0)
  await swipe(next, 0, { hold: true }); await p.waitForTimeout(200)
  s = await state()
  check(`the page follows the finger, the next one beside it (${s.tf})`, s.turn && Math.abs(parseFloat(s.tf.slice(10)) - next) < 45)
  await shot('swiping')
  await touch('touchEnd', []); await p.waitForTimeout(700)
  s = await state()
  check(`let go: page 3 (${await pill()}), its furigana, all in place`, (await pill()) === 'Page 3 / 3' && (await same(2)) && !s.turn && s.tf === '')
  await shot('turned')
  await swipe(next)
  check('last page: it resists and comes back', (await pill()) === 'Page 3 / 3' && (await state()).tf === '')
  await swipe(-next / 2.6, 0, { step: 12 })
  check('a quick flick is enough', (await pill()) === 'Page 2 / 3')
  await swipe(-next / 4, 0, { step: 60 })
  check('slow and short: same page', (await pill()) === 'Page 2 / 3' && (await state()).tf === '')
  await swipe(40, 300)
  check('vertical: nothing', (await pill()) === 'Page 2 / 3' && (await state()).tf === '')
  await swipe(next, 0, { hold: true }); await touch('touchCancel', []); await p.waitForTimeout(600)
  check('touch taken over by the iPhone: nothing stays halfway', !(await state()).turn && (await state()).tf === '')
  if ((await pill()) !== 'Page 2 / 3') await swipe(-next)
  // Two fingers during a swipe: a pinch; zoomed, one finger moves the image.
  await touch('touchStart', [[150, 400], [280, 400]])
  for (let i = 1; i <= 6; i++) { await touch('touchMove', [[150 - i * 12, 400], [280 + i * 12, 400]]); await p.waitForTimeout(16) }
  await touch('touchEnd', []); await p.waitForTimeout(500)
  const z = (await state()).still
  await swipe(next / 2)
  s = await state()
  check(`zoomed ×${z.s.toFixed(1)}: one finger moves the image, same page`, z.s > 1.5 && s.still.x !== z.x && s.still.s === z.s && (await pill()) === 'Page 2 / 3' && s.tf === '')
  // ✕ in the middle of a turn.
  await touch('touchStart', [[215, 300]]); await touch('touchEnd', []); await p.waitForTimeout(120); await touch('touchStart', [[215, 300]]); await touch('touchEnd', []); await p.waitForTimeout(600)
  check('double tap: whole page again', (await state()).still.s === 1)
  if (await sheet.count()) { await p.locator('.sheet button[aria-label="Fermer"]').click(); await p.waitForTimeout(500) }
  await swipe(next, 0, { hold: true }); await touch('touchEnd', [])
  await p.locator('#close').click({ force: true }); await p.waitForTimeout(900)
  check('✕ during a turn: back on the page of the book', (await p.locator('.booktitle').innerText()) === 'Tsubasa' && (await state()).mode === 'off' && !(await state()).turn)

  // ---- A page without a book; a scan erased.
  await edit('scans', { book: null }, scans[2].id, scans[0].id)
  // Two manga pages: a book read from right to left.
  await p.evaluate((id) => new Promise((res) => { const rq = indexedDB.open('shiori1'); rq.onsuccess = () => { const s = rq.result.transaction('scans', 'readwrite').objectStore('scans'); const g = s.get(id); g.onsuccess = () => { s.put({ ...g.result, id: (g.result.at + 5).toString(36) + '-copy', at: g.result.at + 5 }).onsuccess = () => { rq.result.close(); res() } } } }), scans[1].id)
  await p.reload(); await p.waitForTimeout(800)
  await tabbar('Historique'); await p.waitForTimeout(500)
  await p.locator('section.screen .list .open').nth(2).click(); await p.waitForTimeout(900)
  const p1 = await pill()
  await swipe(-260); const p2 = await pill()
  await swipe(260); const p3 = await pill()
  check(`vertical book: the next page is on the left (${[p1, p2, p3]})`, p1 === 'Page 1 / 2' && p2 === p1 && p3 === 'Page 2 / 2')
  await p.locator('#close').click(); await p.waitForTimeout(700)
  await p.locator('section.screen .list .open').first().click(); await p.waitForTimeout(900)
  await swipe(next)
  check(`without a book: « ${await pill()} », no swipe`, (await pill()) === 'Historique' && (await state()).tf === '' && (await same(2)))
  await p.locator('#close').click(); await p.waitForTimeout(700)
  await tabbar('Carnet'); await p.waitForTimeout(500)
  await p.getByRole('tab', { name: /Kanji/ }).click(); await p.waitForTimeout(300)
  await p.locator('.list button').first().click(); await sheet.waitFor(); await p.waitForTimeout(700)
  check('scan erased: no « Voir la page »', (await see.count()) === 0)
  await b.close()
  console.log(bad ? `${bad} FAIL` : 'all ok')
  process.exit(bad ? 1 : 0)
})().catch((e) => { console.log('FAIL', e.message); process.exit(1) })
