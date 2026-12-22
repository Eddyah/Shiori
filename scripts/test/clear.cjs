// Cross that erases a search (asked 2026-12-22). Usage, after a build
// (npm run build, npx vite preview --port 5200):
//   node scripts/test/clear.cjs http://localhost:5200/ [dark|light]
// Historique, Carnet (Mots, then Kanji): no cross while the field is empty;
// with text, one cross at the right of the field, at least 44 pt wide, over
// no text; touched, the field and the results are back, the cross is gone and
// the field keeps the focus (keyboard open), or stays without it when it had
// none. The same with a Japanese keyboard's text not validated yet (« っhj »
// underlined): it does not come back, and what is typed next is alone.
// Screenshots in /tmp/shots/clear-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2]
const theme = process.argv[3] || 'dark'
let bad = 0
const check = (what, ok, more = '') => { if (!ok) bad++; console.log(what.padEnd(70), ok ? 'ok' : 'FAIL', ok ? '' : more) }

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
  await p.goto(URL)
  await p.evaluate(async () => {
    const c = document.createElement('canvas')
    c.width = 180; c.height = 240
    const pic = await new Promise((r) => c.toBlob(r, 'image/jpeg'))
    const db = await new Promise((res) => { const rq = indexedDB.open('shiori1'); rq.onsuccess = () => res(rq.result) })
    const tx = db.transaction(['scans', 'words', 'kanji'], 'readwrite')
    for (const [i, text] of ['雨が降ってきたね', '私は学校へ行く'].entries()) {
      const at = Date.now() - i * 60000
      tx.objectStore('scans').put({ id: `${at.toString(36)}-t${i}`, at, source: 'photo', kind: 'texte', count: 1, text, image: pic, thumb: pic, w: 180, h: 240, readW: 180, readH: 240, items: [{ text, box: { x: 80, y: 20, width: 20, height: 200 }, confidence: 0.99 }], tokens: [[]] })
    }
    for (const [word, reading, sense] of [['学校', 'がっこう', 'school'], ['雨', 'あめ', 'rain']]) tx.objectStore('words').put({ id: `${word}|${reading}`, word, reading, senses: [sense], level: 5, added: 2 })
    for (const [ch, m] of [['駅', 'station'], ['校', 'school']]) tx.objectStore('kanji').put({ ch, meanings: [m], on: ['エキ'], kun: [], level: 4, added: 3 })
    await new Promise((r) => (tx.oncomplete = r))
    db.close()
  })
  await p.reload()
  const cdp = await ctx.newCDPSession(p)
  const input = p.locator('.search input')
  const cross = p.getByRole('button', { name: 'Effacer la recherche' })
  const rows = p.locator('section.screen ul.list:not(.dict) > li')
  const focused = () => input.evaluate((e) => e === document.activeElement)

  async function screen(name, q) {
    const all = await rows.count()
    check(`${name}: 2 lines, empty field without a cross`, all === 2 && (await cross.count()) === 0, `${all}`)
    await input.tap(); await p.keyboard.insertText(q); await p.waitForTimeout(700)
    check(`${name}: « ${q} » leaves 1 line, cross shown`, (await rows.count()) === 1 && (await cross.count()) === 1, `${await rows.count()}`)
    const at = await p.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect()
      return { field: r('.search'), text: r('.search input'), cross: r('.search .clear') }
    })
    check(`${name}: cross at the right of the field, 44 pt or more, off the text`, at.cross.width >= 44 && at.cross.height >= 44 && Math.abs(at.cross.right - at.field.right) < 1 && at.text.right <= at.cross.left, JSON.stringify(at))
    await p.screenshot({ path: `/tmp/shots/clear-${name}-${theme}.png` })
    await cross.tap(); await p.waitForTimeout(500)
    check(`${name}: touched, everything is back, cross gone, focus kept`, (await input.inputValue()) === '' && (await rows.count()) === all && (await cross.count()) === 0 && (await focused()))

    // Keyboard closed (✓ of the iPhone's bar), then the cross.
    await p.keyboard.insertText(q); await input.evaluate((e) => e.blur()); await p.waitForTimeout(300)
    await cross.tap(); await p.waitForTimeout(300)
    check(`${name}: keyboard closed, it stays closed`, (await input.inputValue()) === '' && !(await focused()) && (await rows.count()) === all)

    // Text being composed, not validated.
    await input.tap()
    await cdp.send('Input.imeSetComposition', { text: 'っhj', selectionStart: 3, selectionEnd: 3 }); await p.waitForTimeout(500)
    check(`${name}: text being composed, cross shown`, (await input.inputValue()) === 'っhj' && (await cross.count()) === 1)
    await cross.tap(); await p.waitForTimeout(600)
    check(`${name}: it is erased and does not come back, focus kept`, (await input.inputValue()) === '' && (await focused()) && (await rows.count()) === all && (await cross.count()) === 0, await input.inputValue())
    await cdp.send('Input.imeSetComposition', { text: 'あ', selectionStart: 1, selectionEnd: 1 })
    await cdp.send('Input.insertText', { text: '雨' }); await p.waitForTimeout(300)
    check(`${name}: what is typed next is alone`, (await input.inputValue()) === '雨', await input.inputValue())
    // A keyboard that hands the erased text over once more, late.
    await cross.tap()
    await input.evaluate((e) => { e.dispatchEvent(new CompositionEvent('compositionstart')); e.value = 'っhj'; e.dispatchEvent(new InputEvent('input', { bubbles: true })) }); await p.waitForTimeout(100)
    await cross.tap()
    await input.evaluate((e) => { e.value = 'っhj'; e.dispatchEvent(new InputEvent('input', { bubbles: true })); e.dispatchEvent(new CompositionEvent('compositionend')) }); await p.waitForTimeout(300)
    check(`${name}: handed over late by the keyboard, erased too`, (await input.inputValue()) === '' && (await cross.count()) === 0, await input.inputValue())
    await input.evaluate((e) => e.blur())
  }

  await p.locator('.tabbar .tab', { hasText: 'Historique' }).click(); await p.waitForTimeout(600)
  await screen('historique', '雨')
  await p.locator('.tabbar .tab', { hasText: 'Carnet' }).click(); await p.waitForTimeout(600)
  await screen('mots', 'school')
  await p.locator('.tabs [role=tab]', { hasText: 'Kanji' }).click(); await p.waitForTimeout(400)
  await screen('kanji', 'school')
  await b.close()
  console.log(bad ? `${bad} FAIL` : 'all ok')
  process.exit(bad ? 1 : 0)
})()
