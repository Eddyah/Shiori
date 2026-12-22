// « Vu dans 3 pages » (mockup « Pages d'un mot v1 », option A, chosen by the
// user on 2026-12-22). Usage, after a test build (VITE_TEST=1 npm run build, npx
// vite preview --port 5200):
//   node scripts/test/seen.cjs http://localhost:5200/ [light]
// Pages made here and put straight into the history, with the words the reading
// would have found: a word on several pages, conjugated, cut by the end of a
// column, in a running text, written the same with another reading, its signs on
// a page without the word. The button and its count, the list (page it was added
// from first, sentence, book, page number, by book beyond 6), a page opened on
// its bubble with the word marked, ✕ back to the same place of the list, a page
// erased. Then the time taken with 200 pages.
// Screenshots in /tmp/shots/seen-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2]
const theme = process.argv[3] === 'light' ? 'light' : 'dark'
let bad = 0
const check = (what, ok, more = '') => { if (!ok) bad++; console.log(what.padEnd(74), ok ? 'ok' : `FAIL ${more}`) }

// A column: words separated by blanks, « written:reading:dictionary form ».
const FILL = ['そう です ね', '静か:しずか な 夜:よる だ']
// Columns of the same length: a shorter one would end the paragraph.
const PROSE = ['窓:まど の 外:そと は 暗く:くらく:暗い 、 駅:えき の 灯り:あかり だけ が', '見え:みえ:見える た 。 その 夜:よる 二人:ふたり は 小さな:ちいさな 約:やく', '束:たば を し た 。 古い:ふるい 本:ほん を 閉じ:とじ:閉じる て から',
  '彼女:かのじょ は 少し:すこし 笑っ:わらっ:笑う た 。 長い:ながい 夜:よる に も', 'なり:なり:なる そう だ と 思っ:おもっ:思う た 。 机:つくえ の 上:うえ に', 'は 冷め:さめ:冷める た お茶:おちゃ が ある 。 もう 一度:いちど']
const day = (d, h = 10) => new Date(2026, 11, d, h).getTime()
const PAGES = [
  { d: 14, book: 'a', bubbles: [['明日:あした 、', '約束:やくそく だ よ'], FILL] },
  { d: 15, book: 'a', bubbles: [FILL, ['約束:やくそく を', '忘れ:わすれ:忘れる た の ？']] },
  { d: 16, book: 'b', bubbles: [PROSE] },
  { d: 17, book: 'a', bubbles: [['約:やく 二:に 束:たば'], ['今日:こんにち の', '日本:にほん']] },
  { d: 18, bubbles: [['忘れ:わすれ:忘れる ない で'], ['今日:きょう は', '寒い:さむい ね']] },
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({ d: 19, h: 8 + i, book: i < 4 ? 'a' : i < 7 ? 'b' : undefined, bubbles: [FILL, [`今日:きょう も ${i}`, '雨:あめ だ よ']] })),
]
const WORDS = [
  { word: '約束', reading: 'やくそく', senses: ['promise'], level: 3, page: 0, context: '明日、約束だよ' },
  { word: '忘れる', reading: 'わすれる', senses: ['to forget'], level: 4, page: 1, context: '約束を忘れたの？' },
  { word: '今日', reading: 'きょう', senses: ['today'], level: 5, page: 4, context: '今日は寒いね' },
  { word: '寒い', reading: 'さむい', senses: ['cold'], level: 5, page: 4, context: '今日は寒いね' },
  { word: '猫', reading: 'ねこ', senses: ['cat'], level: 5 },
]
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
  const shot = (name) => p.screenshot({ path: `/tmp/shots/seen-${name}-${theme}.png` })
  await p.goto(URL); await p.waitForTimeout(800)

  // Vertical pages of 1000 × 1400, 44 px signs.
  const put = (pages, words, books, from = 0) => p.evaluate(async ([pages, words, books, from]) => {
    const S = 44
    const scans = []
    for (const [n, pg] of pages.entries()) {
      const c = document.createElement('canvas')
      c.width = 1000; c.height = 1400
      const g = c.getContext('2d')
      g.fillStyle = '#f8f5ee'; g.fillRect(0, 0, 1000, 1400)
      g.fillStyle = '#222'; g.font = `600 ${S}px serif`; g.textAlign = 'center'; g.textBaseline = 'middle'
      const items = [], tokens = []
      pg.bubbles.forEach((cols, k) => {
        const x0 = pg.bubbles.length === 1 ? 800 : k ? 330 : 880
        const y0 = pg.bubbles.length === 1 ? 200 : k ? 900 : 160
        cols.forEach((col, i) => {
          const list = []
          let text = ''
          for (const w of col.split(' ')) {
            const [surface, reading = surface, base = surface] = w.split(':')
            list.push({ surface, reading, base, start: [...text].length })
            text += surface
          }
          const chars = [...text]
          const x = x0 - i * S * 1.4
          chars.forEach((ch, j) => g.fillText(ch, x, y0 + (j + 0.5) * S))
          items.push({ text, confidence: 0.99, box: { x: x - S / 2, y: y0, width: S, height: chars.length * S } })
          tokens.push(list)
        })
      })
      const image = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8))
      scans.push({ id: `${pg.at.toString(36)}-t${from + n}`, at: pg.at, source: 'photo', kind: 'manga', count: 2, text: items.map((i) => i.text).join('\n'), image, thumb: image, w: 1000, h: 1400, readW: 1000, readH: 1400, items, tokens, ...(pg.book ? { book: pg.book } : {}) })
    }
    await new Promise((res, rej) => {
      const rq = indexedDB.open('shiori1')
      rq.onsuccess = () => {
        const tx = rq.result.transaction(['scans', 'books', 'words', 'kanji'], 'readwrite')
        for (const s of scans) tx.objectStore('scans').put(s)
        for (const x of books) tx.objectStore('books').put(x)
        words.forEach(({ page, ...w }, i) => tx.objectStore('words').put({ ...w, id: `${w.word}|${w.reading}`, added: 1000 + i, ...(page === undefined ? {} : { scan: scans[page].id }) }))
        if (words.length) tx.objectStore('kanji').put({ ch: '束', meanings: ['bundle'], on: ['ソク'], kun: ['たば'], level: 3, added: 1, from: '約束', context: '明日、約束だよ', scan: scans[0].id })
        tx.oncomplete = () => { rq.result.close(); res() }
        tx.onerror = () => rej(tx.error)
      }
    })
    return scans.map((s) => s.id)
  }, [pages.map((x) => ({ ...x, at: day(x.d, x.h) })), words, books, from])
  const ids = await put(PAGES, WORDS, [{ id: 'a', title: '海辺の猫', created: 1, look: 2 }, { id: 'b', title: 'La bibliothèque de nuit', created: 2, look: 4 }])
  const erase = (id) => p.evaluate((id) => new Promise((res) => { const rq = indexedDB.open('shiori1'); rq.onsuccess = () => { const tx = rq.result.transaction('scans', 'readwrite'); tx.objectStore('scans').delete(id); tx.oncomplete = () => { rq.result.close(); res() } } }), id)
  const sheet = p.locator('.sheet[role=dialog]')
  const carnet = async () => { await p.reload(); await p.waitForTimeout(700); await p.locator('.tabbar .tab', { hasText: 'Carnet' }).click(); await p.waitForTimeout(500) }
  const open = async (word, tab = 'Mots') => {
    await p.getByRole('tab', { name: new RegExp(tab) }).click()
    await p.locator('.list button', { has: p.locator(`text="${word}"`) }).first().click()
    await sheet.waitFor(); await p.waitForTimeout(700)
  }
  const button = async () => ((await sheet.locator('.page').count()) ? (await sheet.locator('.page').innerText()).trim() : '')
  const close = async () => { await sheet.locator('button[aria-label="Fermer"]').click(); await p.waitForTimeout(500) }
  const rows = () => sheet.locator('.rows button').evaluateAll((l) => l.map((x) => ({
    ja: [...x.querySelectorAll('.ja ruby')].reduce((s, r) => s.replace(r.textContent, r.firstChild.textContent), x.querySelector('.ja').textContent), hl: [...x.querySelectorAll('.hl')].map((h) => { const c = h.cloneNode(true); c.querySelectorAll('rt').forEach((r) => r.remove()); return c.textContent }).join('|'),
    meta: x.querySelector('.meta').textContent.replace(/\s+/g, ' ').trim(), img: x.querySelector('img').naturalWidth > 0,
  })))
  const state = () => p.evaluate(() => ({ mode: window.__shiori().mode, touched: window.__touched(), found: window.__found(), panel: !document.getElementById('sheet').hidden, line: [...document.querySelectorAll('#sheet-text .entry')].filter((e) => e.querySelector('mark')).map((e) => [...e.querySelectorAll('mark')].map((m) => { const c = m.cloneNode(true); c.querySelectorAll('rt').forEach((r) => r.remove()); return c.textContent }).join('|')), lit: [...document.querySelectorAll('#sheet-text .words li.touched .w')].map((x) => x.textContent) }))
  const settled = async () => { await p.waitForFunction(() => document.querySelector('#sheet-text .words li'), null, { timeout: 60000 }).catch(() => {}); await p.waitForTimeout(700); return state() }

  // ---- A word on 3 pages
  await carnet(); await open('約束')
  check('約束 on 3 pages (one in two columns), 約 and 束 apart do not count', (await button()) === 'Vu dans 3 pages', await button())
  await shot('button')
  await sheet.locator('.page').click(); await p.waitForTimeout(2500)
  const head = (await sheet.locator('.where').innerText()).replace(/\s+/g, ' ')
  check(`list: « ${head} »`, /^約束 dans tes pages 3 pages, la page d’ajout en premier$/.test(head))
  let r = await rows()
  check('page it was added from first: « Ajouté ici », its bubble, book, page and day', /^Ajouté ici ?海辺の猫 · page 1 · 14 décembre$/.test(r[0].meta) && r[0].ja === '明日、約束だよ', JSON.stringify(r[0]))
  check('then the others, in the order of the scans', r.length === 3 && r[1].ja === '約束を忘れたの？' && /page 2 · 15/.test(r[1].meta) && /nuit · page 1 · 16/.test(r[2].meta) && !/Ajouté/.test(r[1].meta + r[2].meta), JSON.stringify(r))
  check('the word is highlighted on each, with its image', r.every((x) => x.hl === '約束' && x.img), JSON.stringify(r))
  check('約束 cut in two columns: its own furigana', (await sheet.locator('.rows button').nth(2).locator('.hl rt').allInnerTexts()).join('') === 'やくそく', (await sheet.locator('.rows button').nth(2).locator('.hl rt').allInnerTexts()).join())
  check('running text: only the sentence', r[2].ja === 'その夜二人は小さな約束をした。', r[2].ja)
  await shot('list')
  await sheet.locator('.rows button').nth(1).click()
  let s = await settled()
  check('2nd row: the page opens on its bubble, 約束 marked, panel open', s.mode === 'photo' && s.panel && s.touched?.text === '約束を' && s.touched.from === 0 && s.touched.to === 2 && s.found.length === 1, JSON.stringify(s))
  check('in the panel: 約束 marked in the text, its line lit', s.line.join() === '約束' && s.lit.join() === '約束', JSON.stringify([s.line, s.lit]))
  await shot('page')
  await p.locator('#close').click(); await p.waitForTimeout(900)
  check('✕: back on the list', (await rows()).length === 3)
  await sheet.locator('.rows button').nth(2).click()
  s = await settled()
  check('cut by the end of a column: both pieces marked, on its sentence', s.found.length === 1 && s.found[0].pieces.map((x) => x.text).join('+') === '約+束' && s.panel && s.line.join() === '約束', JSON.stringify([s.found, s.line]))
  await shot('text')
  await p.locator('#close').click(); await p.waitForTimeout(900)
  await sheet.locator('button[aria-label="Retour"]').click(); await p.waitForTimeout(600)
  check('« Retour »: the sheet of the word', (await sheet.locator('h2').first().innerText()) === '約束' && (await button()) === 'Vu dans 3 pages')
  await close()

  // ---- Conjugated, one page, none, other reading
  await open('忘れる')
  check('忘れる: 忘れた and 忘れない count', (await button()) === 'Vu dans 2 pages', await button())
  await sheet.locator('.page').click(); await p.waitForTimeout(500)
  check('highlighted as it is written', (await rows()).every((x) => x.hl === '忘れ'))
  await close(); await open('寒い')
  check('寒い on one page: « Voir la page »', (await button()) === 'Voir la page', await button())
  await sheet.locator('.page').click(); s = await settled()
  check('it opens at once, on its bubble', s.mode === 'photo' && s.touched?.text === '寒いね' && s.panel)
  await p.locator('#close').click(); await p.waitForTimeout(900)
  check('✕: back on the sheet of 寒い', (await sheet.locator('h2').first().innerText()) === '寒い')
  await close(); await open('猫')
  check('猫, on no page: no button', (await button()) === '')
  await close(); await open('束', 'Kanji')
  check('kanji 束: every page with it', (await button()) === 'Vu dans 4 pages', await button())
  await sheet.locator('.page').click(); await p.waitForTimeout(500)
  await shot('kanji')
  await sheet.locator('.rows button').first().click(); s = await settled()
  check('its page: 束 marked, the line of 約束 lit', s.touched?.text === '約束だよ' && s.touched.from === 1 && s.lit.join() === '約束', JSON.stringify([s.touched, s.lit]))
  await p.locator('#close').click(); await p.waitForTimeout(900); await close()

  // ---- Many pages, by book
  await open('今日')
  check('今日 (きょう): 9 pages, not the one read こんにち', (await button()) === 'Vu dans 9 pages', await button())
  await sheet.locator('.page').click(); await p.waitForTimeout(500)
  const heads = await sheet.locator('.book').evaluateAll((l) => l.map((x) => x.innerText.replace(/\s+/g, ' ').trim()))
  r = await rows()
  check(`beyond 6, by book: ${heads.join(' / ')}`, heads.join('/') === '海辺の猫 3 pages/La bibliothèque de nuit 3 pages/Sans livre 2 pages' && /^Ajouté ici/.test(r[0].meta) && r.length === 9, JSON.stringify(heads))
  check('the book is not repeated on each row', !/海辺/.test(r[1].meta) && /^page 4 · 19 décembre$/.test(r[1].meta), JSON.stringify(r[1]))
  await shot('books')
  const scroller = sheet.locator('.scroll')
  await scroller.evaluate((e) => e.scrollTo(0, 200)); await p.waitForTimeout(200)
  await shot('books-2')
  await sheet.locator('.rows button').nth(5).click(); s = await settled()
  check('« Page 3 / 4 » of its book', (await p.locator('#topbar .pill').innerText()).trim() === 'Page 3 / 4', await p.locator('#topbar .pill').innerText())
  await p.locator('#close').click(); await p.waitForTimeout(900)
  check('✕: the list at the same place', Math.abs((await scroller.evaluate((e) => e.scrollTop)) - 200) < 3, String(await scroller.evaluate((e) => e.scrollTop)))
  const box = await p.evaluate(() => { const s = document.querySelector('.sheet .scroll'); return s.scrollWidth <= s.clientWidth })
  check('nothing wider than the screen', box)
  await close()

  // ---- The page it was added from erased
  await erase(ids[0]); await carnet(); await open('約束')
  check('page it was added from erased: « Vu dans 2 pages »', (await button()) === 'Vu dans 2 pages', await button())
  await sheet.locator('.page').click(); await p.waitForTimeout(500)
  check('no « Ajouté ici » then, nor in the title', !(await rows()).some((x) => /Ajouté/.test(x.meta)) && /2 pages$/.test((await sheet.locator('.where').innerText()).trim()))
  await close()

  // ---- 200 pages of a novel with the word on each
  await put(Array.from({ length: 190 }, (_, i) => ({ d: 1 + (i % 12), h: i % 24, book: 'b', bubbles: [PROSE] })), [], [], 100)
  await carnet()
  await p.getByRole('tab', { name: /Mots/ }).click()
  const ms = await p.evaluate(async () => {
    const t0 = performance.now()
    ;[...document.querySelectorAll('.list button')].find((x) => x.textContent.includes('約束')).click()
    while (!document.querySelector('.sheet .page')) await new Promise((r) => setTimeout(r, 4))
    return Math.round(performance.now() - t0)
  })
  await p.waitForTimeout(500)
  check(`about 200 pages: « ${await button()} », found in ${ms} ms`, /Vu dans 19\d pages/.test(await button()) && ms < 1500)
  await sheet.locator('.page').click(); await p.waitForTimeout(900)
  check('all listed', (await sheet.locator('.rows button').count()) > 189)
  console.log(bad ? `${bad} FAIL` : 'ALL OK')
  await b.close()
  process.exit(bad ? 1 : 0)
})()
