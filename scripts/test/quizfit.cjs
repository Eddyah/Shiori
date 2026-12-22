// « Suivant » of the quiz on short screens (2026-12-22: on a small phone, or in
// the browser with its bars, it slid under the tab bar and the quiz was stuck).
// Usage, after a build and npx vite preview --port 5200:
//   node scripts/test/quizfit.cjs http://localhost:5200/ [dark|light]
// Long meanings, at sizes from 320×568 to 430×932 (and a phone on its side):
// every choice can be reached, « Suivant » is whole above the tab bar and really
// receives the touch, the card is back in sight after an answer; on screens
// where everything fits, nothing scrolls. Screenshots /tmp/shots/qf-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2], theme = process.argv[3] || 'dark'
require('fs').mkdirSync('/tmp/shots', { recursive: true })
// [width, height, top and bottom insets, everything fits]
const SIZES = [[430, 932, 59, 34, true], [390, 844, 47, 34, true], [412, 915, 0, 0, true], [390, 664, 0, 0], [375, 667, 20, 0], [375, 630, 0, 0], [375, 553, 0, 0], [360, 660, 0, 0], [320, 568, 20, 0], [844, 390, 0, 21]]
const W = [
  ['約束', 'やくそく', "promise; agreement; arrangement; one's word; contract; pact; appointment"],
  ['気持ち', 'きもち', 'feeling; sensation; mood; state of mind; preparedness; readiness; attitude'],
  // In kana only: the meaning is always what is asked.
  ['でる', 'でる', 'to leave; to exit; to go out; to come out; to get out'],
  ['かける', 'かける', 'to hang up (e.g. a coat, a picture on the wall); to let hang'],
  ['おもいだす', 'おもいだす', 'to recall; to remember; to recollect; to call to mind'],
  ['だいじょうぶ', 'だいじょうぶ', 'safe; secure; sound; problem-free; without fear; all right'],
]
let bad = 0
;(async () => {
  const b = await chromium.launch()
  const one = async ([w, h, top, bottom, fits]) => {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: true })
    const p = await ctx.newPage()
    p.setDefaultTimeout(15000)
    const wrong = []
    p.on('pageerror', (e) => wrong.push(`PAGEERROR ${e.message}`))
    p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) wrong.push(m.text()) })
    await (await ctx.newCDPSession(p)).send('Emulation.setSafeAreaInsetsOverride', { insets: { top, bottom } })
    await p.addInitScript((theme) => {
      localStorage.setItem('shiori1.onboarded', '1')
      localStorage.setItem('shiori1.settings', JSON.stringify({ theme, quizWords: -1, quizKanji: 0, quizMode: 'choice' }))
    }, theme)
    await p.goto(URL)
    await p.locator('.tabbar .tab', { hasText: 'Carnet' }).click()
    await p.waitForTimeout(800)
    await p.evaluate(async (W) => {
      const db = await new Promise((res) => { const rq = indexedDB.open('shiori1'); rq.onsuccess = () => res(rq.result) })
      const tx = db.transaction('words', 'readwrite')
      W.forEach(([word, reading, sense], i) => tx.objectStore('words').put({ id: `${word}|${reading}`, word, reading, senses: [sense], level: 5, added: Date.now() - i }))
      await new Promise((r) => (tx.oncomplete = r))
      db.close()
    }, W)
    await p.reload()
    await p.locator('.tabbar .tab', { hasText: 'Quiz' }).click()
    await p.getByRole('button', { name: 'Commencer' }).click()
    let long = 0
    for (let i = 0; i < W.length; i++) {
      await p.waitForSelector(`.session .n:text-is("${i + 1} / ${W.length}")`)
      if (await p.locator('.choices.long').count()) long++
      // The last choice, scrolled to if need be: a real touch, so it must be reachable.
      await p.locator('.choice').last().click()
      await p.waitForSelector('.flipped'); await p.waitForTimeout(900)
      const s = await p.evaluate(() => {
        const S = document.querySelector('.session'), n = document.querySelector('.next'), r = n.getBoundingClientRect()
        const at = document.elementFromPoint(r.x + r.width / 2, r.bottom - 4)
        return { gap: Math.round(document.querySelector('.tabbar').getBoundingClientRect().top - r.bottom), hit: n.contains(at), top: S.scrollTop, over: S.scrollHeight - S.clientHeight, side: S.scrollWidth - S.clientWidth }
      })
      if (s.gap < 8 || !s.hit) wrong.push(`question ${i + 1}: « Suivant » hidden ${JSON.stringify(s)}`)
      if (s.top) wrong.push(`question ${i + 1}: card not back in sight`)
      if (s.side > 0 || (fits && s.over > 0)) wrong.push(`question ${i + 1}: scrolls ${JSON.stringify(s)}`)
      if (i === 1) await p.screenshot({ path: `/tmp/shots/qf-${theme}-${w}x${h}.png` })
      await p.locator('.next').click()
    }
    await p.waitForSelector('#end-title')
    if (wrong.length) bad++
    console.log(`${w}×${h}: ${W.length} questions, ${long} with meanings`.padEnd(52), wrong.length ? `FAIL ${wrong.join(' | ')}` : 'ok')
    await ctx.close()
  }
  for (let i = 0; i < SIZES.length; i += 4) await Promise.all(SIZES.slice(i, i + 4).map((s) => one(s).catch((e) => { bad++; console.log(s.join('×'), 'FAIL', e.message.slice(0, 300)) })))
  await b.close()
  console.log(bad ? `${bad} FAIL` : 'ALL OK')
  process.exit(bad ? 1 : 0)
})()
