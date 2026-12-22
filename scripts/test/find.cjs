// Search in Historique that opens on the bubble with the text (asked by the user
// on 2026-12-22). Usage, after a test build (VITE_TEST=1 npm run build, npx vite
// preview --port 5200) and python3 scripts/test/gen-pages.py /tmp/synth:
//   node scripts/test/find.cjs http://localhost:5200/ [light]
// On a manga page, a novel and horizontal text: for a word in one line, half a
// word, a text over two columns or rows, one that is in several bubbles, and
// katakana for hiragana, the page is found, its panel is open on the first
// bubble (or sentence) with that text, marked there and on the page, in sight;
// ✕ goes back to the same search. Closing the panel takes the marks off; without a
// search, a page opens as before; lines far apart do not make a match.
// Screenshots in /tmp/shots/find-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2]
const theme = process.argv[3] === 'light' ? 'light' : 'dark'
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(80), ok ? 'ok' : 'FAIL') }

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
  const count = () => p.evaluate(() => new Promise((res) => {
    const rq = indexedDB.open('shiori1')
    rq.onsuccess = () => { const g = rq.result.transaction('scans').objectStore('scans').count(); g.onsuccess = () => { res(g.result); rq.result.close() } }
  }))
  const state = () => p.evaluate(() => {
    const box = (e) => { const r = e.getBoundingClientRect(); return [r.top, r.bottom] }
    const sheet = document.getElementById('sheet')
    const text = document.getElementById('sheet-text')
    const focus = text.querySelector('.entry.focus') ?? text.querySelector('.entry')
    const marks = [...(focus?.querySelectorAll('mark') ?? [])]
    return {
      mode: window.__shiori().mode, open: !sheet.hidden, title: document.getElementById('sheet-title').textContent,
      bubbles: window.__bubbles(), sentences: window.__sentences(), found: window.__found(), view: box(text), marks: marks.map((m) => ({ box: box(m), text: [...m.childNodes].map((n) => (n.nodeName === 'RUBY' ? n.firstChild.textContent : n.textContent)).join('') })),
      line: focus?.querySelector('.line')?.cloneNode(true).textContent ?? '', focused: !!text.querySelector('.entry.focus'), allMarks: text.querySelectorAll('mark').length,
      words: [...(focus?.querySelectorAll('.words li') ?? [])].map((li) => ({ t: li.querySelector('.w').textContent, on: li.classList.contains('touched') })),
    }
  })

  await p.goto(URL)
  const pages = {}
  // The generated pages reuse the same sentences: a novel would count as the
  // manga page read again, so it is read alone, afterwards.
  async function read(names) {
    for (const [i, name] of names.entries()) {
      await p.setInputFiles(i ? '#photo' : '#photo-intro', `/tmp/synth/${name}.jpg`)
      for (let k = 0; k < 600 && (await count()) <= i; k++) await p.waitForTimeout(200)
      await p.waitForTimeout(500)
      pages[name] = (await state()).bubbles.map((b) => ({ ...b, lines: b.members.map((m) => m.text) }))
    }
    check(`${names.join(', ')} in the history`, (await count()) === names.length)
    await p.reload(); await p.waitForTimeout(800)
    await p.locator('.tabbar .tab', { hasText: 'Historique' }).click(); await p.waitForTimeout(500)
  }
  await read(['manga1', 'h2'])
  const search = p.locator('.search input')
  const rows = p.locator('section.screen .list .open')

  async function find(name, what, q, shot) {
    await search.fill(q); await p.waitForTimeout(300)
    const n = await rows.count()
    let s = null
    // The page wanted, among the results.
    for (let i = 0; i < n; i++) {
      await rows.nth(i).click()
      await p.waitForFunction(() => window.__shiori().mode === 'photo' && document.querySelector('#sheet-text .words li'), null, { timeout: 15000 }).catch(() => {})
      await p.waitForTimeout(900)
      s = await state()
      if (s.bubbles.map((b) => b.text).join('') === pages[name].map((b) => b.text).join('')) break
      await p.locator('#close').click(); await p.waitForTimeout(700)
      s = null
    }
    check(`${name}, ${what} 「${q}」: found (${n} page${n > 1 ? 's' : ''})`, !!s)
    if (!s) return
    const has = (t) => t.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96)).includes(q.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96)))
    const first = s.found[0]
    check(`  marked on the page (${s.found.length} place${s.found.length > 1 ? 's' : ''}, ${first?.pieces.map((x) => x.text).join(' + ')})`, !!first && s.found.every((f) => has(f.pieces.map((x) => x.text).join(''))))
    check(`  panel open (${s.title}), on it: 「${s.marks.map((m) => m.text).join('」「')}」`, s.open && s.marks.length > 0 && s.marks.some((m) => has(m.text) || (/。/.test(q) && s.allMarks > 1)))
    check('  the text marked is in sight in the panel', s.marks[0]?.box[0] >= s.view[0] - 1 && s.marks[0]?.box[1] <= s.view[1] + 1)
    // Its bubble or line is not under the panel.
    const top = await p.evaluate(() => document.getElementById('sheet').getBoundingClientRect().top)
    const y = first && first.pieces[0].r.y + (await p.evaluate(() => new DOMMatrix(getComputedStyle(document.getElementById('still')).transform).m42 || 0))
    check(`  its line starts above the panel (${Math.round(y)} < ${Math.round(top)})`, y < top)
    if (shot) await p.screenshot({ path: `/tmp/shots/find-${shot}-${theme}.png` })
    const res = { s, back: async () => { await p.locator('#close').click(); await p.waitForTimeout(800); check('  ✕: back to the same search', (await search.inputValue()) === q && (await rows.count()) === n) } }
    return res
  }

  // Manga: a word, a text over two columns, one in several bubbles.
  const kanji = /[一-龯]{2}/
  const manga = pages.manga1.filter((b) => b.vertical)
  const last = [...manga].reverse().find((b) => kanji.test(b.lines[0]))
  let r = await find('manga1', 'a word', last.lines.find((l) => kanji.test(l)).match(kanji)[0], 'manga')
  check(`  its line in the word list is marked (${r?.s.words.filter((w) => w.on).map((w) => w.t)})`, !!r?.s.words.some((w) => w.on))
  await r?.back()
  const two = manga.find((b) => b.lines.length > 1 && [...b.lines[0]].length > 2 && [...b.lines[1]].length > 2)
  r = await find('manga1', 'over two columns', [...two.lines[0]].slice(-2).join('') + [...two.lines[1]].slice(0, 2).join(''), 'columns')
  check('  two pieces on the page', r?.s.found[0].pieces.length === 2)
  // Closing the panel takes the marks off.
  await p.locator('#sheet-close').click(); await p.waitForTimeout(500)
  check('  panel closed: no more marks', (await state()).found.length === 0 && !(await state()).open)
  await r?.back()
  const signs = [...new Set(manga.flatMap((b) => [...b.text]))].filter((c) => /[ぁ-ん]/.test(c))
  const many = signs.map((c) => [c, manga.filter((b) => b.text.includes(c)).length]).sort((a, b) => b[1] - a[1])[0]
  r = await find('manga1', `in ${many[1]} bubbles`, many[0], 'many')
  check('  each one marked', new Set(r?.s.found.map((f) => f.bubble)).size >= many[1])
  await r?.back()

  // Horizontal text: over two rows.
  const rowsText = pages.h2.sort((a, b) => b.lines.length - a.lines.length)[0]
  r = await find('h2', 'over two rows', [...rowsText.lines[1]].slice(-2).join('') + [...rowsText.lines[2]].slice(0, 2).join(''), 'rows')
  await r?.back()

  // The end of the first bubble, then the start of the last: not a text of the page.
  const far = [...manga[0].lines.at(-1)].slice(-2).join('') + [...manga.at(-1).lines[0]].slice(0, 2).join('')
  await search.fill(far); await p.waitForTimeout(300)
  check(`two lines far apart 「${far}」: nothing`, (await rows.count()) === 0)
  await search.fill(''); await p.waitForTimeout(300)
  await rows.last().click(); await p.waitForTimeout(1200)
  const s = await state()
  check('without a search: as before, nothing marked', s.mode === 'photo' && s.found.length === 0 && s.allMarks === 0)
  // Novel: a sentence, over two columns, in katakana.
  await p.evaluate(() => new Promise((res) => { const rq = indexedDB.open('shiori1'); rq.onsuccess = () => { const tx = rq.result.transaction('scans', 'readwrite'); tx.objectStore('scans').clear(); tx.oncomplete = () => { rq.result.close(); res() } } }))
  await p.reload(); await p.waitForTimeout(800)
  await read(['v2'])
  const novel = pages.v2.sort((a, b) => b.text.length - a.text.length)[0]
  const hira = novel.lines.at(-2).match(/[ぁ-ん]{4,}/) ?? novel.text.match(/[ぁ-ん]{4,}/)
  r = await find('v2', 'near the end', novel.lines.at(-2).slice(1, 6), 'novel')
  check(`  the right sentence (${r?.s.line.slice(0, 14)}…)`, !!r?.s.focused)
  await r?.back()
  r = await find('v2', 'katakana for hiragana', hira[0].replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 96)))
  await r?.back()
  r = await find('v2', 'over two columns', [...novel.lines[1]].slice(-2).join('') + [...novel.lines[2]].slice(0, 2).join(''))
  await r?.back()
  await b.close()
  console.log(bad ? `${bad} FAIL` : 'all ok')
  process.exit(bad ? 1 : 0)
})().catch((e) => { console.log('FAIL', e.message); process.exit(1) })
