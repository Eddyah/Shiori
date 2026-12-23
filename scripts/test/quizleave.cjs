// Leaving a quiz asks first (asked by the user on 2026-12-23). Usage, after a
// build and npx vite preview --port 5200:
//   node scripts/test/quizleave.cjs http://localhost:5200/ [dark|light]
// ✕ and each other tab in the middle of a quiz: « Quitter le quiz ? ».
// « Continuer le quiz », the sheet's ✕ and a tap outside keep the question, what
// was typed and the tab; « Quitter » does what was asked (the result so far, the
// start screen without an answer, the other tab). Nothing is asked once every
// question is answered, nor on the start and result screens. A new version does
// not reload the app during a quiz. « Suivant » touched before the card has turned
// over does not show the next answer. Screenshots in /tmp/shots/ql-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2], theme = process.argv[3] || 'dark'
require('fs').mkdirSync('/tmp/shots', { recursive: true })
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(66), ok ? 'ok' : 'FAIL') }
const W = [['駅前', 'えきまえ', 'area in front of a station'], ['学校', 'がっこう', 'school'], ['電車', 'でんしゃ', 'train']]
;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, hasTouch: true, serviceWorkers: 'block' })
  const p = await ctx.newPage()
  p.setDefaultTimeout(15000)
  p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { bad++; console.log('CSP FAIL', m.text()) } })
  p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
  // Readings typed, so that some questions have the field; meanings among 4.
  await p.addInitScript((theme) => {
    localStorage.setItem('shiori1.onboarded', '1')
    localStorage.setItem('shiori1.settings', JSON.stringify({ theme, quizWords: -1, quizKanji: 0, quizMode: 'typed' }))
  }, theme)
  const tab = (name) => p.locator('.tabbar .tab', { hasText: name })
  const current = () => p.locator('.tabbar [aria-current=page]').innerText()
  const sheet = p.getByRole('dialog', { name: 'Quitter le quiz ?' })
  const at = () => p.locator('.session .n').innerText()
  const start = async () => { await p.getByRole('button', { name: 'Commencer' }).click(); await p.locator('.session').waitFor() }
  const answer = async () => {
    if (await p.locator('.typed').count()) await p.getByRole('button', { name: 'Je ne sais pas' }).click()
    else await p.locator('.choice').first().click()
    await p.locator('.next').waitFor()
  }
  const cross = p.getByRole('button', { name: 'Arrêter le quiz' })
  const gone = () => sheet.waitFor({ state: 'detached' })
  await p.goto(URL)
  await tab('Carnet').click()
  await p.waitForTimeout(800)
  await p.evaluate(async (W) => {
    const db = await new Promise((res) => { const rq = indexedDB.open('shiori1'); rq.onsuccess = () => res(rq.result) })
    const tx = db.transaction('words', 'readwrite')
    W.forEach(([word, reading, sense], i) => tx.objectStore('words').put({ id: `${word}|${reading}`, word, reading, senses: [sense], level: 5, added: Date.now() - i }))
    await new Promise((r) => (tx.oncomplete = r))
    db.close()
  }, W)
  await p.reload()

  // Start screen: free to go.
  await tab('Quiz').click(); await p.waitForTimeout(400)
  await tab('Carnet').click(); await p.waitForTimeout(400)
  check('start screen: another tab opens at once', !(await sheet.count()) && (await current()) === 'Carnet')
  await tab('Quiz').click(); await p.waitForTimeout(400)

  // Nothing answered yet: ✕, then the start screen.
  await start()
  await cross.click(); await sheet.waitFor()
  check('✕ before any answer: asks', /aucune question/.test(await sheet.innerText()))
  await sheet.getByRole('button', { name: 'Quitter' }).click(); await gone()
  check('« Quitter » without an answer: start screen', await p.getByRole('button', { name: 'Commencer' }).isVisible())

  // A typed question, restarted until there is one: the field is kept.
  for (let i = 0; i < 20; i++) {
    await start()
    if (await p.locator('.typed input').count()) break
    await cross.click(); await sheet.getByRole('button', { name: 'Quitter' }).click(); await gone()
  }
  await p.waitForTimeout(300)
  await p.locator('.typed input').pressSequentially('ga')
  await cross.evaluate((e) => e.click()) // as on the iPhone: the field keeps the focus
  await sheet.waitFor(); await p.waitForTimeout(400)
  const typing = () => p.evaluate(() => document.activeElement?.matches('.typed input') ?? false)
  check('typed question: the field lets the keyboard go', !(await typing()))
  await sheet.getByRole('button', { name: 'Continuer le quiz' }).click(); await gone()
  const kept = [await at(), await p.locator('.typed input').inputValue(), await typing()].join(' · ')
  check(`« Continuer »: question, text, field (${kept})`, kept === '1 / 3 · が · true')

  // One answer: every way out asks, every way back keeps the question.
  await answer(); await p.locator('.next').click()
  await p.waitForFunction(() => document.querySelector('.session .n').textContent === '2 / 3')
  await p.waitForTimeout(700)
  check('quick « Suivant »: the next card stays face up', !(await p.locator('.flipped').count()))
  for (const name of ['Scanner', 'Carnet', 'Historique']) {
    await tab(name).click(); await sheet.waitFor(); await p.waitForTimeout(400)
    if (name === 'Scanner') {
      await p.screenshot({ path: `/tmp/shots/ql-ask-${theme}.png` })
      check('says what is left and what counts', /Il reste 2 questions sur 3/.test(await sheet.innerText()) && /Ta réponse est déjà comptée/.test(await sheet.innerText()))
    }
    if (name === 'Scanner') await sheet.getByRole('button', { name: 'Continuer le quiz' }).click()
    else if (name === 'Carnet') await sheet.getByRole('button', { name: 'Fermer' }).click()
    else await p.mouse.click(200, 120)
    await gone()
    check(`tab ${name}: asks, then the quiz goes on`, (await current()) === 'Quiz' && (await at()) === '2 / 3')
  }
  await tab('Quiz').click(); await p.waitForTimeout(300)
  check('tab Quiz itself: nothing asked', !(await sheet.count()))

  // A new version is live: no reload now, one at the next return afterwards.
  let loads = 0
  p.on('framenavigated', (f) => { if (f === p.mainFrame()) loads++ })
  await p.route('**/version.json', (r) => r.fulfill({ json: { version: 'newer00' } }))
  const comeBack = async () => { await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(1200) }
  await comeBack()
  check('new version during a quiz: no reload', loads === 0 && (await at()) === '2 / 3')

  // Quitting with ✕: the result so far.
  await cross.click(); await sheet.getByRole('button', { name: 'Quitter' }).click(); await gone()
  check('✕ → « Quitter »: the result so far', /\/\s*1/.test(await p.locator('.score').innerText()))
  await comeBack()
  check('new version after the quiz: reloaded', loads === 1)
  await p.unroute('**/version.json')
  await p.reload()

  // Another tab, « Quitter »: that tab.
  await tab('Quiz').click(); await start(); await answer()
  await tab('Historique').click(); await sheet.getByRole('button', { name: 'Quitter' }).click(); await gone(); await p.waitForTimeout(400)
  check('tab → « Quitter »: that tab', (await current()) === 'Historique' && !(await p.locator('.session').count()))

  // Every question answered: nothing to ask, by ✕ or a tab.
  for (const by of ['✕', 'tab']) {
    await tab('Quiz').click(); await start()
    for (let i = 0; i < 3; i++) {
      await answer()
      if (i < 2) { await p.locator('.next').click(); await p.waitForFunction((n) => document.querySelector('.session .n').textContent === n, `${i + 2} / 3`) }
    }
    if (by === '✕') { await cross.click(); await p.locator('#end-title').waitFor() }
    await tab('Carnet').click(); await p.waitForTimeout(400)
    check(`all answered (${by}): nothing asked`, !(await sheet.count()) && (await current()) === 'Carnet')
  }

  // Small phone: the whole sheet is in sight.
  await p.setViewportSize({ width: 320, height: 568 })
  await tab('Quiz').click(); await start(); await answer(); await tab('Scanner').click(); await sheet.waitFor(); await p.waitForTimeout(500)
  const box = await sheet.boundingBox(), btn = await sheet.getByRole('button', { name: 'Quitter' }).boundingBox()
  check('320 × 568: sheet and buttons whole', box.y > 0 && btn.y + btn.height <= 568 && (await sheet.evaluate((e) => e.querySelector('.scroll').scrollHeight <= e.querySelector('.scroll').clientHeight)))
  await p.screenshot({ path: `/tmp/shots/ql-small-${theme}.png` })
  console.log(bad ? `${bad} FAIL` : 'ALL OK')
  await b.close()
  process.exit(bad ? 1 : 0)
})().catch((e) => { console.log('FAIL', e.message); process.exit(1) })
