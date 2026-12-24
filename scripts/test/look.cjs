// Look of the Carnet, the kanji sheet, the quiz, Réglages and the tab bar
// (mockups validated by the user on 2026-12-22). Usage, after a build (npx vite preview --port 5200):
//   node scripts/test/look.cjs http://localhost:5200/
// Seeds one kanji per JLPT level, one without a level and a few words. Checks,
// in both themes: levels in 5 different colours, seal 合格 only at 100 % of
// mastery (list and sheet), a bookmark of the right level on the sheet (none
// without a level), every pattern file loaded, « Animer » drawing on the card,
// the quiz card's bookmark and seal, the brush circle, the filled tab icon,
// Réglages' level colours, nothing wider than the screen (430 and 375 px). Screenshots
// /tmp/shots/look-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2]
require('fs').mkdirSync('/tmp/shots', { recursive: true })
let bad = 0
const check = (what, ok) => { if (!ok) { bad++; process.exitCode = 1 } console.log(what.padEnd(64), ok ? 'ok' : 'FAIL') }
const full = [1, 1, 1, 1, 1]
const K = [
  { ch: '今', level: 5, meanings: ['now'], on: ['コン', 'キン'], kun: ['いま'], quiz: { on: full, kun: full, meaning: full } },
  { ch: '悪', level: 4, meanings: ['bad', 'vice', 'rascal'], on: ['アク', 'オ'], kun: ['わる.い'], quiz: { on: full, kun: full, meaning: full } },
  { ch: '感', level: 3, meanings: ['emotion', 'feeling', 'sensation'], on: ['カン'], kun: [], quiz: { on: full, meaning: [1, 1, 1, 0, 1] } },
  { ch: '涙', level: 2, meanings: ['tears', 'sympathy'], on: ['ルイ', 'レイ'], kun: ['なみだ'], quiz: { kun: [1, 0] } },
  { ch: '幻', level: 1, meanings: ['phantasm', 'vision', 'dream'], on: ['ゲン'], kun: ['まぼろし'] },
  { ch: '噛', level: null, meanings: ['chew', 'bite', 'gnaw'], on: ['ゴウ'], kun: ['か.む'] },
]
const W = [
  { word: '罪悪感', reading: 'ざいあくかん', senses: ['feelings of guilt'], level: null, quiz: { reading: [1, 0], meaning: [1] } },
  { word: '悪い', reading: 'わるい', senses: ['bad; poor; undesirable'], level: 5, quiz: { reading: full, meaning: full } },
  { word: '気持ち', reading: 'きもち', senses: ['feeling; sensation; mood'], level: 4 },
]
;(async () => {
  const b = await chromium.launch()
  const run = async (theme) => {
    const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, hasTouch: true })
    const p = await ctx.newPage()
    await p.addInitScript((t) => {
      localStorage.setItem('shiori1.onboarded', '1')
      localStorage.setItem('shiori1.settings', JSON.stringify({ theme: t, quizMode: 'choice' }))
    }, theme)
    p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { bad++; process.exitCode = 1; console.log('CSP FAIL', m.text()) } })
    p.on('pageerror', (e) => { bad++; process.exitCode = 1; console.log('PAGEERROR', e.message) })
    p.on('requestfailed', (r) => { if (/\.svg/.test(r.url())) check(`${theme}: ${r.url()} loads`, false) })
    await p.goto(URL)
    await p.evaluate(async ({ W, K }) => {
      const db = await new Promise((res, rej) => {
        const rq = indexedDB.open('shiori1', 3)
        rq.onupgradeneeded = () => { for (const [n, k] of [['words', 'id'], ['kanji', 'ch'], ['scans', 'id'], ['books', 'id']]) rq.result.createObjectStore(n, { keyPath: k }) }
        rq.onsuccess = () => res(rq.result)
        rq.onerror = () => rej(rq.error)
      })
      const tx = db.transaction(['words', 'kanji'], 'readwrite')
      W.forEach((w, i) => tx.objectStore('words').put({ id: `${w.word}|${w.reading}`, added: Date.now() - i * 1000, ...w }))
      K.forEach((k, i) => tx.objectStore('kanji').put({ added: Date.now() - i * 1000, ...k }))
      await new Promise((r) => (tx.oncomplete = r))
      db.close()
    }, { W, K })
    await p.reload()
    await p.locator('.tabbar .tab', { hasText: 'Carnet' }).click()
    await p.waitForTimeout(700)
    const wide = async (what) => {
      for (const w of [375, 430]) {
        await p.setViewportSize({ width: w, height: 932 })
        const over = await p.evaluate(() => [...document.querySelectorAll('.screen, .sheet .scroll')].some((e) => e.scrollWidth > e.clientWidth + 1))
        check(`${theme}: ${what} fits in ${w} px`, !over)
      }
    }
    const seals = () => p.locator('.list li').evaluateAll((ls) => ls.filter((l) => l.querySelector('[aria-label="Maîtrisé"]')).map((l) => (l.querySelector('.w, .ch') ?? l).textContent).join(''))
    check(`${theme}: seal on the word at 100 % only`, (await seals()) === '悪い')
    await p.screenshot({ path: `/tmp/shots/look-words-${theme}.png` })
    await p.getByRole('tab', { name: /Kanji/ }).click()
    await p.waitForTimeout(300)
    check(`${theme}: seal on the kanji at 100 % only`, (await seals()) === '今悪')
    const colours = await p.locator('.list .stamp').evaluateAll((s) => s.map((e) => getComputedStyle(e).color))
    check(`${theme}: 5 levels, 5 colours`, colours.length === 5 && new Set(colours).size === 5)
    await wide('Carnet')
    await p.screenshot({ path: `/tmp/shots/look-kanji-${theme}.png` })
    for (const k of K) {
      await p.locator('.list li', { has: p.locator('.ch', { hasText: k.ch }) }).click()
      await p.waitForTimeout(650)
      const mark = p.locator('.sheet .mark')
      const label = (await mark.count()) ? await mark.getAttribute('aria-label') : null
      check(`${theme}: ${k.ch}, ${k.level ? `bookmark N${k.level}` : 'no bookmark'}`, label === (k.level ? `Niveau JLPT N${k.level}` : null))
      check(`${theme}: ${k.ch}, ${k.level > 3 ? 'seal' : 'no seal'} on its sheet`, (await p.locator('.sheet [aria-label="Maîtrisé"]').count()) === (k.level > 3 ? 1 : 0))
      await p.screenshot({ path: `/tmp/shots/look-sheet-${k.level ?? 0}-${theme}.png` })
      if (k.level === 4) {
        await wide('kanji sheet')
        await p.locator('.sheet button', { hasText: 'Animer' }).click()
        check(`${theme}: « Animer » draws on the card`, (await p.locator('.sheet .hero .draw path').count()) === 11)
      }
      await p.locator('.sheet button[aria-label="Fermer"]').click()
      await p.waitForTimeout(350)
    }
    // Quiz: deck, paper card with the bookmark, seal and brush circle.
    await p.locator('.tabbar .tab', { hasText: 'Quiz' }).click()
    await p.waitForTimeout(700)
    await wide('quiz home')
    await p.screenshot({ path: `/tmp/shots/look-quiz-home-${theme}.png` })
    await p.locator('.seg').nth(0).getByRole('radio', { name: 'Tous' }).click()
    await p.locator('.seg').nth(1).getByRole('radio', { name: 'Tous' }).click()
    await p.getByRole('button', { name: 'Commencer' }).click()
    const total = 9
    const level = Object.fromEntries([...K.map((k) => [k.ch, k.level]), ...W.map((w) => [w.word, w.level])])
    let marks = 0, sealed = 0
    for (let i = 0; i < total; i++) {
      await p.waitForSelector('.session .front .big')
      const glyph = (await p.locator('.front .big').innerText()).trim()
      const mark = p.locator('.front .mark')
      if (((await mark.count()) ? await mark.getAttribute('aria-label') : null) === (level[glyph] ? `Niveau JLPT N${level[glyph]}` : null)) marks++
      if (i < 3) await p.screenshot({ path: `/tmp/shots/look-quiz-q${i}-${theme}.png` })
      // The right choice is known once answered: answer at random.
      await p.locator('.choice').first().click()
      await p.waitForSelector('.flipped')
      await p.waitForTimeout(900)
      const now100 = /→\s*100 %/.test(await p.locator('.back .moved').innerText())
      if (((await p.locator('.back [aria-label="Maîtrisé"]').count()) === 1) === now100) sealed++
      if (i < 3) await p.screenshot({ path: `/tmp/shots/look-quiz-a${i}-${theme}.png` })
      if (i === 0) {
        // Small iPhone: nothing of the card is cut.
        await p.setViewportSize({ width: 375, height: 667 })
        await p.waitForTimeout(150)
        await p.screenshot({ path: `/tmp/shots/look-quiz-small-${theme}.png` })
        await p.setViewportSize({ width: 430, height: 932 })
      }
      await p.locator('.next').click()
    }
    check(`${theme}: quiz, bookmark of the right level on each card`, marks === total)
    check(`${theme}: quiz, seal exactly when mastery reaches 100 %`, sealed === total)
    await p.waitForSelector('.score')
    await p.waitForTimeout(400)
    const right = Number((await p.locator('.big-score b').innerText()).trim())
    check(`${theme}: brush circle (${right} / ${total})`, (await p.locator('.score .ring svg').count()) === (right ? 1 : 0))
    await wide('quiz result')
    await p.screenshot({ path: `/tmp/shots/look-quiz-end-${theme}.png` })
    // Tab bar: filled icon for the current tab, except Scanner.
    const filled = () => p.locator('.tabbar .tab').evaluateAll((ts) => ts.filter((t) => t.querySelector('svg[fill="currentColor"], svg path[fill="currentColor"]')).map((t) => t.textContent.trim()).join())
    for (const t of ['Carnet', 'Historique', 'Quiz']) {
      await p.locator('.tabbar .tab', { hasText: t }).click()
      await p.waitForTimeout(400)
      check(`${theme}: only the ${t} icon is filled`, (await filled()) === t)
      // The gear sits level with the title's capitals, not between title and subtitle.
      const off = await p.evaluate(() => {
        const head = [...document.querySelectorAll('.screen-head')].find((e) => e.getClientRects().length && e.querySelector('.round'))
        if (!head) return null
        const h2 = head.querySelector('h2'), css = getComputedStyle(h2), gear = head.querySelector('.round').getBoundingClientRect()
        const mark = document.createElement('span')
        mark.style.cssText = 'display: inline-block; width: 0; height: 0'
        h2.append(mark)
        const base = mark.getBoundingClientRect().bottom
        mark.remove()
        const x = document.createElement('canvas').getContext('2d')
        x.font = `${css.fontSize} ${css.fontFamily}`
        return Math.abs(gear.top + gear.height / 2 - (base - x.measureText('MH').actualBoundingBoxAscent / 2))
      })
      if (t !== 'Quiz') check(`${theme}: ${t}: gear level with the title`, off !== null && off <= 2)
      await p.locator('.tabbar').screenshot({ path: `/tmp/shots/look-tab-${t}-${theme}.png` })
    }
    // Réglages: a level lit in its own colour.
    await p.locator('.tabbar .tab', { hasText: 'Carnet' }).click()
    await p.waitForTimeout(500)
    await p.locator('button[aria-label="Réglages"]').last().click()
    await p.waitForTimeout(600)
    await p.locator('.lv button', { hasText: 'N1' }).click()
    await p.waitForTimeout(300)
    const lit = await p.locator('.lv button[aria-pressed="true"]').evaluateAll((s) => s.map((e) => getComputedStyle(e, '::before').backgroundColor))
    check(`${theme}: Réglages, 5 levels lit in 5 colours`, lit.length === 5 && new Set(lit).size === 5)
    await wide('Réglages')
    await p.screenshot({ path: `/tmp/shots/look-settings-${theme}.png` })
    await p.locator('.settings').evaluate((e) => e.scrollTo(0, e.scrollHeight))
    await p.screenshot({ path: `/tmp/shots/look-settings-end-${theme}.png` })
    await ctx.close()
  }
  await Promise.all(['dark', 'light'].map(run))
  await b.close()
  console.log(bad ? `${bad} FAILED` : 'ALL OK')
})()
