// Correcting a misread character (« Correction v2 », option A, chosen by the
// user on 2026-12-22). Usage, after a test build (VITE_TEST=1 npm run build,
// npx vite preview --port 5200) and python3 scripts/test/gen-pages.py /tmp/synth:
//   node scripts/test/correct.cjs http://localhost:5200/ [light]
// The generated page is read right, so right characters are turned into others.
// The pencil opens the sheet for the active bubble; the reader's other signs,
// typing, taking off, another reading, the sentence typed again; « Annuler ».
// The page, the panel, the history (search included) and the Carnet follow;
// all of it is still there after a reload, and when the page is scanned again.
// A scan from before 2026-12-22 (no other signs kept) is read again for them.
// With « live » instead of a theme, on the camera (the clip of again.cjs,
// /tmp/vid/page.mjpeg): the pencil shows on a held image and freezes it, a
// sentence is corrected, and going back to the camera works.
// Screenshots in /tmp/shots/fix-*.png.
const { chromium } = require('playwright')
const URL = process.argv[2]
const live = process.argv[3] === 'live'
const theme = process.argv[3] === 'light' ? 'light' : 'dark'
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(72), ok ? 'ok' : 'FAIL') }
;(async () => {
  const b = await chromium.launch(live ? { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=/tmp/vid/page.mjpeg'] } : {})
  const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, hasTouch: true, ...(live ? { permissions: ['camera'] } : {}) })
  const p = await ctx.newPage()
  p.setDefaultTimeout(8000)
  p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { bad++; console.log('CSP FAIL', m.text()) } })
  p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
  await p.addInitScript((theme) => {
    localStorage.setItem('shiori1.onboarded', '1')
    if (!localStorage.getItem('shiori1.settings')) localStorage.setItem('shiori1.settings', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1, theme }))
  }, theme)
  const shot = (name) => p.screenshot({ path: `/tmp/shots/fix-${name}-${theme}.png` })
  const all = (store) => p.evaluate((store) => new Promise((res) => {
    const rq = indexedDB.open('shiori1')
    rq.onsuccess = () => { const g = rq.result.transaction(store).objectStore(store).getAll(); g.onsuccess = () => { res(g.result.map(({ image, thumb, ...x }) => x)); rq.result.close() } }
  }), store)
  const bubbles = () => p.evaluate(() => window.__bubbles().map((b) => b.text))
  const has = async (t) => (await bubbles()).includes(t)
  const panel = p.locator('#sheet-text')
  const pencil = p.locator('#sheet-fix')
  const dialog = p.locator('.bottom[role=dialog]')
  const sign = (c, n = 0) => dialog.locator('.signs button', { hasText: c }).nth(n)
  const main = dialog.locator('.foot .seal')
  const res = dialog.locator('.res')
  const field = dialog.getByLabel('Ou tape le bon')
  const undo = p.locator('.undo')
  const shut = async () => { await dialog.waitFor({ state: 'detached' }); await p.waitForTimeout(200) }
  const open = async () => { await pencil.click(); await dialog.waitFor(); await p.waitForTimeout(400) }
  const until = async (f) => { for (let k = 0; k < 50; k++) { if (await f()) return true; await p.waitForTimeout(100) } return false }
  const says = (re) => until(async () => re.test(await res.innerText().catch(() => '')))
  const swap = async (from, to) => { await sign(from).click(); await field.fill(to); await p.waitForTimeout(300) }
  const read = async (input, n) => {
    await p.setInputFiles(input, '/tmp/synth/manga1.jpg')
    for (let k = 0; k < 600; k++) { const s = await all('scans'); if (s.length && s[0].at > n) return; await p.waitForTimeout(200) }
  }
  const end = async () => {
    await b.close()
    console.log(bad ? `FAIL: ${bad} problem(s)` : 'OK')
    process.exitCode = bad ? 1 : 0
  }
  if (live) {
    const mode = () => p.evaluate(() => document.getElementById('stage').dataset.mode)
    await p.goto(URL)
    await p.click('#start')
    await p.waitForFunction(() => window.__sentences().length > 0, null, { timeout: 90000 }); await p.waitForTimeout(1200)
    check('held image, panel collapsed: no pencil', (await mode()) === 'live' && (await pencil.isHidden()))
    await p.locator('#sheet').click(); await p.waitForTimeout(600)
    check('panel open: the pencil', await pencil.isVisible())
    const before = await p.evaluate(() => window.__sentences().map((s) => s.text))
    await open()
    check('the image is frozen', (await mode()) === 'frozen')
    const k = Math.floor((await dialog.locator('.signs button').count()) / 2)
    await dialog.locator('.signs button').nth(k).click(); await field.fill('猫'); await p.waitForTimeout(300)
    await shot('live')
    await main.click(); await shut()
    const after = await p.evaluate(() => window.__sentences().map((s) => s.text))
    check('one sentence corrected', after.length === before.length && after.filter((t, i) => t !== before[i]).length === 1 && after.some((t, i) => t !== before[i] && t.includes('猫')))
    check('kept in the history', await until(async () => (await all('scans'))[0]?.fixes?.length === 1))
    await undo.getByRole('button').click(); await p.waitForTimeout(400)
    await p.click('#freeze')
    check('back to the camera', await until(async () => (await mode()) === 'live'))
    return end()
  }
  const RAIN = '今日は朝から雨が降っていた', SNOW = '今日は朝から雪が降っていた'

  await p.goto(URL)
  await read('#photo-intro', 0)
  await p.waitForTimeout(1500)
  check('the page as read', await has(RAIN))
  const [first] = await all('scans')
  check('the reader’s other signs are kept, one list per character', first.items.every((it) => it.alts?.length === [...it.text].length && it.alts.every((a, i) => ![...a].includes([...it.text][i]))))
  check('pencil in the panel’s header, named', (await pencil.getAttribute('aria-label')) === 'Corriger la bulle')
  check('nothing added to the list', (await panel.locator('button').count()) === 0)

  // A word and its kanji, saved from the first bubble.
  await panel.locator('.words li', { hasText: '雨' }).first().click()
  await p.waitForSelector('.sheet[role=dialog]'); await p.waitForTimeout(900)
  await p.getByRole('button', { name: 'Ajouter au carnet' }).click()
  await p.getByRole('button', { name: 'Ajouter 雨 au carnet' }).click(); await p.waitForTimeout(300)
  await p.locator('.sheet button[aria-label="Fermer"]').click(); await p.waitForTimeout(600)
  // And one that is read right, from the same bubble.
  await panel.locator('.words li', { hasText: '朝' }).first().click()
  await p.waitForSelector('.sheet[role=dialog]'); await p.waitForTimeout(900)
  await p.getByRole('button', { name: 'Ajouter au carnet' }).click(); await p.waitForTimeout(300)
  await p.locator('.sheet button[aria-label="Fermer"]').click(); await p.waitForTimeout(600)
  await shot('panel')

  // The sheet, and the other bubbles.
  await open()
  const nav = async () => (await dialog.locator('.nav').innerText()).replace(/\s+/g, ' ').trim()
  check(`« ${await nav()} »`, /^Bulle 1 \/ 3$/.test(await nav()))
  check('its characters', (await dialog.locator('.signs').innerText()).replace(/\s/g, '') === RAIN)
  check('« Corriger » waits for a change', await main.isDisabled())
  await shot('open')
  await dialog.getByRole('button', { name: 'Bulle suivante' }).click(); await p.waitForTimeout(400)
  check('next bubble, also in the panel', (await nav()) === 'Bulle 2 / 3' && /誰/.test(await panel.locator('.entry.focus').innerText()))
  await dialog.getByRole('button', { name: 'Bulle précédente' }).click(); await p.waitForTimeout(400)
  check('and back', (await nav()) === 'Bulle 1 / 3' && (await dialog.getByRole('button', { name: 'Bulle précédente' }).isDisabled()))

  // Another sign.
  await sign('雨').click()
  await until(async () => (await dialog.locator('.others button').count()) > 0)
  const others = await dialog.locator('.others button').allInnerTexts()
  check(`other signs: ${others.join(' ')}`, others.length >= 3 && others.length <= 6 && !others.includes('雨') && new Set(others).size === others.length)
  check('what it means now', await says(/^雨が降る \(あめがふる\)\s*: to rain/))
  await dialog.locator('.others button').first().click()
  check('a sign touched: « Corriger » ready, arrows off', (await main.isEnabled()) && (await dialog.getByRole('button', { name: 'Bulle suivante' }).isDisabled()))
  await shot('sign')
  await dialog.locator('.others button').first().click()
  check('touched again: nothing to correct', await main.isDisabled())
  await field.fill('雪')
  check('typed: its meaning', await says(/^雪 \(ゆき\)\s*: snow/))
  await main.click()

  // The Carnet: asked, once for the word and the kanji.
  await dialog.locator('.swap').first().waitFor(); await p.waitForTimeout(400)
  await shot('carnet')
  check('page corrected behind', (await has(SNOW)) && !(await has(RAIN)))
  check('the Carnet’s question', /Et dans ton carnet/.test(await dialog.innerText()) && (await dialog.locator('.swap').count()) === 2 && /Tu avais ajouté 雨が降る et 雨 depuis cette bulle/.test(await dialog.innerText()) && /repart à «.nouveau.» au quiz/.test(await dialog.innerText()))
  check('nothing changed there before the answer', (await all('words')).some((w) => w.word === '雨が降る'))
  await dialog.getByRole('button', { name: 'Tout remplacer' }).click(); await shut()
  const words = await all('words'), kanji = await all('kanji')
  const snow = words.find((w) => w.word === '雪')
  check('word and kanji replaced', words.length === 2 && kanji.length === 1 && kanji[0].ch === '雪' && kanji[0].from === '雪' && kanji[0].meanings.includes('snow') && snow?.reading === 'ゆき' && !snow.quiz && snow.scan === first.id)
  check('the sentence of the other word follows', words.every((w) => w.context === SNOW))
  check(`« ${(await undo.locator('span').innerText())} »`, /^雨 corrigé en 雪\. Carnet mis à jour\.$/.test(await undo.locator('span').innerText()))
  check('panel: furigana and meaning', /雪[\s\S]*ゆき[\s\S]*snow/.test(await panel.locator('.entry.focus').innerText()) && (await panel.locator('.words li.saved', { hasText: '雪' }).count()) === 1)
  await shot('done')
  await undo.getByRole('button').click(); await p.waitForTimeout(600)
  const back = await all('words')
  check('« Annuler »: page, history and Carnet as before', (await has(RAIN)) && !(await all('scans'))[0].fixes?.length && (await all('scans'))[0].text === first.text && back.length === 2 && back.some((w) => w.word === '雨が降る') && back.every((w) => w.context === RAIN) && (await all('kanji'))[0].ch === '雨')

  // Kept as it is in the Carnet.
  await open(); await swap('雨', '雪'); await main.click()
  await dialog.locator('.swap').first().waitFor()
  await dialog.getByRole('button', { name: 'Garder comme avant' }).click(); await shut()
  check('« Garder comme avant »: the Carnet keeps 雨', (await all('words')).some((w) => w.word === '雨が降る') && (await has(SNOW)))

  // Another reading.
  await open(); await sign('今').click(); await says(/今日/)
  await dialog.getByRole('radio', { name: 'Sa lecture' }).click()
  const rs = await dialog.locator('.readings button').allInnerTexts()
  check(`readings: ${rs.join(' ')}`, rs.includes('今日 (きょう)') && rs.includes('今日 (こんにち)'))
  await dialog.getByRole('button', { name: '今日 (こんにち)' }).click()
  await shot('reading')
  await main.click(); await shut()
  check('reading: panel and list', /こんにち/.test(await panel.locator('.entry.focus .line').innerText()) && /今日 \(こんにち\)/.test(await panel.locator('.entry.focus .words').innerText()) && /^Lecture changée.: こんにち\.$/.test(await undo.locator('span').innerText()))

  // One taken off, in another bubble; then a sentence typed again.
  await open(); await dialog.getByRole('button', { name: 'Bulle suivante' }).click(); await p.waitForTimeout(300)
  await sign('。').click(); await dialog.getByRole('button', { name: 'Effacer' }).click()
  check('« sera effacé »', await says(/Le caractère 。 sera effacé/))
  check('no reading for a sign without kanji', await dialog.getByRole('radio', { name: 'Sa lecture' }).isDisabled())
  await main.click(); await shut()
  check('taken off', await has('店の奥には誰もいなかった'))
  await open()
  await dialog.getByRole('button', { name: /Retaper la bulle/ }).click(); await p.waitForTimeout(200)
  await dialog.locator('textarea').fill('店の奥には本当に誰もいなかった。'); await shot('whole')
  await main.click(); await shut()
  check('typed again, with characters the reader had skipped', (await has('店の奥には本当に誰もいなかった。')) && /本当/.test(await panel.locator('.entry.focus .words').innerText()))
  const texts = await bubbles()

  // The history.
  const kept = (await all('scans'))[0]
  check('kept with its page, place in the list unchanged', kept.at === first.at && kept.fixes.length >= 4 && kept.text.replace(/\n/g, '').includes('雪が'))
  await p.locator('#close').click(); await p.waitForTimeout(500)
  await p.reload()
  await p.locator('.tabbar .tab', { hasText: 'Historique' }).click(); await p.waitForTimeout(700)
  const found = async (q) => { await p.locator('.search input').fill(q); await p.waitForTimeout(400); return p.locator('ul.list li').count() }
  check('search finds the corrected text, not the misread one', (await found('雪')) > 0 && (await found('雨')) === 0)
  await p.locator('.search input').fill('雪'); await p.waitForTimeout(400)
  await p.getByRole('button', { name: /今日は朝から/ }).first().click(); await p.waitForTimeout(1500)
  check('reopened after a reload: still corrected', (await bubbles()).join('|') === texts.join('|') && /こんにち/.test(await panel.innerText()))

  // The same page scanned again: read anew, corrections put back.
  await read('#photo', kept.at); await p.waitForTimeout(1200)
  const again = await all('scans')
  check('scanned again: one scan, corrections put back', again.length === 1 && again[0].fixes.length === kept.fixes.length && again[0].text === kept.text)
  check('on the page shown too', (await bubbles()).join('|') === texts.join('|') && /こんにち/.test(await panel.innerText()))

  // A scan kept before: no other signs, its line is read again.
  await p.evaluate(() => new Promise((res) => {
    const rq = indexedDB.open('shiori1')
    rq.onsuccess = () => {
      const tx = rq.result.transaction('scans', 'readwrite'), s = tx.objectStore('scans')
      s.openCursor().onsuccess = (e) => { const r = e.target.result; if (r) { r.update({ ...r.value, items: r.value.items.map(({ alts, ...it }) => it) }); r.continue() } }
      tx.oncomplete = () => { rq.result.close(); res() }
    }
  }))
  await p.setViewportSize({ width: 375, height: 667 })
  await p.reload()
  await p.locator('.tabbar .tab', { hasText: 'Historique' }).click(); await p.waitForTimeout(700)
  await p.getByRole('button', { name: /今日は朝から/ }).first().click(); await p.waitForTimeout(1500)
  await open(); await sign('朝').click()
  const t0 = Date.now()
  while (Date.now() - t0 < 60000 && !(await dialog.locator('.others button').count())) await p.waitForTimeout(200)
  const late = await dialog.locator('.others button').allInnerTexts()
  check(`older scan: signs found again (${late.join(' ')})`, late.length >= 3 && !late.includes('朝'))
  const box = await dialog.boundingBox()
  const f = await main.boundingBox()
  check('small screen: the sheet fits, its button in view', box.y >= 0 && box.x === 0 && box.width === 375 && f.y + f.height <= 667 && (await p.evaluate(() => document.querySelector('.bottom .scroll').scrollWidth <= 375)))
  await shot('small')
  await dialog.getByRole('button', { name: 'Annuler' }).click(); await shut()
  check('« Annuler » on the sheet changes nothing', (await bubbles()).join('|') === texts.join('|'))
  const h = await p.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); const t = r('#sheet-title'), m = r('#sheet-mode'), f = r('#sheet-fix'), c = r('#sheet-close'); return t.right <= m.left && m.right <= f.left && f.right <= c.left && c.right <= 375 })
  check('small screen: the panel’s header on one line', h)
  await shot('small-panel')
  await end()
})()
