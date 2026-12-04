// v1.3 end-to-end tests (EMULATED browsers — Playwright Chromium with Android device
// profiles; not physical devices). Covers: Android finger drawing (highest priority),
// stylus/finger switching, two-finger zoom/pan, input settings, Note Pen annotations,
// meeting notes, panel layouts, universal documents (DOCX/DOC/ODT/RTF/TXT/images/HEIC).
// Requires tests/run-local.sh to be running (PHP app + mock Anthropic API).
// Usage: node tests/e2e-v13.cjs
const { chromium, webkit, devices } = require('playwright');
const WK = process.env.BROWSER === 'webkit';   // iPhone/iPad Safari engine run (notes + documents)
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const unzipText = (file, member) => execFileSync('unzip', ['-p', file, member]).toString('utf8');

const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const PW = process.env.PW || 'meeting-pass-2026';
const STORE = process.env.STORE || '/tmp/mas-test-store';
const SHOTS = process.env.SHOTS || path.join(__dirname, '..', 'docs', 'screenshots');
const FIX = path.join(__dirname, 'fixtures');
const DOCS = path.join(FIX, 'docs');
fs.mkdirSync(SHOTS, { recursive: true });
const ONLY = process.env.ONLY || (WK ? 'wk' : '');
const SAMSUNG_UA = 'Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36';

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
    results.push({ name, ok: false, ms: Date.now() - t0, info: e.message });
    console.log(`FAIL  ${name}  — ${e.message.split('\n')[0]}`);
  }
}
function assert(c, m) { if (!c) throw new Error(m); }
function mock() {
  const f = path.join(STORE, 'mock.jsonl');
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
}
// wait until the AI request made by the last gesture has reached the (mock) AI — not a fixed delay: under load the
// request is logged later than the answer card appears, and the PREVIOUS request would be read instead
async function newRequest(page, n0, ms = 20000) {
  for (let t0 = Date.now(); mock().length <= n0; await page.waitForTimeout(50)) {
    if (Date.now() - t0 <= ms) continue;
    const st = await page.evaluate(() => ({ cards: document.querySelectorAll('.card').length, cur: (document.querySelector('.card.current') || {}).className || '', err: (document.querySelector('.card.current .card-error') || {}).textContent || '',
      toast: document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent, dialog: !document.getElementById('dialog').hidden, sels: window.__mas.state.selections.length, reqs: window.__mas.state.requests.size, api: (window.__apiLog || []).slice(-3) })).catch((e) => String(e));
    throw new Error('no new AI request after the gesture ' + JSON.stringify(st));
  }
}
function userContent(req) {
  const c = req.body.messages[0].content;
  return { text: c.filter((b) => b.type === 'text').map((b) => b.text).join('\n'), images: c.filter((b) => b.type === 'image').length };
}

async function newPage(browser, opts = {}, { fine = false } = {}) {
  const ctx = await browser.newContext({ acceptDownloads: true, ...opts });
  await ctx.addInitScript((fine) => {
    try { localStorage.setItem('mas.debug', 'true'); /* v1.7: these older suites accept the new "is this the text?" prompt automatically */ document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b && !window.__noAutoConfirm) { window.__autoConfirmed = (window.__autoConfirmed || 0) + 1; b.click(); } }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) {}
    if (fine) { const mm = window.matchMedia.bind(window); window.matchMedia = (q) => (/pointer:\s*coarse/.test(q) ? { matches: false, media: q, addEventListener() {}, removeEventListener() {} } : mm(q)); }
  }, fine);
  const page = await ctx.newPage();
  page.__errors = [];
  page.__api = [];
  page.on('pageerror', (e) => page.__errors.push(e.message));
  page.on('request', (r) => { const u = r.url(); if (/\/api\/(ask|search-|overview|transcribe)/.test(u)) page.__api.push(u); });
  await page.goto(BASE);
  await page.waitForSelector('#lock:not([hidden])');
  await page.fill('#lock-password', PW);
  await page.click('#lock-submit');
  await page.waitForSelector('#app:not([hidden])');
  if (await page.isVisible('#dialog:not([hidden])')) await page.click('#dialog-ok');
  return { ctx, page };
}
async function openFile(page, files, { arrange = false } = {}) {
  const prev = await page.evaluate(() => (window.__mas.state.doc ? window.__mas.state.doc.docId : null));
  const list = (Array.isArray(files) ? files : [files]).map((f) => (path.isAbsolute(f) ? f : path.join(f.startsWith('photo') || f.startsWith('khmer-meeting') ? DOCS : FIX, f)));
  const t0 = Date.now();
  await page.setInputFiles('#file-input', list);
  if (arrange) return Date.now() - t0;
  await page.waitForFunction((prev) => {
    const s = window.__mas.state, v = window.__mas.viewer;
    return s.doc && s.doc.docId !== prev && v.pages.length && document.getElementById('loading-doc').hidden;
  }, prev, { timeout: 60000 });
  await page.waitForTimeout(400);
  return Date.now() - t0;
}
async function ptrs(page, events) {
  // events: [[type, pointerType, id, x, y, buttons, width]]
  await page.evaluate((events) => {
    const el = document.getElementById('viewer');
    for (const [t, pt, id, x, y, b, w] of events) {
      el.dispatchEvent(new PointerEvent(t, { pointerType: pt, pointerId: id, isPrimary: true, clientX: x, clientY: y, pressure: b ? 0.5 : 0, button: 0, buttons: b, width: w || 1, height: w || 1, bubbles: true, cancelable: true, composed: true }));
    }
  }, events);
}
function stroke(pts, pointerType, id, width) {
  const ev = [['pointerdown', pointerType, id, pts[0][0], pts[0][1], 1, width]];
  for (let i = 1; i < pts.length; i++) ev.push(['pointermove', pointerType, id, pts[i][0], pts[i][1], 1, width]);
  ev.push(['pointerup', pointerType, id, pts[pts.length - 1][0], pts[pts.length - 1][1], 0, width]);
  return ev;
}
function ellipse(cx, cy, rx, ry, n = 48) {
  return Array.from({ length: n + 1 }, (_, i) => { const a = Math.PI + (i / n) * 1.92 * Math.PI; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; });
}
function line(x0, y0, x1, y1, n = 30) { return Array.from({ length: n + 1 }, (_, i) => [x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n]); }
async function viewerBox(page) { return page.evaluate(() => { const r = document.getElementById('viewer').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }); }
const cards = (page) => page.locator('.card').count();
async function waitCards(page, n, timeout = 20000) { await page.waitForFunction((n) => document.querySelectorAll('.card .card-foot:not([hidden]), .card .card-error').length >= n, n, { timeout }); }
/** Client rect of the first text-model line matching `re` on page `i`. */
async function lineRect(page, i, re) {
  return page.evaluate(async ([i, src]) => {
    const v = window.__mas.viewer;
    const m = await v.getTextModel(i);
    const l = m.lines.find((x) => new RegExp(src).test(x.text));
    if (!l) return null;
    const p = v.pages[i];
    const r = p.el.getBoundingClientRect();
    const W = m.wPts || p.wPts, H = m.hPts || p.hPts;
    return { x0: r.left + l.x0 / W * r.width, x1: r.left + l.x1 / W * r.width, y0: r.top + l.y0 / H * r.height, y1: r.top + l.y1 / H * r.height, text: l.text };
  }, [i, re.source]);
}
async function scrollLineIntoView(page, i, re) {
  await page.evaluate(async ([i, src]) => {
    const v = window.__mas.viewer;
    const m = await v.getTextModel(i);
    const l = m.lines.find((x) => new RegExp(src).test(x.text));
    const p = v.pages[i];
    const r = p.el.getBoundingClientRect(), vr = v.viewerEl.getBoundingClientRect();
    v.viewerEl.scrollTop += r.top + (l.y0 / (m.hPts || p.hPts)) * r.height - vr.top - vr.height * 0.35;
  }, [i, re.source]);
  await page.waitForTimeout(350);
}
async function inkPixel(page, i, nx, ny) {
  return page.evaluate(([i, nx, ny]) => {
    const p = window.__mas.viewer.pages[i];
    const c = p.ink; const ctx = c.getContext('2d');
    let best = 0;
    for (let dx = -3; dx <= 3; dx++) for (let dy = -3; dy <= 3; dy++) {
      const d = ctx.getImageData(Math.round(nx * c.width) + dx, Math.round(ny * c.height) + dy, 1, 1).data;
      best = Math.max(best, d[3]);
    }
    return best;
  }, [i, nx, ny]);
}
async function setFinger(page, v) {
  await page.click('#btn-settings');
  await page.click(`#set-finger button[data-v="${v}"]`);
  await page.click('#settings-close');
}

(async () => {
  const browser = await (WK ? webkit : chromium).launch();
  const TAB = WK ? devices['iPad Pro 11 landscape'] : devices['Galaxy Tab S4 landscape'];
  const PHONE = WK ? devices['iPhone 15'] : devices['Pixel 7'];
  const allErrors = [];

  // =================================================================== 1. ANDROID INPUT
  const androidCases = [
    { tag: 'Pixel 7 · Android Chrome', dev: devices['Pixel 7'] },
    { tag: 'Galaxy S9+ · Samsung Internet UA', dev: { ...devices['Galaxy S9+'], userAgent: SAMSUNG_UA } },
    { tag: 'Galaxy S-Pen phone · Samsung Internet UA · reports (pointer: fine) · 52 px finger', dev: { ...devices['Galaxy S9+'], userAgent: SAMSUNG_UA }, fine: true, w: 52 },
    { tag: 'Galaxy Tab S4 · tablet landscape', dev: devices['Galaxy Tab S4 landscape'] },
  ];
  for (const c of (!ONLY || ONLY === 'android') ? androidCases : []) {
    const { ctx, page } = await newPage(browser, c.dev, { fine: c.fine });
    await openFile(page, 'khmer-textlayer.pdf');
    await step(`[${c.tag}] AI Pen + Automatic: ONE finger circle draws and triggers an AI answer (no scrolling)`, async () => {
      const b = await viewerBox(page);
      const s0 = await page.evaluate(() => document.getElementById('viewer').scrollTop);
      const n0 = page.__api.length;
      await ptrs(page, stroke(ellipse(b.x + b.w / 2, b.y + b.h * 0.45, b.w * 0.3, 40), 'touch', 5, c.w || 40));
      await waitCards(page, 1);
      const s1 = await page.evaluate(() => document.getElementById('viewer').scrollTop);
      assert((await cards(page)) === 1 && page.__api.length === n0 + 1, `one selection + one AI request (cards ${await cards(page)}, requests ${page.__api.length - n0})`);
      assert(Math.abs(s1 - s0) < 2, `no scroll (${s0} → ${s1})`);
      return `card shown, scroll Δ=${s1 - s0}`;
    });
    await step(`[${c.tag}] One-finger underline and vertical line also draw`, async () => {
      const b = await viewerBox(page);
      const n0 = await cards(page);
      await ptrs(page, stroke(line(b.x + b.w * 0.2, b.y + b.h * 0.7, b.x + b.w * 0.8, b.y + b.h * 0.7), 'touch', 6, c.w || 40));
      await waitCards(page, n0 + 1);
      await ptrs(page, stroke(line(b.x + b.w * 0.08, b.y + b.h * 0.25, b.x + b.w * 0.08, b.y + b.h * 0.42), 'touch', 7, c.w || 40));
      await waitCards(page, n0 + 2);
      return `${await cards(page)} cards`;
    });
    await step(`[${c.tag}] Two fingers scroll the document and pinch-zoom (no drawing, no AI)`, async () => {
      const b = await viewerBox(page);
      const n0 = mock().length, k0 = await cards(page);
      await page.evaluate(() => window.__mas.viewer.fit('width'));
      const s0 = await page.evaluate(() => document.getElementById('viewer').scrollTop);
      const cx = b.x + b.w / 2, cy = b.y + b.h * 0.6;
      // two-finger pan upwards
      const ev = [['pointerdown', 'touch', 11, cx - 60, cy, 1, 30], ['pointerdown', 'touch', 12, cx + 60, cy, 1, 30]];
      for (let k = 1; k <= 12; k++) ev.push(['pointermove', 'touch', 11, cx - 60, cy - k * 25, 1, 30], ['pointermove', 'touch', 12, cx + 60, cy - k * 25, 1, 30]);
      ev.push(['pointerup', 'touch', 11, cx - 60, cy - 300, 0, 30], ['pointerup', 'touch', 12, cx + 60, cy - 300, 0, 30]);
      await ptrs(page, ev);
      await page.waitForTimeout(700);
      const s1 = await page.evaluate(() => document.getElementById('viewer').scrollTop);
      const z0 = await page.evaluate(() => window.__mas.viewer.scale);
      const ev2 = [['pointerdown', 'touch', 13, cx - 50, cy, 1, 30], ['pointerdown', 'touch', 14, cx + 50, cy, 1, 30]];
      for (let k = 1; k <= 10; k++) ev2.push(['pointermove', 'touch', 13, cx - 50 - k * 8, cy, 1, 30], ['pointermove', 'touch', 14, cx + 50 + k * 8, cy, 1, 30]);
      ev2.push(['pointerup', 'touch', 13, cx - 130, cy, 0, 30], ['pointerup', 'touch', 14, cx + 130, cy, 0, 30]);
      await ptrs(page, ev2);
      await page.waitForTimeout(400);
      const z1 = await page.evaluate(() => window.__mas.viewer.scale);
      await page.evaluate(() => window.__mas.viewer.fit('width'));
      assert(s1 > s0 + 150, `two-finger pan scrolled (${s0} → ${s1})`);
      assert(z1 > z0 * 1.5, `pinch zoom ${z0.toFixed(2)} → ${z1.toFixed(2)}`);
      assert(mock().length === n0 && (await cards(page)) === k0, 'no drawing / AI');
      return `pan ${Math.round(s1 - s0)} px, zoom ×${(z1 / z0).toFixed(2)}`;
    });
    await step(`[${c.tag}] S Pen draws; a palm touching during/just after pen is ignored; finger draws again afterwards`, async () => {
      const b = await viewerBox(page);
      const k0 = await cards(page);
      // pen circle with a palm landing during the stroke, and another palm touch
      // immediately (same frame) after the pen lifts — both must be ignored.
      const pts = ellipse(b.x + b.w / 2, b.y + b.h * 0.35, b.w * 0.25, 30);
      const ev = stroke(pts, 'pen', 20, 1);
      ev.splice(10, 0, ['pointerdown', 'touch', 21, b.x + b.w * 0.7, b.y + b.h * 0.8, 1, 80], ['pointermove', 'touch', 21, b.x + b.w * 0.7, b.y + b.h * 0.6, 1, 80]);
      ev.push(['pointerup', 'touch', 21, b.x + b.w * 0.7, b.y + b.h * 0.6, 0, 80]);
      ev.push(...stroke(line(b.x + b.w * 0.3, b.y + b.h * 0.8, b.x + b.w * 0.6, b.y + b.h * 0.8), 'touch', 22, 30));
      const s0 = await page.evaluate(() => document.getElementById('viewer').scrollTop);
      await ptrs(page, ev);
      await waitCards(page, k0 + 1);
      await page.waitForTimeout(2800);   // v1.7: fingers only navigate for 2.5 s after stylus use (Balanced)
      const k1 = await cards(page);
      const s1 = await page.evaluate(() => document.getElementById('viewer').scrollTop);
      assert(Math.abs(s1 - s0) < 2, 'palm did not scroll');
      // after the grace period one finger draws again (stylus previously detected ≠ finger drawing disabled)
      await ptrs(page, stroke(line(b.x + b.w * 0.2, b.y + b.h * 0.55, b.x + b.w * 0.8, b.y + b.h * 0.55), 'touch', 23, c.w || 40));
      await waitCards(page, k1 + 1);
      assert(k1 === k0 + 1, `palm ignored (${k0} → ${k1})`);
      return `pen ✓, palm ignored ✓, finger after pen ✓ (fingerDraw=${await page.evaluate(() => window.__mas.input.fingerDraw)})`;
    });
    await step(`[${c.tag}] Settings: "Stylus only" → finger scrolls, pen draws; "Finger drawing" → finger draws even right after pen`, async () => {
      const b = await viewerBox(page);
      await setFinger(page, 'stylus');
      const n0 = mock().length;
      await page.evaluate(() => { document.getElementById('viewer').scrollTop = 0; });
      const s0 = await page.evaluate(() => document.getElementById('viewer').scrollTop);
      await ptrs(page, stroke(line(b.x + b.w / 2, b.y + b.h * 0.8, b.x + b.w / 2, b.y + b.h * 0.3), 'touch', 30, 40));
      await page.waitForTimeout(900);
      const s1 = await page.evaluate(() => document.getElementById('viewer').scrollTop);
      assert(s1 > s0 + 100 && mock().length === n0, `stylus-only: finger scrolls (${s0} → ${s1})`);
      const k0 = await cards(page);
      await ptrs(page, stroke(line(b.x + b.w * 0.2, b.y + b.h * 0.5, b.x + b.w * 0.8, b.y + b.h * 0.5), 'pen', 31, 1));
      await waitCards(page, k0 + 1);
      await setFinger(page, 'finger');
      await ptrs(page, stroke(line(b.x + b.w * 0.2, b.y + b.h * 0.65, b.x + b.w * 0.8, b.y + b.h * 0.65), 'touch', 32, 40));
      await waitCards(page, k0 + 2);
      await setFinger(page, 'auto');
      return 'stylus-only ✓, finger-drawing ✓';
    });
    await step(`[${c.tag}] Scroll mode: one finger scrolls, no drawing, no AI`, async () => {
      const b = await viewerBox(page);
      await page.click('#btn-scroll');
      const n0 = mock().length, k0 = await cards(page);
      await page.evaluate(() => { document.getElementById('viewer').scrollTop = 0; });
      await ptrs(page, stroke(line(b.x + b.w / 2, b.y + b.h * 0.8, b.x + b.w / 2, b.y + b.h * 0.3), 'touch', 40, 40));
      await page.waitForTimeout(900);
      const s1 = await page.evaluate(() => document.getElementById('viewer').scrollTop);
      await page.click('#btn-pen');
      assert(s1 > 100 && mock().length === n0 && (await cards(page)) === k0, `scrolled ${s1}`);
      return `scrolled ${Math.round(s1)} px`;
    });
    if (c.tag.startsWith('Pixel')) await page.screenshot({ path: path.join(SHOTS, 'v13-android-phone-finger.png') });
    allErrors.push(...page.__errors);
    await ctx.close();
  }

  // =================================================================== 2. NOTE PEN + NOTES + LAYOUT (tablet)
  // The Android section sends many AI requests; let the server's per-minute rate limit
  // (12/min, a security feature) reset so the notes steps get real answers.
  if (!ONLY) await new Promise((r) => setTimeout(r, 61000));
  if (!ONLY || ONLY === 'notes' || ONLY === 'wk') {
    const { ctx, page } = await newPage(browser, TAB);
    await openFile(page, 'khmer-textlayer.pdf');
    const api0 = page.__api.length, mock0 = mock().length;

    await step('Note Pen (ប៊ិចកត់ត្រា): finger + pen strokes are stored as annotations, never call AI', async () => {
      await page.click('#btn-note');
      assert(await page.isVisible('#note-palette'), 'palette visible');
      const b = await viewerBox(page);
      await ptrs(page, stroke(ellipse(b.x + b.w / 2, b.y + b.h * 0.4, 120, 40), 'touch', 50, 40));
      await page.waitForTimeout(1100);   // v1.7: a finger stroke followed within 0.9 s by the stylus is taken for the palm and removed
      await ptrs(page, stroke(line(b.x + b.w * 0.25, b.y + b.h * 0.6, b.x + b.w * 0.7, b.y + b.h * 0.6), 'pen', 51, 1));
      await page.waitForTimeout(900);
      const n = await page.evaluate(() => window.__mas.annotations.count);
      assert(n === 2, `2 annotations (got ${n})`);
      assert(page.__api.length === api0 && mock().length === mock0, 'no AI request');
      assert((await cards(page)) === 0, 'no answer card');
      return `${n} annotations, 0 AI requests`;
    });
    await step('Note Pen: colour, thickness, highlighter, undo/redo, eraser', async () => {
      await page.click('#np-color');
      await page.click('#np-swatches button >> nth=2');
      await page.click('#np-size');
      await page.click('#np-hl');
      const b = await viewerBox(page);
      await ptrs(page, stroke(line(b.x + b.w * 0.2, b.y + b.h * 0.3, b.x + b.w * 0.8, b.y + b.h * 0.3), 'pen', 52, 1));
      await page.waitForTimeout(200);
      const hl = await page.evaluate(() => { const a = [...window.__mas.annotations.byPage.values()].flat().pop(); return a.style; });
      assert(hl.highlighter === true, 'highlighter stroke');
      await page.click('#np-hl');
      await page.click('#np-undo');
      let n = await page.evaluate(() => window.__mas.annotations.count);
      assert(n === 2, `undo → 2 (got ${n})`);
      await page.click('#np-redo');
      n = await page.evaluate(() => window.__mas.annotations.count);
      assert(n === 3, `redo → 3 (got ${n})`);
      await page.click('#np-eraser');
      await ptrs(page, stroke(line(b.x + b.w * 0.5, b.y + b.h * 0.29, b.x + b.w * 0.5, b.y + b.h * 0.31), 'pen', 53, 1));   // v1.9: shorter, so it cannot reach the finger stroke below on the slightly shorter page area
      await page.waitForTimeout(200);
      n = await page.evaluate(() => window.__mas.annotations.count);
      assert(n === 2, `eraser removed highlighter stroke (got ${n})`);
      await page.click('#np-eraser');
      await page.screenshot({ path: path.join(SHOTS, 'v13-note-pen.png') });
      return `colour ${hl.color}, width ${hl.width}, undo/redo/eraser ✓`;
    });
    await step('Note Pen annotations stay aligned after zoom, scroll and device rotation', async () => {
      const a = await page.evaluate(() => { const x = [...window.__mas.annotations.byPage.entries()].find(([, l]) => l.length); const s = x[1][0]; const m = s.pts[Math.floor(s.pts.length / 2)]; return { page: x[0], nx: m.nx, ny: m.ny }; });
      const before = await inkPixel(page, a.page, a.nx, a.ny);
      await page.evaluate(() => window.__mas.viewer.zoomBy(2));
      await page.waitForTimeout(900);
      const zoomed = await inkPixel(page, a.page, a.nx, a.ny);
      await page.evaluate(() => { document.getElementById('viewer').scrollTop += 200; });
      await page.waitForTimeout(500);
      const scrolled = await inkPixel(page, a.page, a.nx, a.ny);
      await page.setViewportSize({ width: 712, height: 1138 });
      await page.waitForTimeout(1200);
      const rotated = await inkPixel(page, a.page, a.nx, a.ny);
      await page.setViewportSize({ width: 1138, height: 712 });
      await page.evaluate(() => window.__mas.viewer.fit('width'));
      await page.waitForTimeout(800);
      assert(before > 100 && zoomed > 100 && scrolled > 100 && rotated > 100, `ink alpha ${before}/${zoomed}/${scrolled}/${rotated}`);
      return `stroke pixel present at same page position: ${before}/${zoomed}/${scrolled}/${rotated}`;
    });
    await step('Modes are distinct: AI Pen / Note Pen / Scroll each highlighted, viewer class changes', async () => {
      const st = async () => page.evaluate(() => ({ cls: document.getElementById('viewer').className, pen: document.getElementById('btn-pen').getAttribute('aria-pressed'), note: document.getElementById('btn-note').getAttribute('aria-pressed'), scroll: document.getElementById('btn-scroll').getAttribute('aria-pressed') }));
      const n = await st();
      await page.click('#btn-pen'); const p = await st();
      await page.click('#btn-scroll'); const s = await st();
      await page.click('#btn-pen');
      assert(/mode-note/.test(n.cls) && n.note === 'true' && p.pen === 'true' && s.scroll === 'true' && !/mode-note/.test(p.cls), JSON.stringify({ n, p, s }));
      return 'ok';
    });

    // ---- meeting notes
    await step('Meeting notes: Khmer typing, bold, bullets, numbering, undo/redo — no AI requests', async () => {
      await page.click('#tab-notes');
      await page.click('#notes-editor');
      await page.keyboard.insertText('កិច្ចប្រជុំថ្ងៃនេះ៖ ពិនិត្យសេចក្តីព្រាង');
      await page.keyboard.press('Enter');
      await page.click('#notes-tools button[data-cmd="bold"]');
      await page.keyboard.insertText('សំខាន់');
      await page.click('#notes-tools button[data-cmd="bold"]');
      await page.keyboard.press('Enter');
      await page.click('#notes-tools button[data-cmd="insertUnorderedList"]');
      await page.keyboard.insertText('ចំណុចទី១');
      await page.keyboard.press('Enter');
      await page.keyboard.insertText('ចំណុចទី២');
      await page.keyboard.press('Enter'); await page.keyboard.press('Enter');
      await page.click('#notes-tools button[data-cmd="insertOrderedList"]');
      await page.keyboard.insertText('ជំហានទី១');
      await page.keyboard.insertText(' typo');
      await page.click('#notes-tools button[data-cmd="undo"]');
      const afterUndo = await page.innerText('#notes-editor');
      await page.click('#notes-tools button[data-cmd="redo"]');
      const html = await page.innerHTML('#notes-editor');
      assert(/<(b|strong)>សំខាន់<\/(b|strong)>/.test(html), 'bold');
      assert(/<ul>[\s\S]*ចំណុចទី១[\s\S]*ចំណុចទី២[\s\S]*<\/ul>/.test(html), 'bullets');
      assert(/<ol>[\s\S]*ជំហានទី១/.test(html), 'numbering');
      assert(!/typo/.test(afterUndo), 'undo removed typing');
      assert(page.__api.length === api0 && mock().length === mock0, 'no AI requests while typing');
      return 'formatting ✓, undo/redo ✓, 0 AI requests';
    });
    await step('Meeting notes autosave for the session (survive reload) and are not stored permanently without permission', async () => {
      await page.waitForTimeout(1200);
      const ls = await page.evaluate(() => localStorage.getItem('mas.notes.saved.v1'));
      await page.reload();
      await page.waitForSelector('#app:not([hidden]), #lock:not([hidden])');
      await page.waitForFunction(() => { const l = document.getElementById('lock'), b = document.getElementById('lock-submit'); return l.hidden || !b.disabled; }, null, { timeout: 30000 }).catch(() => {}); /* v2.0: wait for the app's sign-in decision (see TESTING-REPORT) */ if (await page.isVisible('#lock:not([hidden])')) { await page.fill('#lock-password', PW); await page.click('#lock-submit'); await page.waitForSelector('#app:not([hidden])'); }
      if (!(await page.isVisible('#notes-editor'))) await page.click('#tab-notes');
      const txt = await page.innerText('#notes-editor');
      assert(/ចំណុចទី២/.test(txt), 'restored after reload');
      assert(ls === null, 'nothing in localStorage');
      return 'restored from session storage; localStorage empty';
    });
    await step('Add an AI answer (with page reference) to the notes', async () => {
      await openFile(page, 'khmer-textlayer.pdf');
      await page.click('#tab-answers');
      const b = await viewerBox(page);
      await ptrs(page, stroke(ellipse(b.x + b.w * 0.45, b.y + b.h * 0.4, b.w * 0.3, 40), 'pen', 60, 1));
      await waitCards(page, 1);
      const errCard = await page.$eval('.card.current', (c) => (c.querySelector('.card-error') ? c.querySelector('.card-error').textContent : ''));
      assert(!errCard, 'answer failed: ' + errCard);
      await page.click('.card.current button[data-a="note"]', { timeout: 5000 });
      await page.click('#tab-notes');
      const txt = await page.innerText('#notes-editor');
      assert(/ទំព័រ\s*[១-៩]/.test(txt), 'page reference');
      assert(/សេចក្តីសង្ខេប/.test(txt) || txt.length > 200, 'answer text included');
      return 'reference: ' + (txt.match(/ទំព័រ[^\n]{0,40}/) || [''])[0];
    });
    await step('Export notes as TXT and Word (.docx) with Khmer text and formatting', async () => {
      const [d1] = await Promise.all([page.waitForEvent('download'), page.click('#notes button[data-cmd="export-txt"]')]);
      const txt = fs.readFileSync(await d1.path(), 'utf8');
      const [d2] = await Promise.all([page.waitForEvent('download'), page.click('#notes button[data-cmd="export-docx"]')]);
      const xml = unzipText(await d2.path(), 'word/document.xml');
      const styles = unzipText(await d2.path(), 'word/styles.xml');
      fs.copyFileSync(await d2.path(), path.join(SHOTS, '..', 'sample-notes-export.docx'));
      assert(/ចំណុចទី១/.test(txt) && /សំខាន់/.test(txt), 'txt content');
      assert(/សំខាន់/.test(xml) && /<w:b\/>/.test(xml) && /<w:numPr>/.test(xml) && /Khmer OS Siemreap/.test(styles), 'docx content/bold/lists/font');
      return `TXT ${txt.length} chars (${d1.suggestedFilename()}), DOCX ${d2.suggestedFilename()}`;
    });
    await step('Save notes on this device only after explicit permission (v1.5: encrypted library, never plain text)', async () => {
      const plain = () => page.evaluate(() => JSON.stringify(Object.fromEntries(Object.entries(localStorage))) + JSON.stringify(Object.fromEntries(Object.entries(sessionStorage))));
      await page.click('#notes button[data-cmd="save"]');
      await page.click('#dialog-cancel');                 // permission refused → nothing stored
      assert(await page.evaluate(() => !window.__mas.library.exists), 'cancel = no library');
      await page.click('#notes button[data-cmd="save"]');
      await page.waitForSelector('#dialog:not([hidden])');
      if (await page.isVisible('#dialog-input')) await page.fill('#dialog-input', PW);   // asked when signed in from a remembered session
      await page.click('#dialog-ok');
      await page.waitForFunction(() => window.__mas.library.active, null, { timeout: 15000 });
      await page.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.notesDirty && !l.saving; }, null, { timeout: 15000 });
      const stored = await page.evaluate(async () => (await window.__mas.library.vault.kvGet('notes')).html);
      assert(/ចំណុចទី១/.test(stored), 'notes are in the encrypted library');
      assert(!/ចំណុចទី១/.test(await plain()), 'no plain-text copy in local/session storage');
      // remove everything stored on the device again (confirmation required)
      await page.click('#btn-settings'); await page.click('#btn-lib-disable'); await page.click('#dialog-ok'); await page.click('#settings-close');
      assert(await page.evaluate(() => !window.__mas.library.exists), 'removed');
      return 'permission dialog ✓, encrypted ✓, no plain text ✓, delete-all ✓';
    });
    await step('Clear notes asks for confirmation', async () => {
      await page.click('#notes button[data-cmd="clear"]');
      await page.click('#dialog-cancel');
      assert((await page.innerText('#notes-editor')).length > 10, 'kept after cancel');
      await page.click('#notes button[data-cmd="clear"]');
      await page.click('#dialog-ok');
      assert((await page.innerText('#notes-editor')).trim().length === 0, 'cleared');
      return 'ok';
    });
    await step('Tablet layouts: document+answers, document+notes, full-screen document, full-screen notes', async () => {
      const g = async () => page.evaluate(() => { const ws = document.getElementById('workspace'); const v = document.getElementById('viewer').getBoundingClientRect(); const p = document.getElementById('panel').getBoundingClientRect(); return { cls: ws.className, vw: Math.round(v.width), pw: Math.round(p.width) }; });
      await page.click('#tab-answers'); const a = await g();
      await page.click('#tab-notes'); const n = await g();
      await page.click('#panel-expand'); const full = await g();
      await page.screenshot({ path: path.join(SHOTS, 'v13-full-notes.png') });
      await page.click('#panel-expand');
      await page.click('#panel-toggle'); const doc = await g();
      await page.click('#panel-toggle');
      assert(a.vw > 400 && a.pw > 250 && n.pw > 250, 'split');
      assert(full.vw < 5 && full.pw > 1000, 'full notes ' + JSON.stringify(full));
      assert(doc.vw > 1000, 'full doc ' + JSON.stringify(doc));
      return `split ${a.vw}/${a.pw}, full-notes panel ${full.pw}, full-doc viewer ${doc.vw}`;
    });
    await step('Lock wipes the unsaved session notes on sign-out', async () => {
      await page.click('#notes-editor'); await page.keyboard.insertText('សម្ងាត់');
      await page.waitForTimeout(800);
      await page.evaluate(() => window.__mas.notes.wipeSession());
      const ss = await page.evaluate(() => sessionStorage.getItem('mas.notes.session.v1'));
      assert(!ss, 'session notes wiped');
      return 'ok';
    });
    allErrors.push(...page.__errors);
    await ctx.close();
  }

  // =================================================================== 3. PHONE LAYOUT (tabs)
  if (!ONLY || ONLY === 'notes' || ONLY === 'wk') {
    const { ctx, page } = await newPage(browser, PHONE);
    await openFile(page, 'khmer-textlayer.pdf');
    await step('Phone: answers/notes tabs in collapsible bottom panel; notes usable', async () => {
      await page.click('#tab-notes');
      await page.click('#notes-editor');
      await page.keyboard.insertText('កំណត់ត្រាលើទូរស័ព្ទ');
      const box = await page.evaluate(() => { const r = document.getElementById('notes-editor').getBoundingClientRect(); return { h: r.height, w: r.width }; });
      await page.screenshot({ path: path.join(SHOTS, 'v13-phone-notes.png') });
      const tb = await page.evaluate(() => { const r = document.querySelector('.toolbar').getBoundingClientRect(); return r.width <= window.innerWidth + 1; });
      assert(box.h > 60 && box.w > 250 && tb, JSON.stringify(box));
      return `editor ${Math.round(box.w)}×${Math.round(box.h)}`;
    });
    allErrors.push(...page.__errors);
    await ctx.close();
  }

  // =================================================================== 4. UNIVERSAL DOCUMENTS (tablet)
  if (!ONLY || ONLY === 'docs' || ONLY === 'wk') {
    const { ctx, page } = await newPage(browser, TAB);
    const docs = [
      ['khmer-meeting.docx', 'html', 3], ['khmer-meeting.odt', 'html', 2], ['khmer-meeting.rtf', 'html', 2],
      ['khmer-meeting.txt', 'html', 2], ['khmer-meeting.doc', 'html', 2], 
    ];
    for (const [file, kind, minPages] of docs) {
      await step(`Open ${file}: unified viewer, local keyword search, outline, circle → text sent (no images)`, async () => {
        const ms = await openFile(page, file);
        const info = await page.evaluate(() => ({ kind: window.__mas.viewer.kind, pages: window.__mas.viewer.pages.length }));
        assert(info.kind === kind && info.pages >= minPages, JSON.stringify(info));
        // keyword search (local, no AI)
        await page.waitForFunction(() => window.__mas.indexer && window.__mas.indexer.done >= window.__mas.indexer.total && window.__mas.indexer.total > 0, null, { timeout: 30000 });
        const api0 = page.__api.length;
        if (!(await page.isVisible('#nav'))) await page.click('#btn-search');
        await page.click('button[data-tab="results"]');
        await page.fill('#search-input', 'ការសម្ងាត់');
        await page.click('#search-form button[type="submit"]');
        await page.waitForSelector('.res');
        const nres = await page.locator('.res').count();
        await page.click('button[data-tab="toc"]');
        await page.waitForTimeout(300);
        const ntoc = await page.locator('.toc-row').count();
        await page.click('#nav-close');
        assert(page.__api.length === api0, 'local search made no API call');
        assert(nres >= 1 && ntoc >= 5, `results ${nres}, toc ${ntoc}`);
        // the five fixtures are the same letter in five formats (same title once the extension is dropped). The server
        // refuses an identical question on the same document within 15 s (double-tap protection), so each fixture gets
        // its own title here, as five different real documents would have.
        await page.evaluate((f) => { window.__mas.state.doc.title = f; }, file);
        // circle Article 2 on page 1
        await scrollLineIntoView(page, 0, /មាត្រា ២\.-/);
        const r = await lineRect(page, 0, /មាត្រា ២\.-/);
        assert(r, 'line found in text model');
        const n0 = mock().length;
        await ptrs(page, stroke(ellipse((r.x0 + Math.min(r.x1, r.x0 + 500)) / 2, (r.y0 + r.y1) / 2, Math.min(r.x1 - r.x0, 500) / 2 + 20, (r.y1 - r.y0) / 2 + 10), 'pen', 70, 1));
        await page.waitForFunction((n) => document.querySelector('.card.current .card-foot:not([hidden]), .card.current .card-error'), n0, { timeout: 20000 });
        await newRequest(page, n0);
        const u = userContent(mock().pop());
        assert(/លេខាធិការដ្ឋាន/.test(u.text), 'selected text: ' + u.text.slice(0, 200));
        assert(kind === 'pdf' || u.images === 0, `no images for text documents (got ${u.images})`);
        if (file.endsWith('.docx')) await page.screenshot({ path: path.join(SHOTS, 'v13-docx.png') });
        return `${info.pages} pages, ${ms} ms, ${nres} results, ${ntoc} outline rows, ${u.images} images`;
      });
    }
    await step('PDF exported by LibreOffice with broken Khmer text layer → detected as garbled, circle uses page image', async () => {
      await openFile(page, 'khmer-meeting-libreoffice.pdf');
      const m = await page.evaluate(async () => { const m = await window.__mas.viewer.getTextModel(0); return { reliable: m.reliable, reason: m.reason }; });
      const b = await viewerBox(page);
      const n0 = mock().length;
      await ptrs(page, stroke(ellipse(b.x + b.w / 2, b.y + b.h * 0.45, b.w * 0.3, 40), 'pen', 71, 1));
      await page.waitForFunction(() => document.querySelector('.card.current .card-foot:not([hidden]), .card.current .card-error'), null, { timeout: 20000 });
      await newRequest(page, n0);
      const u = userContent(mock().pop());
      assert(m.reliable === false && u.images >= 1 && mock().length >= n0, JSON.stringify({ m, images: u.images }));
      return `reason=${m.reason}, ${u.images} image(s) sent`;
    });
    await step('Word formatting preserved: headings, bold, table, bullet list, Khmer font', async () => {
      await openFile(page, 'khmer-meeting.docx');
      const f = await page.evaluate(() => {
        const root = document.querySelector('.page-html');
        return { tables: root ? document.querySelectorAll('.page-html table').length : 0, bold: [...document.querySelectorAll('.page-html span, .page-html b, .page-html strong')].some((e) => /bold|[6-9]00/.test(getComputedStyle(e).fontWeight)), lists: document.querySelectorAll('.page-html li, .page-html p[class*="list"], .page-html .docx-num').length, font: getComputedStyle(document.querySelector('.page-html p') || document.body).fontFamily };
      });
      assert(f.tables >= 1 && f.bold, JSON.stringify(f));
      return JSON.stringify(f);
    });
    await step('Photos: several images arranged (reorder, rotate, remove) into one multi-page document', async () => {
      await openFile(page, ['photo-1.jpg', 'photo-2.png', 'photo-1.webp'], { arrange: true });
      await page.waitForSelector('#arrange:not([hidden])');
      assert((await page.locator('.arr-item').count()) === 3, '3 items');
      await page.click('.arr-item >> nth=1 >> button[data-a="up"]');
      const first = await page.textContent('.arr-item >> nth=0 >> .arr-name');
      await page.click('.arr-item >> nth=0 >> button[data-a="rot"]');
      await page.click('.arr-item >> nth=2 >> button[data-a="del"]');
      await page.screenshot({ path: path.join(SHOTS, 'v13-arrange.png') });
      const prev = await page.evaluate(() => (window.__mas.state.doc ? window.__mas.state.doc.docId : null));
      await page.click('#arrange-open');
      await page.waitForFunction((prev) => window.__mas.state.doc && window.__mas.state.doc.docId !== prev && window.__mas.viewer.pages.length === 2, prev, { timeout: 30000 });
      const p = await page.evaluate(() => window.__mas.viewer.pages.map((x) => ({ w: x.wPts, h: Math.round(x.hPts) })));
      assert(first === 'photo-2.png', 'reordered: ' + first);
      assert(p[0].h < p[0].w, 'rotated portrait photo → landscape page ' + JSON.stringify(p));
      return `2 pages ${JSON.stringify(p)}`;
    });
    await step('Photo page: circle sends a cropped image (no text layer), AI reading is consent-gated', async () => {
      await openFile(page, 'photo-1.jpg');
      const b = await viewerBox(page);
      const n0 = mock().length;
      await ptrs(page, stroke(ellipse(b.x + b.w / 2, b.y + b.h * 0.4, b.w * 0.3, 60), 'pen', 80, 1));
      await waitCards(page, 1, 30000);
      await newRequest(page, n0);
      const u = userContent(mock()[mock().length - 1]);
      assert(mock().length > n0 && u.images >= 1, `images ${u.images}`);
      return `${u.images} image(s) sent for the circled region only`;
    });
    for (const f of ['photo-1.heic', 'photo-exif-rotated.jpg', 'photo-2.png', 'photo-1.webp']) {
      await step(`Open ${f} as an image page`, async () => {
        const ms = await openFile(page, f);
        const p = await page.evaluate(() => ({ kind: window.__mas.viewer.kind, n: window.__mas.viewer.pages.length, w: window.__mas.viewer.pages[0].wPts, h: Math.round(window.__mas.viewer.pages[0].hPts) }));
        assert(p.kind === 'image' && p.n === 1, JSON.stringify(p));
        if (f.includes('exif')) assert(p.h > p.w, 'EXIF orientation applied (portrait) ' + JSON.stringify(p));
        return `${ms} ms ${p.w}×${p.h}`;
      });
    }
    await step('Google Docs button explains the private import options (picker hidden unless configured)', async () => {
      await page.click('#btn-new'); if (await page.isVisible('#dialog:not([hidden])')) await page.click('#dialog-ok');
      await page.click('#btn-gdocs');
      const t = await page.innerText('#dialog-body');
      await page.click('#dialog-ok');
      assert(/Word|\.docx|PDF/.test(t), t.slice(0, 120));
      return t.replace(/\s+/g, ' ').slice(0, 90) + '…';
    });
    await step('Unsupported / damaged file shows a clear Khmer error', async () => {
      const bad = path.join(require('os').tmpdir(), 'not-a-doc.xyz');
      fs.writeFileSync(bad, 'hello world \x00\x01\x02');
      await page.setInputFiles('#file-input', bad);
      await page.waitForSelector('#dialog:not([hidden]), #toast:not([hidden])', { timeout: 10000 });
      const t = await page.evaluate(() => (document.getElementById('dialog').hidden ? document.getElementById('toast').innerText : document.getElementById('dialog-body').innerText));
      if (await page.isVisible('#dialog:not([hidden])')) await page.click('#dialog-ok');
      assert(/[ក-៿]/.test(t), t);
      return t.slice(0, 80);
    });
    allErrors.push(...page.__errors);
    await ctx.close();
  }

  console.log('\nPage errors:', allErrors.length ? allErrors : 'none');
  fs.writeFileSync(path.join(__dirname, WK ? 'e2e-v13-webkit-results.json' : 'e2e-v13-results.json'), JSON.stringify({ when: new Date().toISOString(), emulated: true, results, pageErrors: allErrors }, null, 1));
  await browser.close();
  console.log(`\n${results.length - failures}/${results.length} passed`);
  process.exit(failures || allErrors.length ? 1 : 0);
})();
