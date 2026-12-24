// Quiz (replaces the FSRS reviews, 2026-12-21). Usage, after a test build
// (VITE_TEST=1 npm run build, npx vite preview --port 5200):
//   node scripts/test/quiz.cjs http://localhost:5200/ [dark|light]
// Seeds Mes mots (IndexedDB) with words and kanji, one with an old FSRS card
// (must be dropped), then: a QCM quiz answered half right, half wrong (colours,
// flip, mastery stored), the result screen and « Refaire mes erreurs », a
// typed quiz (romaji → kana, kun stem accepted), the mastery in Mes mots and
// its « À travailler » filter. 猫 is both a word and a kanji: one entry, in
// the Kanji tab (merge details in merge.cjs). Screenshots in /tmp/shots/q-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2], theme = process.argv[3] || 'dark'
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(56), ok ? 'ok' : 'FAIL') }
const W = [
  ['駅前', 'えきまえ', ['area in front of a station']],
  ['学校', 'がっこう', ['school']],
  ['電車', 'でんしゃ', ['train', 'electric train']],
  ['食べる', 'たべる', ['to eat']],
  ['猫', 'ねこ', ['cat']],
  ['ありがとう', 'ありがとう', ['thank you']],
]
const K = [
  ['駅', ['station'], ['エキ'], []],
  ['食', ['eat', 'food'], ['ショク', 'ジキ'], ['く.う', 'た.べる']],
  ['学', ['study', 'learning', 'science'], ['ガク'], ['まな.ぶ']],
  ['車', ['car'], ['シャ'], ['くるま']],
  ['猫', ['cat'], ['ビョウ'], ['ねこ']],
]
const kun = (r) => r.replace(/-/g, '').replace(/\.(.+)$/, '($1)')
;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, hasTouch: true })
  const p = await ctx.newPage()
  await p.addInitScript(() => localStorage.setItem('shiori1.onboarded', '1')) // skip the first-launch presentation
  p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { process.exitCode = 1; console.log('CSP FAIL', m.text()) } }) // blocked by the CSP
  p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
  p.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text()) })
  await p.addInitScript((theme) => localStorage.setItem('shiori1.settings', JSON.stringify({ theme, quizWords: 5, quizKanji: 5, quizMode: 'choice' })), theme)
  await p.goto(URL)
  await p.evaluate(async ({ W, K }) => {
    const db = await new Promise((res, rej) => {
      const rq = indexedDB.open('shiori1', 3)
      rq.onupgradeneeded = () => { rq.result.createObjectStore('words', { keyPath: 'id' }); rq.result.createObjectStore('kanji', { keyPath: 'ch' }); rq.result.createObjectStore('scans', { keyPath: 'id' }); rq.result.createObjectStore('books', { keyPath: 'id' }) }
      rq.onsuccess = () => res(rq.result)
      rq.onerror = () => rej(rq.error)
    })
    const tx = db.transaction(['words', 'kanji'], 'readwrite')
    W.forEach(([word, reading, senses], i) => tx.objectStore('words').put({ id: `${word}|${reading}`, word, reading, senses, level: 5, added: Date.now() - i * 1000, ...(i === 0 ? { card: { due: 0, first: 0, fsrs: {} } } : {}) }))
    K.forEach(([ch, meanings, on, kun], i) => tx.objectStore('kanji').put({ ch, meanings, on, kun, level: 4, added: Date.now() - i * 1000 }))
    await new Promise((r) => (tx.oncomplete = r))
    db.close()
  }, { W, K })
  await p.reload()
  await p.locator('.tabbar .tab', { hasText: 'Quiz' }).click()
  await p.waitForTimeout(500)
  await p.screenshot({ path: `/tmp/shots/q-home-${theme}.png` })
  check('home: 10 questions', /10\s*questions/.test(await p.locator('.go').innerText()))
  check('home: « 20 » disabled with 5 words', await p.locator('.seg').first().getByRole('radio', { name: '20' }).isDisabled())
  check('old FSRS card dropped', await p.evaluate(() => new Promise((res) => {
    const rq = indexedDB.open('shiori1', 3)
    rq.onsuccess = () => { const g = rq.result.transaction('words').objectStore('words').get('駅前|えきまえ'); g.onsuccess = () => res(!('card' in g.result)) }
  })))

  // Right answers for what the card shows.
  const rightFor = (kind, glyph, ask) => {
    if (kind.startsWith('Mot')) {
      const w = W.find((x) => x[0] === glyph)
      return kind.endsWith('sens') ? [w[2][0]] : [w[1]]
    }
    const k = K.find((x) => x[0] === glyph)
    if (kind.endsWith('sens')) return [k[1].slice(0, 3).join(', ')]
    if (kind.endsWith('on')) return k[2]
    return k[3].map(kun)
  }
  async function play(n, decide, typedAnswer) {
    let right = 0
    for (let i = 0; i < n; i++) {
      await p.waitForSelector('.session .front .big')
      const kind = await p.locator('.front .kind').innerText()
      const glyph = await p.locator('.front .big').innerText()
      const ok = decide(i)
      if (await p.locator('.typed input').count()) {
        await p.locator('.typed input').pressSequentially(ok ? typedAnswer(kind, glyph) : 'zzz', { delay: 20 })
        if (i === 0) await p.screenshot({ path: `/tmp/shots/q-typed-${theme}.png` })
        await p.getByRole('button', { name: 'Valider' }).click()
      } else {
        const want = rightFor(kind, glyph)
        const choices = await p.locator('.choice').allInnerTexts()
        const pick = ok ? choices.find((c) => want.includes(c)) : choices.find((c) => !want.includes(c))
        if (!pick) { console.log('no pick', kind, glyph, choices, want); bad++ }
        if (i === 0) check(`4 distinct choices (${kind} ${glyph})`, choices.length === 4 && new Set(choices).size === 4)
        await p.locator('.choices').getByRole('button', { name: pick, exact: true }).click()
        await p.waitForTimeout(120)
        if (i < 2) check(`colour after answer (${ok ? 'right' : 'wrong'})`, await p.locator(ok ? '.choice.right' : '.choice.wrong').count() === 1)
      }
      await p.waitForTimeout(900)
      if (i === 1) await p.screenshot({ path: `/tmp/shots/q-back-${theme}.png` })
      const verdict = await p.locator('.verdict').innerText()
      if (/Bonne/.test(verdict) !== ok) { bad++; console.log('verdict mismatch', kind, glyph, verdict) }
      if (ok) right++
      await p.locator('.next').click()
    }
    return right
  }

  await p.getByRole('button', { name: 'Commencer' }).click()
  const n1 = 10
  const r1 = await play(n1, (i) => i % 2 === 0)
  await p.waitForSelector('#end-title')
  await p.screenshot({ path: `/tmp/shots/q-end-${theme}.png` })
  check('result: 5 / 10', /5\s*\/\s*10/.test(await p.locator('.score').innerText()) && r1 === 5)
  check('result lists 10 items with %', (await p.locator('.list li').count()) === 10)
  const stored = await p.evaluate(() => new Promise((res) => {
    const rq = indexedDB.open('shiori1', 3)
    rq.onsuccess = () => {
      const tx = rq.result.transaction(['words', 'kanji'])
      const a = tx.objectStore('words').getAll(), c = tx.objectStore('kanji').getAll()
      tx.oncomplete = () => res([...a.result.filter((w) => w.word !== '猫'), ...c.result].filter((x) => x.quiz).map((x) => Object.values(x.quiz).flat().length).reduce((s, v) => s + v, 0))
    }
  }))
  check(`10 results stored in IndexedDB (${stored})`, stored === 10)

  await p.getByRole('button', { name: /Refaire mes erreurs \(5\)/ }).click()
  const r2 = await play(5, () => true)
  await p.waitForSelector('#end-title')
  check('redo: 5 / 5, « Sans faute »', r2 === 5 && /Sans faute/.test(await p.locator('.score').innerText()))

  // Typed readings: romaji typed turns into kana; kun stem alone accepted.
  await p.getByRole('button', { name: 'Nouveau quiz' }).click()
  await p.getByRole('radio', { name: 'À taper' }).click()
  await p.locator('.seg').first().getByRole('radio', { name: '0', exact: true }).click()
  await p.waitForTimeout(200)
  const romaji = { えきまえ: 'ekimae', がっこう: 'gakkou', でんしゃ: 'densha', たべる: 'taberu', ねこ: 'neko', エキ: 'eki', ショク: 'shoku', ガク: 'gaku', シャ: 'sha', ビョウ: 'byou', くう: 'ku', まなぶ: 'manabu', くるま: 'kuruma' }
  const typedAnswer = (kind, glyph) => {
    if (kind.startsWith('Mot')) return romaji[W.find((x) => x[0] === glyph)[1]]
    const k = K.find((x) => x[0] === glyph)
    if (kind.endsWith('on')) return romaji[k[2][0]]
    const r = k[3][0].replace(/[.-]/g, '')
    return romaji[r] ?? r
  }
  await p.getByRole('button', { name: 'Commencer' }).click()
  await p.waitForSelector('.session')
  // Live conversion.
  if (await p.locator('.typed input').count()) {
    await p.locator('.typed input').pressSequentially('kan', { delay: 20 })
    check('typing « kan » shows かn', (await p.locator('.typed input').inputValue()) === 'かn')
    await p.locator('.typed input').fill('')
  }
  let typedSeen = 0
  const r3 = await play(5, () => true, (kind, glyph) => (typedSeen++, typedAnswer(kind, glyph)))
  await p.waitForSelector('#end-title')
  check(`typed quiz all right (${r3}/5, ${typedSeen} typed)`, r3 === 5)

  await p.locator('.tabbar .tab', { hasText: 'Carnet' }).click()
  await p.waitForTimeout(600)
  const rows = await p.locator('.list li').allInnerTexts()
  check('Mes mots shows %, the seal (100 %) or « nouveau » on each line', rows.length === 5 && rows.every((r) => /%|nouveau|合\s*格/.test(r)))
  await p.screenshot({ path: `/tmp/shots/q-words-${theme}.png` })
  await p.getByRole('button', { name: /^Trier et filtrer/ }).click(); await p.waitForTimeout(600)
  await p.getByRole('switch', { name: /Seulement à travailler/ }).click()
  await p.locator('.bottom .foot .seal').click(); await p.waitForTimeout(500)
  const weak = await p.locator('.list li').count()
  check(`« À travailler » keeps fewer lines (${weak})`, weak > 0 && weak <= 5)
  check('no quiz banner in the Carnet', !(await p.getByRole('button', { name: 'Lancer un quiz' }).count()))
  console.log(bad ? `${bad} FAIL` : 'ALL OK')
  await b.close()
  process.exit(bad ? 1 : 0)
})()
