// iPhone end-to-end tests on WebKit (Safari engine) with Playwright's iPhone
// profiles (portrait + landscape). Fingers = PointerEvents of type "touch".
// Requires tests/run-local.sh. WebKit must be installed for Playwright:
//   PLAYWRIGHT_BROWSERS_PATH=<dir> npx playwright install webkit && npx playwright install-deps webkit
// Usage: PLAYWRIGHT_BROWSERS_PATH=<dir> node tests/e2e-iphone.cjs
const { webkit, devices } = require('playwright');
const fs = require('fs');
const path = require('path');

const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const PW = process.env.PW || 'meeting-pass-2026';
const STORE = process.env.STORE || '/tmp/mas-test-store';
const SHOTS = path.join(__dirname, '..', 'docs', 'screenshots');
const FIX = path.join(__dirname, 'fixtures');
const DEVICE = process.env.DEVICE || 'iPhone 15';

const results = [];
let failures = 0;
async function step(name, fn) {
  const t0 = Date.now();
  try {
    const info = await fn();
    results.push({ name, ok: true, ms: Date.now() - t0, info: info || '' });
    console.log(`PASS  ${name}${info ? '  — ' + info : ''}`);
  } catch (e) {
    failures++;
    results.push({ name, ok: false, ms: Date.now() - t0, info: e.message.split('\n')[0] });
    console.log(`FAIL  ${name}  — ${e.message.split('\n')[0]}`);
  }
}
function assert(c, m) { if (!c) throw new Error(m); }
const mockRequests = () => {
  const f = path.join(STORE, 'mock.jsonl');
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
};
const lastSel = () => {
  const r = mockRequests().pop();
  const c = r.body.messages[0].content;
  const text = c.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  return { text, sel: text.split('<selected_text>')[1].split('</selected_text>')[0], images: c.filter((b) => b.type === 'image').length };
};

async function login(page) {
  await page.goto(BASE);
  await page.waitForSelector('#lock:not([hidden])');
  await page.fill('#lock-password', PW);
  await page.click('#lock-submit');
  await page.waitForSelector('#app:not([hidden])');
  if (await page.isVisible('#dialog:not([hidden])')) await page.click('#dialog-ok');
}
async function openPdf(page, file) {
  const prev = await page.evaluate(() => (window.__mas && window.__mas.state.doc ? window.__mas.state.doc.docId : null));
  await page.setInputFiles('#file-input', path.join(FIX, file));
  await page.waitForFunction((prev) => window.__mas && window.__mas.state.doc && window.__mas.state.doc.docId !== prev && document.querySelector('.page canvas.pdf'), prev, { timeout: 30000 });
}
async function lines(page, index) {
  return page.evaluate(async (i) => {
    const { buildTextModel } = await import('./assets/js/textmodel.js');
    const { pdfjsLib } = await import('./assets/js/viewer.js');
    const pg = await window.__mas.viewer.getPage(i);
    const m = buildTextModel(await pg.getTextContent(), pg.getViewport({ scale: 1 }), pdfjsLib.Util.transform);
    return { reliable: m.reliable, lines: m.lines.map((l) => ({ text: l.text, x0: l.x0, x1: l.x1, y0: l.y0, y1: l.y1, para: l.para })) };
  }, index);
}
async function scrollToPt(page, index, yPt, frac = 0.3) {
  await page.evaluate(([i, y, f]) => {
    const v = window.__mas.viewer; const p = v.pages[i];
    const vr = v.viewerEl.getBoundingClientRect(); const r = p.el.getBoundingClientRect();
    v.viewerEl.scrollTop += r.top + (y / p.hPts) * r.height - vr.top - vr.height * f;
  }, [index, yPt, frac]);
  await page.waitForTimeout(300);
}
async function toClient(page, index, pts) {
  return page.evaluate(([i, pts]) => {
    const p = window.__mas.viewer.pages[i]; const r = p.el.getBoundingClientRect();
    return pts.map(([x, y]) => [r.left + (x / p.wPts) * r.width, r.top + (y / p.hPts) * r.height]);
  }, [index, pts]);
}
const prevCard = new Map();
const currentId = (page) => page.evaluate(() => { const c = document.querySelector('.card.current'); return c ? c.dataset.id : null; });
async function finger(page, pts, { id = 41, width = 40 } = {}) {
  prevCard.set(page, await currentId(page));
  await page.evaluate(([pts, id, width]) => {
    const el = document.getElementById('viewer');
    const ev = (n, [x, y], b) => el.dispatchEvent(new PointerEvent(n, { pointerType: 'touch', pointerId: id, isPrimary: true, clientX: x, clientY: y, button: 0, buttons: b, width, height: width, pressure: b ? 0.5 : 0, bubbles: true, cancelable: true, composed: true }));
    ev('pointerdown', pts[0], 1);
    for (let k = 1; k < pts.length; k++) ev('pointermove', pts[k], 1);
    ev('pointerup', pts[pts.length - 1], 0);
  }, [pts, id, width]);
}
async function twoFingers(page, a0, a1, b0, b1, steps = 10) {
  await page.evaluate(([a0, a1, b0, b1, steps]) => {
    const el = document.getElementById('viewer');
    const ev = (n, id, x, y) => el.dispatchEvent(new PointerEvent(n, { pointerType: 'touch', pointerId: id, clientX: x, clientY: y, width: 40, height: 40, bubbles: true, cancelable: true, buttons: n === 'pointerup' ? 0 : 1 }));
    ev('pointerdown', 51, a0[0], a0[1]);
    ev('pointerdown', 52, b0[0], b0[1]);
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      ev('pointermove', 51, a0[0] + (a1[0] - a0[0]) * t, a0[1] + (a1[1] - a0[1]) * t);
      ev('pointermove', 52, b0[0] + (b1[0] - b0[0]) * t, b0[1] + (b1[1] - b0[1]) * t);
    }
    ev('pointerup', 51, a1[0], a1[1]); ev('pointerup', 52, b1[0], b1[1]);
  }, [a0, a1, b0, b1, steps]);
}
let seed = 5;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
function ellipse(x0, y0, x1, y1, start = 200, sweep = 335) {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2, ry = (y1 - y0) / 2;
  return Array.from({ length: 61 }, (_, i) => { const a = (start + sweep * i / 60) * Math.PI / 180; const k = 1 + 0.07 * Math.sin(i / 4); return [cx + rx * k * Math.cos(a) + rnd() * 3, cy + ry * k * Math.sin(a) + rnd() * 3]; });
}
const linePts = (x0, y0, x1, y1, n = 24) => Array.from({ length: n + 1 }, (_, i) => [x0 + (x1 - x0) * i / n + rnd() * 2, y0 + (y1 - y0) * i / n + rnd() * 2]);
async function waitAnswer(page, timeout = 45000) {
  await page.waitForFunction((prev) => { const c = document.querySelector('.card.current'); return c && c.dataset.id !== prev && (c.querySelector('.card-foot:not([hidden])') || c.querySelector('.card-error')); }, prevCard.get(page) ?? '__none__', { timeout });
  return page.evaluate(() => { const c = document.querySelector('.card.current'); return { error: c.querySelector('.card-error') ? c.querySelector('.card-error').textContent : null, body: c.querySelector('.card-body').innerText }; });
}
const paraBox = (m, i) => { const p = m.lines[i].para; const ls = m.lines.filter((l) => l.para === p); return { x0: Math.min(...ls.map((l) => l.x0)), x1: Math.max(...ls.map((l) => l.x1)), y0: Math.min(...ls.map((l) => l.y0)), y1: Math.max(...ls.map((l) => l.y1)), n: ls.length }; };
const noHScroll = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return e.scrollWidth <= e.clientWidth + 1; }, sel);

(async () => {
  const browser = await webkit.launch();
  const mkCtx = async (dev) => {
    const ctx = await browser.newContext({ ...devices[dev] });
    await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); /* v1.7: these older suites accept the new "is this the text?" prompt automatically */ document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b && !window.__noAutoConfirm) { window.__autoConfirmed = (window.__autoConfirmed || 0) + 1; b.click(); } }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }); } catch (_) {} });
    return ctx;
  };
  const errors = [];

  // ------------------------------------------------------------ portrait
  const ctx = await mkCtx(DEVICE);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  let m0;

  await step(`[${DEVICE} portrait] Sign-in screen fits, input ≥16px (no iOS auto-zoom)`, async () => {
    await page.goto(BASE);
    await page.waitForSelector('#lock:not([hidden])');
    const fs = await page.evaluate(() => parseFloat(getComputedStyle(document.getElementById('lock-password')).fontSize));
    assert(fs >= 16, 'font-size ' + fs);
    await page.screenshot({ path: path.join(SHOTS, 'iphone-01-sign-in.png') });
    await page.fill('#lock-password', PW);
    await page.click('#lock-submit');
    await page.waitForSelector('#dialog:not([hidden])');
    await page.click('#dialog-ok');
    return `input ${fs}px; UA ${await page.evaluate(() => navigator.userAgent.match(/iPhone OS [\d_]+/)[0])}`;
  });

  await step('PWA: Apple meta tags, 180px touch icon, splash screens, manifest, service worker', async () => {
    const meta = await page.evaluate(() => ({
      capable: document.querySelector('meta[name="apple-mobile-web-app-capable"]')?.content,
      title: document.querySelector('meta[name="apple-mobile-web-app-title"]')?.content,
      icon: document.querySelector('link[rel="apple-touch-icon"]')?.href,
      splash: document.querySelectorAll('link[rel="apple-touch-startup-image"]').length,
      manifest: document.querySelector('link[rel="manifest"]')?.href,
      hint: !document.getElementById('ios-install').hidden,
    }));
    assert(meta.capable === 'yes' && meta.title && meta.splash >= 8, JSON.stringify(meta));
    const icon = await page.request.get(meta.icon);
    assert(icon.ok() && icon.headers()['content-type'].includes('png'), 'touch icon');
    const man = await (await page.request.get(meta.manifest)).json();
    assert(man.display === 'standalone' && man.icons.length >= 3, 'manifest');
    const sw = await page.evaluate(() => Promise.race([navigator.serviceWorker.ready.then(() => 'ready'), new Promise((r) => setTimeout(() => r('timeout'), 8000))]));
    assert(meta.hint, 'Add-to-Home-Screen hint shown in Safari');
    await page.screenshot({ path: path.join(SHOTS, 'iphone-02-empty-install-hint.png') });
    return `${meta.splash} splash images, SW ${sw}, install hint shown`;
  });

  await step('Upload PDF (file picker) and render; toolbar fits the screen', async () => {
    await openPdf(page, 'khmer-textlayer.pdf');
    m0 = await lines(page, 0);
    assert(m0.reliable, 'text reliable');
    assert(await noHScroll(page, '.toolbar'), 'toolbar overflows');
    const st = await page.evaluate(() => ({ finger: window.__mas.input.fingerDraw, phone: window.__mas.input.isPhone }));
    assert(st.finger && st.phone, 'finger drawing auto-enabled on iPhone');
    await page.screenshot({ path: path.join(SHOTS, 'iphone-03-portrait-document.png') });
    return 'finger drawing auto-enabled';
  });

  await step('Finger CIRCLE in AI Pen mode → Article 5 sent, Khmer answer streamed', async () => {
    const li = m0.lines.findIndex((l) => /^មាត្រា\s*៥/.test(l.text));
    const b = paraBox(m0, li);
    await scrollToPt(page, 0, (b.y0 + b.y1) / 2, 0.25);
    const n0 = mockRequests().length;
    await finger(page, await toClient(page, 0, ellipse(b.x0 - 10, b.y0 - 8, b.x1 + 8, b.y1 + 8)));
    const ans = await waitAnswer(page);
    assert(!ans.error, ans.error);
    assert(/សេចក្តីសង្ខេប/.test(ans.body) && /អត្ថន័យ/.test(ans.body), 'sections');
    assert(mockRequests().length === n0 + 1, 'one request');
    const r = lastSel();
    assert(/ទីស្តីការគណៈរដ្ឋមន្ត្រី/.test(r.sel) && !/រយៈពេលរក្សាទុក/.test(r.sel), 'article 5 only');
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTS, 'iphone-04-portrait-circle-answer.png') });
    return 'ok';
  });

  await step('Finger UNDERLINE → only the underlined line', async () => {
    const li = m0.lines.findIndex((l) => /^មាត្រា\s*៦/.test(l.text));
    const l = m0.lines[li];
    await scrollToPt(page, 0, l.y1, 0.25);
    await finger(page, await toClient(page, 0, linePts(l.x0 + 10, l.y1 + 2, l.x1 - 10, l.y1 + 4)));
    const ans = await waitAnswer(page);
    assert(!ans.error, ans.error);
    const r = lastSel();
    assert(/មាត្រា\s*៦/.test(r.sel) && !r.sel.includes(m0.lines[li + 1].text.slice(0, 12)), r.sel.slice(0, 60));
    return 'ok';
  });

  await step('Finger VERTICAL line beside Article 3 → whole paragraph', async () => {
    const li = m0.lines.findIndex((l) => /^មាត្រា\s*៣/.test(l.text));
    const b = paraBox(m0, li);
    await scrollToPt(page, 0, (b.y0 + b.y1) / 2, 0.25);
    await finger(page, await toClient(page, 0, linePts(b.x0 - 14, b.y0 + 2, b.x0 - 12, b.y1 - 2)));
    const ans = await waitAnswer(page);
    assert(!ans.error, ans.error);
    const r = lastSel();
    assert(/ប្រព័ន្ធគ្រប់គ្រងឯកសារ/.test(r.sel) && /មន្ត្រីទទួលបន្ទុក/.test(r.sel), r.sel.slice(0, 60));
    return `${b.n} lines`;
  });

  await step('Two-finger drag scrolls in AI Pen mode, no AI request', async () => {
    const n0 = mockRequests().length;
    const t0 = await page.evaluate(() => document.getElementById('viewer').scrollTop);
    await twoFingers(page, [150, 500], [150, 250], [250, 500], [250, 250]);
    await page.waitForTimeout(900);
    const t1 = await page.evaluate(() => document.getElementById('viewer').scrollTop);
    assert(t1 > t0 + 150, `scroll ${t0} → ${t1}`);
    assert(mockRequests().length === n0, 'no request');
    return `scrolled ${Math.round(t1 - t0)} px`;
  });

  await step('Two-finger pinch zooms the document', async () => {
    const s0 = await page.evaluate(() => window.__mas.viewer.scale);
    await twoFingers(page, [170, 400], [100, 400], [230, 400], [300, 400]);
    await page.waitForTimeout(400);
    const s1 = await page.evaluate(() => window.__mas.viewer.scale);
    assert(s1 > s0 * 1.5, `${s0.toFixed(2)} → ${s1.toFixed(2)}`);
    await page.evaluate(() => window.__mas.viewer.fit('width'));
    return `×${(s1 / s0).toFixed(2)}`;
  });

  await step('Scroll mode: one finger scrolls normally, no AI request', async () => {
    await page.click('#btn-scroll');
    await page.evaluate(() => { document.getElementById('viewer').scrollTop = 0; });
    const n0 = mockRequests().length;
    const t0 = await page.evaluate(() => document.getElementById('viewer').scrollTop);
    try {
      await finger(page, linePts(200, 550, 200, 250, 10), { id: 61 });
      await page.waitForTimeout(1000);
    } finally { await page.click('#btn-pen'); }
    const t1 = await page.evaluate(() => document.getElementById('viewer').scrollTop);
    assert(t1 > t0 + 150, `scroll ${t0} → ${t1}`);
    assert(mockRequests().length === n0, 'no request');
    return `scrolled ${Math.round(t1 - t0)} px`;
  });

  await step('Finger drawing can be switched off in Settings (Stylus only) (then fingers navigate)', async () => {
    await page.click('#btn-settings');
    await page.click('#set-finger button[data-v="stylus"]');
    await page.screenshot({ path: path.join(SHOTS, 'iphone-05-settings.png') });
    await page.click('#settings-close');
    await page.evaluate(() => { document.getElementById('viewer').scrollTop = 0; });
    const n0 = mockRequests().length;
    const t0 = await page.evaluate(() => document.getElementById('viewer').scrollTop);
    await finger(page, linePts(200, 550, 200, 300, 10), { id: 62 });
    await page.waitForTimeout(1000);
    const t1 = await page.evaluate(() => document.getElementById('viewer').scrollTop);
    await page.click('#btn-settings');
    await page.click('#set-finger button[data-v="auto"]');
    await page.click('#settings-close');
    assert(t1 > t0 + 100 && mockRequests().length === n0, `navigates (${t0} → ${t1})`);
    return 'ok';
  });

  await step('Scanned PDF on iPhone → image fallback (WebKit canvas crop)', async () => {
    if (await page.isVisible('#btn-new')) { await page.click('#btn-new');
    await page.click('#dialog-ok'); }
    await openPdf(page, 'khmer-scanned.pdf');
    await scrollToPt(page, 0, 430, 0.3);
    await finger(page, await toClient(page, 0, linePts(110, 430, 470, 432)));
    const ans = await waitAnswer(page);
    assert(!ans.error, ans.error);
    const r = lastSel();
    assert(r.images === 2 && /reliable: no/.test(r.text), 'images ' + r.images);
    return '2 images';
  });

  await step('Long 121-page PDF on iPhone: lazy rendering within iOS canvas limits', async () => {
    if (await page.isVisible('#btn-new')) { await page.click('#btn-new');
    await page.click('#dialog-ok'); }
    const t0 = Date.now();
    await openPdf(page, 'khmer-long.pdf');
    const ms = Date.now() - t0;
    await page.evaluate(() => window.__mas.viewer.goToPage(99));
    await page.waitForTimeout(1500);
    const st = await page.evaluate(() => {
      const cs = [...document.querySelectorAll('.page canvas.pdf')];
      return { n: cs.length, px: cs.reduce((a, c) => a + c.width * c.height, 0) };
    });
    assert(st.n <= 8, 'canvases ' + st.n);
    return `open ${ms} ms, ${st.n} canvases, ${(st.px / 1e6).toFixed(1)} MP total`;
  });
  await ctx.close();

  // ------------------------------------------------------------ landscape
  const lctx = await mkCtx(DEVICE + ' landscape');
  const lp = await lctx.newPage();
  lp.on('pageerror', (e) => errors.push(e.message));
  await step(`[${DEVICE} landscape] Sign in, document + side panel, finger circle → answer`, async () => {
    await login(lp);
    await openPdf(lp, 'khmer-textlayer.pdf');
    assert(await noHScroll(lp, '.toolbar'), 'toolbar overflow');
    const m = await lines(lp, 0);
    const li = m.lines.findIndex((l) => /^មាត្រា\s*២/.test(l.text));
    const b = paraBox(m, li);
    await lp.evaluate(() => window.__mas.viewer.fit('width'));
    await scrollToPt(lp, 0, (b.y0 + b.y1) / 2, 0.45);
    await finger(lp, await toClient(lp, 0, ellipse(b.x0 - 10, b.y0 - 8, b.x1 + 8, b.y1 + 8)));
    const ans = await waitAnswer(lp);
    assert(!ans.error, ans.error);
    const layout = await lp.evaluate(() => {
      const v = document.getElementById('viewer').getBoundingClientRect(), p = document.getElementById('panel').getBoundingClientRect();
      return { side: p.left >= v.right - 8, vw: Math.round(v.width), pw: Math.round(p.width) };
    });
    assert(layout.side, 'panel beside document');
    const r = lastSel();
    assert(/វិសាលភាព/.test(r.sel), 'article 2 selected');
    await lp.waitForTimeout(300);
    await lp.screenshot({ path: path.join(SHOTS, 'iphone-06-landscape-answer.png') });
    return `viewer ${layout.vw}px · panel ${layout.pw}px`;
  });
  await lctx.close();

  await browser.close();
  console.log('\nPage errors:', errors.length ? errors : 'none');
  fs.writeFileSync(path.join(__dirname, 'e2e-iphone-results.json'), JSON.stringify({ when: new Date().toISOString(), device: DEVICE, engine: 'webkit', results, pageErrors: errors }, null, 1));
  console.log(`\n${results.length - failures}/${results.length} passed`);
  process.exit(failures ? 1 : 0);
})();
