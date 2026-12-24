// Scan history and export/import (v1 milestone 4). Usage, after a test build
// (VITE_TEST=1 npm run build, npx vite preview --port 5200), generated pages
// (python3 scripts/test/gen-pages.py /tmp/synth) and the fake camera clip of
// again.cjs (/tmp/vid/page.mjpeg):
//   node scripts/test/history.cjs http://localhost:5200/ [dark|light]
// Three photos read (one turned: same scan, updated; one read again: not added,
// moved to the top), a frozen image of the camera; the Historique tab lists
// them by day with thumbnail and line;
// search; reopening a scan shows the same bubbles without a new read, « ✕ »
// comes back to the list; kept after a reload; export with and without
// images (download), erase everything, import: all back. Screenshots in
// /tmp/shots/h-*.png.
const { chromium } = require('playwright')
const fs = require('fs')
const URL = process.argv[2], theme = process.argv[3] || 'dark'
let bad = 0
const check = (what, ok) => { if (!ok) bad++; console.log(what.padEnd(60), ok ? 'ok' : 'FAIL') }
;(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=/tmp/vid/page.mjpeg'] })
  const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, hasTouch: true, permissions: ['camera'], acceptDownloads: true })
  const p = await ctx.newPage()
  await p.addInitScript(() => localStorage.setItem('shiori1.onboarded', '1')) // skip the first-launch presentation
  p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { process.exitCode = 1; console.log('CSP FAIL', m.text()) } }) // blocked by the CSP
  p.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message) })
  p.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text()) })
  await p.addInitScript((theme) => localStorage.setItem('shiori1.settings', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1, theme })), theme)
  await p.goto(URL)
  const status = () => p.evaluate(() => document.getElementById('status').innerText)
  const mode = () => p.evaluate(() => document.getElementById('stage').dataset.mode)
  const bubbleTexts = () => p.evaluate(() => window.__bubbles().map((b) => b.text))
  async function read(trigger) {
    const prev = await status()
    await trigger()
    await p.waitForFunction((prev) => { const s = document.getElementById('status').innerText; return /zones/.test(s) && s !== prev }, prev, { timeout: 240000 })
    await p.waitForTimeout(1500) // the scan is written after the read
  }
  const count = () => p.evaluate(() => new Promise((res) => {
    const rq = indexedDB.open('shiori1')
    rq.onsuccess = () => { const c = rq.result.transaction('scans').objectStore('scans').count(); c.onsuccess = () => { res(c.result); rq.result.close() } }
  }))

  await read(() => p.setInputFiles('#photo-intro', '/tmp/synth/manga1.jpg'))
  const mangaBubbles = await bubbleTexts()
  check(`photo 1 kept (${await count()})`, (await count()) === 1)
  // (The generated novel and text pages reuse the same sentences, so they
  // count as one page: use pages that differ.)
  await read(() => p.setInputFiles('#photo', '/tmp/synth/sparse.jpg'))
  check('photo 2 kept', (await count()) === 2)
  await read(() => p.setInputFiles('#photo', '/tmp/synth/h2.jpg'))
  check('photo 3 kept', (await count()) === 3)
  await read(() => p.click('#rotate'))
  check('turned photo: same scan updated, not a new one', (await count()) === 3)
  // The same page again: no new scan, it moves to the top.
  await read(() => p.setInputFiles('#photo', '/tmp/synth/sparse.jpg'))
  const top = await p.evaluate(() => new Promise((res) => {
    const rq = indexedDB.open('shiori1')
    rq.onsuccess = () => { const g = rq.result.transaction('scans').objectStore('scans').getAll(); g.onsuccess = () => res(g.result.sort((a, b) => b.at - a.at)[0].text) }
  }))
  check(`same page again: not added (${await count()}), moved to the top`, (await count()) === 3 && /駅前/.test(top))
  const sizes = await p.evaluate(() => new Promise((res) => {
    const rq = indexedDB.open('shiori1')
    rq.onsuccess = () => { const g = rq.result.transaction('scans').objectStore('scans').getAll(); g.onsuccess = () => res(g.result.map((e) => [e.image.size, e.thumb.size, e.w, e.h, e.kind, e.count])) }
  }))
  console.log('   sizes (image, thumb, w, h, kind, count):', JSON.stringify(sizes))
  check('images about 200 KB or less, thumbnails small', sizes.every(([i, t]) => i < 450_000 && t < 40_000))

  // Back to the camera, then to the history tab.
  await p.click('#close')
  await p.waitForTimeout(3000)
  await p.locator('.tabbar .tab', { hasText: 'Historique' }).click()
  await p.waitForTimeout(600)
  const rows = p.locator('.list li')
  check(`list shows 3 scans (${await rows.count()})`, (await rows.count()) === 3)
  check('grouped under « Aujourd’hui »', /aujourd/i.test(await p.locator('.day').first().innerText()))
  const metas = await p.locator('.list .m').allInnerTexts()
  console.log('   metas:', JSON.stringify(metas))
  check('meta lines « Manga · N bulles · hh:mm » etc.', metas.some((m) => /^Manga · \d+ bulles? · \d\d:\d\d$/.test(m)) && metas.every((m) => /· \d\d:\d\d$/.test(m)))
  check('thumbnails loaded', await p.evaluate(() => [...document.querySelectorAll('.list img')].every((i) => i.complete && i.naturalWidth > 0)))
  await p.screenshot({ path: `/tmp/shots/h-list-${theme}.png` })
  const first = (await p.locator('.list .t').allInnerTexts())
  // (The generated pages share their sentences: a word of one is in the
  // others. Check that the search keeps the matching rows and drops the rest.)
  await p.locator('.search input').fill(first[2].slice(0, 3))
  await p.waitForTimeout(200)
  const found = await rows.count()
  await p.locator('.search input').fill('猫猫猫')
  await p.waitForTimeout(200)
  check(`search filters the list (${found} then ${await rows.count()})`, found >= 1 && (await rows.count()) === 0)
  await p.locator('.search input').fill('')

  // Reopen the manga scan: same bubbles, no new read.
  const mangaRow = rows.last() // the oldest: manga1.jpg
  await mangaRow.click()
  await p.waitForTimeout(1500)
  check('reopened: photo mode, only ✕ at the top left, back to the history', (await mode()) === 'photo' && (await p.locator('#topbar').innerText()).trim() === '' && /historique/.test(await p.locator('#close').getAttribute('aria-label')))
  const again = await bubbleTexts()
  check(`reopened: same ${mangaBubbles.length} bubbles`, JSON.stringify(again) === JSON.stringify(mangaBubbles))
  // The journal logs « lecture W×H » for every read: none after reopening.
  const j = await p.evaluate(() => JSON.parse(localStorage.getItem('shiori1.journal') || '[]').map((e) => e[1]))
  const k = j.lastIndexOf('scan rouvert depuis l\u2019historique')
  check('reopened: no new read', k >= 0 && !j.slice(k).some((e) => /^lecture \d/.test(e)))
  await p.screenshot({ path: `/tmp/shots/h-reopen-${theme}.png` })
  await p.click('#close')
  await p.waitForTimeout(700)
  check('✕ comes back to the history', await p.locator('#history-title').isVisible())

  await p.reload()
  await p.locator('.tabbar .tab', { hasText: 'Historique' }).click()
  await p.waitForTimeout(800)
  check('kept after a reload', (await rows.count()) === 3)

  // Export and import are in Réglages → Mes données (off Historique since 2026-12-22).
  const openSettings = async () => { await p.locator('section.screen button[aria-label="Réglages"]').last().click(); await p.locator('.settings').waitFor(); await p.waitForTimeout(500) }
  const closeSettings = async () => { await p.locator('.settings button[aria-label="Retour"]').click(); await p.locator('.settings').waitFor({ state: 'detached' }) }
  async function importFile(file, wait = /./) {
    await openSettings()
    await p.setInputFiles('.settings input[type=file]', file)
    const said = p.locator('.settings .note[role=status], .settings .note.error').filter({ hasText: wait })
    await said.waitFor({ timeout: 30000 })
    const text = await said.innerText()
    await closeSettings()
    return text
  }
  check('no Exporter / Importer on Historique', (await p.locator('section.screen').getByText(/Exporter|Importer/).count()) === 0)
  // Export with and without images.
  async function exp(withImages) {
    await openSettings()
    await p.getByRole('button', { name: /Exporter/ }).click()
    const dl = p.waitForEvent('download', { timeout: 30000 })
    await p.getByRole('button', { name: withImages ? /Avec les images/ : /Sans les images/ }).click()
    const d = await dl
    const path = `/tmp/shiori-export-${withImages ? 'img' : 'noimg'}.json`
    await d.saveAs(path)
    await p.waitForTimeout(300)
    await closeSettings()
    return path
  }
  const withImg = await exp(true)
  await p.screenshot({ path: `/tmp/shots/h-export-${theme}.png` })
  const noImg = await exp(false)
  const j1 = JSON.parse(fs.readFileSync(withImg, 'utf8'))
  const j2 = JSON.parse(fs.readFileSync(noImg, 'utf8'))
  check('export: app, settings, 3 scans with images', j1.app === 'shiori' && j1.settings && j1.scans.length === 3 && j1.scans.every((s) => /^data:image\/jpeg/.test(s.image)))
  check('export without images: thumbnails only', j2.scans.length === 3 && j2.scans.every((s) => !s.image && s.thumb))
  console.log(`   files: ${Math.round(fs.statSync(withImg).size / 1024)} Ko / ${Math.round(fs.statSync(noImg).size / 1024)} Ko`)

  // Erase everything, then import.
  await p.getByRole('button', { name: 'Sélectionner' }).click()
  await p.screenshot({ path: `/tmp/shots/h-edit-${theme}.png` })
  // One erased, then « Annuler »: back, in the database too. Deleting
  // always asks first (2026-12-24, only for all of them before).
  await rows.first().click()
  await p.getByRole('button', { name: 'Supprimer (1)' }).click(); await p.waitForTimeout(450)
  const ask = p.locator('.bottom')
  check('one ticked, « Supprimer » asks first', (await count()) === 3 && /Supprimer ce scan\s\?\s[\s\S]*Tes mots restent dans le carnet/.test(await ask.innerText()))
  await ask.getByRole('button', { name: 'Supprimer', exact: true }).click(); await p.waitForTimeout(600)
  const undo = p.locator('.undo')
  await p.screenshot({ path: `/tmp/shots/h-undo-${theme}.png` })
  check(`one erased, « Annuler » offered (${(await undo.innerText()).replace(/\s+/g, ' ')})`, (await count()) === 2 && (await rows.count()) === 2 && /1 scan supprimé/.test(await undo.innerText()))
  await undo.getByRole('button', { name: 'Annuler' }).click(); await p.waitForTimeout(700)
  check('« Annuler »: the scan is back', (await count()) === 3 && (await rows.count()) === 3 && (await undo.count()) === 0)
  await p.getByRole('button', { name: 'Sélectionner' }).click(); await p.waitForTimeout(400)
  await p.getByRole('button', { name: 'Tout supprimer' }).click(); await p.waitForTimeout(450)
  await p.screenshot({ path: `/tmp/shots/h-ask-${theme}.png` })
  check('« Tout supprimer » asks first', (await count()) === 3 && /Supprimer ces 3 scans/.test(await ask.innerText()))
  await ask.getByRole('button', { name: 'Annuler' }).click(); await p.waitForTimeout(400)
  check('« Annuler »: nothing erased', (await count()) === 3)
  await p.getByRole('button', { name: 'Tout supprimer' }).click(); await p.waitForTimeout(450)
  await ask.getByRole('button', { name: 'Supprimer', exact: true }).click()
  await p.waitForTimeout(600)
  check('erased', (await count()) === 0 && (await p.locator('.empty').isVisible()))
  await undo.waitFor({ state: 'detached', timeout: 9000 })
  check('« Annuler » goes away after a few seconds, still erased', (await count()) === 0)
  console.log('   ', await importFile(withImg, /Importé/))
  check('import: 3 scans back', (await count()) === 3 && (await rows.count()) === 3)
  await importFile(noImg, /déjà là/)
  check('import again: nothing doubled', (await count()) === 3)
  await rows.last().click()
  await p.waitForTimeout(1500)
  check('imported scan reopens with its bubbles', JSON.stringify(await bubbleTexts()) === JSON.stringify(mangaBubbles))
  await p.click('#close')
  await p.waitForTimeout(500)
  // A file that is not an export.
  fs.writeFileSync('/tmp/not-shiori.json', '{"hello":1}')
  check('wrong file refused with a message', /pas un export de Yomishiori/.test(await importFile('/tmp/not-shiori.json').catch(() => '')))
  // Frozen image of the camera: kept too. (The fake camera never stays
  // still long enough for the auto freeze here.)
  // (A new scan, or the page already there moved to the top.)
  const newest = () => p.evaluate(() => new Promise((res) => {
    const rq = indexedDB.open('shiori1')
    rq.onsuccess = () => { const g = rq.result.transaction('scans').objectStore('scans').getAll(); g.onsuccess = () => res(Math.max(0, ...g.result.map((e) => e.at))) }
  }))
  const t0 = Date.now()
  const before = await count()
  await p.locator('.tabbar .tab', { hasText: 'Scanner' }).click()
  await p.waitForTimeout(800)
  // Camera never opened since launch: the scan screen offers to open it.
  check('Scanner tab: « Ouvrir la caméra » shown', await p.isVisible('#start'))
  await p.click('#start')
  await p.waitForTimeout(4000)
  await read(() => p.click('#freeze'))
  for (let i = 0; i < 60 && (await newest()) < t0; i++) await p.waitForTimeout(1000)
  const after = await count()
  check(`frozen image: kept (${before} → ${after})`, (await newest()) >= t0 && after <= before + 1)
  await p.waitForTimeout(500)
  check('frozen image: « Ranger » offered', (await p.locator('#stage').getAttribute('data-mode')) === 'frozen' && /Ranger/.test(await p.locator('#scan-book').innerText()))
  console.log(bad ? `${bad} FAIL` : 'ALL OK')
  await b.close()
  process.exit(bad ? 1 : 0)
})()
