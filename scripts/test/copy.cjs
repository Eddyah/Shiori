// Copying a sentence, a word or a kanji (« Copier v1 », option A, chosen by the
// user on 2026-12-22). Usage, after a test build (VITE_TEST=1 npm run build,
// npx vite preview --port 5200) and python3 scripts/test/gen-pages.py /tmp/synth:
//   node scripts/test/copy.cjs http://localhost:5200/ [light]
// The icon of the panel's header copies the active bubble or sentence, never
// the whole page, without furigana, corrected if it was; those of the word and
// kanji sheets, the word and the kanji. The clipboard is read back each time.
// Screenshots in /tmp/shots/copy-*.png: look at them.
const { chromium } = require('playwright')
const URL = process.argv[2]
const theme = process.argv[3] === 'light' ? 'light' : 'dark'
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(72), ok ? 'ok' : 'FAIL') }
;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, hasTouch: true, permissions: ['clipboard-read', 'clipboard-write'] })
  const p = await ctx.newPage()
  p.setDefaultTimeout(10000)
  p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { bad++; console.log('CSP FAIL', m.text()) } })
  p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
  await p.addInitScript((theme) => {
    localStorage.setItem('shiori1.onboarded', '1')
    localStorage.setItem('shiori1.settings', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1, theme }))
  }, theme)
  const shot = (name) => p.screenshot({ path: `/tmp/shots/copy-${name}-${theme}.png` })
  const clip = () => p.evaluate(() => navigator.clipboard.readText())
  const load = async (sel, f) => {
    const prev = await p.evaluate(() => document.getElementById('status').innerText)
    await p.setInputFiles(sel, `/tmp/synth/${f}.jpg`)
    await p.waitForFunction((prev) => { const s = document.getElementById('status').innerText; return /zones/.test(s) && s !== prev }, prev, { timeout: 240000 })
    await p.waitForTimeout(1500)
  }
  const btn = p.locator('#sheet-copy')
  const toast = p.locator('.copied')
  const entry = (n) => p.locator('#sheet-text .entry').nth(n)
  // The header on one line, nothing over anything else, nothing cut.
  const header = () => p.evaluate(() => {
    const all = ['#sheet-title', '#sheet-mode', '#sheet-copy', '#sheet-fix', '#sheet-close'].map((s) => document.querySelector(s)).filter((e) => e.offsetWidth)
    const t = document.querySelector('#sheet-title')
    const r = all.map((e) => e.getBoundingClientRect())
    return all.length >= 4 && r.every((x, i) => !i || r[i - 1].right <= x.left) && r.at(-1).right <= innerWidth && t.scrollWidth <= t.clientWidth
  })

  await p.goto(URL)
  await load('#photo-intro', 'manga1')
  const texts = await p.evaluate(() => window.__bubbles().filter((b) => b.tight).sort((a, b) => a.num - b.num).map((b) => b.text))
  check('panel: the icon, named, left of the pencil', (await btn.getAttribute('aria-label')) === 'Copier la bulle' && (await p.evaluate(() => document.querySelector('#sheet-copy').nextElementSibling.id)) === 'sheet-fix')
  check('nothing added to the list', (await p.locator('#sheet-text button').count()) === 0)
  check('header on one line, title whole', await header())
  await shot('panel')
  await btn.click(); await p.waitForTimeout(350)
  const one = await clip()
  check(`first bubble copied: ${one}`, texts.length > 1 && one === texts[0])
  check('the message says it', (await toast.innerText()).replace(/\s/g, '') === `Copié:${one}`.replace(/\s/g, ''))
  await shot('panel-done')
  await p.waitForTimeout(2900)
  check('the message leaves by itself', (await toast.count()) === 0)
  await entry(1).locator('.line').click(); await p.waitForTimeout(300)
  await btn.click(); await p.waitForTimeout(300)
  check('another bubble touched, then copied', (await clip()) === texts[1])
  await toast.click(); await p.waitForTimeout(500)
  check('touching the message takes it away', (await toast.count()) === 0)

  // Corrected, then copied.
  await p.locator('#sheet-fix').click()
  const dialog = p.locator('.bottom[role=dialog]')
  await dialog.waitFor(); await p.waitForTimeout(500)
  await dialog.locator('.signs button').first().click()
  await dialog.getByLabel('Ou tape le bon').fill('猫'); await p.waitForTimeout(300)
  await dialog.locator('.foot .seal').click(); await dialog.waitFor({ state: 'detached' }); await p.waitForTimeout(500)
  await btn.click(); await p.waitForTimeout(300)
  check('the corrected text is copied', (await clip()) === '猫' + [...texts[1]].slice(1).join(''))

  // Word and kanji sheets.
  await p.locator('#sheet-text .words li').first().click()
  const sheet = p.locator('.sheet[role=dialog]')
  await sheet.waitFor(); await p.waitForTimeout(3000)
  const word = await sheet.locator('h2').first().innerText()
  await shot('word')
  await sheet.getByRole('button', { name: 'Copier le mot' }).click(); await p.waitForTimeout(350)
  check(`word copied: ${word}`, (await clip()) === word)
  await shot('word-done')
  await sheet.locator('.kanji .top').first().click(); await p.waitForTimeout(3000)
  const kanji = [...word].find((c) => /[\u4e00-\u9fff]/.test(c))
  await shot('kanji')
  await sheet.getByRole('button', { name: 'Copier le kanji' }).click(); await p.waitForTimeout(350)
  check(`kanji copied: ${kanji}`, (await clip()) === kanji)

  // Refused by the browser: said, not hidden.
  await p.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('refused')) })
  await sheet.getByRole('button', { name: 'Copier le kanji' }).click(); await p.waitForTimeout(350)
  check('a refused copy is said', /pas marché/.test(await toast.innerText()))
  await p.evaluate(() => { delete navigator.clipboard.writeText })
  await sheet.getByRole('button', { name: 'Fermer' }).click(); await p.waitForTimeout(600)

  // Running text: one sentence, not the page.
  await load('#photo', 'v1')
  const sentences = await p.evaluate(() => window.__sentences().map((s) => s.text))
  check('text mode: named after the sentence', (await btn.getAttribute('aria-label')) === 'Copier la phrase')
  await entry(1).locator('.line').click(); await p.waitForTimeout(300)
  await btn.click(); await p.waitForTimeout(300)
  check(`one sentence out of ${sentences.length}`, sentences.length > 3 && (await clip()) === sentences[1])
  for (const width of [402, 375]) {
    await p.setViewportSize({ width, height: 700 }); await p.waitForTimeout(600)
    check(`${width} pt wide: header on one line`, (await btn.isVisible()) && (await header()))
  }
  await shot('small')
  await b.close()
  console.log(bad ? `FAIL: ${bad} problem(s)` : 'OK')
  process.exitCode = bad ? 1 : 0
})()
