// One-kanji word and its kanji both in the Carnet (今 and 今, asked by the
// user on 2026-12-22): one entry only. Usage, after a test build
// (VITE_TEST=1 npm run build, npx vite preview --port 5200):
//   node scripts/test/merge.cjs http://localhost:5200/
// Seeds 今 (word いま, with earlier meaning answers), the kanji 今, a word
// alone (罪悪感) and a one-kanji word whose kanji is not saved (腹). Checks:
// Mots lists 罪悪感 and 腹 only, Kanji shows « mot : いま » on 今 with the
// word's earlier answers in its mastery, « à travailler » counts 今 once, a
// search in Mots still finds 今, the quiz never asks the word 今 and its
// answers on the kanji also go to the word. Screenshots /tmp/shots/m-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2]
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(60), ok ? 'ok' : 'FAIL') }
const W = [
  { word: '今', reading: 'いま', senses: ['now', 'the present time'], quiz: { meaning: [1, 1] } },
  { word: '罪悪感', reading: 'ざいあくかん', senses: ['guilty conscience'] },
  { word: '腹', reading: 'はら', senses: ['abdomen', 'belly'] },
]
const K = [
  { ch: '今', meanings: ['now'], on: ['コン', 'キン'], kun: ['いま'] },
  { ch: '感', meanings: ['emotion', 'feeling'], on: ['カン'], kun: [] },
]
;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, hasTouch: true })
  const p = await ctx.newPage()
  await p.addInitScript(() => localStorage.setItem('shiori1.onboarded', '1'))
  await p.addInitScript(() => localStorage.setItem('shiori1.settings', JSON.stringify({ quizWords: -1, quizKanji: -1, quizMode: 'choice' })))
  p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { process.exitCode = 1; console.log('CSP FAIL', m.text()) } })
  p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
  await p.goto(URL)
  await p.evaluate(async ({ W, K }) => {
    const db = await new Promise((res, rej) => {
      const rq = indexedDB.open('shiori1', 3)
      rq.onupgradeneeded = () => { for (const [n, k] of [['words', 'id'], ['kanji', 'ch'], ['scans', 'id'], ['books', 'id']]) rq.result.createObjectStore(n, { keyPath: k }) }
      rq.onsuccess = () => res(rq.result)
      rq.onerror = () => rej(rq.error)
    })
    const tx = db.transaction(['words', 'kanji'], 'readwrite')
    W.forEach((w, i) => tx.objectStore('words').put({ id: `${w.word}|${w.reading}`, level: 5, added: Date.now() - i * 1000, ...w }))
    K.forEach((k, i) => tx.objectStore('kanji').put({ level: 2, added: Date.now() - i * 1000, ...k }))
    await new Promise((r) => (tx.oncomplete = r))
    db.close()
  }, { W, K })
  await p.reload()
  await p.locator('.tabbar .tab', { hasText: 'Carnet' }).click()
  await p.waitForTimeout(600)
  check('tab « Mots · 2 »', /Mots · 2/.test(await p.getByRole('tab', { name: /Mots/ }).innerText()))
  const words = await p.locator('.list li').allInnerTexts()
  check(`Mots: 罪悪感 and 腹, not 今 (${words.map((t) => t.split('\n')[0]).join(' ')})`, words.length === 2 && !words.some((t) => t.startsWith('今')))
  await p.screenshot({ path: '/tmp/shots/m-words.png' })
  await p.locator('.tabbar .tab', { hasText: 'Quiz' }).click(); await p.waitForTimeout(600)
  check('Quiz: « 4 à travailler » (今 once)', (await p.locator('.go .small').innerText()) === '4 à travailler')
  await p.locator('.tabbar .tab', { hasText: 'Carnet' }).click(); await p.waitForTimeout(600)
  await p.locator('input[type=search]').fill('ima'); await p.waitForTimeout(400)
  check('search « ima » in Mots finds 今', (await p.locator('.list li', { hasText: '今' }).count()) >= 1)
  await p.locator('input[type=search]').fill(''); await p.waitForTimeout(200)
  await p.getByRole('tab', { name: /Kanji/ }).click(); await p.waitForTimeout(300)
  const row = await p.locator('.list li', { hasText: 'now' }).first().innerText()
  check('Kanji row 今 says « mot : いま »', /mot : いま/.test(row))
  check(`its mastery counts the word's answers (${row.replace(/\n/g, ' ')})`, /33\s*%/.test(row))
  await p.screenshot({ path: '/tmp/shots/m-kanji.png' })

  await p.locator('.tabbar .tab', { hasText: 'Quiz' }).click(); await p.waitForTimeout(400)
  check('quiz home: 4 questions · 2 mots · 2 kanji', /4\s*questions[\s\S]*2 mots[\s\S]*2 kanji/.test(await p.locator('.go').innerText()))
  await p.getByRole('button', { name: 'Commencer' }).click()
  let asked = []
  for (let i = 0; i < 4; i++) {
    await p.waitForSelector('.session .front .big')
    const kind = await p.locator('.front .kind').innerText(), glyph = await p.locator('.front .big').innerText()
    asked.push(`${kind}:${glyph}`)
    let want = null
    if (glyph === '今' && /sens/.test(kind)) want = 'now'
    else if (glyph === '今' && /kun/.test(kind)) want = 'いま'
    const choices = await p.locator('.choice').allInnerTexts()
    const pick = choices.find((c) => c === want) ?? choices[0]
    await p.locator('.choices').getByRole('button', { name: pick, exact: true }).click()
    await p.waitForTimeout(900)
    await p.locator('.next').click()
  }
  check(`never asks the word 今 (${asked.join(' ')})`, !asked.some((a) => /^Mot/.test(a) && a.endsWith(':今')))
  check('asks the kanji 今', asked.some((a) => /^Kanji/.test(a) && a.endsWith(':今')))
  const kAsk = asked.find((a) => a.endsWith(':今'))
  const [w, k] = await p.evaluate(async () => {
    const db = await new Promise((res) => { const rq = indexedDB.open('shiori1', 3); rq.onsuccess = () => res(rq.result) })
    const tx = db.transaction(['words', 'kanji'])
    const a = tx.objectStore('words').get('今|いま'), c = tx.objectStore('kanji').get('今')
    await new Promise((r) => (tx.oncomplete = r))
    return [a.result.quiz, c.result.quiz]
  })
  const synced = /sens/.test(kAsk) ? w.meaning?.length === 3 : /kun/.test(kAsk) ? w.reading?.length === 1 : !w.reading
  check(`kanji answer copied to the word when it matches (${kAsk} → ${JSON.stringify(w)})`, synced)
  check(`kanji keeps the word's earlier meaning answers (${JSON.stringify(k)})`, (k.meaning ?? []).slice(0, 2).join() === '1,1')
  console.log(bad ? `${bad} FAIL` : 'ALL OK')
  await b.close()
  process.exit(bad ? 1 : 0)
})()
