// Home screen (mockups « Accueil v2 » and « v3 », 2026-12-22). Usage, after a build
// (npm run build, npx vite preview --port 5200), generated pages (python3
// scripts/test/gen-pages.py /tmp/synth) and the fake camera clip of again.cjs:
//   node scripts/test/home.cjs http://localhost:5200/ [dark|light]
// First day: « Ta première page », models' download shown then gone and kept
// for offline, « Photo » and « Ouvrir la caméra » aligned with each other and
// with the cards. Then, with scans, books and words put in the database: last
// page (reopened, ✕ comes back), books (a book opens, « Tout voir », the shelf beyond
// 3: slid by the finger, kept in place), « à
// travailler » (same number as the Quiz tab) and Quiz; each part gone when it has
// nothing to show. Camera: opened from the home screen only by a tap,
// « Éteindre » comes back to it, a refused camera and a crash say so there.
// Screenshots in /tmp/shots/home-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2]
const theme = process.argv[3] || 'dark'
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(74), ok ? 'ok' : 'FAIL') }

;(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=/tmp/vid/page.mjpeg'] })
  const open = async (viewport, extra = () => {}) => {
    const ctx = await b.newContext({ viewport, deviceScaleFactor: 2, hasTouch: true, permissions: ['camera'] })
    const p = await ctx.newPage()
    p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
    p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { bad++; console.log('CSP FAIL', m.text()) } })
    await p.addInitScript((theme) => {
      localStorage.setItem('shiori1.onboarded', '1')
      localStorage.setItem('shiori1.settings', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1, theme }))
      window.__gum = 0
      const md = navigator.mediaDevices
      const gum = md.getUserMedia.bind(md)
      md.getUserMedia = (c) => { window.__gum++; return window.__refuse ? Promise.reject(new DOMException('Permission denied', 'NotAllowedError')) : gum(c) }
    }, theme)
    await p.addInitScript(extra)
    return { ctx, p }
  }
  const box = (p, s) => p.locator(s).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom } })
  // Same top, same bottom, on the edges of the cards, above the tab bar.
  async function aligned(p, tag) {
    const photo = await box(p, '#intro .row label')
    const cam = await box(p, '#start')
    const bar = await box(p, '.tabbar')
    const card = (await p.locator('#intro .card.last').count()) ? await box(p, '#intro .card.last') : { l: 18, r: p.viewportSize().width - 18 }
    const same = (a, c) => Math.abs(a - c) < 0.6
    check(`${tag}: Photo and Ouvrir la caméra on one line (${photo.t}–${photo.b} / ${cam.t}–${cam.b})`, same(photo.t, cam.t) && same(photo.b, cam.b))
    check(`${tag}: on the edges of the cards (${photo.l}, ${cam.r} / ${card.l}, ${card.r})`, same(photo.l, card.l) && same(cam.r, card.r))
    check(`${tag}: above the tab bar, no sideways scroll`, cam.b <= bar.t && cam.b > bar.t - 20 && (await p.evaluate(() => document.querySelector('#intro .page').scrollWidth <= innerWidth)))
  }
  const shot = (p, name) => p.screenshot({ path: `/tmp/shots/home-${name}-${theme}.png` })
  const tabbar = (p, name) => p.locator('.tabbar .tab', { hasText: name }).click()
  const mode = (p) => p.evaluate(() => document.getElementById('stage').dataset.mode)
  const home = (p) => p.isVisible('#intro')

  // ---- First day.
  const { ctx, p } = await open({ width: 430, height: 932 })
  // Slow network: the models take a few seconds.
  const cdp = await ctx.newCDPSession(p)
  await cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true })
  await ctx.route(/PP-OCRv6_small_rec/, async (r) => { await new Promise((ok) => setTimeout(ok, 2500)); await r.continue() })
  await p.goto(URL)
  const load = p.locator('#intro .load')
  const seen = await load.waitFor({ timeout: 40000 }).then(() => load.innerText(), () => '')
  check(`first day: models' download shown (${seen.trim()})`, /Préparation de la lecture : \d+ Mo sur 31/.test(seen.replace(/\s/g, ' ')))
  await p.waitForTimeout(300)
  await shot(p, 'first')
  check('first day: « Ta première page », nothing else', (await p.getByText('Ta première page').isVisible()) && !(await p.locator('#intro .last, #intro .shelf, #intro .work').count()))
  await aligned(p, 'first day')
  await load.waitFor({ state: 'detached', timeout: 60000 }).catch(() => {})
  check('download line gone at the end', (await load.count()) === 0)
  const kept = await p.evaluate(async () => (await (await caches.open('shiori-app')).keys()).filter((r) => /small_(det|rec)|ppocrv6_dict/.test(r.url)).length)
  check(`models kept for offline (${kept})`, kept === 3)
  check('no camera request at launch', (await p.evaluate(() => window.__gum)) === 0)
  await ctx.unroute(/PP-OCRv6_small_rec/)

  // ---- Scans, books and words in the database.
  await p.evaluate(async () => {
    const pic = (n, w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = '#f3ecdf'; x.fillRect(0, 0, w, h); x.fillStyle = '#222'; x.font = `${w / 6}px serif`; for (let i = 0; i < 4; i++) x.fillText('本を読む'[i], w * 0.7, (h / 5) * (i + 1)); x.fillText(String(n), w * 0.1, h * 0.9); return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8)) }
    const now = Date.now()
    const day = 864e5
    const books = [['ba', '夏の雲', 0, 9], ['bb', '夜の海辺', 1, 5], ['bc', '駅前の猫', 5, 7], ['bd', 'Vieux livre', 2, 30]].map(([id, title, look, d]) => ({ id, title, look, created: now - d * day }))
    const scans = []
    for (const [i, [book, ago]] of [['ba', 3], ['ba', 2], ['ba', 1], ['bb', 4], ['bb', 5], [undefined, 6]].entries()) {
      const at = now - ago * day
      scans.push({ id: `${at.toString(36)}-t${i}`, at, source: 'photo', kind: 'manga', count: 3, text: `雨が降って${i}\nきたね`, image: await pic(i, 1200, 1600), thumb: await pic(i, 180, 240), w: 1200, h: 1600, readW: 1200, readH: 1600, items: [{ text: '雨が降って', box: { x: 800, y: 200, width: 100, height: 500 }, confidence: 0.99 }], tokens: [[{ surface: '雨', reading: 'あめ', base: '雨', start: 0 }]], book })
    }
    const words = [['約束', 'やくそく', undefined], ['駅', 'えき', undefined], ['雨', 'あめ', undefined], ['学校', 'がっこう', { reading: [1, 1], meaning: [1, 1] }]].map(([word, reading, quiz], i) => ({ id: `${word}|${reading}`, word, reading, senses: ['x'], level: 5, added: now - i * 1000, ...(quiz ? { quiz } : {}) }))
    const kanji = [{ ch: '雨', meanings: ['rain'], on: ['ウ'], kun: ['あめ'], level: 5, added: now }]
    await new Promise((res, rej) => {
      const rq = indexedDB.open('shiori1')
      rq.onsuccess = () => {
        const tx = rq.result.transaction(['books', 'scans', 'words', 'kanji'], 'readwrite')
        for (const [s, l] of Object.entries({ books, scans, words, kanji })) for (const x of l) tx.objectStore(s).put(x)
        tx.oncomplete = () => { rq.result.close(); res() }
        tx.onerror = () => rej(tx.error)
      }
    })
  })
  await p.reload()
  await p.locator('#intro .last').waitFor()
  await p.waitForTimeout(900)
  check('second launch: no download line', (await load.count()) === 0)
  const txt = async (s) => (await p.locator(s).innerText()).replace(/\s+/g, ' ')
  check(`last page: ${await txt('#intro .last')}`, /^夏の雲 Page 3 sur 3 Hier à \d\d:\d\d Reprendre$/.test((await txt('#intro .last .txt'))))
  check('its sharp image (640 px)', await p.locator('#intro .pic img').evaluate((i) => i.complete && i.naturalHeight === 640))
  const names = await p.locator('#intro .shelf button').evaluateAll((l) => l.map((e) => e.getAttribute('aria-label')))
  check(`4 books, latest first (${names.join(' · ')})`, names.join('|') === '夏の雲, 3 pages|夜の海辺, 2 pages|駅前の猫, 0 page|Vieux livre, 0 page')
  const under = await p.locator('#intro .shelf button').evaluateAll((l) => l.filter((e) => /\d|page/.test(e.innerText)).length)
  check('no number of pages under them', under === 0)
  check('the latest one shows its cover, the others stand on their edge', (await p.locator('#intro .shelf .cover').count()) === 1 && (await p.locator('#intro .shelf .spine').count()) === 3)
  check(`${await txt('#intro .work h2')}`, (await txt('#intro .work h2')) === '3 à travailler')
  await aligned(p, 'every day')
  await shot(p, 'full')

  // Last page and ✕; no trace of the camera.
  await p.click('#intro .last')
  // The home screen goes away once the page is ready: longer on a busy machine.
  await p.waitForFunction(() => document.querySelector('#intro').hidden && document.querySelector('#intro').dataset.leaving === undefined, null, { timeout: 5000 }).catch(() => {})
  await p.waitForTimeout(300)
  check(`« Reprendre »: page open (${await txt('#topbar .pill')})`, (await mode(p)) === 'photo' && (await txt('#topbar .pill')) === 'Page 3 / 3' && !(await home(p)) && /accueil/.test(await p.getAttribute('#close', 'aria-label')))
  await p.click('#close')
  await p.waitForTimeout(600)
  check('✕: back on the home screen', (await home(p)) && (await p.locator('.tab[aria-current]').innerText()).trim() === 'Scanner' && !(await p.isVisible('#bar')))
  // A book opens (BookFlight): it hides the one on the shelf, its page comes in
  // when it is open, nothing is left of it at the end. Edge and cover.
  const flight = p.locator('.flight')
  const landed = () => flight.waitFor({ state: 'detached', timeout: 6000 })
  for (const [n, title] of [[0, '夏の雲'], [1, '夜の海辺']]) {
    const b = p.locator('#intro .shelf button').nth(n)
    const [was, first] = await b.evaluate((e) => new Promise((ok) => {
      const r = e.firstElementChild.getBoundingClientRect()
      e.click()
      requestAnimationFrame(() => requestAnimationFrame(() => {
        for (const a of document.querySelector('.flight').getAnimations({ subtree: true })) { a.pause(); a.currentTime = 0 }
        const q = document.querySelector(`.flight ${e.firstElementChild.classList.contains('spine') ? '.edge-face' : '.lid .face'}`).getBoundingClientRect()
        const box = (x) => [x.left, x.top, x.width, x.height].map(Math.round)
        ok([box(r), box(q), document.querySelector('.flight').getAnimations({ subtree: true }).forEach((a) => a.play())])
      }))
    }))
    check(`${title}: leaves from its place on the shelf (${was} / ${first})`, was.every((v, i) => Math.abs(v - first[i]) <= 1))
    check(`${title}: not twice on the screen`, await b.evaluate((e) => getComputedStyle(e.firstElementChild).visibility === 'hidden'))
    await p.waitForTimeout(650); await shot(p, `open-${n}`)
    // Then it closes on its place at the top of its page: the last frame of the
    // way back, compared with the cover it takes the place of. It leaves once the
    // page is drawn, hidden by the veil until then, and the opening is over (two
    // movements at once on the same element: jerky on the iPhone, 2026-12-23).
    const t = Date.now()
    const [place, hidden, end, alone] = await p.evaluate(() => new Promise((ok) => {
      const box = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 10) / 10) }
      const look = () => {
        const cover = document.querySelector('.view .bookcover > *')
        const back = document.querySelector('.flight .place')?.getAnimations().some((a) => a.effect.getComputedTiming().endTime === 700)
        if (!cover || cover.style.visibility !== 'hidden' || !back) return requestAnimationFrame(look)
        const veil = document.querySelector('.veil')
        const all = [...document.querySelector('.flight').getAnimations({ subtree: true }), ...veil.getAnimations()]
        const alone = new Set(all.map((a) => a.effect.target)).size === all.length && all.length === 4
        for (const a of all) { a.pause(); a.currentTime = 0 }
        const hidden = getComputedStyle(veil).opacity === '1'
        for (const a of all) a.currentTime = a.effect.getComputedTiming().endTime - 0.01
        const r = [box(cover), hidden && Number(getComputedStyle(veil).opacity) < 0.01, box(document.querySelector('.flight .lid .cover')), alone]
        for (const a of all) a.play()
        ok(r)
      }
      look()
    }))
    check(`${title}: closes on its place in Historique (${end} / ${place})`, hidden && place.every((v, i) => Math.abs(v - end[i]) <= 0.6))
    check(`${title}: one movement at a time`, alone)
    await landed()
    check(`${title}: its cover back on the page`, await p.locator('.view .bookcover > *').evaluate((e) => getComputedStyle(e).visibility === 'visible' && getComputedStyle(e.closest('.view')).opacity === '1'))
    check(`${title}: open on its page in Historique, book gone (${Date.now() - t} ms later)`, (await p.locator('.booktitle').innerText()) === title && (await p.locator('.view').count()) === 1)
    await tabbar(p, 'Scanner'); await p.waitForTimeout(500)
    check(`${title}: back on the shelf`, await b.evaluate((e) => getComputedStyle(e.firstElementChild).visibility === 'visible'))
  }
  await p.locator('#intro .shelf button').nth(1).click(); await p.waitForTimeout(200)
  await p.mouse.click(215, 500)
  // Well before its own end (1.9 s), with some room for a busy machine.
  await flight.waitFor({ state: 'detached', timeout: 900 }).catch(() => {})
  check('a tap skips to the page', !(await flight.count()) && (await p.locator('.booktitle').innerText()) === '夜の海辺')
  await tabbar(p, 'Scanner'); await p.waitForTimeout(500)
  await p.locator('#intro .shelf button').nth(1).click()
  await p.waitForFunction(() => document.querySelector('.view .bookcover > *')?.style.visibility === 'hidden')
  await p.mouse.click(215, 500)
  await p.waitForTimeout(50)
  check('a tap on its way back too', !(await flight.count()) && (await p.locator('.view .bookcover > *').evaluate((e) => getComputedStyle(e).visibility === 'visible' && getComputedStyle(e.closest('.view')).opacity === '1')))
  await tabbar(p, 'Scanner'); await p.waitForTimeout(500)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await p.locator('#intro .shelf button').nth(1).click(); await p.waitForTimeout(120)
  check('reduced motion: the page at once', !(await flight.count()) && (await p.locator('.booktitle').innerText()) === '夜の海辺')
  await p.emulateMedia({ reducedMotion: null })
  check('a book: its page in Historique', (await p.locator('.booktitle').innerText()) === '夜の海辺')
  await tabbar(p, 'Scanner'); await p.waitForTimeout(500)
  await p.getByRole('button', { name: 'Tout voir' }).click(); await p.waitForTimeout(600)
  check('« Tout voir »: the 4 books in Historique', (await p.locator('.view').getByText('Vieux livre').count()) > 0 && !(await p.locator('.booktitle').count()))
  await tabbar(p, 'Quiz'); await p.waitForTimeout(500)
  check('same number in the Quiz tab', (await p.locator('.go .small').innerText()) === '3 à travailler')
  await tabbar(p, 'Scanner'); await p.waitForTimeout(500)
  check('back on Scanner: home screen, no camera', (await home(p)) && (await p.evaluate(() => window.__gum)) === 0)
  await p.locator('#intro .work').getByRole('button', { name: 'Quiz' }).click(); await p.waitForTimeout(500)
  check('« Quiz »: its tab', (await p.locator('.tab[aria-current]').innerText()).trim() === 'Quiz')
  await tabbar(p, 'Scanner'); await p.waitForTimeout(500)

  // Camera: refused, opened, « Éteindre », other tab.
  await p.evaluate(() => (window.__refuse = true))
  await p.click('#start'); await p.waitForTimeout(700)
  check('camera refused: said on the home screen', (await home(p)) && /Impossible d’ouvrir la caméra/.test(await p.innerText('#intro-error')))
  await aligned(p, 'message')
  await shot(p, 'refused')
  await p.evaluate(() => (window.__refuse = false))
  await p.click('#start')
  check('home screen kept while the camera opens', await home(p))
  await p.waitForFunction(() => document.getElementById('intro').hidden, null, { timeout: 40000 }).catch(() => {})
  await p.locator('#intro').waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {})
  check('camera open: home screen gone, buttons there', (await mode(p)) === 'live' && !(await home(p)) && (await p.isVisible('#freeze')) && (await p.isVisible('#stop-camera')))
  await shot(p, 'live')
  await tabbar(p, 'Quiz'); await p.waitForTimeout(150)
  check('another tab: no home screen flashing behind', !(await home(p)))
  await p.waitForTimeout(400)
  await tabbar(p, 'Scanner'); await p.waitForTimeout(900)
  check('back: camera again, no home screen', (await mode(p)) === 'live' && !(await home(p)))
  await p.click('#stop-camera'); await p.waitForTimeout(500)
  check('« Éteindre »: home screen, message gone', (await home(p)) && !(await p.isVisible('#intro-error')) && !(await p.isVisible('#bar')))
  await shot(p, 'off')

  // The shelf: 14 books slid by the finger, kept in place on return, back to the
  // start when another book comes first; 3 books or fewer, covers only.
  const store = (put, gone) => p.evaluate(([put, gone]) => new Promise((res, rej) => { const rq = indexedDB.open('shiori1'); rq.onsuccess = () => { const tx = rq.result.transaction('books', 'readwrite'), s = tx.objectStore('books'); put.forEach((b) => s.put(b)); gone.forEach((id) => s.delete(id)); tx.oncomplete = () => { rq.result.close(); res() }; tx.onerror = () => rej(tx.error) } }), [put, gone])
  const again = async () => { await p.reload(); await p.locator('#intro .last').waitFor(); await p.waitForTimeout(500) }
  const more = ['Roman', '雨の日の手紙', '星を拾う', '古い時計', 'Yotsuba', '春の約束', '小さな灯台', 'ノルウェイの森', '銀河鉄道の夜と注文の多い料理店', 'Bibliothèque de la forêt'].map((title, i) => ({ id: `c${i}`, title, look: i % 6, created: Date.now() - (40 + i) * 864e5 }))
  await store(more, [])
  await again()
  const rail = p.locator('#intro .rail')
  const m = await rail.evaluate((e) => {
    const R = e.getBoundingClientRect(), own = [...e.querySelectorAll('button')], B = own.map((x) => x.getBoundingClientRect())
    const feet = own.map((x) => x.firstElementChild.getBoundingClientRect().bottom), slips = own.slice(1).map((x) => x.querySelector('.slip'))
    return { n: own.length, whole: B.filter((r) => r.right <= R.right).length, cut: B.some((r) => r.left < R.right && r.right > R.right), edges: R.left === 0 && R.right === innerWidth, flat: Math.max(...feet) - Math.min(...feet) < 0.6, more: e.scrollWidth - e.clientWidth, in: slips.every((s) => s.firstElementChild.getBoundingClientRect().height <= s.clientHeight - 11), page: document.querySelector('#intro .page').scrollWidth <= innerWidth }
  })
  check(`14 books: ${m.whole} whole, one cut by the edge, ${m.more} px to slide`, m.n === 14 && m.whole >= 6 && m.cut && m.more > 200)
  check('shelf from edge to edge, books on the board, titles inside their slip', m.edges && m.flat && m.in && m.page)
  await shot(p, 'shelf')
  const swipe = async () => {
    const r = await rail.boundingBox()
    const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: r.y + 60 }] })
    await touch('touchStart', 380)
    for (let x = 360; x >= 40; x -= 20) { await touch('touchMove', x); await p.waitForTimeout(16) }
    await touch('touchEnd'); await p.waitForTimeout(900)
  }
  await swipe()
  const at = await rail.evaluate((e) => e.scrollLeft)
  check(`slid by the finger (${Math.round(at)} px), no book opened`, at > 150 && (await home(p)))
  await rail.evaluate((e) => (e.scrollLeft = 9999)); await p.waitForTimeout(150)
  await shot(p, 'shelf-end')
  const end = await rail.evaluate((e) => ({ x: e.scrollLeft, gap: innerWidth - [...e.querySelectorAll('button')].at(-1).getBoundingClientRect().right }))
  check(`end of the shelf: last book whole, ${end.gap} px from the edge`, Math.abs(end.gap - 18) < 1)
  await p.locator('#intro .shelf button').last().click(); await p.waitForTimeout(100); await landed()
  check('last book: its page in Historique', (await p.locator('.booktitle').innerText()) === 'Bibliothèque de la forêt')
  await tabbar(p, 'Scanner'); await p.waitForTimeout(500)
  check('back: the shelf where it was', Math.abs((await rail.evaluate((e) => e.scrollLeft)) - end.x) < 1)
  await p.getByRole('button', { name: 'Tout voir' }).click(); await p.waitForTimeout(500)
  await p.getByRole('button', { name: 'Nouveau livre' }).click()
  await p.locator('.view form input').first().fill('Tout neuf')
  await p.getByRole('button', { name: 'Créer' }).click(); await p.waitForTimeout(500)
  await tabbar(p, 'Scanner'); await p.waitForTimeout(500)
  check('a new book: first on the shelf, back to its start', (await p.locator('#intro .shelf button').first().getAttribute('aria-label')) === 'Tout neuf, 0 page' && (await rail.evaluate((e) => e.scrollLeft)) === 0)
  const fresh = await p.evaluate(() => new Promise((res) => { const rq = indexedDB.open('shiori1'); rq.onsuccess = () => { const q = rq.result.transaction('books').objectStore('books').getAll(); q.onsuccess = () => { rq.result.close(); res(q.result.find((b) => b.title === 'Tout neuf').id) } } }))
  await store([], ['bd', fresh, ...more.map((b) => b.id)])
  await again()
  check('3 books: covers only, nothing slides', (await p.locator('#intro .shelf .cover').count()) === 3 && !(await p.locator('#intro .rail, #intro .spine').count()))
  await shot(p, 'three')

  // Nothing left to work on, no book, no scan.
  await p.evaluate(() => new Promise((res) => { const rq = indexedDB.open('shiori1'); rq.onsuccess = () => { const tx = rq.result.transaction(['words', 'kanji', 'books'], 'readwrite'); tx.objectStore('words').delete('約束|やくそく'); tx.objectStore('words').delete('駅|えき'); tx.objectStore('words').delete('雨|あめ'); tx.objectStore('kanji').clear(); tx.objectStore('books').clear(); tx.oncomplete = () => { rq.result.close(); res() } } }))
  await p.reload(); await p.locator('#intro .last').waitFor(); await p.waitForTimeout(400)
  check(`page without a book: its first line (${await txt('#intro .last .txt')})`, /^雨が降って2 3 bulles Hier/.test(await txt('#intro .last .txt')))
  check('no book, nothing to work on: no empty part', !(await p.locator('#intro .shelf, #intro .work, #intro .rib').count()))
  await ctx.close()

  // ---- Small screen, app closed by the iPhone last time.
  {
    const { ctx, p } = await open({ width: 375, height: 667 }, () => {
      if (!sessionStorage.getItem('x')) { sessionStorage.setItem('x', '1') }
    })
    await p.goto(URL); await p.waitForTimeout(1200)
    await aligned(p, '375 pt')
    await p.evaluate(() => { document.getElementById('crash').hidden = false; document.getElementById('crash-text').textContent = 'L’app s’est fermée d’un coup la dernière fois, pendant : « lecture 1440×1920 ». Copie le rapport et envoie-le-moi pour que je regarde.' })
    await aligned(p, '375 pt, crash message')
    const c = await box(p, '#crash')
    check('crash message whole, above the buttons', c.b <= (await box(p, '#start')).t && c.t >= 0 && (await p.isVisible('#crash-copy')) && (await p.locator('#crash').evaluate((e) => e.scrollHeight <= e.clientHeight + 1)))
    await shot(p, 'small')
    await ctx.close()
  }
  await b.close()
  console.log(bad ? `${bad} FAIL` : 'ALL OK')
  process.exit(bad ? 1 : 0)
})()
