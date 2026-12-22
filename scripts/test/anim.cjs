// Micro-animations (asked by the user on 2026-12-21) and the « Animations »
// setting. Usage, after a test build (VITE_TEST=1 npm run build, npx vite
// preview --port 5200) and python3 scripts/test/gen-pages.py /tmp/synth:
//   node scripts/test/anim.cjs http://localhost:5200/
// With animations on: no glow while the photo is read (removed 2026-12-21),
// the furigana and marks appear bubble by bubble (alpha of the overlay rising
// over several frames, under 0.5 s), the panel's word lines come in one
// after the other. Removed at the user's request on 2026-12-21 and 22,
// checked absent: the glow, the bookmark dropping into the Carnet tab, the
// panel's bounce (it rises without overshooting), the flash on freeze.
// Off: everything at once, nothing added. Screenshots in /tmp/shots/anim-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2]
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(66), ok ? 'ok' : 'FAIL') }

;(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] })
  for (const motion of [true, false]) {
    const tag = motion ? 'on' : 'off'
    const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 1, hasTouch: true })
    const p = await ctx.newPage()
    p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
    p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { bad++; console.log('CSP FAIL', m.text()) } })
    // Keyframes of every animation of the bottom panel (no overshoot wanted).
    await p.addInitScript(() => {
      window.__sheetAnims = []
      const animate = Element.prototype.animate
      Element.prototype.animate = function (k, o) {
        if (this.id === 'sheet') window.__sheetAnims.push(JSON.stringify(k))
        return animate.call(this, k, o)
      }
    })
    await p.addInitScript((motion) => {
      localStorage.setItem('shiori1.onboarded', '1')
      localStorage.setItem('shiori1.settings', JSON.stringify({ backend: 'wasm', theme: 'dark', motion }))
    }, motion)
    await p.goto(URL)
    // Overlay alpha and the « reading » class, frame by frame.
    await p.evaluate(() => {
      window.__frames = []
      const small = document.createElement('canvas')
      small.width = 108
      small.height = 233
      const c = small.getContext('2d', { willReadFrequently: true })
      const t0 = performance.now()
      const tick = () => {
        const ov = document.getElementById('overlay')
        c.clearRect(0, 0, 108, 233)
        if (ov.width) c.drawImage(ov, 0, 0, 108, 233)
        const d = c.getImageData(0, 0, 108, 233).data
        let sum = 0
        for (let i = 3; i < d.length; i += 4) sum += d[i]
        window.__frames.push({ t: performance.now() - t0, sum })
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    const prev = await p.evaluate(() => document.getElementById('status').innerText)
    await p.setInputFiles('#photo-intro', '/tmp/synth/manga1.jpg')
    await p.waitForTimeout(600)
    check(`${tag}: no glow while the photo is read`, !(await p.evaluate(() => !!(document.getElementById('sweep') || document.querySelector('#stage.reading')))))
    await p.waitForFunction((prev) => { const s = document.getElementById('status').innerText; return /zones/.test(s) && s !== prev }, prev, { timeout: 240000 })
    await p.waitForTimeout(1200)
    const f = await p.evaluate(() => window.__frames)
    const max = Math.max(...f.map((x) => x.sum))
    const first = f.findIndex((x) => x.sum > max * 0.02)
    const full = f.findIndex((x) => x.sum >= max * 0.98)
    const ramp = f[full].t - f[first].t
    const steps = new Set(f.slice(first, full + 1).map((x) => Math.round(x.sum / (max / 50)))).size
    console.log(`   overlay: ${steps} levels in ${Math.round(ramp)} ms`)
    if (motion) check(`${tag}: furigana appear over several frames, under 0.5 s`, steps >= 4 && ramp > 60 && ramp < 500)
    else check(`${tag}: furigana appear at once`, ramp < 40)
    await p.screenshot({ path: `/tmp/shots/anim-${tag}-read.png` })
    // Word lines of the panel.
    const rise = await p.locator('#sheet-text .words li.rise').count()
    const lines = await p.locator('#sheet-text .words li').count()
    check(`${tag}: panel word lines ${motion ? 'cascade' : 'plain'} (${rise}/${lines})`, lines > 0 && (motion ? rise === lines : rise === 0))
    const sa = await p.evaluate(() => window.__sheetAnims)
    check(`${tag}: panel ${motion ? 'rises without a bounce' : 'appears at once'} (${sa.length})`, motion ? sa.length > 0 && sa.every((k) => !/translateY\(-/.test(k)) : sa.length === 0)
    // « Ajouter au carnet »: no bookmark dropping to the Carnet tab any more.
    await p.locator('#sheet-text .words li').first().click()
    const add = p.locator('.sheet button', { hasText: 'Ajouter au carnet' })
    await add.waitFor({ timeout: 5000 })
    await add.click()
    await p.waitForTimeout(60)
    const drop = await p.evaluate(() => [...document.body.children].some((e) => e.style.position === 'fixed' && e.style.zIndex === '300'))
    await p.screenshot({ path: `/tmp/shots/anim-${tag}-drop.png` })
    check(`${tag}: « Ajouter au carnet » drops nothing`, !drop)
    await p.waitForTimeout(500)
    check(`${tag}: no bookmark left afterwards`, !(await p.evaluate(() => [...document.body.children].some((e) => e.style.zIndex === '300'))))
    await p.locator('.sheet button', { hasText: 'Dans le carnet' }).waitFor({ timeout: 3000 })
    await p.locator('.sheet button[aria-label="Fermer"]').click()
    await p.waitForTimeout(500)
    // Swiped down, the panel slides out (it used to vanish at once, 2026-12-22).
    await p.evaluate(() => { window.__slide = (q) => {
      const at = [], t0 = performance.now()
      const tick = () => {
        const e = document.querySelector(q), r = e?.getBoundingClientRect()
        if (!r?.height || performance.now() - t0 > 2500) return (window.__slid = at)
        at.push([performance.now() - t0, r.top])
        requestAnimationFrame(tick)
      }
      window.__slid = null
      tick()
    } })
    const cdp = await ctx.newCDPSession(p)
    const bar = await p.locator('#sheet .grip').boundingBox()
    const x = bar.x + bar.width / 2, y = bar.y + 4
    const touch = (type, dy) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: y + dy }] })
    await touch('touchStart', 0)
    for (let i = 1; i <= 10; i++) { await touch('touchMove', i * 9); await p.waitForTimeout(20) }
    await touch('touchEnd')
    await p.evaluate(() => window.__slide('#sheet'))
    await p.waitForFunction(() => window.__slid)
    const slid = await p.evaluate(() => window.__slid)
    const last = slid.length ? Math.round(slid[slid.length - 1][0]) : 0
    const down = slid.every((s, i) => !i || s[1] >= slid[i - 1][1] - 0.5)
    check(`${tag}: panel swiped down ${motion ? 'slides out' : 'goes at once'} (${last} ms, ${slid.length} frames)`, down && (motion ? last > 200 && last < 480 : last < 60))
    check(`${tag}: panel closed afterwards`, !(await p.isVisible('#sheet')) && !(await p.evaluate(() => document.getElementById('sheet').classList.contains('leaving'))))
    // The live camera: the page held after 0.5 s still (the fake camera
    // counts as still), without a flash (removed 2026-12-22): nothing laid
    // over the stage while it freezes.
    await p.evaluate(() => {
      window.__flashes = 0
      const stage = document.getElementById('stage')
      new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.id === 'flash' || n.getAnimations?.().length) window.__flashes++ }).observe(stage, { childList: true, subtree: true })
    })
    await p.locator('#freeze').click()
    await p.waitForFunction(() => document.getElementById('stage').dataset.mode === 'live', null, { timeout: 15000 })
    await p.waitForFunction(() => window.__shiori().hold, null, { timeout: 15000 }).catch(() => {})
    await p.waitForTimeout(60)
    await p.screenshot({ path: `/tmp/shots/anim-${tag}-flash.png` })
    const fl = await p.evaluate(() => ({ hold: window.__shiori().hold, n: window.__flashes }))
    const el = await p.evaluate(() => !!document.getElementById('flash'))
    check(`${tag}: page held without a flash (${fl.n})`, fl.hold && fl.n === 0 && !el)
    await ctx.close()
  }
  await b.close()
  console.log(bad ? `${bad} FAIL` : 'ALL OK')
  process.exit(bad ? 1 : 0)
})()
