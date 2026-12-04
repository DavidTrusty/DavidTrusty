// End-to-end test on an emulated Android tablet (Chromium + Playwright).
// Stylus input is simulated with PointerEvents of pointerType "pen"; fingers
// with pointerType "touch". Requires tests/run-local.sh to be running.
// Usage: node tests/e2e.cjs [--real]   (--real: server uses the real Claude API)
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');

const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const PW = process.env.PW || 'meeting-pass-2026';
const STORE = process.env.STORE || '/tmp/mas-test-store';
const REAL = process.argv.includes('--real');
const SHOTS = process.env.SHOTS || path.join(__dirname, '..', 'docs', 'screenshots');
const FIX = path.join(__dirname, 'fixtures');
fs.mkdirSync(SHOTS, { recursive: true });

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
    console.log(`FAIL  ${name}  — ${e.message}`);
  }
}
function assert(c, m) { if (!c) throw new Error(m); }
function mockRequests() {
  const f = path.join(STORE, 'mock.jsonl');
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
}
function lastUserText(req) {
  const c = req.body.messages[0].content;
  return { text: c.filter((b) => b.type === 'text').map((b) => b.text).join('\n'), images: c.filter((b) => b.type === 'image').length };
}

// ---------------------------------------------------------------- helpers in page
async function login(page) {
  await page.goto(BASE);
  await page.waitForSelector('#lock:not([hidden])');
  await page.fill('#lock-password', PW);
  await page.click('#lock-submit');
  await page.waitForSelector('#app:not([hidden])');
  if (await page.isVisible('#dialog:not([hidden])')) await page.click('#dialog-ok');
}
async function openPdf(page, file) {
  const t0 = Date.now();
  const prev = await page.evaluate(() => (window.__mas && window.__mas.state.doc ? window.__mas.state.doc.docId : null));
  await page.setInputFiles('#file-input', path.join(FIX, file));
  await page.waitForFunction((prev) => window.__mas && window.__mas.state.doc && window.__mas.state.doc.docId !== prev && document.querySelector('.page canvas.pdf'), prev);
  return Date.now() - t0;
}
async function modelLines(page, index) {
  return page.evaluate(async (i) => {
    const m = window.__mas.state.models;
    if (!m.has(i)) {
      // trigger extraction the same way the app does
      const v = window.__mas.viewer;
      const pg = await v.getPage(i);
      await pg.getTextContent();
    }
    const mod = await (window.__mas.state.models.get(i) || null);
    return mod;
  }, index);
}
// Get the text model through the app (uses app's getModel via a gesture-free path).
async function lines(page, index) {
  return page.evaluate(async (i) => {
    const { buildTextModel } = await import('./assets/js/textmodel.js');
    const { pdfjsLib } = await import('./assets/js/viewer.js');
    const v = window.__mas.viewer;
    const pg = await v.getPage(i);
    const m = buildTextModel(await pg.getTextContent(), pg.getViewport({ scale: 1 }), pdfjsLib.Util.transform);
    return { reliable: m.reliable, reason: m.reason, W: m.wPts, H: m.hPts, lines: m.lines.map((l) => ({ text: l.text, x0: l.x0, x1: l.x1, y0: l.y0, y1: l.y1, para: l.para })) };
  }, index);
}
async function scrollToPt(page, index, yPt) {
  await page.evaluate(([i, y]) => {
    const v = window.__mas.viewer;
    const p = v.pages[i];
    const vr = v.viewerEl.getBoundingClientRect();
    const r = p.el.getBoundingClientRect();
    v.viewerEl.scrollTop += r.top + (y / p.hPts) * r.height - vr.top - vr.height * 0.35;
  }, [index, yPt]);
  await page.waitForTimeout(250);
}
/** Convert page points to client coordinates. */
async function toClient(page, index, pts) {
  return page.evaluate(([i, pts]) => {
    const p = window.__mas.viewer.pages[i];
    const r = p.el.getBoundingClientRect();
    return pts.map(([x, y]) => [r.left + (x / p.wPts) * r.width, r.top + (y / p.hPts) * r.height]);
  }, [index, pts]);
}
const prevCard = new Map();
async function currentId(page) { return page.evaluate(() => { const c = document.querySelector('.card.current'); return c ? c.dataset.id : null; }); }
async function draw(page, clientPts, { type = 'pen', id = 7, width = 1 } = {}) {
  prevCard.set(page, await currentId(page));
  await page.evaluate(([pts, type, id, width]) => {
    const el = document.getElementById('viewer');
    const ev = (name, [x, y], buttons) => el.dispatchEvent(new PointerEvent(name, {
      pointerType: type, pointerId: id, isPrimary: true, clientX: x, clientY: y, pressure: buttons ? 0.5 : 0,
      button: 0, buttons, width, height: width, bubbles: true, cancelable: true, composed: true,
    }));
    ev('pointerdown', pts[0], 1);
    for (let k = 1; k < pts.length; k++) ev('pointermove', pts[k], 1);
    ev('pointerup', pts[pts.length - 1], 0);
  }, [clientPts, type, id, width]);
}
let seed = 11;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
function ellipsePts(x0, y0, x1, y1, startDeg = 200, sweep = 335) {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2, ry = (y1 - y0) / 2;
  const out = [];
  for (let i = 0; i <= 60; i++) {
    const a = (startDeg + sweep * i / 60) * Math.PI / 180;
    const k = 1 + 0.06 * Math.sin(i / 4);
    out.push([cx + rx * k * Math.cos(a) + rnd() * 3, cy + ry * k * Math.sin(a) + rnd() * 3]);
  }
  return out;
}
function linePts(x0, y0, x1, y1, n = 30) {
  return Array.from({ length: n + 1 }, (_, i) => [x0 + (x1 - x0) * i / n + rnd() * 2, y0 + (y1 - y0) * i / n + rnd() * 2]);
}
async function waitAnswer(page, timeout = 60000) {
  await page.waitForFunction((prev) => {
    const c = document.querySelector('.card.current');
    return c && c.dataset.id !== prev && (c.querySelector('.card-foot:not([hidden])') || c.querySelector('.card-error'));
  }, prevCard.get(page) ?? '__none__', { timeout });
  return page.evaluate(() => {
    const c = document.querySelector('.card.current');
    return { error: c.querySelector('.card-error') ? c.querySelector('.card-error').textContent : null, body: c.querySelector('.card-body').innerText, perf: window.__lastAnswerPerf };
  });
}
function findLine(model, re) { const i = model.lines.findIndex((l) => re.test(l.text)); return i; }
function paraBox(model, startIdx) {
  const p = model.lines[startIdx].para;
  const ls = model.lines.filter((l) => l.para === p);
  return { x0: Math.min(...ls.map((l) => l.x0)), x1: Math.max(...ls.map((l) => l.x1)), y0: Math.min(...ls.map((l) => l.y0)), y1: Math.max(...ls.map((l) => l.y1)), n: ls.length, text: ls.map((l) => l.text).join(' ') };
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Galaxy Tab S4 landscape'] });
  await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); /* v1.7: these older suites accept the new "is this the text?" prompt automatically */ document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b && !window.__noAutoConfirm) { window.__autoConfirmed = (window.__autoConfirmed || 0) + 1; b.click(); } }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }); } catch (_) {} });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const perf = [];

  await step('Sign-in screen shown and login works (landscape tablet)', async () => {
    await page.goto(BASE);
    await page.waitForSelector('#lock:not([hidden])');
    await page.screenshot({ path: path.join(SHOTS, '01-sign-in.png') });
    await page.fill('#lock-password', 'wrong-password');
    await page.click('#lock-submit');
    await page.waitForFunction(() => document.getElementById('lock-msg').textContent.length > 0);
    await page.fill('#lock-password', PW);
    await page.click('#lock-submit');
    await page.waitForSelector('#dialog:not([hidden])');
    await page.screenshot({ path: path.join(SHOTS, '02-privacy-notice.png') });
    assert(await page.isHidden('#dialog-cancel'), 'the privacy notice comes first (it has no Cancel button)');
    await page.click('#dialog-ok');
    // v3.1: only after the privacy notice is answered, the wrong password above is reported (security alert,
    // tested in e2e-sechistory); it must not replace the notice. Acknowledge it.
    await page.waitForFunction(() => !document.getElementById('dialog').hidden && !document.getElementById('dialog-cancel').hidden, null, { timeout: 5000 });
    await page.click('#dialog-cancel');
    return 'wrong password rejected, correct accepted, disclosure shown, then the wrong attempt reported';
  });

  let m0, m1;
  await step('Open Khmer PDF with correct text layer', async () => {
    const ms = await openPdf(page, 'khmer-textlayer.pdf');
    m0 = await lines(page, 0); m1 = await lines(page, 1);
    assert(m0.reliable, 'page 1 text should be reliable: ' + m0.reason);
    assert(m0.lines.some((l) => /ព្រះរាជាណាចក្រកម្ពុជា/.test(l.text)), 'Khmer title extracted');
    perf.push(['Open 2-page PDF', ms]);
    return `opened in ${ms} ms, ${m0.lines.length} lines on p1`;
  });

  const modelFor = (re) => { let i = findLine(m0, re); if (i >= 0) return [0, m0, i]; i = findLine(m1, re); return i >= 0 ? [1, m1, i] : [null, null, -1]; };

  await step('Circle around Article 5 → correct paragraph sent, Khmer answer streamed', async () => {
    const [pi, m, li] = modelFor(/^មាត្រា\s*៥/);
    assert(li >= 0, 'article 5 not found');
    const b = paraBox(m, li);
    await scrollToPt(page, pi, (b.y0 + b.y1) / 2);
    const before = mockRequests().length;
    await draw(page, await toClient(page, pi, ellipsePts(b.x0 - 14, b.y0 - 10, b.x1 + 14, b.y1 + 10)));
    const t0 = Date.now();
    await page.waitForFunction((p) => { const c = document.querySelector('.card.current'); return c && c.dataset.id !== p; }, prevCard.get(page) ?? '__none__');
    const visualMs = Date.now() - t0;
    const ans = await waitAnswer(page);
    assert(!ans.error, 'error: ' + ans.error);
    assert(/សេចក្តីសង្ខេប/.test(ans.body) && /អត្ថន័យ/.test(ans.body), 'both sections rendered');
    const reqs = mockRequests();
    assert(reqs.length === before + 1, 'exactly one API request');
    const u = lastUserText(reqs[reqs.length - 1]);
    assert(/ទីស្តីការគណៈរដ្ឋមន្ត្រី/.test(u.text) && /ថ្ងៃទី៣១/.test(u.text), 'article 5 text in request');
    assert(!/រយៈពេលរក្សាទុក/.test(u.text.split('<selected_text>')[1].split('</selected_text>')[0]), 'article 6 not in selection');
    assert(/Extracted text reliable: yes/.test(u.text), 'marked reliable');
    assert(/Nearest heading \/ article: .*មាត្រា ៥/.test(u.text), 'heading detected');
    assert(u.images === 1, 'one image (selection crop)');
    await page.screenshot({ path: path.join(SHOTS, '03-circle-answer-landscape.png') });
    perf.push(['Highlight + card after pen lift (incl. 650 ms multi-stroke wait)', visualMs]);
    if (ans.perf) perf.push(['First answer text (client, mock API)', ans.perf.ttftClientMs], ['Full answer (client, mock API)', ans.perf.totalClientMs]);
    return `visual feedback ${visualMs} ms; ttft ${ans.perf && ans.perf.ttftClientMs} ms`;
  });

  await step('Circling the same passage again does not call the API (duplicate guard)', async () => {
    const [pi, m, li] = modelFor(/^មាត្រា\s*៥/);
    const b = paraBox(m, li);
    const before = mockRequests().length;
    const cards = await page.locator('.card').count();
    await draw(page, await toClient(page, pi, ellipsePts(b.x0 - 18, b.y0 - 12, b.x1 + 10, b.y1 + 12, 180, 345)));
    await page.waitForTimeout(1500);
    assert(mockRequests().length === before, 'no new request');
    assert((await page.locator('.card').count()) === cards, 'no new card');
    return 'reused existing answer';
  });

  await step('Underline one line of Article 6 → only that line selected', async () => {
    const [pi, m, li] = modelFor(/^មាត្រា\s*៦/);
    const l = m.lines[li];
    await scrollToPt(page, pi, l.y1);
    await draw(page, await toClient(page, pi, linePts(l.x0 + 30, l.y1 + 2, l.x1 - 40, l.y1 + 4)));
    const ans = await waitAnswer(page);
    assert(!ans.error, ans.error);
    const u = lastUserText(mockRequests().pop());
    const sel = u.text.split('<selected_text>')[1].split('</selected_text>')[0];
    assert(/មាត្រា/.test(sel) && /រយៈពេលរក្សាទុក/.test(sel), 'underlined line text: ' + sel.slice(0, 80));
    assert(!sel.includes(m.lines[li + 1].text.slice(0, 15)), 'next line not included');
    assert(/underlined/.test(u.text), 'gesture underline');
    return 'sel: ' + sel.trim().slice(0, 40) + '…';
  });

  await step('Vertical line beside Article 4 → whole paragraph selected', async () => {
    const [pi, m, li] = modelFor(/^មាត្រា\s*៤/);
    const b = paraBox(m, li);
    await scrollToPt(page, pi, (b.y0 + b.y1) / 2);
    await draw(page, await toClient(page, pi, linePts(b.x0 - 22, b.y0 + 4, b.x0 - 20, b.y1 - 6)));
    const ans = await waitAnswer(page);
    assert(!ans.error, ans.error);
    const u = lastUserText(mockRequests().pop());
    const sel = u.text.split('<selected_text>')[1].split('</selected_text>')[0];
    assert(/ហត្ថលេខាឌីជីថល/.test(sel) && /ត្រាផ្លូវការ/.test(sel), 'paragraph text');
    assert(/vertical line/.test(u.text), 'gesture vertical');
    return `${b.n} lines selected`;
  });

  await step('Explain more (ពន្យល់បន្ថែម) sends detail mode and appends answer', async () => {
    await page.click('.card.current .more-btn');
    await page.waitForFunction(() => document.querySelector('.card.current .card-detail') && !document.querySelector('.card.current .cursor'), null, { timeout: 30000 });
    const u = lastUserText(mockRequests().pop());
    assert(/ពន្យល់បន្ថែម/.test(u.text) && /previous short answer/.test(u.text), 'detail prompt');
    const req = mockRequests().pop();
    assert(req.body.output_config.effort === 'medium' && req.body.max_tokens === 8000, 'detail params');
    return 'detail answer appended';
  });

  await step('Zoom to ~200% + scroll, then circle 2 lines of Article 6 → still accurate', async () => {
    await page.evaluate(() => window.__mas.viewer.zoomBy(2));
    await page.waitForTimeout(600);
    const [pi, m, li] = modelFor(/^មាត្រា\s*៦/);
    const b = paraBox(m, li);
    await scrollToPt(page, pi, b.y0 + 10);
    // Circle only the first two lines (they are visible at this zoom).
    const l0 = m.lines[li], l1 = m.lines[li + 1];
    await page.evaluate(([i, x]) => { const v = window.__mas.viewer; const p = v.pages[i]; const r = p.el.getBoundingClientRect(); const vr = v.viewerEl.getBoundingClientRect(); v.viewerEl.scrollLeft += r.left + (x / p.wPts) * r.width - vr.left - 30; }, [pi, l0.x0 - 20]);
    await page.waitForTimeout(200);
    const xs = await page.evaluate(([i]) => { const v = window.__mas.viewer; const p = v.pages[i]; const r = p.el.getBoundingClientRect(); const vr = v.viewerEl.getBoundingClientRect(); return { left: (vr.left - r.left) / r.width * p.wPts, right: (vr.right - r.left) / r.width * p.wPts }; }, [pi]);
    const x1 = Math.min(l0.x1, xs.right - 30);
    await draw(page, await toClient(page, pi, ellipsePts(Math.min(l0.x0, l1.x0) - 16, l0.y0 - 6, x1, l1.y1 + 6)));
    const ans = await waitAnswer(page);
    assert(!ans.error, ans.error);
    const u = lastUserText(mockRequests().pop());
    const sel = u.text.split('<selected_text>')[1].split('</selected_text>')[0];
    assert(/មាត្រា\s*៦/.test(sel) && /កិច្ចការ/.test(sel), 'article 6 first two lines: ' + sel.slice(0, 60));
    assert(!/អនុញ្ញាតជាលាយលក្ខណ៍/.test(sel), 'third line not selected');
    await page.screenshot({ path: path.join(SHOTS, '04-zoomed-circle.png') });
    await page.evaluate(() => window.__mas.viewer.fit('width'));
    return `zoom ${await page.evaluate(() => window.__mas.viewer.zoomPercent)}% after fit; selection ok`;
  });

  await step('Finger drag scrolls with the "Stylus only" setting and never triggers an AI request', async () => {
    const before = mockRequests().length;
    await page.click('#btn-settings'); await page.click('#set-finger button[data-v="stylus"]'); await page.click('#settings-close');
    const top0 = await page.evaluate(() => document.getElementById('viewer').scrollTop);
    await draw(page, linePts(600, 900, 600, 400, 12), { type: 'touch', id: 21, width: 12 });
    await page.waitForTimeout(1200);
    const top1 = await page.evaluate(() => document.getElementById('viewer').scrollTop);
    await page.click('#btn-settings'); await page.click('#set-finger button[data-v="auto"]'); await page.click('#settings-close');
    assert(top1 > top0 + 200, `scrolled (${top0} → ${top1})`);
    assert(mockRequests().length === before, 'no request');
    return `scrolled ${Math.round(top1 - top0)} px`;
  });

  await step('Palm contact (large touch) right after pen is ignored', async () => {
    const top0 = await page.evaluate(() => document.getElementById('viewer').scrollTop);
    await draw(page, linePts(500, 600, 520, 610, 3), { type: 'pen', id: 8 }); // tiny tap = ignored stroke
    await draw(page, linePts(700, 700, 700, 300, 10), { type: 'touch', id: 22, width: 70 });
    await page.waitForTimeout(300);
    const top1 = await page.evaluate(() => document.getElementById('viewer').scrollTop);
    assert(Math.abs(top1 - top0) < 2, 'palm did not scroll');
    await page.waitForTimeout(700);
    return 'palm rejected';
  });

  await step('Two-finger pinch zooms the document (not the UI)', async () => {
    const s0 = await page.evaluate(() => window.__mas.viewer.scale);
    await page.evaluate(() => {
      const el = document.getElementById('viewer');
      const ev = (n, id, x, y) => el.dispatchEvent(new PointerEvent(n, { pointerType: 'touch', pointerId: id, clientX: x, clientY: y, width: 10, height: 10, bubbles: true, buttons: n === 'pointerup' ? 0 : 1 }));
      ev('pointerdown', 31, 500, 600); ev('pointerdown', 32, 700, 600);
      for (let k = 1; k <= 10; k++) { ev('pointermove', 31, 500 - k * 10, 600); ev('pointermove', 32, 700 + k * 10, 600); }
      ev('pointerup', 31, 400, 600); ev('pointerup', 32, 800, 600);
    });
    await page.waitForTimeout(300);
    const s1 = await page.evaluate(() => window.__mas.viewer.scale);
    assert(s1 > s0 * 1.7, `scale ${s0.toFixed(2)} → ${s1.toFixed(2)}`);
    await page.evaluate(() => window.__mas.viewer.fit('width'));
    return `scale ×${(s1 / s0).toFixed(2)}`;
  });

  await step('Undo removes the last selection and its answer', async () => {
    const n0 = await page.locator('.card').count();
    // v1.7: a mark that found no text is shown for confirmation instead of being sent; dismiss it first
    if (await page.isVisible('#sel-confirm')) await page.click('#sel-confirm [data-k="cancel"]');
    await page.click('#btn-undo');
    const n1 = await page.locator('.card').count();
    assert(n1 === n0 - 1, `cards ${n0} → ${n1}`);
    return `${n0} → ${n1} cards`;
  });

  await step('Scroll mode: pen scrolls instead of drawing', async () => {
    await page.click('#btn-scroll');
    const before = mockRequests().length;
    const top0 = await page.evaluate(() => document.getElementById('viewer').scrollTop);
    await draw(page, linePts(600, 400, 600, 800, 12), { type: 'pen', id: 9 });
    await page.waitForTimeout(1200);
    const top1 = await page.evaluate(() => document.getElementById('viewer').scrollTop);
    assert(mockRequests().length === before, 'no request in scroll mode');
    assert(top1 < top0 - 100, 'pen scrolled');
    await page.click('#btn-pen');
    return 'ok';
  });

  await step('PDF with broken Khmer extraction (Chromium-made) → image fallback', async () => {
    await page.click('#btn-new');
    await page.click('#dialog-ok');
    await page.setInputFiles('#file-input', path.join(FIX, 'khmer-draft-subdecree.pdf'));
    await page.waitForFunction(() => document.querySelector('.page canvas.pdf'));
    const m = await lines(page, 0);
    assert(!m.reliable, 'detected unreliable: ' + m.reason);
    const l = m.lines[Math.floor(m.lines.length / 2)];
    await scrollToPt(page, 0, l.y1);
    await draw(page, await toClient(page, 0, ellipsePts(l.x0 - 10, l.y0 - 25, l.x1 + 10, l.y1 + 25)));
    const ans = await waitAnswer(page);
    assert(!ans.error, ans.error);
    const u = lastUserText(mockRequests().pop());
    assert(/reliable: no/.test(u.text) && u.images === 2, 'image + page image sent, text not trusted');
    assert(/no extractable text/.test(u.text), 'garbled text not sent');
    return `reason=${m.reason}; 2 images sent`;
  });

  await step('Scanned (image-only) Khmer PDF → underline uses region image', async () => {
    await page.click('#btn-new');
    await page.click('#dialog-ok');
    await page.setInputFiles('#file-input', path.join(FIX, 'khmer-scanned.pdf'));
    await page.waitForFunction(() => document.querySelector('.page canvas.pdf'));
    await scrollToPt(page, 0, 420);
    await draw(page, await toClient(page, 0, linePts(110, 420, 480, 423)));
    const ans = await waitAnswer(page);
    assert(!ans.error, ans.error);
    const req = mockRequests().pop();
    const u = lastUserText(req);
    assert(u.images === 2, 'region + page images');
    const sizes = req.body.messages[0].content.filter((b) => b.type === 'image').map((b) => b.source.data.length);
    await page.screenshot({ path: path.join(SHOTS, '05-scanned-underline.png') });
    return `image payloads ${sizes.map((s) => Math.round(s / 1024) + 'KB').join(', ')}`;
  });

  await step('Offline: banner shown, answer waits and is sent automatically on reconnect', async () => {
    await ctx.setOffline(true);
    await page.waitForSelector('#offline-bar:not([hidden])');
    const before = mockRequests().length;
    await draw(page, await toClient(page, 0, ellipsePts(100, 500, 480, 560)));
    await page.waitForFunction(() => /អ៊ីនធឺណិត/.test(document.querySelector('.card.current .card-state').textContent));
    await page.screenshot({ path: path.join(SHOTS, '06-offline.png') });
    assert(mockRequests().length === before, 'nothing sent while offline');
    await ctx.setOffline(false);
    const ans = await waitAnswer(page);
    assert(!ans.error, ans.error);
    assert(mockRequests().length === before + 1, 'sent after reconnect');
    return 'queued then sent';
  });

  await step('Long document (121 pages): opens fast, renders lazily, page 100 selectable', async () => {
    await page.click('#btn-new');
    await page.click('#dialog-ok');
    const ms = await openPdf(page, 'khmer-long.pdf');
    const n = await page.evaluate(() => window.__mas.viewer.pageCount);
    assert(n > 100, 'pages: ' + n);
    await page.evaluate(() => window.__mas.viewer.goToPage(99));
    await page.waitForTimeout(1500);
    const rendered = await page.evaluate(() => document.querySelectorAll('.page canvas.pdf').length);
    assert(rendered <= 12, 'rendered canvases limited: ' + rendered);
    const ind = await page.textContent('#page-ind');
    const m = await lines(page, 99);
    const l = m.lines[5];
    await draw(page, await toClient(page, 99, ellipsePts(l.x0 - 10, l.y0 - 25, l.x1 + 10, l.y1 + 25)));
    const ans = await waitAnswer(page);
    assert(!ans.error, ans.error);
    const u = lastUserText(mockRequests().pop());
    assert(/Page: 100 of 121/.test(u.text), 'page number');
    const heap = await page.evaluate(() => performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null);
    perf.push(['Open 121-page PDF', ms]);
    return `open ${ms} ms, ${rendered} canvases alive at p100 (${ind}), JS heap ${heap} MB`;
  });

  await step('Lock now hides the document; password unlocks and keeps it', async () => {
    await page.click('#btn-settings');
    await page.screenshot({ path: path.join(SHOTS, '07-settings.png') });
    await page.click('#btn-lock-now');
    await page.waitForSelector('#lock:not([hidden])');
    const hidden = await page.evaluate(() => getComputedStyle(document.getElementById('workspace')).visibility);
    assert(hidden === 'hidden', 'workspace hidden');
    await page.fill('#lock-password', PW);
    await page.click('#lock-submit');
    await page.waitForSelector('#lock', { state: 'hidden' });
    assert(await page.evaluate(() => !!window.__mas.state.doc), 'document still open after unlock');
    return 'ok';
  });

  await step('Automatic lock after inactivity', async () => {
    await page.evaluate(() => { window.__mas.state.lastActivity = Date.now() - 11 * 60 * 1000; });
    await page.waitForSelector('#lock:not([hidden])', { timeout: 15000 });
    await page.fill('#lock-password', PW);
    await page.click('#lock-submit');
    await page.waitForSelector('#lock', { state: 'hidden' });
    return 'locked within 10 s check interval';
  });

  await step('Dark mode', async () => {
    await page.click('#btn-settings');
    await page.click('#set-theme button[data-v="dark"]');
    await page.click('#settings-close');
    await page.screenshot({ path: path.join(SHOTS, '08-dark-mode.png') });
    await page.click('#btn-settings');
    await page.click('#set-theme button[data-v="light"]');
    await page.click('#settings-close');
    return 'ok';
  });

  await step('Service worker caches only static assets (no API, no PDFs)', async () => {
    await page.reload();
    await page.waitForTimeout(1500);
    const keys = await page.evaluate(async () => {
      const out = [];
      for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(new URL(r.url).pathname);
      return out;
    });
    assert(keys.length > 5, 'shell cached');
    assert(!keys.some((k) => k.includes('/api/') || k.endsWith('.pdf')), 'no api/pdf in cache: ' + keys.filter((k) => k.includes('api')).join(','));
    return `${keys.length} static entries`;
  });

  await step('Sign out clears document and returns to sign-in', async () => {
    await page.waitForFunction(() => { const l = document.getElementById('lock'), b = document.getElementById('lock-submit'); return l.hidden || !b.disabled; }, null, { timeout: 30000 }).catch(() => {}); /* v2.0: wait for the app's sign-in decision (see TESTING-REPORT) */ if (await page.isVisible('#lock:not([hidden])')) { await page.fill('#lock-password', PW); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' }); }
    await page.click('#btn-settings');
    await page.click('#btn-logout');
    await page.waitForSelector('#lock:not([hidden])');
    const st = await page.evaluate(() => ({ doc: window.__mas.state.doc, cards: document.querySelectorAll('.card').length }));
    assert(!st.doc && st.cards === 0, 'cleared');
    const s = await page.evaluate(async () => (await fetch('api/session.php')).json());
    assert(!s.authenticated, 'server session ended');
    return 'ok';
  });

  // Portrait layout
  await step('Portrait layout with bottom answer panel', async () => {
    const pctx = await browser.newContext({ ...devices['Galaxy Tab S4'] });
    await pctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); /* v1.7: these older suites accept the new "is this the text?" prompt automatically */ document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b && !window.__noAutoConfirm) { window.__autoConfirmed = (window.__autoConfirmed || 0) + 1; b.click(); } }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) {} });
    const pp = await pctx.newPage();
    await login(pp);
    await openPdf(pp, 'khmer-textlayer.pdf');
    const m = await lines(pp, 0);
    const li = m.lines.findIndex((l) => /^មាត្រា\s*១/.test(l.text));
    const b = paraBox(m, li);
    await scrollToPt(pp, 0, (b.y0 + b.y1) / 2);
    await draw(pp, await toClient(pp, 0, ellipsePts(b.x0 - 12, b.y0 - 10, b.x1 + 12, b.y1 + 10)));
    const ans = await waitAnswer(pp);
    assert(!ans.error, ans.error);
    // The selection must remain visible above the panel.
    const vis = await pp.evaluate(() => {
      const s = window.__mas.state.selections.at(-1);
      const p = window.__mas.viewer.pages[s.page].el.getBoundingClientRect();
      const v = document.getElementById('viewer').getBoundingClientRect();
      const top = p.top + s.regionN.y0 * p.height, bottom = p.top + s.regionN.y1 * p.height;
      return top >= v.top - 2 && bottom <= v.bottom + 2;
    });
    await pp.waitForTimeout(600);
    await pp.screenshot({ path: path.join(SHOTS, '09-portrait.png') });
    assert(vis, 'selection visible, not covered by the answer panel');
    await pctx.close();
    return 'selection visible above answer panel';
  });

  await step('Android phone (v1.3 Automatic): finger draws, pen draws, finger draws again after pen use', async () => {
    const c2 = await browser.newContext({ ...devices['Pixel 7'] });
    await c2.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); /* v1.7: these older suites accept the new "is this the text?" prompt automatically */ document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b && !window.__noAutoConfirm) { window.__autoConfirmed = (window.__autoConfirmed || 0) + 1; b.click(); } }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) {} });
    const p2 = await c2.newPage();
    await login(p2);
    await openPdf(p2, 'khmer-textlayer.pdf');
    const before = await p2.evaluate(() => window.__mas.input.fingerDraw);
    await draw(p2, [[100, 300], [101, 301]], { type: 'pen', id: 77 });
    const during = await p2.evaluate(() => window.__mas.input.fingerDraw);
    await p2.waitForTimeout(2800);   // v1.7: after stylus use fingers only navigate for 2.5 s (Balanced), then draw again
    const after = await p2.evaluate(() => window.__mas.input.fingerDraw);
    await c2.close();
    const tablet = await page.evaluate(() => window.__mas ? window.__mas.input.fingerDraw : null);
    assert(before === true && during === false && after === true && tablet === true, `phone ${before}/${during}/${after}, tablet ${tablet}`);
    return `finger draw before pen=${before}, right after pen=${during} (palm guard), 2.8 s later=${after}; tablet=${tablet}`;
  });

  assert(true);
  console.log('\nPage errors:', errors.length ? errors : 'none');
  console.log('\nPerformance:');
  for (const [k, v] of perf) console.log(`  ${k}: ${v} ms`);
  fs.writeFileSync(path.join(__dirname, 'e2e-results.json'), JSON.stringify({ when: new Date().toISOString(), real: REAL, results, perf, pageErrors: errors }, null, 1));
  await browser.close();
  console.log(`\n${results.length - failures}/${results.length} passed`);
  process.exit(failures ? 1 : 0);
})();
