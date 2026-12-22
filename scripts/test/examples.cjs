// Examples on the word sheet (asked 2026-12-21). Usage, after a test build
// (VITE_TEST=1 npm run build, npx vite preview --port 5200) and
// python3 scripts/test/gen-pages.py /tmp/synth:
//   node scripts/test/examples.cjs http://localhost:5200/ [light]
// Needs public/jmdict/ex/ at build time: the CI makes it from
// JMdict_e_examp; for a local build, copy it from the live site
// (https://eddyah.github.io/Yomishiori/jmdict/ex/0.json … 127.json).
// On the sparse page (今日は学校へ行く / 駅前で友達に会った): the word sheet of
// 学校 has no grey context box any more; at its bottom « Exemples »: first
// the column it was found in, « Vu dans tes pages », then the shard's
// sentences with English; furigana on every sentence, the word highlighted
// (会う highlighted as 会っ in 会った); the Tatoeba credit under them.
// Screenshots in /tmp/shots/ex-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2]
const theme = process.argv[3] === 'light' ? 'light' : 'dark'
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(64), ok ? 'ok' : 'FAIL') }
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
  const prev = await p.evaluate(() => document.getElementById('status').innerText)
  await p.setInputFiles('#photo-intro', '/tmp/synth/sparse.jpg')
  await p.waitForFunction((prev) => { const s = document.getElementById('status').innerText; return /zones/.test(s) && s !== prev }, prev, { timeout: 240000 })
  await p.waitForTimeout(1500)

  const ov = await p.evaluate(() => { const r = document.getElementById('overlay').getBoundingClientRect(); return [r.x, r.y] })
  async function open(ch) {
    const m = await p.evaluate((ch) => window.__bubbles().flatMap((b) => b.members).find((m) => m.text.includes(ch)), ch)
    const k = [...m.text].indexOf(ch)
    await p.mouse.click(ov[0] + m.r.x + m.r.w / 2, ov[1] + m.r.y + (m.r.h / m.n) * (k + 0.5))
    await p.waitForSelector('.sheet[role=dialog]', { timeout: 10000 })
    await p.waitForSelector('.sheet .ex', { timeout: 10000 }).catch(() => {})
    await p.waitForTimeout(800)
    return p.evaluate(() => ({
      head: document.querySelector('.sheet .scroll')?.innerText.split('\n')[0] ?? '',
      ctx: document.querySelectorAll('.sheet .ctx').length,
      sep: [...document.querySelectorAll('.sheet .sep .lbl')].map((e) => e.textContent),
      cards: [...document.querySelectorAll('.sheet .ex')].map((c) => {
        // Text without the furigana.
        const bare = (e) => { const x = e.cloneNode(true); x.querySelectorAll('rt').forEach((r) => r.remove()); return x.textContent }
        return {
          tag: c.querySelector('.tag')?.textContent ?? '',
          text: bare(c.querySelector('.ja')),
          ruby: [...c.querySelectorAll('.ja ruby')].map((r) => r.firstChild.textContent + ':' + r.querySelector('rt').textContent),
          hl: [...c.querySelectorAll('.ja .hl')].map(bare).join('|'),
          en: c.querySelector('.en')?.textContent ?? '',
        }
      }),
      src: document.querySelector('.sheet .src')?.textContent ?? '',
      last: (() => { const s = document.querySelector('.sheet .scroll'); return s ? [...s.children].at(-1)?.className ?? '' : '' })(),
    }))
  }

  const s = await open('学')
  console.log(JSON.stringify(s, null, 1))
  check('学校: no grey context box', s.ctx === 0)
  check('学校: « Exemples » section', s.sep.includes('Exemples'))
  const [own, ...tat] = s.cards
  check(`学校: first « Vu dans tes pages » = its column (${own?.text})`, own?.tag === 'Vu dans tes pages' && /学校/.test(own.text) && own.en === '')
  check('学校: its column with furigana, 学校 highlighted', own?.ruby.includes('学校:がっこう') && own.hl === '学校')
  check(`学校: 1 to 3 example sentences after it (${tat.length})`, tat.length >= 1 && tat.length <= 3 && tat.every((c) => c.tag === '' && c.en && (!/学校/.test(c.text) || c.hl === '学校')))
  check('学校: furigana on every example', tat.every((c) => c.ruby.length > 0 && (!/学校/.test(c.text) || c.ruby.includes('学校:がっこう'))))
  check('学校: one highlight box per word', [own, ...tat].every((c) => !c.hl.includes('|')))
  check('学校: Tatoeba credit', /Tatoeba \(CC BY 2\.0 FR\)/.test(s.src))
  await p.screenshot({ path: `/tmp/shots/ex-gakkou-${theme}.png` })
  await p.locator('.sheet .scroll').evaluate((e) => e.scrollTo(0, e.scrollHeight))
  await p.waitForTimeout(400)
  await p.screenshot({ path: `/tmp/shots/ex-gakkou-bottom-${theme}.png` })
  await p.locator('.sheet button[aria-label="Fermer"]').click(); await p.waitForTimeout(600)

  // 会う, conjugated in the page and in the examples.
  const a = await open('会')
  console.log(JSON.stringify(a.cards, null, 1))
  check(`会う: own sentence first, 会っ highlighted (${a.cards[0]?.hl})`, a.cards[0]?.tag === 'Vu dans tes pages' && /^会っ?$/.test(a.cards[0].hl))
  check('会う: examples highlighted as written there (会った…)', a.cards.length >= 2 && a.cards.slice(1).every((c) => c.hl && (!/会/.test(c.text) || c.hl.startsWith('会'))))
  await p.locator('.sheet .scroll').evaluate((e) => e.scrollTo(0, e.scrollHeight))
  await p.waitForTimeout(400)
  await p.screenshot({ path: `/tmp/shots/ex-au-${theme}.png` })
  await b.close()
  console.log(bad ? `FAIL: ${bad} problem(s)` : 'ALL OK')
  process.exit(bad ? 1 : 0)
})()
