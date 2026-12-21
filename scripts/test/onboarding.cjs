// First-launch presentation (v1 milestone 5). Usage, after a build and
// npx vite preview --port 5200:
//   node scripts/test/onboarding.cjs http://localhost:5200/
// Shown at the first launch only, camera not asked meanwhile; Suivant,
// swipe, dots, Passer, Commencer; not shown again after a reload; replay
// from Réglages comes back to Réglages. Both themes, a large and a small
// screen; nothing cut or overflowing. Screenshots in /tmp/shots/ob-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2]
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(62), ok ? 'ok' : 'FAIL') }
;(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] })
  for (const [theme, w, h] of [['dark', 430, 932], ['light', 430, 932], ['dark', 375, 667]]) {
    const tag = `${theme} ${w}×${h}`
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: true })
    const p = await ctx.newPage()
    p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
    p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { bad++; console.log('CSP FAIL', m.text()) } }) // blocked by the CSP
    await p.addInitScript((t) => {
      localStorage.setItem('shiori1.settings', JSON.stringify({ theme: t }))
      window.__gum = 0
      const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
      navigator.mediaDevices.getUserMedia = (c) => { window.__gum++; return orig(c) }
    }, theme)
    await p.goto(URL)
    const ob = p.locator('.onboarding')
    await ob.waitFor({ timeout: 5000 }).catch(() => {})
    check(`${tag}: shown at the first launch`, (await ob.count()) === 1)
    await p.waitForTimeout(400)
    const current = () => p.locator('.onboarding .slide:not([aria-hidden="true"]) h2').innerText()
    const fits = () => p.evaluate(() => {
      const s = document.querySelector('.onboarding .slide:not([aria-hidden="true"])')
      const r = s.getBoundingClientRect()
      const parts = [...s.querySelectorAll('h2, .text, .art')].map((n) => n.getBoundingClientRect())
      const btn = document.querySelector('.onboarding .next').getBoundingClientRect()
      return parts.every((q) => q.top >= r.top - 1 && q.bottom <= r.bottom + 1 && q.left >= -1 && q.right <= innerWidth + 1) &&
        btn.bottom <= innerHeight && s.scrollHeight <= s.clientHeight + 1
    })
    for (let i = 0; i < 3; i++) {
      check(`${tag}: screen ${i + 1} « ${await current()} » fits`, await fits())
      await p.screenshot({ path: `/tmp/shots/ob-${theme}-${w}-${i + 1}.png` })
      if (i < 2) { await p.getByRole('button', { name: 'Suivant' }).click(); await p.waitForTimeout(450) }
    }
    check(`${tag}: last screen has Commencer, no Passer`, (await p.getByRole('button', { name: 'Commencer' }).count()) === 1 && (await p.getByRole('button', { name: 'Passer' }).count()) === 0)
    // Swipe back to the second screen, then a dot to the first.
    const box = await p.locator('.onboarding').boundingBox() // the track itself is translated off screen
    const y = box.y + box.height / 2
    await p.mouse.move(box.x + 60, y)
    await p.mouse.down()
    for (let x = 60; x <= 260; x += 20) { await p.mouse.move(box.x + x, y); await p.waitForTimeout(16) }
    await p.mouse.up()
    await p.waitForTimeout(450)
    check(`${tag}: swipe right goes back (${await current()})`, (await current()) === 'Toucher')
    await p.getByRole('tab', { name: 'Scanner' }).click()
    await p.waitForTimeout(450)
    check(`${tag}: dot goes to the first screen`, (await current()) === 'Scanner')
    check(`${tag}: camera not asked while shown`, (await p.evaluate(() => window.__gum)) === 0)
    if (theme === 'light') {
      await p.getByRole('button', { name: 'Passer' }).click()
    } else {
      await p.getByRole('button', { name: 'Suivant' }).click(); await p.waitForTimeout(400)
      await p.getByRole('button', { name: 'Suivant' }).click(); await p.waitForTimeout(400)
      await p.getByRole('button', { name: 'Commencer' }).click()
    }
    await p.waitForTimeout(500)
    check(`${tag}: closed (${theme === 'light' ? 'Passer' : 'Commencer'})`, (await ob.count()) === 0)
    check(`${tag}: home screen with « Démarrer la caméra »`, await p.locator('#start').isVisible())
    check(`${tag}: still no camera request`, (await p.evaluate(() => window.__gum)) === 0)
    await p.reload()
    await p.waitForTimeout(800)
    check(`${tag}: not shown again after a reload`, (await ob.count()) === 0)
    // Replay from Réglages.
    await p.locator('.tabbar .tab', { hasText: 'Carnet' }).click()
    await p.waitForTimeout(500)
    await p.getByRole('button', { name: 'Réglages' }).click()
    await p.waitForTimeout(500)
    await p.getByRole('button', { name: 'Revoir la présentation' }).click()
    await p.waitForTimeout(450)
    check(`${tag}: replay from Réglages`, (await ob.count()) === 1 && (await current()) === 'Scanner')
    await p.getByRole('button', { name: 'Passer' }).click()
    await p.waitForTimeout(500)
    check(`${tag}: back to Réglages`, (await ob.count()) === 0 && (await p.locator('.settings').isVisible()))
    await ctx.close()
  }
  await b.close()
  console.log(bad ? `${bad} FAILED` : 'ALL OK')
  process.exit(bad ? 1 : 0)
})()
