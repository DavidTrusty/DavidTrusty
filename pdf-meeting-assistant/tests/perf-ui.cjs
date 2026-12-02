// TEST-ONLY: interface speed measurements, to compare versions (v1.8.2 vs v1.9.0) on the same machine.
// EMULATED: Chromium, Galaxy Tab S4 profile, optional CPU throttling standing in for an older tablet.
// Software timings inside the browser — not a physical device.
//   node tests/perf-ui.cjs --base http://127.0.0.1:8099/ [--cpu 4] [--runs 3] [--out file.json]
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
const BASE = arg('--base', 'http://127.0.0.1:8099/');
const CPU = +arg('--cpu', '1');
const RUNS = +arg('--runs', '3');
const OUT = arg('--out', '');
const FIX = path.join(__dirname, 'fixtures');
const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

async function once() {
  const browser = await chromium.launch({ args: ['--enable-precise-memory-info'] });
  const ctx = await browser.newContext({ ...devices['Galaxy Tab S4 landscape'] });
  await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) {} });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  if (CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  const r = {};
  let t = Date.now();
  await page.goto(BASE);
  await page.waitForFunction(() => window.__mas && document.getElementById('lock-password') && !document.getElementById('lock-submit').disabled, null, { timeout: 60000 });
  r.coldStartToSignIn = Date.now() - t;
  r.requests = await page.evaluate(() => performance.getEntriesByType('resource').length + 1);
  r.transferKB = await page.evaluate(() => Math.round((performance.getEntriesByType('resource').reduce((s, e) => s + (e.transferSize || e.encodedBodySize || 0), 0) + (performance.getEntriesByType('navigation')[0] || {}).transferSize || 0) / 1024));
  t = Date.now();
  await page.fill('#lock-password', 'meeting-pass-2026'); await page.click('#lock-submit');
  await page.waitForSelector('#lock', { state: 'hidden' });
  r.signInToHome = Date.now() - t;
  t = Date.now();
  await page.setInputFiles('#file-input', path.join(FIX, 'khmer-long.pdf'));
  await page.waitForFunction(() => window.__mas.state.doc && document.querySelector('.page canvas.pdf'), null, { timeout: 120000 });
  r.open121pagesFirstPage = Date.now() - t;
  await page.waitForFunction(() => window.__mas.indexer.complete, null, { timeout: 180000 });
  r.open121pagesIndexed = Date.now() - t;
  r.pages = await page.evaluate(() => window.__mas.viewer.pages.length);
  await page.waitForTimeout(800);
  // scrolling: 120 frames of steady scrolling through the document, frame times measured
  const scroll = await page.evaluate(async () => {
    const el = document.getElementById('viewer'); const times = []; let last = performance.now();
    for (let i = 0; i < 120; i++) { el.scrollTop += 60; await new Promise((q) => requestAnimationFrame(q)); const now = performance.now(); times.push(now - last); last = now; }
    const s = times.slice().sort((a, b) => a - b);
    return { avg: +(times.reduce((a, b) => a + b, 0) / times.length).toFixed(1), p95: +s[Math.floor(s.length * 0.95)].toFixed(1), over33: times.filter((x) => x > 33.4).length };
  });
  r.scrollFrameAvg = scroll.avg; r.scrollFrameP95 = scroll.p95; r.scrollFramesOver33ms = scroll.over33;
  // page jumps
  t = Date.now();
  for (const n of [40, 80, 10, 110, 0]) { await page.evaluate((n) => window.__mas.viewer.goToPage(n), n); await page.waitForTimeout(60); }
  await page.waitForFunction(() => { const c = window.__mas.viewer.pages[0].el.querySelector('canvas.pdf'); return !!c; }, null, { timeout: 30000 });
  r.fivePageJumps = Date.now() - t;
  // switching panel tabs 9 times
  r.tabSwitch = await page.evaluate(async () => {
    const ids = ['tab-notes', 'tab-chat', 'tab-answers']; const t0 = performance.now();
    for (let i = 0; i < 9; i++) { document.getElementById(ids[i % 3]).click(); await new Promise((q) => requestAnimationFrame(() => requestAnimationFrame(q))); }
    return Math.round((performance.now() - t0) / 9);
  });
  r.heapMB = await page.evaluate(() => (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null));
  r.domNodes = await page.evaluate(() => document.getElementsByTagName('*').length);
  r.version = await page.evaluate(async () => (await (await fetch('api/session.php')).json()).version);
  await browser.close();
  return r;
}

(async () => {
  const runs = [];
  for (let i = 0; i < RUNS; i++) runs.push(await once());
  const keys = Object.keys(runs[0]).filter((k) => typeof runs[0][k] === 'number');
  const out = { version: runs[0].version, cpuThrottle: CPU, runs: RUNS, median: Object.fromEntries(keys.map((k) => [k, med(runs.map((x) => x[k]))])) };
  console.log(JSON.stringify(out, null, 1));
  if (OUT) fs.writeFileSync(OUT, JSON.stringify({ ...out, all: runs }, null, 1));
})();
