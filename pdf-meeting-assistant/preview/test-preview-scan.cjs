// v1.4 preview: scanning workflow in the single-file preview with the live camera BLOCKED
// (as inside the claude.ai artifact viewer). Uses the native-camera / photo fallback with
// test photos. WebKit (iPhone 15) and Chromium (Pixel 7). No network, simulated AI.
// Usage: PLAYWRIGHT_BROWSERS_PATH=<webkit dir> node preview/test-preview-scan.cjs
const { webkit, chromium, devices } = require('playwright');
const path = require('path');
const fs = require('fs');

const FILE = path.join(__dirname, 'dist', process.env.PREVIEW_NAME || 'meeting-assistant-preview-v1.7.html');
const URL_ = 'file://' + FILE;
const SCAN = path.join(__dirname, '..', 'tests', 'fixtures', 'scan');
const SHOTS = path.join(__dirname, 'screenshots');
let fails = 0, n = 0;
async function step(name, fn) { n++; try { const i = await fn(); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); } catch (e) { fails++; console.log(`FAIL  ${name}  — ${e.message.split('\n')[0]}`); } }
const assert = (c, m) => { if (!c) throw new Error(m); };

(async () => {
  const errors = [];
  for (const r of [{ tag: 'iPhone 15 · WebKit', engine: webkit, dev: devices['iPhone 15'], key: 'iphone' }, { tag: 'Pixel 7 · Chromium', engine: chromium, dev: devices['Pixel 7'], key: 'android' }]) {
    const browser = await r.engine.launch(r.engine === chromium && process.env.PLAYWRIGHT_BROWSERS_PATH ? { executablePath: '/opt/pw-browsers/chromium' } : {});
    const ctx = await browser.newContext({ ...r.dev, acceptDownloads: true });
    await ctx.addInitScript(() => {
      try { localStorage.setItem('mas.debug', 'true'); /* v1.7: these older suites accept the new "is this the text?" prompt automatically */ document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b && !window.__noAutoConfirm) { window.__autoConfirmed = (window.__autoConfirmed || 0) + 1; b.click(); } }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }); } catch (_) {}
      // the artifact viewer blocks the live camera
      if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => { const e = new Error('blocked'); e.name = 'NotAllowedError'; throw e; };
    });
    const page = await ctx.newPage();
    const net = [];
    page.on('request', (q) => { const u = q.url(); if (!u.startsWith('data:') && !u.startsWith('blob:') && u !== URL_) net.push(u); });
    page.on('pageerror', (e) => errors.push(r.tag + ': ' + e.message));
    await page.goto(URL_);
    await page.waitForSelector('.preview-card');
    await page.click('.preview-card button');
    await page.waitForSelector('#app:not([hidden])');

    await step(`[${r.tag}] Scan button → camera blocked → preview explanation + phone-camera / photo buttons`, async () => {
      await page.click('#btn-scan');
      await page.waitForSelector('#sc-nocam:not([hidden])');
      const msg = await page.innerText('#sc-nocam-msg');
      await page.screenshot({ path: path.join(SHOTS, `preview-v14-blocked-${r.key}.png`) });
      assert(/claude\.ai/.test(msg) && await page.getAttribute('#sc-native', 'capture') === 'environment', msg);
      return 'ok';
    });
    await step(`[${r.tag}] Photo → automatic crop, perspective, enhancement; modes; corners`, async () => {
      await page.setInputFiles('#sc-native', path.join(SCAN, 'scan-tilted.jpg'));
      await page.waitForSelector('#sc-edit:not([hidden])', { timeout: 40000 });
      await page.waitForSelector('#sc-busy', { state: 'hidden' });
      const c = await page.evaluate(() => ({ auto: window.__mas.scanner.cur.auto, w: window.__mas.scanner.cur.outW, h: window.__mas.scanner.cur.outH }));
      await page.screenshot({ path: path.join(SHOTS, `preview-v14-result-${r.key}.png`) });
      await page.click('#sc-modes button[data-m="bw"]');
      await page.waitForFunction(() => window.__mas.scanner.cur.mode === 'bw' && document.getElementById('sc-busy').hidden);
      await page.click('#sc-crop');
      assert(await page.locator('#sc-corners .sc-h').count() === 4, 'handles');
      await page.click('#sc-corners-cancel');
      await page.click('#sc-modes button[data-m="color"]');
      await page.waitForFunction(() => window.__mas.scanner.cur.mode === 'color' && document.getElementById('sc-busy').hidden);
      assert(c.auto && c.h > c.w, JSON.stringify(c));
      return `auto-cropped ${c.w}×${c.h}`;
    });
    await step(`[${r.tag}] Second page from a photo, review, PDF export, open in the viewer`, async () => {
      await page.click('#sc-confirm');
      await page.waitForSelector('#sc-cam:not([hidden])');
      await page.setInputFiles('#sc-pick', path.join(SCAN, 'scan-light-desk.jpg'));
      await page.waitForSelector('#sc-edit:not([hidden])', { timeout: 40000 });
      await page.waitForSelector('#sc-busy', { state: 'hidden' });
      await page.click('#sc-confirm');
      await page.waitForSelector('#sc-cam:not([hidden])');
      await page.click('#sc-done');
      await page.waitForSelector('#sc-review:not([hidden])');
      assert(await page.locator('.sc-item').count() === 2, '2 pages');
      const [d] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click('#sc-pdf')]);
      const size = fs.statSync(await d.path()).size;
      await page.click('#sc-open');
      await page.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.scan && window.__mas.viewer.pages.length === 2, null, { timeout: 40000 });
      return `PDF ${Math.round(size / 1024)} KB; viewer 2 pages`;
    });
    await step(`[${r.tag}] Circle on the scanned page → SIMULATED answer (labelled)`, async () => {
      const b = await page.evaluate(() => { const x = document.getElementById('viewer').getBoundingClientRect(); return { x: x.left, y: x.top, w: x.width, h: x.height }; });
      await page.evaluate((b) => { const el = document.getElementById('viewer'); const ev = (t, x, y, bt) => el.dispatchEvent(new PointerEvent(t, { pointerType: 'touch', pointerId: 5, isPrimary: true, clientX: x, clientY: y, buttons: bt, width: 40, height: 40, bubbles: true, cancelable: true })); const cx = b.x + b.w / 2, cy = b.y + b.h * 0.3; ev('pointerdown', cx - b.w * 0.35, cy, 1); for (let i = 1; i <= 48; i++) { const a = Math.PI + i / 48 * 1.92 * Math.PI; ev('pointermove', cx + b.w * 0.35 * Math.cos(a), cy + 30 * Math.sin(a), 1); } ev('pointerup', cx - b.w * 0.35, cy - 5, 0); }, b);
      await page.waitForFunction(() => document.querySelector('.card.current .card-foot:not([hidden]), .card.current .card-error'), null, { timeout: 30000 });
      const t = await page.innerText('.card.current');
      await page.screenshot({ path: path.join(SHOTS, `preview-v14-answer-${r.key}.png`) });
      assert(/SIMULATED|សាកល្បង|ស្កេន/.test(t), t.slice(0, 120));
      return 'answer card shown';
    });
    await step(`[${r.tag}] No network requests`, async () => { assert(net.length === 0, net.join(', ')); return 'offline-only'; });
    await browser.close();
  }
  console.log('Page errors:', errors.length ? errors : 'none');
  console.log(`${n - fails}/${n} passed`);
  process.exit(fails || errors.length ? 1 : 0);
})();
