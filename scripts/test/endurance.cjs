// Endurance test: N photo reads in a row (photo mode, WebAssembly).
// Usage: URL=http://localhost:5200/ N=100 FILES=a.jpg,b.jpg node scripts/test/endurance.cjs
// (after npm run build and npx vite preview --port 5200). Check: no
// "timeout", no PAGEERROR, the same number of zones on every pass of the
// same file (ZONES line), renderer memory in a sawtooth with no upward trend.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
// Only this script's browser: other tests may run at the same time.
const rss = () => { const all = execSync('ps -eo pid,ppid,rss,args').toString().trim().split('\n').slice(1).map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)/)).filter(Boolean); const mine = new Set([String(process.pid)]); for (let n = 0; n !== mine.size;) { n = mine.size; for (const [, pid, ppid] of all) if (mine.has(ppid)) mine.add(pid) } let tot = 0, ren = 0, gpu = 0; for (const [, pid, , rssKb, l] of all) { const kb = +rssKb; if (!kb || !mine.has(pid) || !/chrom/.test(l)) continue; tot += kb; if (/--type=renderer/.test(l)) ren += kb; if (/--type=gpu-process/.test(l)) gpu += kb } return `total ${Math.round(tot/1024)} Mo, renderer ${Math.round(ren/1024)} Mo, gpu ${Math.round(gpu/1024)} Mo` };
(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const ctx = await b.newContext({ viewport: { width: 440, height: 956 } });
  const p = await ctx.newPage();
  await p.addInitScript(() => localStorage.setItem('shiori1.onboarded', '1')) // skip the first-launch presentation
  p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) { process.exitCode = 1; console.log('CSP FAIL', m.text()) } }) // blocked by the CSP
  p.on('pageerror', e => console.log('PAGEERROR', e.message));
  await p.addInitScript(() => localStorage.setItem('toumei-proto', JSON.stringify({ model: 'v6-small', res: 1280, backend: 'wasm', interval: -1, boxes: false, known: 0 })));
  await p.goto(process.env.URL || 'http://localhost:5199/');
  const files = (process.env.FILES || ['v1','h1','a4dense','manga1','v1_cw5','a4vert','h2','manga2'].map(n => '/tmp/synth/' + n + '.jpg').join(',')).split(',');
  const zones = []; const n = +(process.env.N || 100); const T0 = Date.now();
  for (let i = 0; i < n; i++) {
    const f = files[i % files.length];
    const prev = await p.evaluate(() => document.getElementById('status').innerText);
    await p.setInputFiles(i === 0 ? '#photo-intro' : '#photo', f);
    await p.waitForFunction((prev) => { const s = document.getElementById('status').innerText; return /zones|impossible/.test(s) && s !== prev }, prev, { timeout: 120000 }).catch(() => console.log('timeout', i + 1));
    const st = await p.evaluate(() => document.getElementById("status").innerText); zones.push(f.split("/").pop() + ":" + (st.match(/(\d+) zones/) || [])[1]);
    if ((i + 1) % 5 === 0 || i === 0) {
      const heap = await p.evaluate(() => Math.round(performance.memory.usedJSHeapSize / 1048576));
      console.log(`lecture ${i + 1} · ${Math.round((Date.now() - T0) / 1000)} s · ${await p.evaluate(() => document.getElementById('status').innerText)} · tas JS page ${heap} Mo · ${rss()}`);
    }
  }
  console.log("ZONES", zones.join(" "));
  console.log(await p.evaluate(() => JSON.parse(localStorage.getItem('shiori1.journal') || '[]').map(x => x[1]).filter(x => /OCR/.test(x)).join(' / ')));
  await b.close();
})();
