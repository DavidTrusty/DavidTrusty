// Tests the standalone preview HTML on WebKit (Safari engine) with iPhone
// profiles, loading it as a local file (file://) and over plain http.
// Usage: PLAYWRIGHT_BROWSERS_PATH=<dir> node preview/test-preview.cjs [url]
const { webkit, devices } = require('playwright');
const path = require('path');
const fs = require('fs');

const FILE = path.join(__dirname, 'dist', process.env.PREVIEW_NAME || 'meeting-assistant-preview-v1.9.html');
const URL_ = process.argv[2] || 'file://' + FILE;
const FIX = path.join(__dirname, '..', 'tests', 'fixtures');
const SHOTS = path.join(__dirname, 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0, n = 0;
async function step(name, fn) {
  n++;
  try { const i = await fn(); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); } catch (e) { fails++; console.log(`FAIL  ${name}  — ${e.message.split('\n')[0]}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
let seed = 9; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
const ellipse = (x0, y0, x1, y1) => Array.from({ length: 61 }, (_, i) => { const a = (200 + 335 * i / 60) * Math.PI / 180; return [(x0 + x1) / 2 + (x1 - x0) / 2 * Math.cos(a) + rnd() * 3, (y0 + y1) / 2 + (y1 - y0) / 2 * Math.sin(a) + rnd() * 3]; });
const linePts = (x0, y0, x1, y1, k = 24) => Array.from({ length: k + 1 }, (_, i) => [x0 + (x1 - x0) * i / k + rnd() * 2, y0 + (y1 - y0) * i / k + rnd() * 2]);

async function model(page, i) {
  return page.evaluate(async (i) => {
    const m = await window.__mas.state.models.get(i);
    return m ? { reliable: m.reliable, lines: m.lines.map((l) => ({ text: l.text, x0: l.x0, x1: l.x1, y0: l.y0, y1: l.y1, para: l.para })) } : null;
  }, i);
}
const box = (m, re) => { const i = m.lines.findIndex((l) => re.test(l.text)); const p = m.lines[i].para; const ls = m.lines.filter((l) => l.para === p); return { i, x0: Math.min(...ls.map((l) => l.x0)), x1: Math.max(...ls.map((l) => l.x1)), y0: Math.min(...ls.map((l) => l.y0)), y1: Math.max(...ls.map((l) => l.y1)) }; };
async function scrollTo(page, y, f = 0.3) {
  await page.evaluate(([y, f]) => { const v = window.__mas.viewer; const p = v.pages[0]; const vr = v.viewerEl.getBoundingClientRect(); const r = p.el.getBoundingClientRect(); v.viewerEl.scrollTop += r.top + (y / p.hPts) * r.height - vr.top - vr.height * f; }, [y, f]);
  await page.waitForTimeout(300);
}
const toClient = (page, pts) => page.evaluate((pts) => { const p = window.__mas.viewer.pages[0]; const r = p.el.getBoundingClientRect(); return pts.map(([x, y]) => [r.left + x / p.wPts * r.width, r.top + y / p.hPts * r.height]); }, pts);
async function finger(page, pts) {
  const prev = await page.evaluate(() => { const c = document.querySelector('.card.current'); return c ? c.dataset.id : ''; });
  await page.evaluate((pts) => { const el = document.getElementById('viewer'); const ev = (t, [x, y], b) => el.dispatchEvent(new PointerEvent(t, { pointerType: 'touch', pointerId: 5, isPrimary: true, clientX: x, clientY: y, buttons: b, width: 40, height: 40, bubbles: true, cancelable: true })); ev('pointerdown', pts[0], 1); pts.slice(1).forEach((p) => ev('pointermove', p, 1)); ev('pointerup', pts[pts.length - 1], 0); }, pts);
  await page.waitForFunction((p) => { const c = document.querySelector('.card.current'); return c && c.dataset.id !== p && c.querySelector('.card-foot:not([hidden])'); }, prev, { timeout: 20000 });
  return page.evaluate(() => { const c = document.querySelector('.card.current'); return { quote: c.querySelector('.card-quote').textContent, body: c.querySelector('.card-body').innerText }; });
}
async function twoFingers(page, a0, a1, b0, b1) {
  await page.evaluate(([a0, a1, b0, b1]) => { const el = document.getElementById('viewer'); const ev = (t, id, x, y) => el.dispatchEvent(new PointerEvent(t, { pointerType: 'touch', pointerId: id, clientX: x, clientY: y, width: 40, height: 40, bubbles: true, buttons: t === 'pointerup' ? 0 : 1 }));
    ev('pointerdown', 11, ...a0); ev('pointerdown', 12, ...b0);
    for (let k = 1; k <= 10; k++) { const t = k / 10; ev('pointermove', 11, a0[0] + (a1[0] - a0[0]) * t, a0[1] + (a1[1] - a0[1]) * t); ev('pointermove', 12, b0[0] + (b1[0] - b0[0]) * t, b0[1] + (b1[1] - b0[1]) * t); }
    ev('pointerup', 11, ...a1); ev('pointerup', 12, ...b1); }, [a0, a1, b0, b1]);
}

(async () => {
  const browser = await webkit.launch();
  const errors = [];
  for (const dev of ['iPhone 15', 'iPhone 15 landscape']) {
    const ctx = await browser.newContext({ ...devices[dev] });
    await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); /* v1.7: these older suites accept the new "is this the text?" prompt automatically */ document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b && !window.__noAutoConfirm) { window.__autoConfirmed = (window.__autoConfirmed || 0) + 1; b.click(); } }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }); } catch (_) {} });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(dev + ': ' + e.message));
    const tag = dev.includes('landscape') ? 'landscape' : 'portrait';
    let m;
    await step(`[${tag}] Opens from ${URL_.startsWith('file') ? 'a local file' : 'http'}; preview notice; no network requests`, async () => {
      const net = [];
      page.on('request', (r) => { if (!r.url().startsWith('data:') && !r.url().startsWith('blob:') && r.url() !== URL_) net.push(r.url()); });
      await page.goto(URL_);
      await page.waitForSelector('.preview-card');
      if (tag === 'portrait') await page.screenshot({ path: path.join(SHOTS, 'preview-01-notice.png') });
      await page.click('.preview-card button');
      await page.waitForSelector('#app:not([hidden])');
      page._net = net;
      return 'ok';
    });
    await step(`[${tag}] Upload Khmer PDF, renders with PDF.js (bundled)`, async () => {
      await page.setInputFiles('#file-input', path.join(FIX, 'khmer-textlayer.pdf'));
      await page.waitForFunction(() => document.querySelector('.page canvas.pdf'), null, { timeout: 30000 });
      await page.waitForFunction(() => window.__mas.state.models.has(0));
      m = await model(page, 0);
      assert(m && m.reliable, 'text model');
      return `${m.lines.length} lines on page 1`;
    });
    await step(`[${tag}] Finger circle → exactly Article 5 selected, simulated answer labelled`, async () => {
      const b = box(m, /^មាត្រា\s*៥/);
      await scrollTo(page, (b.y0 + b.y1) / 2, tag === 'portrait' ? 0.25 : 0.45);
      const r = await finger(page, await toClient(page, ellipse(b.x0 - 10, b.y0 - 8, b.x1 + 8, b.y1 + 8)));
      assert(/ទីស្តីការគណៈរដ្ឋមន្ត្រី/.test(r.quote) && !/រយៈពេលរក្សាទុក/.test(r.quote), 'quote: ' + r.quote.slice(0, 60));
      assert(/SIMULATED/.test(r.body) && /សេចក្តីសង្ខេប/.test(r.body) && /អត្ថន័យ/.test(r.body), 'labelled simulated answer');
      assert(/ថ្ងៃទី៣១/.test(r.body), 'answer uses the selected text');
      await page.waitForTimeout(200);
      await page.screenshot({ path: path.join(SHOTS, `preview-02-circle-${tag}.png`) });
      return 'ok';
    });
    if (tag === 'portrait') {
      await step('Finger underline → only that line', async () => {
        const i = m.lines.findIndex((l) => /^មាត្រា\s*៦/.test(l.text)); const l = m.lines[i];
        await scrollTo(page, l.y1, 0.25);
        const r = await finger(page, await toClient(page, linePts(l.x0 + 10, l.y1 + 2, l.x1 - 10, l.y1 + 4)));
        assert(/មាត្រា\s*៦/.test(r.quote) && !r.quote.includes(m.lines[i + 1].text.slice(0, 12)), r.quote.slice(0, 60));
        return 'ok';
      });
      await step('Finger vertical line → whole paragraph', async () => {
        const b = box(m, /^មាត្រា\s*៣/);
        await scrollTo(page, (b.y0 + b.y1) / 2, 0.25);
        const r = await finger(page, await toClient(page, linePts(b.x0 - 14, b.y0 + 2, b.x0 - 12, b.y1 - 2)));
        assert(/ប្រព័ន្ធគ្រប់គ្រងឯកសារ/.test(r.quote) && /មន្ត្រីទទួលបន្ទុក/.test(r.quote), r.quote.slice(0, 60));
        return 'ok';
      });
      await step('ពន្យល់បន្ថែម → detailed simulated answer', async () => {
        await page.click('.card.current .more-btn');
        await page.waitForFunction(() => { const d = document.querySelector('.card.current .card-detail'); return d && /ផលប៉ះពាល់/.test(d.innerText) && !document.querySelector('.card.current .cursor'); }, null, { timeout: 20000 });
        return 'ok';
      });
      await step('Two-finger pinch zoom and two-finger scroll', async () => {
        const s0 = await page.evaluate(() => window.__mas.viewer.scale);
        await twoFingers(page, [170, 400], [100, 400], [230, 400], [300, 400]);
        await page.waitForTimeout(300);
        const s1 = await page.evaluate(() => window.__mas.viewer.scale);
        await page.evaluate(() => { window.__mas.viewer.fit('width'); document.getElementById('viewer').scrollTop = 0; });
        await page.waitForTimeout(300);
        await twoFingers(page, [150, 500], [150, 250], [250, 500], [250, 250]);
        await page.waitForTimeout(300);
        const st = await page.evaluate(() => document.getElementById('viewer').scrollTop);
        assert(s1 > s0 * 1.5 && st > 150, `zoom ×${(s1 / s0).toFixed(2)} (${s0} → ${s1}), scroll ${st}, ${await page.evaluate(() => JSON.stringify({ mode: window.__mas.input.mode, fd: window.__mas.input.fingerDraw, vh: document.getElementById("viewer").getBoundingClientRect().height, top: document.getElementById("viewer").getBoundingClientRect().top, hid: document.getElementById("app").className }))}`);
        return `zoom ×${(s1 / s0).toFixed(2)}, scrolled ${Math.round(st)} px`;
      });
      await step('Scroll mode: one finger scrolls, no answer created', async () => {
        await page.click('#btn-scroll');
        await page.evaluate(() => { document.getElementById('viewer').scrollTop = 0; });
        const c0 = await page.locator('.card').count();
        await page.evaluate(() => { const el = document.getElementById('viewer'); const ev = (t, y, b) => el.dispatchEvent(new PointerEvent(t, { pointerType: 'touch', pointerId: 7, clientX: 200, clientY: y, buttons: b, width: 40, height: 40, bubbles: true })); ev('pointerdown', 550, 1); for (let y = 530; y >= 250; y -= 20) ev('pointermove', y, 1); ev('pointerup', 250, 0); });
        await page.waitForTimeout(1000);
        const st = await page.evaluate(() => document.getElementById('viewer').scrollTop);
        await page.click('#btn-pen');
        assert(st > 150 && (await page.locator('.card').count()) === c0, `scroll ${st}`);
        return 'ok';
      });
      await step('Scanned PDF → region image path, simulated answer explains', async () => {
        if (await page.isVisible('#btn-new')) { await page.click('#btn-new'); await page.click('#dialog-ok'); }
        await page.setInputFiles('#file-input', path.join(FIX, 'khmer-scanned.pdf'));
        await page.waitForFunction(() => document.querySelector('.page canvas.pdf'), null, { timeout: 30000 });
        await scrollTo(page, 430, 0.3);
        const r = await finger(page, await toClient(page, linePts(110, 430, 470, 432)));
        assert(/ស្កេន/.test(r.body) && /២ រូបភាព/.test(r.body), r.body.slice(0, 120));
        return 'ok';
      });
    }
    await step(`[${tag}] No network requests were made`, async () => {
      assert(page._net.length === 0, page._net.join(', '));
      return 'offline-only';
    });
    await ctx.close();
  }
  await browser.close();
  console.log('Page errors:', errors.length ? errors : 'none');
  console.log(`${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})();
