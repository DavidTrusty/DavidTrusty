// 4.1 performance measurements (perf-40 + main-thread CPU time while idle, hidden and live) of the WEBSITE package
// (also what the Android app's WebView loads). Run it on the 4.0.0 and the 4.1.0 builds in the same session to compare.
// AUTOMATED + SIMULATED: headless Chromium, Pixel 7 emulation with 4× CPU slow-down (CDP) as a rough stand-in
// for a mid-range phone; php -S on this machine (no network latency, no gzip — compressed sizes are computed
// here). NOT a phone measurement: real phones, networks and Android WebView differ.
//   node tools/perf-41.mjs <site-folder> [label] [--live-minutes N] [--preview <preview-folder>]
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const args = process.argv.slice(2);
const site = args[0];
const label = args[1] && !args[1].startsWith('--') ? args[1] : site;
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const liveMin = Number(opt('--live-minutes', '0'));
const preview = opt('--preview', '');
const id = (t) => `[data-testid="${t}"]`;
const tmp = mkdtempSync(join(tmpdir(), 'kl-perf-'));

async function serve(dir) {
  const port = 21000 + Math.floor(Math.random() * 20000);
  const proc = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', dir], { env: { ...process.env, KHMERLIVE_DATA: join(tmp, 'd'), KHMERLIVE_CONFIG: join(tmp, 'none.php') }, stdio: 'ignore' });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) { try { await fetch(url + '/'); return { proc, url }; } catch { await new Promise((r) => setTimeout(r, 50)); } }
  throw new Error('server did not start');
}

function sizes(dir) {
  // the app bundle(s): _expo/static/js/web/*.js in the website package, app/*.js in the preview (vendor/ = lazily loaded SDKs, not counted)
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith('.js') ? [join(d, e.name)] : []));
  const js = ['_expo', 'app'].flatMap((sub) => { try { return walk(join(dir, sub)); } catch { return []; } });
  const raw = js.reduce((s, f) => s + statSync(f).size, 0);
  const gz = js.reduce((s, f) => s + gzipSync(readFileSync(f), { level: 6 }).length, 0);
  return { jsBytes: raw, jsGzipBytes: gz };
}

const out = { label, ...sizes(site) };
const browser = await chromium.launch();
const srv = await serve(site);
try {
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await cdp.send('Performance.enable');
  // first visit: onboarding → home
  let t0 = Date.now();
  await page.goto(srv.url + '/', { waitUntil: 'domcontentloaded' });
  const first = await Promise.race([page.waitForSelector(id('onboarding-start'), { timeout: 30000 }).then(() => 'onboarding'), page.waitForSelector(id('hub-text'), { timeout: 30000 }).then(() => 'home')]);
  out.coldFirstScreenMs = Date.now() - t0;
  if (first === 'onboarding') await page.click(id('onboarding-start'));
  await page.waitForSelector(id('hub-text'));
  // repeat visit (service worker and HTTP cache warm)
  const runs = [];
  for (let i = 0; i < 3; i++) {
    t0 = Date.now();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector(id('main-button'), { timeout: 30000 });
    runs.push(Date.now() - t0);
  }
  out.warmHomeMs = runs.sort((a, b) => a - b)[1];
  await page.waitForTimeout(1500);
  const heap = async () => (await cdp.send('Runtime.getHeapUsage')).usedSize;
  await cdp.send('HeapProfiler.collectGarbage').catch(() => undefined);
  out.heapAfterLoadMB = +((await heap()) / 1048576).toFixed(1);
  // main-thread CPU time (TaskDuration = all main-thread work: script, style, layout, paint) during 10 s on the idle
  // home, then 10 s with the page hidden; under the 4× slow-down. CSS animations on the compositor are not in it.
  const cpu = async (ms) => {
    const a = (await cdp.send('Performance.getMetrics')).metrics; await page.waitForTimeout(ms); const b = (await cdp.send('Performance.getMetrics')).metrics;
    const v = (arr, n) => arr.find((x) => x.name === n)?.value ?? 0;
    return { taskMs: Math.round((v(b, 'TaskDuration') - v(a, 'TaskDuration')) * 1000), scriptMs: Math.round((v(b, 'ScriptDuration') - v(a, 'ScriptDuration')) * 1000), layouts: v(b, 'LayoutCount') - v(a, 'LayoutCount'), styles: v(b, 'RecalcStyleCount') - v(a, 'RecalcStyleCount') };
  };
  out.idleHome10s = await cpu(10000);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
  out.hiddenHome10s = await cpu(10000);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector(id('hub-text'), { timeout: 30000 });
  await page.waitForTimeout(1500);
  // navigation: tap → the next screen's first element
  const nav = async (tapId, readyId, backId) => {
    const s = Date.now();
    await page.click(id(tapId));
    await page.waitForSelector(id(readyId), { timeout: 15000 });
    const ms = Date.now() - s;
    if (backId) { await page.click(id(backId)); await page.waitForSelector(id('hub-text')); }
    return ms;
  };
  out.navMs = {
    text: await nav('hub-text', 'text-input', 'tool-back'),
    camera: await nav('hub-camera', 'tool-back', 'tool-back'),
    // Pixel 7 emulation = the website on an Android phone: Live media shows the "get the app" notice
    media: await nav('hub-media', 'apk-needed', null),
  };
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector(id('hub-profile'), { timeout: 30000 });
  out.navMs.profile = await nav('hub-profile', 'profile-dictionary', null);
  const m = await cdp.send('Performance.getMetrics');
  const metric = (n) => m.metrics.find((x) => x.name === n)?.value ?? 0;
  out.domNodes = metric('Nodes');
  out.jsEventListeners = metric('JSEventListeners');
  await ctx.close();
} finally { srv.proc.kill(); }

if (liveMin > 0 && preview) {
  // a long simulated live session in the preview build (simulated engines; no network, no AI)
  const pv = await serve(preview);
  try {
    const ctx = await browser.newContext({ ...devices['Pixel 7'], permissions: ['microphone'] });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Performance.enable');
    await page.goto(pv.url + '/', { waitUntil: 'networkidle' });
    if (await page.waitForSelector(id('onboarding-start'), { timeout: 8000 }).catch(() => null)) await page.click(id('onboarding-start'));
    if (await page.$(id('gate-code'))) { await page.fill(id('gate-code'), '000000'); await page.keyboard.press('Enter'); }
    await page.waitForSelector(id('main-button'));
    await page.click(id('main-button'));
    await page.waitForTimeout(15000);
    {
      const a = (await cdp.send('Performance.getMetrics')).metrics; await page.waitForTimeout(30000); const b = (await cdp.send('Performance.getMetrics')).metrics;
      const v = (arr, n) => arr.find((x) => x.name === n)?.value ?? 0;
      out.live30s = { taskMs: Math.round((v(b, 'TaskDuration') - v(a, 'TaskDuration')) * 1000), scriptMs: Math.round((v(b, 'ScriptDuration') - v(a, 'ScriptDuration')) * 1000), layouts: v(b, 'LayoutCount') - v(a, 'LayoutCount') };
    }
    const sample = async () => {
      await cdp.send('HeapProfiler.collectGarbage').catch(() => undefined);
      const h = (await cdp.send('Runtime.getHeapUsage')).usedSize;
      const mm = await cdp.send('Performance.getMetrics');
      return { heapMB: +(h / 1048576).toFixed(1), nodes: mm.metrics.find((x) => x.name === 'Nodes')?.value ?? 0, lines: await page.$$eval('[data-testid^="line-"]', (e) => e.length).catch(() => -1) };
    };
    const samples = [await sample()];
    for (let i = 0; i < liveMin; i++) { await page.waitForTimeout(60000); samples.push(await sample()); }
    out.live = { minutes: liveMin, samples, stillRunning: (await page.textContent(id('main-button-label')).catch(() => '')) };
    await page.click(id('main-button')).catch(() => undefined);
    await ctx.close();
  } finally { pv.proc.kill(); }
}
await browser.close();
console.log(JSON.stringify(out));
