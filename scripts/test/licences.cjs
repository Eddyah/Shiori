// Licences screen (v1 milestone 5). Usage, after a build and
// npx vite preview --port 5200:
//   node scripts/test/licences.cjs http://localhost:5200/
// Réglages → « Licences et sources » opens the screen; each data source is
// listed with its owner, licence and link; the libraries are read from
// THIRD_PARTY_NOTICES.txt; back returns to Réglages. Both themes.
// Screenshots in /tmp/shots/lic-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2]
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(60), ok ? 'ok' : 'FAIL') }
;(async () => {
  const b = await chromium.launch()
  for (const theme of ['dark', 'light']) {
    const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 1, hasTouch: true })
    const p = await ctx.newPage()
    await p.addInitScript(() => localStorage.setItem('shiori1.onboarded', '1')) // skip the first-launch presentation
    p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { process.exitCode = 1; console.log('CSP FAIL', m.text()) } }) // blocked by the CSP
    p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
    await p.addInitScript((t) => localStorage.setItem('shiori1.settings', JSON.stringify({ theme: t })), theme)
    await p.goto(URL)
    await p.locator('.tabbar .tab', { hasText: 'Carnet' }).click()
    await p.waitForTimeout(500)
    await p.getByRole('button', { name: 'Réglages' }).click()
    await p.waitForTimeout(500)
    await p.getByRole('button', { name: 'Licences et sources' }).click()
    await p.waitForSelector('.licences')
    await p.waitForTimeout(700)
    const text = await p.locator('.licences').innerText()
    for (const s of ['JMdict', 'KANJIDIC2', 'KanjiVG', 'JLPT', 'IPADIC', 'PaddleOCR', 'CC BY-SA 4.0', 'CC BY-SA 3.0', 'Eddyah']) {
      check(`${theme}: mentions ${s}`, text.includes(s))
    }
    const libs = await p.locator('.licences .lib').count()
    check(`${theme}: libraries read from the notices (${libs})`, libs >= 5)
    for (const s of ['onnxruntime-web', 'ppu-paddle-ocr', 'svelte']) check(`${theme}: library ${s}`, text.includes(s))
    const dates = /version du \d/i.test(text)
    check(`${theme}: data versions shown`, dates)
    const links = await p.locator('.licences a[href]').evaluateAll((as) => as.map((a) => a.getAttribute('href')))
    check(`${theme}: links (${links.length}), none empty`, links.length >= 10 && links.every((h) => h && h !== '#'))
    const over = await p.evaluate(() => {
      const el = document.querySelector('.licences')
      return [...el.querySelectorAll('*')].filter((n) => n.getBoundingClientRect().right > innerWidth + 1).length
    })
    check(`${theme}: nothing wider than the screen`, over === 0)
    await p.screenshot({ path: `/tmp/shots/lic-${theme}-top.png` })
    await p.locator('.licences').evaluate((el) => el.scrollTo(0, el.scrollHeight))
    await p.waitForTimeout(200)
    await p.screenshot({ path: `/tmp/shots/lic-${theme}-end.png` })
    await p.getByRole('button', { name: 'Retour aux réglages' }).click()
    await p.waitForTimeout(600)
    check(`${theme}: back to Réglages`, (await p.locator('.licences').count()) === 0 && (await p.locator('.settings').count()) === 1)
    await ctx.close()
  }
  await b.close()
  console.log(bad ? `${bad} FAILED` : 'ALL OK')
  process.exit(bad ? 1 : 0)
})()
