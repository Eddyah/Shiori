// Réglages, redesign of 2026-12-21 (mockup version A). Usage, after a build
// and npx vite preview --port 5200:
//   node scripts/test/settings.cjs http://localhost:5200/
// Levels N5–N1 (N3 lights N5 to N3, same level again goes one back, N5
// again = none), lens and theme radios, Animations switch, Exporter opens its
// two choices, Avancé page (rows with native pickers, changed values in
// vermilion, « N réglages modifiés », reset to the advised values only,
// metrics), back to the same scroll position. Keys unchanged. Both themes,
// 430 and 360 pt wide; nothing overflows. Screenshots in /tmp/shots/set-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2]
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(66), ok ? 'ok' : 'FAIL') }

;(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] })
  for (const [theme, w] of [['dark', 430], ['light', 430], ['dark', 360]]) {
    const tag = `${theme} ${w}`
    const ctx = await b.newContext({ viewport: { width: w, height: 800 }, deviceScaleFactor: 2, hasTouch: true })
    const p = await ctx.newPage()
    p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
    p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { bad++; console.log('CSP FAIL', m.text()) } })
    await p.addInitScript((theme) => {
      localStorage.setItem('shiori1.onboarded', '1')
      if (!localStorage.getItem('shiori1.settings')) localStorage.setItem('shiori1.settings', JSON.stringify({ theme }))
    }, theme)
    await p.goto(URL)
    const S = () => p.evaluate(() => JSON.parse(localStorage.getItem('shiori1.settings')))
    await p.locator('.tabbar .tab', { hasText: 'Carnet' }).click(); await p.waitForTimeout(400)
    await p.getByRole('button', { name: 'Réglages' }).click(); await p.waitForTimeout(500)
    const fits = await p.evaluate(() => { const s = document.querySelector('.settings'); return s.scrollWidth <= s.clientWidth + 1 && [...s.querySelectorAll('.row, .block, .lv button')].every((e) => e.getBoundingClientRect().right <= innerWidth + 0.5) })
    check(`${tag}: nothing wider than the screen`, fits)
    await p.screenshot({ path: `/tmp/shots/set-${theme}-${w}.png`, fullPage: false })
    await p.locator('.settings').evaluate((s) => s.scrollTo(0, s.scrollHeight))
    await p.waitForTimeout(200)
    await p.screenshot({ path: `/tmp/shots/set-${theme}-${w}-end.png` })
    await p.locator('.settings').evaluate((s) => s.scrollTo(0, 0))
    if (w !== 430 || theme !== 'dark') { await ctx.close(); continue }

    // Levels.
    const lv = (n) => p.locator('.lv button', { hasText: `N${n}` })
    const pressed = async () => (await p.locator('.lv button[aria-pressed="true"]').allInnerTexts()).join(',')
    check('levels: none by default', (await pressed()) === '' && (await S()).known === 0)
    await lv(3).click()
    check(`levels: N3 lights N5 to N3 (${await pressed()}), known 3`, (await pressed()) === 'N5,N4,N3' && (await S()).known === 3)
    check('levels: the line says so', /N5 à N3/.test(await p.locator('.block small').first().innerText()))
    await lv(3).click()
    check(`levels: N3 again goes back to N4 (${await pressed()})`, (await S()).known === 4 && (await pressed()) === 'N5,N4')
    await lv(5).click(); await lv(5).click()
    check('levels: N5 again = none', (await S()).known === 0 && (await pressed()) === '')
    // Lens and theme.
    await p.getByRole('radio', { name: /Sans macro/ }).click()
    check('lens: Sans macro → main', (await S()).lens === 'main' && (await p.getByRole('radio', { name: /Sans macro/ }).getAttribute('aria-checked')) === 'true')
    await p.getByRole('radio', { name: /Avec macro/ }).click()
    await p.getByRole('radio', { name: 'Clair' }).click()
    check('theme: Clair → light, page light', (await S()).theme === 'light' && (await p.evaluate(() => document.documentElement.dataset.theme)) === 'light')
    await p.getByRole('radio', { name: 'iPhone' }).click()
    check('theme: iPhone → auto', (await S()).theme === 'auto')
    await p.getByRole('radio', { name: 'Sombre' }).click()
    // Export.
    await p.getByRole('button', { name: /Exporter/ }).click()
    check('Exporter: two choices with sizes', (await p.getByRole('button', { name: /Avec les images \(/ }).count()) === 1 && (await p.getByRole('button', { name: /Sans les images \(/ }).count()) === 1)
    check('Importer: a file field', (await p.locator('.settings input[type=file]').count()) === 1)
    await p.screenshot({ path: '/tmp/shots/set-export.png' })
    // Avancé.
    await p.locator('.settings').evaluate((s) => s.scrollTo(0, 400))
    await p.getByRole('button', { name: /Réglages avancés/ }).click(); await p.waitForTimeout(500)
    const y0 = await p.locator('.settings').evaluate((s) => s.scrollTop)
    const note = () => p.locator('.advanced .note.first').innerText()
    check(`Avancé: « ${await note()} »`, (await note()) === 'Tout est sur les valeurs conseillées.')
    check('Avancé: no reset while advised', (await p.getByRole('button', { name: 'Revenir aux valeurs conseillées' }).count()) === 0)
    check('Avancé: 4 pickers with all their options', (await p.locator('.advanced select').count()) === 4 && (await p.locator('.advanced select[aria-label="Résolution de la caméra"] option').count()) === 5)
    await p.locator('.advanced select[aria-label="Résolution de la caméra"]').selectOption('1920')
    await p.getByRole('switch', { name: /Afficher les cadres de lecture/ }).click()
    check(`Avancé: « ${await note()} », res 1920, boxes`, (await note()) === '2 réglages modifiés.' && (await S()).res === 1920 && (await S()).boxes === true)
    check('Avancé: changed value in vermilion', (await p.locator('.advanced .val.mod').count()) === 1 && (await p.locator('.advanced .val.mod').innerText()) === '1920 px')
    check('Avancé: metrics and « Copier les mesures »', (await p.locator('.advanced dl dt').count()) > 3 && (await p.getByRole('button', { name: 'Copier les mesures' }).count()) === 1)
    await p.screenshot({ path: '/tmp/shots/set-advanced.png' })
    await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('shiori1.settings')); return s })
    await p.getByRole('button', { name: 'Revenir aux valeurs conseillées' }).click()
    const st = await S()
    check('reset: advanced back to defaults, theme and lens untouched', st.res === 1280 && st.boxes === false && st.theme === 'dark' && st.lens === 'macro' && (await note()) === 'Tout est sur les valeurs conseillées.')
    await p.getByRole('button', { name: 'Retour aux réglages' }).click(); await p.waitForTimeout(500)
    const y1 = await p.locator('.settings').evaluate((s) => s.scrollTop)
    check(`back: same scroll position (${y0} / ${y1})`, Math.abs(y0 - y1) < 2)
    await ctx.close()
  }
  await b.close()
  console.log(bad ? `${bad} FAIL` : 'ALL OK')
  process.exit(bad ? 1 : 0)
})()
