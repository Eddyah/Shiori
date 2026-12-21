// Hiding what the user masters (asked 2026-12-21). Usage, after a test build
// (VITE_TEST=1 npm run build, npx vite preview --port 5200) and
// python3 scripts/test/gen-pages.py /tmp/synth:
//   node scripts/test/mastered.cjs http://localhost:5200/
// Carnet seeded with quiz results: 駅前 (100 %), 学校 (30 %), kanji 会 (100 %).
// Settings off: every furigana and every panel word as before. Then, in
// Réglages, « Masquer les furigana maîtrisés » and « Retirer les mots maîtrisés de la liste » (formerly « Pas de furigana… » / « Retirer du
// panneau les mots que je maîtrise » at 80 %; the scan reopened from the
// history: no furigana on 駅前 nor on 会 (image and panel text), 学校 keeps
// them; 駅前 left out of the panel's word list, 学校 still there. At 100 %
// 駅前 stays hidden; 学校 never. Screenshots in /tmp/shots/ms-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2]
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(64), ok ? 'ok' : 'FAIL') }
;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, hasTouch: true })
  const p = await ctx.newPage()
  await p.addInitScript(() => localStorage.setItem('shiori1.onboarded', '1')) // skip the first-launch presentation
  p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { bad++; console.log('CSP FAIL', m.text()) } })
  p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
  await p.addInitScript(() => {
    if (!localStorage.getItem('shiori1.settings')) localStorage.setItem('shiori1.settings', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1, theme: 'dark' }))
  })
  await p.goto(URL)
  await p.evaluate(async () => {
    const db = await new Promise((res) => {
      const rq = indexedDB.open('shiori1', 3)
      rq.onupgradeneeded = () => { rq.result.createObjectStore('words', { keyPath: 'id' }); rq.result.createObjectStore('kanji', { keyPath: 'ch' }); rq.result.createObjectStore('scans', { keyPath: 'id' }); rq.result.createObjectStore('books', { keyPath: 'id' }) }
      rq.onsuccess = () => res(rq.result)
    })
    const tx = db.transaction(['words', 'kanji'], 'readwrite')
    tx.objectStore('words').put({ id: '駅前|えきまえ', word: '駅前', reading: 'えきまえ', senses: ['in front of the station'], level: null, added: 1, quiz: { reading: [1, 1, 1], meaning: [1, 1] } })
    tx.objectStore('words').put({ id: '学校|がっこう', word: '学校', reading: 'がっこう', senses: ['school'], level: 5, added: 2, quiz: { reading: [1, 0], meaning: [0, 0, 1] } })
    tx.objectStore('kanji').put({ ch: '会', meanings: ['meeting', 'meet'], on: ['カイ'], kun: ['あ.う'], level: 5, added: 3, quiz: { on: [1], kun: [1], meaning: [1] } })
    await new Promise((r) => (tx.oncomplete = r))
    db.close()
  })
  await p.reload()
  const prev = await p.evaluate(() => document.getElementById('status').innerText)
  await p.setInputFiles('#photo-intro', '/tmp/synth/sparse.jpg')
  await p.waitForFunction((prev) => { const s = document.getElementById('status').innerText; return /zones/.test(s) && s !== prev }, prev, { timeout: 240000 })
  await p.waitForTimeout(1500)

  // Furigana on the image: the kanji groups that get some.
  const rubyOn = () => p.evaluate(() => window.__bubbles().flatMap((b) => b.members.flatMap((m) => m.segs.map((s) => [...m.text].slice(s.from, s.from + s.len).join('')))))
  // The panel for the 学 column: its text's ruby and its word list.
  async function panel() {
    const m = await p.evaluate(() => window.__bubbles().flatMap((b) => b.members).find((m) => m.text.includes('学')))
    const ov = await p.evaluate(() => { const r = document.getElementById('overlay').getBoundingClientRect(); return [r.x, r.y] })
    const k = [...m.text].indexOf('学')
    await p.mouse.click(ov[0] + m.r.x + m.r.w / 2, ov[1] + m.r.y + (m.r.h / m.n) * (k + 0.5))
    await p.waitForSelector('.sheet[role=dialog]', { timeout: 10000 })
    await p.waitForTimeout(1200)
    await p.locator('.sheet button[aria-label="Fermer"]').click()
    await p.waitForTimeout(500)
    return p.evaluate(() => ({
      ruby: [...document.querySelectorAll('#sheet-text ruby')].map((r) => r.firstChild.textContent),
      words: [...document.querySelectorAll('#sheet-text .words li[data-id]')].map((li) => li.dataset.id),
    }))
  }
  // Both columns go to the panel through the sparse page's two bubbles: open each.
  const segs0 = await rubyOn()
  check(`off: 駅前, 会, 学校 with furigana on the image ${JSON.stringify(segs0)}`, ['駅前', '会', '学校'].every((t) => segs0.includes(t)))
  const p0 = await panel()
  check(`off: 学校 in the panel ${JSON.stringify(p0)}`, p0.ruby.includes('学校') && p0.words.includes('学校|がっこう'))
  await p.screenshot({ path: '/tmp/shots/ms-off.png' })

  // Réglages: both settings on, at 80 %.
  await p.locator('#close').click(); await p.waitForTimeout(600)
  await p.locator('.tabbar .tab', { hasText: 'Carnet' }).click(); await p.waitForTimeout(500)
  await p.getByRole('button', { name: 'Réglages' }).click(); await p.waitForTimeout(500)
  const ruby = p.getByRole('switch', { name: /Masquer les furigana maîtrisés/ })
  const words = p.getByRole('switch', { name: /Retirer les mots maîtrisés de la liste/ })
  const on = async (l) => (await l.getAttribute('aria-checked')) === 'true'
  check('Réglages: both settings, off by default', (await ruby.count()) === 1 && (await words.count()) === 1 && !(await on(ruby)) && !(await on(words)))
  check('Réglages: no threshold shown while off', (await p.locator('.settings output').count()) === 0)
  await ruby.click(); await words.click(); await p.waitForTimeout(300)
  const out = p.locator('.settings .at output')
  check(`Réglages: one threshold each (${await out.count()}), 80 % by default`, (await out.count()) === 2 && (await out.nth(0).innerText()) === '80 %' && (await out.nth(1).innerText()) === '80 %')
  // Steppers: + and − by 10, the two thresholds independent, 100 % at most.
  await p.getByRole('button', { name: 'Monter le seuil (furigana)' }).click()
  await p.getByRole('button', { name: 'Monter le seuil (furigana)' }).click()
  const up = p.getByRole('button', { name: 'Monter le seuil (furigana)' })
  const st0 = await p.evaluate(() => JSON.parse(localStorage.getItem('shiori1.settings')))
  check(`Réglages: stepper 80 → 100 %, + then disabled, list still 80 % (${st0.hideMasteredRubyAt}/${st0.hideMasteredWordsAt})`, st0.hideMasteredRubyAt === 100 && st0.hideMasteredWordsAt === 80 && (await up.isDisabled()))
  await p.getByRole('button', { name: 'Baisser le seuil (furigana)' }).click()
  await p.getByRole('button', { name: 'Baisser le seuil (furigana)' }).click()
  await p.screenshot({ path: '/tmp/shots/ms-settings.png' })
  await p.getByRole('button', { name: 'Retour', exact: true }).click(); await p.waitForTimeout(500)

  // The scan reopened from the history, laid out with the new settings.
  const reopen = async () => {
    await p.locator('.tabbar .tab', { hasText: 'Historique' }).click(); await p.waitForTimeout(600)
    await p.locator('.list li button, .scans li button, li.scan button').first().click()
    await p.waitForTimeout(2000)
  }
  await reopen()
  const segs1 = await rubyOn()
  check(`on 80 %: no furigana on 駅前 nor 会 ${JSON.stringify(segs1)}`, !segs1.includes('駅前') && !segs1.includes('会'))
  check('on 80 %: 学校 (30 %) keeps them', segs1.includes('学校'))
  const p1 = await panel()
  check(`on 80 %: panel text without 駅前 / 会 furigana ${JSON.stringify(p1.ruby)}`, !p1.ruby.includes('駅前') && !p1.ruby.includes('会') && p1.ruby.includes('学校'))
  await p.screenshot({ path: '/tmp/shots/ms-on.png' })
  // 駅前 is in the other column: its panel list.
  const m2 = await p.evaluate(() => window.__bubbles().flatMap((b) => b.members).find((m) => m.text.includes('友')))
  const ov = await p.evaluate(() => { const r = document.getElementById('overlay').getBoundingClientRect(); return [r.x, r.y] })
  const k = [...m2.text].indexOf('友')
  await p.mouse.click(ov[0] + m2.r.x + m2.r.w / 2, ov[1] + m2.r.y + (m2.r.h / m2.n) * (k + 0.5))
  await p.waitForSelector('.sheet[role=dialog]', { timeout: 10000 }); await p.waitForTimeout(1200)
  await p.locator('.sheet button[aria-label="Fermer"]').click(); await p.waitForTimeout(500)
  const list2 = await p.evaluate(() => [...document.querySelectorAll('#sheet-text .words li[data-id]')].map((li) => li.dataset.id))
  const ruby2 = await p.evaluate(() => [...document.querySelectorAll('#sheet-text ruby')].map((r) => r.firstChild.textContent))
  check(`on 80 %: its panel text, 友達 only ${JSON.stringify(ruby2)}`, ruby2.includes('友達') && !ruby2.includes('駅前') && !ruby2.includes('会'))
  check(`on 80 %: 駅前 left out of the word list ${JSON.stringify(list2)}`, !list2.includes('駅前|えきまえ') && list2.some((id) => id.startsWith('友達')))
  await p.screenshot({ path: '/tmp/shots/ms-list.png' })
  // Still tappable: touching 駅 opens its sheet.
  const m3 = await p.evaluate(() => window.__bubbles().flatMap((b) => b.members).find((m) => m.text.startsWith('駅')))
  await p.mouse.click(ov[0] + m3.r.x + m3.r.w / 2, ov[1] + m3.r.y + (m3.r.h / m3.n) * 0.5)
  await p.waitForTimeout(1200)
  const head = await p.locator('.sheet .scroll').innerText().catch(() => '')
  check('on: 駅 without furigana still opens its word sheet', /駅前/.test(head))
  await p.locator('.sheet button[aria-label="Fermer"]').click().catch(() => {})
  await p.waitForTimeout(400)

  // Settings kept after a reload; switching off brings everything back.
  await p.reload(); await p.waitForTimeout(800)
  const st = await p.evaluate(() => JSON.parse(localStorage.getItem('shiori1.settings')))
  check('settings kept after a reload', st.hideMasteredRuby === true && st.hideMasteredWords === true && st.hideMasteredRubyAt === 80)
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('shiori1.settings')); s.hideMasteredRuby = false; s.hideMasteredWords = false; localStorage.setItem('shiori1.settings', JSON.stringify(s)) })
  await p.reload(); await p.waitForTimeout(800)
  await reopen()
  const segs2 = await rubyOn()
  check(`off again: furigana back on 駅前 and 会 ${JSON.stringify(segs2)}`, segs2.includes('駅前') && segs2.includes('会'))
  await b.close()
  console.log(bad ? `FAIL: ${bad} problem(s)` : 'ALL OK')
  process.exit(bad ? 1 : 0)
})()
