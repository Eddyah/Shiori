// Réviser (v1 milestone 3). Usage, after a test build (VITE_TEST=1 npm run
// build, npx vite preview --port 5200) and python3 scripts/test/gen-pages.py /tmp/synth:
//   node scripts/test/review.cjs http://localhost:5200/ [dark|light]
// Saves 駅前 and 駅 from an imported photo, then reviews them: front, flip
// (animated: a frame is taken half way), delays on the four buttons, « Bien »,
// « À revoir » brings the card back at the end, « Facile », done screen,
// Mes mots shows the next review date, kept after a reload.
// Screenshots in /tmp/shots/r-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2], theme = process.argv[3] || 'dark'
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(62), ok ? 'ok' : 'FAIL') }
;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, hasTouch: true })
  const p = await ctx.newPage()
  p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
  p.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text()) })
  await p.addInitScript((theme) => localStorage.setItem('shiori1.settings', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1, boxes: false, known: 0, lens: 'auto', theme, newPerDay: 20 })), theme)
  await p.goto(URL)
  await p.setInputFiles('#photo-intro', '/tmp/synth/sparse.jpg')
  await p.waitForFunction(() => /zones/.test(document.getElementById('status').innerText), null, { timeout: 240000 })
  await p.waitForTimeout(1500)
  const ov = await p.evaluate(() => { const r = document.getElementById('overlay').getBoundingClientRect(); return [r.x, r.y] })
  const m = await p.evaluate(() => window.__bubbles().flatMap((b) => b.members).find((m) => m.text.startsWith('駅')))
  await p.mouse.click(ov[0] + m.r.x + m.r.w / 2, ov[1] + m.r.y + m.r.h * 0.5 / m.n)
  await p.waitForSelector('.sheet[role=dialog]', { timeout: 10000 })
  await p.waitForTimeout(1200)
  await p.getByRole('button', { name: 'Ajouter à mes mots' }).click()
  await p.getByRole('button', { name: 'Ajouter 駅 à mes mots' }).click()
  await p.waitForTimeout(400)

  await p.reload()
  await p.locator('.tabbar .tab', { hasText: 'Mots' }).click(); await p.waitForTimeout(600)
  check('Mes mots: banner « 2 cartes à réviser »', /2 cartes à réviser/.test(await p.locator('.banner').innerText().catch(() => '')))
  await p.locator('.banner button').click(); await p.waitForTimeout(600)
  check('Réviser: « 2 cartes aujourd’hui »', /2\s*cartes aujourd/.test(await p.locator('.start').innerText()))
  await p.screenshot({ path: `/tmp/shots/r-home-${theme}.png` })
  await p.getByRole('button', { name: 'Commencer' }).click(); await p.waitForTimeout(500)
  check('front shows 駅前 (oldest first)', /駅前/.test(await p.locator('.front .big').innerText()))
  check('counter 1 / 2', (await p.locator('.session .n').innerText()) === '1 / 2')
  await p.screenshot({ path: `/tmp/shots/r-front-${theme}.png` })
  await p.getByRole('button', { name: 'Voir la réponse' }).click()
  await p.waitForTimeout(220)
  const mid = await p.evaluate(() => getComputedStyle(document.querySelector('.inner')).transform)
  await p.screenshot({ path: `/tmp/shots/r-flip-${theme}.png` })
  await p.waitForTimeout(600)
  const end = await p.evaluate(() => getComputedStyle(document.querySelector('.inner')).transform)
  const angle = (t) => { const v = t.match(/matrix3d\(([^)]+)\)/); return v ? Math.round((Math.acos(Math.max(-1, Math.min(1, +v[1].split(',')[0]))) * 180) / Math.PI) : 0 }
  check(`flip animates: ${angle(mid)}° half way, ${angle(end)}° at the end`, angle(mid) > 20 && angle(mid) < 170 && angle(end) === 180)
  const back = await p.locator('.back').innerText()
  check('back: reading, meaning, sentence', /えきまえ/.test(back) && /station/.test(back) && /駅前で友達に会った/.test(back))
  const delays = await p.locator('.grades').innerText()
  check(`four buttons with delays: ${delays.replace(/\s+/g, ' ')}`, (delays.match(/min|h| j|mois/g) || []).length === 4)
  await p.screenshot({ path: `/tmp/shots/r-back-${theme}.png` })
  await p.locator('.grade.g3').click(); await p.waitForTimeout(600)
  check('next card: 駅 kanji', (await p.locator('.front .big').innerText()) === '駅' && (await p.locator('.session .n').innerText()) === '2 / 2')
  check('new card shows its front (not flipped)', !(await p.locator('.flip.flipped').count()))
  await p.locator('.front').click(); await p.waitForTimeout(700)
  check('touching the card turns it over', (await p.locator('.flip.flipped').count()) === 1)
  await p.locator('.grade.g1').click(); await p.waitForTimeout(600)
  check('« À revoir »: the kanji comes back', (await p.locator('.front .big').innerText().catch(() => '')) === '駅')
  await p.getByRole('button', { name: 'Voir la réponse' }).click(); await p.waitForTimeout(700)
  await p.locator('.grade.g4').click(); await p.waitForTimeout(700)
  check('session over: « Tout est révisé »', /Tout est révisé/.test(await p.locator('.screen').innerText()))
  await p.screenshot({ path: `/tmp/shots/r-done-${theme}.png` })
  await p.reload()
  await p.locator('.tabbar .tab', { hasText: 'Mots' }).click(); await p.waitForTimeout(600)
  const row = await p.locator('.list li').first().innerText()
  check(`Mes mots after reload: next review shown (${row.replace(/\s+/g, ' ')})`, /dans \d+ j|demain/.test(row))
  check('no banner any more', !(await p.locator('.banner').count()))
  await b.close()
  console.log(bad ? `FAIL: ${bad} problem(s)` : 'OK')
})()
