// Carnet search (asked 2026-12-21). Usage, after a test build
// (VITE_TEST=1 npm run build, npx vite preview --port 5200):
//   node scripts/test/search.cjs http://localhost:5200/ [light]
// Needs public/jmdict/ (with r/ and en/) at build time: the CI makes it;
// locally, copy the word shards from the live site and run
// writeSearchIndex (build-jmdict.mjs) on them.
// Carnet seeded with 学校 and the kanji 駅. Two sections, « Dans ton carnet »
// then « Dans le dictionnaire »: 学 (spelling), がっこう and « gakkou »
// (reading, romaji shown as kana), « school » (English, 学校 in the carnet,
// 高校… in the dictionary, nothing twice), « eat » (食べる first), a word not
// in the carnet opens its sheet and can be added. Kanji tab: 駅 in the carnet,
// 猫 typed opens its kanji sheet. Screenshots in /tmp/shots/search-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2]
const theme = process.argv[3] === 'light' ? 'light' : 'dark'
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(70), ok ? 'ok' : 'FAIL') }
;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, hasTouch: true })
  const p = await ctx.newPage()
  await p.addInitScript(() => localStorage.setItem('shiori1.onboarded', '1')) // skip the first-launch presentation
  p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { bad++; console.log('CSP FAIL', m.text()) } })
  p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
  await p.addInitScript((theme) => {
    if (!localStorage.getItem('shiori1.settings')) localStorage.setItem('shiori1.settings', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1, theme }))
  }, theme)
  await p.goto(URL)
  await p.evaluate(async () => {
    const db = await new Promise((res) => {
      const rq = indexedDB.open('shiori1')
      rq.onsuccess = () => res(rq.result)
    })
    const tx = db.transaction(['words', 'kanji'], 'readwrite')
    tx.objectStore('words').put({ id: '学校|がっこう', word: '学校', reading: 'がっこう', senses: ['school'], level: 5, added: 2 })
    tx.objectStore('kanji').put({ ch: '駅', meanings: ['station'], on: ['エキ'], kun: [], level: 4, added: 3 })
    await new Promise((r) => (tx.oncomplete = r))
    db.close()
  })
  await p.reload()
  await p.locator('.tabbar .tab', { hasText: 'Carnet' }).click(); await p.waitForTimeout(500)
  const input = p.locator('.search input')
  async function search(text) {
    // Emptied first: the previous results stay listed until the new ones come.
    await input.fill(''); await p.waitForTimeout(100)
    await input.fill(text); await p.waitForTimeout(50)
    await p.waitForFunction(() => !/Recherche…/.test(document.querySelector('section.screen')?.innerText ?? ''), null, { timeout: 15000 })
    await p.waitForTimeout(500)
    return p.evaluate(() => {
      const secs = [...document.querySelectorAll('section.screen .sec .lbl')].map((e) => e.textContent)
      const lists = [...document.querySelectorAll('section.screen ul.list')]
      const rows = (ul) => (ul ? [...ul.querySelectorAll('li')].map((li) => (li.querySelector('.w')?.textContent ?? '') + '|' + (li.querySelector('.r')?.textContent ?? '')) : [])
      return {
        secs,
        mine: rows(lists.find((l) => !l.classList.contains('dict'))),
        dict: rows(lists.find((l) => l.classList.contains('dict'))),
        hint: document.querySelector('section.screen .hint')?.textContent ?? '',
      }
    })
  }

  let r = await search('学')
  check(`学: two sections ${JSON.stringify(r.secs)}`, r.secs.join() === 'Dans ton carnet,Dans le dictionnaire')
  check(`学: 学校 in the carnet ${JSON.stringify(r.mine)}`, r.mine.includes('学校|がっこう'))
  check(`学: dictionary words starting with 学, not 学校 again ${JSON.stringify(r.dict.slice(0, 5))}`, r.dict.length > 3 && r.dict.every((x) => x.startsWith('学')) && !r.dict.includes('学校|がっこう'))
  r = await search('がっこう')
  check(`がっこう: 学校 in the carnet ${JSON.stringify(r.mine)} ${JSON.stringify(r.dict.slice(0, 3))}`, r.mine.includes('学校|がっこう') && !r.dict.includes('学校|がっこう'))
  r = await search('gakkou')
  check(`gakkou: shown as がっこう, 学校 in the carnet (${r.hint})`, /がっこう/.test(r.hint) && r.mine.includes('学校|がっこう'))
  r = await search('ガッコウ')
  check('ガッコウ (katakana): 学校 in the carnet', r.mine.includes('学校|がっこう'))
  r = await search('school')
  check(`school: 学校 in the carnet, others in the dictionary ${JSON.stringify(r.dict.slice(0, 4))}`, r.mine.includes('学校|がっこう') && r.dict.length > 3 && !r.dict.includes('学校|がっこう'))
  await p.screenshot({ path: `/tmp/shots/search-school-${theme}.png` })
  r = await search('eat')
  check(`eat: 食べる first ${JSON.stringify(r.dict.slice(0, 3))}`, r.dict[0] === '食べる|たべる')
  check('eat: nothing in the carnet', r.mine.length === 0)
  r = await search('taberu')
  check(`taberu: 食べる found by its reading ${JSON.stringify(r.dict.slice(0, 3))}`, r.dict[0] === '食べる|たべる')
  r = await search('zzqx')
  check('zzqx: « Aucun autre mot trouvé »', r.dict.length === 0 && /Aucun autre mot trouvé/.test(await p.locator('section.screen').innerText()))

  // A dictionary word opens its sheet and can be added.
  await search('eat')
  await p.locator('ul.dict li button').first().click()
  await p.waitForSelector('.sheet[role=dialog]', { timeout: 10000 }); await p.waitForTimeout(800)
  const head = await p.locator('.sheet .scroll').innerText()
  check('食べる: its sheet, with its meaning', /食べる/.test(head) && /to eat/.test(head))
  await p.getByRole('button', { name: 'Ajouter au carnet' }).click(); await p.waitForTimeout(400)
  check('食べる: added from the sheet', await p.getByRole('button', { name: 'Dans le carnet' }).isVisible())
  await p.screenshot({ path: `/tmp/shots/search-sheet-${theme}.png` })
  await p.locator('.sheet button[aria-label="Fermer"]').click(); await p.waitForTimeout(600)
  r = await search('eat')
  check(`eat: 食べる now in the carnet, out of the dictionary list ${JSON.stringify(r.mine)}`, r.mine.includes('食べる|たべる') && !r.dict.includes('食べる|たべる'))

  // Kanji tab.
  await input.fill('')
  await p.getByRole('tab', { name: /Kanji/ }).click(); await p.waitForTimeout(300)
  await input.fill('駅猫'); await p.waitForTimeout(1200)
  const k = await p.evaluate(() => ({
    secs: [...document.querySelectorAll('section.screen .sec .lbl')].map((e) => e.textContent),
    dict: [...document.querySelectorAll('section.screen ul.dict li')].map((li) => li.innerText.replace(/\s+/g, ' ')),
  }))
  check(`Kanji: 駅 in the carnet, 猫 in the dictionary ${JSON.stringify(k)}`, k.secs.join() === 'Dans ton carnet,Dans le dictionnaire' && k.dict.length === 1 && /cat/.test(k.dict[0]))
  await p.screenshot({ path: `/tmp/shots/search-kanji-${theme}.png` })
  await p.locator('ul.dict li button').first().click()
  await p.waitForSelector('.sheet[role=dialog]', { timeout: 10000 }); await p.waitForTimeout(800)
  check('猫: its kanji sheet', /猫/.test(await p.locator('.sheet').innerText()) && /ORDRE DES TRAITS|Ordre des traits/i.test(await p.locator('.sheet').innerText()))
  await b.close()
  console.log(bad ? `FAIL: ${bad} problem(s)` : 'ALL OK')
  process.exit(bad ? 1 : 0)
})()
