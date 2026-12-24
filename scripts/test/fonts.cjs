// Two fonts for the whole interface (chosen by the user on 2026-12-22): titles,
// buttons, links and tabs in the title font (`--head`), every other text in the
// text font (`--ui`, Literata), English included. Goes through every screen and
// lists the texts in the wrong one. Usage, after a build and vite preview:
//   node scripts/test/fonts.cjs http://localhost:5200/ [dark|light] [width]
// Needs a page to read: python3 scripts/test/gen-pages.py /tmp/synth
// Screenshots of each screen in /tmp/shots/f-*.png, to look at.
const { chromium } = require('playwright')
const URL = process.argv[2]
const theme = process.argv[3] === 'light' ? 'light' : 'dark'
const WIDTH = Number(process.argv[4] ?? 430)
// Where the title font may be, where it must be, and what keeps a font of its own.
const MAY = 'h1, h2, h3, h4, .lbl, .gh, button, label, a, b, .rl, .bt, .booktitle, .verdict, .quiz, .num, .name, .n'
const MUST = 'h1, h2, h3, h4, .btn, .label:not(.choice), .tabbar .tab, .tabs button, .seg button'
const OWN = '.stamp, .bookmark, .slip, .ribbon, [lang="ja"], .strip, svg'
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(66), ok ? 'ok' : 'FAIL') }

;(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] })
  const ctx = await b.newContext({ viewport: { width: WIDTH, height: 932 }, deviceScaleFactor: 1, hasTouch: true, permissions: ['camera'] })
  const p = await ctx.newPage()
  p.setDefaultTimeout(10000)
  p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
  await p.addInitScript((t) => { if (!localStorage.getItem('shiori1.settings')) localStorage.setItem('shiori1.settings', JSON.stringify({ theme: t, quizMode: 'typed', quizWords: 10, quizKanji: 0 })) }, theme)
  let n = 0
  const look = async (name) => {
    await p.waitForTimeout(700)
    await p.screenshot({ path: `/tmp/shots/f-${theme}-${String(n++).padStart(2, '0')}.png` })
    const wrong = await p.evaluate(([MAY, MUST, OWN]) => {
      const out = new Set()
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      while (w.nextNode()) {
        const e = w.currentNode.parentElement
        const t = w.currentNode.textContent.trim()
        if (!/[a-zà-ÿ]{2}|%/i.test(t) || !e || e.closest(OWN) || /^(SCRIPT|STYLE|OPTION)$/.test(e.tagName)) continue
        if (!e.getBoundingClientRect().width || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
        const f = getComputedStyle(e).fontFamily
        const title = /IM Fell|^"?Shippori/.test(f)
        const why = !title && !/^"?Literata/.test(f) ? 'other font' : title && !e.closest(MAY) ? 'text in the title font' : !title && e.closest(MUST) && !e.closest('small, .small') ? 'title in the text font' : ''
        if (why) out.add(`${why}: ${e.tagName.toLowerCase()}.${[...e.classList].filter((c) => !c.startsWith('svelte')).join('.')} « ${t.slice(0, 40)} »`)
      }
      return [...out]
    }, [MAY, MUST, OWN])
    check(`${name}: each text in its font`, !wrong.length)
    for (const x of wrong) console.log('   ', x)
  }
  const tab = (t) => p.locator('.tabbar .tab', { hasText: t }).click()

  await p.goto(URL)
  await look('presentation 1')
  await p.getByRole('button', { name: 'Suivant' }).click(); await look('presentation 2')
  await p.getByRole('button', { name: 'Suivant' }).click(); await look('presentation 3')
  await p.getByRole('button', { name: 'Commencer' }).click(); await look('home')
  await tab('Carnet'); await look('Carnet, empty')
  await tab('Quiz'); await look('Quiz, empty')
  await tab('Historique'); await look('Historique, empty')

  // A page read, its panel, a word saved.
  await tab('Scanner'); await p.waitForTimeout(500)
  await p.locator('#photo-intro').setInputFiles('/tmp/synth/manga1.jpg')
  await p.waitForFunction(() => document.querySelectorAll('#sheet-text .words li').length > 2, null, { timeout: 120000 }).catch(async () => {
    await p.locator('#overlay, #stage').first().click({ position: { x: 200, y: 300 }, force: true })
  })
  await look('page read, panel')
  await p.locator('#sheet-text .words li').first().click(); await p.locator('.sheet').waitFor(); await p.waitForTimeout(800)
  await look('word sheet')
  await p.getByRole('button', { name: 'Ajouter au carnet' }).click(); await p.waitForTimeout(300)
  await p.locator('.sheet .kanji .add').first().click()
  await p.locator('.sheet .kanji .top').first().click(); await look('kanji sheet')
  await p.locator('.sheet button[aria-label="Fermer"]').click(); await p.waitForTimeout(500)
  await p.locator('#sheet-text .words li').nth(1).click(); await p.locator('.sheet').waitFor(); await p.waitForTimeout(600)
  await p.getByRole('button', { name: 'Ajouter au carnet' }).click(); await p.waitForTimeout(300)
  await p.locator('.sheet button[aria-label="Fermer"]').click(); await p.waitForTimeout(500)
  await p.locator('#scan-book').click(); await p.waitForTimeout(500)
  await p.locator('.new input').fill('Mon manga'); await look('book picker')
  await p.getByRole('button', { name: 'Créer' }).click(); await look('page filed')
  await p.locator('#close').click(); await look('home with a page')
  await p.locator('#photo-intro, #photo-pick').first().waitFor({ state: 'attached' }).catch(() => {})

  await tab('Carnet'); await look('Carnet')
  // The same page twice in the history: « Vu dans 2 pages » and its list.
  await p.evaluate(() => new Promise((res) => {
    const rq = indexedDB.open('shiori1')
    rq.onsuccess = () => {
      const tx = rq.result.transaction('scans', 'readwrite')
      const s = tx.objectStore('scans')
      s.getAll().onsuccess = (e) => { const [x] = e.target.result; s.put({ ...x, id: `${(x.at - 9e7).toString(36)}-copy`, at: x.at - 9e7 }) }
      tx.oncomplete = () => { rq.result.close(); res() }
    }
  }))
  await p.reload(); await p.waitForTimeout(900); await tab('Carnet'); await p.waitForTimeout(500)
  await p.locator('.list button').first().click(); await p.locator('.sheet .page').click(); await look('pages of a word')
  await p.locator('.sheet button[aria-label="Fermer"]').click(); await p.waitForTimeout(500)
  await p.getByRole('button', { name: /^Trier et filtrer/ }).click(); await look('order and filters')
  await p.locator('.bottom .lv button').last().click(); await p.locator('.bottom .foot .seal').click(); await look('nothing with these filters')
  await p.getByRole('button', { name: 'Enlever les filtres' }).click()
  await p.locator('.search input').fill('eki'); await p.waitForTimeout(900); await look('search')
  await p.locator('.search input').fill(''); await p.waitForTimeout(300)
  await p.locator('.list button').first().click(); await p.locator('.sheet').waitFor(); await look('word sheet from the Carnet')
  await p.getByRole('button', { name: 'Dans le carnet' }).click(); await p.waitForTimeout(400); await look('undo')
  await p.getByRole('button', { name: 'Annuler' }).click(); await p.locator('.sheet button[aria-label="Fermer"]').click(); await p.waitForTimeout(500)

  await tab('Quiz'); await p.waitForTimeout(400)
  const sizes = p.locator('.seg').first()
  check('2 words, 10 asked: « Tous » shows as chosen', (await sizes.getByRole('radio', { name: 'Tous' }).getAttribute('aria-checked')) === 'true' && (await sizes.getByRole('radio', { name: '10' }).getAttribute('aria-checked')) === 'false')
  check('10 kept in the settings', await p.evaluate(() => JSON.parse(localStorage.getItem('shiori1.settings')).quizWords === 10))
  await look('Quiz')
  await p.getByRole('button', { name: 'Commencer' }).click(); await p.locator('.session').waitFor(); await look('question')
  await p.getByRole('button', { name: 'Arrêter le quiz' }).click(); await look('leave the quiz?')
  await p.getByRole('button', { name: 'Continuer le quiz' }).click(); await p.waitForTimeout(500)
  for (let i = 0; i < 6 && !(await p.locator('#end-title').count()); i++) {
    if (await p.locator('.typed').count()) await p.getByRole('button', { name: 'Je ne sais pas' }).click()
    else await p.locator('.choice').first().click()
    await look('answer')
    await p.locator('.next').click(); await p.waitForTimeout(500)
  }
  await look('result')

  await tab('Historique'); await look('Historique')
  await p.getByRole('button', { name: 'Sélectionner' }).click(); await p.locator('.list .open').first().click(); await look('selection')
  await p.getByRole('button', { name: 'Tout supprimer' }).click(); await look('delete all?')
  await p.getByRole('button', { name: 'Annuler' }).first().click(); await p.waitForTimeout(500)
  if (await p.getByRole('button', { name: 'OK', exact: true }).count()) await p.getByRole('button', { name: 'OK', exact: true }).click()
  await p.getByRole('tab', { name: /Par livre/ }).click(); await look('books')
  await p.locator('.books button').first().click({ button: 'right' }); await look('book held')
  await p.locator('.booksheet .del').click(); await look('book held, delete?')
  await p.locator('.bottom button[aria-label="Fermer"]').click(); await p.waitForTimeout(500)
  await p.locator('.shelfbar .label').click(); await look('select books')
  await p.locator('.books button').first().click()
  await p.locator('.erase .seal').click(); await look('delete the books?')
  await p.locator('.bottom button[aria-label="Fermer"]').click(); await p.waitForTimeout(500)
  await p.locator('.shelfbar .label').click(); await p.waitForTimeout(500)
  await p.locator('.books button').first().click(); await look('book')
  await p.getByRole('button', { name: 'Renommer ou supprimer le livre' }).click(); await look('book sheet')
  await p.locator('.booksheet .del').click(); await look('delete the book?')
  await p.locator('.bottom button[aria-label="Fermer"]').click(); await p.waitForTimeout(500)
  await p.getByRole('button', { name: 'Ajouter des pages' }).click(); await look('add pages')
  await p.locator('.bottom button[aria-label="Fermer"]').click(); await p.waitForTimeout(500)

  await p.locator('section.screen button[aria-label="Réglages"]').last().click(); await p.locator('.settings').waitFor()
  for (const l of [/Masquer les furigana/, /Retirer les mots/]) await p.getByRole('switch', { name: l }).click()
  await look('Réglages')
  await p.getByRole('button', { name: /Exporter/ }).click(); await p.locator('.settings').evaluate((e) => e.scrollTo(0, 700)); await look('Réglages, bottom')
  await p.getByRole('button', { name: /Réglages avancés/ }).click(); await look('Avancé')
  await p.locator('.advanced').evaluate((e) => e.scrollTo(0, 5000)); await look('Avancé, bottom')
  await p.locator('.advanced button[aria-label="Retour aux réglages"]').click(); await p.waitForTimeout(600)
  await p.getByRole('button', { name: /Licences et sources/ }).click(); await p.waitForTimeout(600); await look('Licences')
  await p.locator('.licences').evaluate((e) => e.scrollTo(0, 5000)).catch(() => {}); await look('Licences, bottom')
  console.log(bad ? `${bad} FAIL` : 'ALL OK')
  await b.close()
  process.exit(bad ? 1 : 0)
})()
