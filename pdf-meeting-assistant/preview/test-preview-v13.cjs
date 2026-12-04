// v1.3 checks of the standalone preview file (file://, no server): document types,
// HEIC in the single file, multi-photo arrange, Note Pen, meeting notes, finger drawing
// with simulated answers. Runs on WebKit (iPhone 15) and Chromium (Pixel 7 · Android).
// Usage: PLAYWRIGHT_BROWSERS_PATH=<webkit dir> node preview/test-preview-v13.cjs
const { webkit, chromium, devices } = require('playwright');
const path = require('path');
const fs = require('fs');

const FILE = path.join(__dirname, 'dist', process.env.PREVIEW_NAME || 'chandydocument-preview-v2.0.html');
const URL_ = 'file://' + FILE;
const DOCS = path.join(__dirname, '..', 'tests', 'fixtures', 'docs');
const SHOTS = path.join(__dirname, 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0, n = 0;
async function step(name, fn) {
  n++;
  try { const i = await fn(); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); } catch (e) { fails++; console.log(`FAIL  ${name}  — ${e.message.split('\n')[0]}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
async function open(page, files) {
  const prev = await page.evaluate(() => (window.__mas.state.doc ? window.__mas.state.doc.docId : null));
  await page.setInputFiles('#file-input', (Array.isArray(files) ? files : [files]).map((f) => path.join(DOCS, f)));
  await page.waitForFunction((prev) => window.__mas.state.doc && window.__mas.state.doc.docId !== prev && window.__mas.viewer.pages.length && document.getElementById('loading-doc').hidden, prev, { timeout: 60000 });
  await page.waitForTimeout(300);
  return page.evaluate(() => ({ kind: window.__mas.viewer.kind, pages: window.__mas.viewer.pages.length }));
}
async function touch(page, pts, type = 'touch') {
  await page.evaluate(([pts, type]) => {
    const el = document.getElementById('viewer');
    const ev = (t, [x, y], b) => el.dispatchEvent(new PointerEvent(t, { pointerType: type, pointerId: 5, isPrimary: true, clientX: x, clientY: y, buttons: b, width: 40, height: 40, bubbles: true, cancelable: true }));
    ev('pointerdown', pts[0], 1); pts.slice(1).forEach((p) => ev('pointermove', p, 1)); ev('pointerup', pts[pts.length - 1], 0);
  }, [pts, type]);
}
const ellipse = (cx, cy, rx, ry) => Array.from({ length: 49 }, (_, i) => { const a = Math.PI + i / 48 * 1.92 * Math.PI; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; });

(async () => {
  const runs = [
    { tag: 'iPhone 15 · WebKit', engine: webkit, dev: devices['iPhone 15'] },
    { tag: 'Pixel 7 · Chromium (Android)', engine: chromium, dev: devices['Pixel 7'] },
  ];
  const errors = [];
  for (const r of runs) {
    const browser = await r.engine.launch(r.engine === chromium && process.env.PLAYWRIGHT_BROWSERS_PATH ? { executablePath: '/opt/pw-browsers/chromium' } : {});
    const ctx = await browser.newContext({ ...r.dev });
    await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); /* v1.7: these older suites accept the new "is this the text?" prompt automatically */ document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b && !window.__noAutoConfirm) { window.__autoConfirmed = (window.__autoConfirmed || 0) + 1; b.click(); } }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }); } catch (_) {} });
    const page = await ctx.newPage();
    const net = [];
    page.on('request', (q) => { const u = q.url(); if (!u.startsWith('data:') && !u.startsWith('blob:') && u !== URL_) net.push(u); });
    page.on('pageerror', (e) => errors.push(r.tag + ': ' + e.message));
    await page.goto(URL_);
    await page.waitForSelector('.preview-card');
    const notice = await page.innerText('.preview-card');
    await page.click('.preview-card button');
    await page.waitForSelector('#app:not([hidden])');

    await step(`[${r.tag}] Preview notice names v2.0.0 and says AI is simulated`, async () => {
      assert(/v[23]\.0\.0/.test(notice) && /simulated/i.test(notice), notice.slice(0, 100));
      return 'ok';
    });
    await step(`[${r.tag}] Word .docx opens; one-finger circle gives a SIMULATED answer`, async () => {
      const i = await open(page, 'khmer-meeting.docx');
      assert(i.kind === 'html' && i.pages >= 3, JSON.stringify(i));
      const b = await page.evaluate(() => { const x = document.getElementById('viewer').getBoundingClientRect(); return { x: x.left, y: x.top, w: x.width, h: x.height }; });
      await touch(page, ellipse(b.x + b.w / 2, b.y + b.h * 0.3, b.w * 0.4, 30));
      await page.waitForFunction(() => document.querySelector('.card.current .card-foot:not([hidden])'), null, { timeout: 20000 });
      const body = await page.innerText('.card.current');
      await page.screenshot({ path: path.join(SHOTS, `preview-v13-docx-${r.tag.startsWith('iPhone') ? 'iphone' : 'android'}.png`) });
      assert(/SIMULATED|សាកល្បង/.test(body), body.slice(0, 100));
      return `${i.pages} pages, answer labelled simulated`;
    });
    for (const f of ['khmer-meeting.odt', 'khmer-meeting.rtf', 'khmer-meeting.txt', 'khmer-meeting.doc', 'photo-1.heic', 'photo-exif-rotated.jpg']) {
      await step(`[${r.tag}] ${f} opens in the single-file preview`, async () => {
        const i = await open(page, f);
        assert(i.pages >= 1 && (f.includes('photo') ? i.kind === 'image' : i.kind === 'html'), JSON.stringify(i));
        return JSON.stringify(i);
      });
    }
    await step(`[${r.tag}] Several photos → arrange dialog → one 2-page document`, async () => {
      await page.setInputFiles('#file-input', ['photo-1.jpg', 'photo-2.png'].map((f) => path.join(DOCS, f)));
      await page.waitForSelector('#arrange:not([hidden])');
      await page.click('#arrange-open');
      await page.waitForFunction(() => window.__mas.viewer.kind === 'image' && window.__mas.viewer.pages.length === 2, null, { timeout: 30000 });
      return 'ok';
    });
    await step(`[${r.tag}] Note Pen draws without AI; notes accept Khmer typing`, async () => {
      await page.click('#btn-note');
      const cards0 = await page.locator('.card').count();
      const b = await page.evaluate(() => { const x = document.getElementById('viewer').getBoundingClientRect(); return { x: x.left, y: x.top, w: x.width, h: x.height }; });
      await touch(page, ellipse(b.x + b.w / 2, b.y + b.h * 0.3, 80, 30));
      await page.waitForTimeout(900);
      const ann = await page.evaluate(() => window.__mas.annotations.count);
      await page.click('#btn-pen');
      await page.click('#tab-notes');
      await page.click('#notes-editor');
      await page.keyboard.insertText('កំណត់ត្រាសាកល្បង');
      await page.screenshot({ path: path.join(SHOTS, `preview-v13-notes-${r.tag.startsWith('iPhone') ? 'iphone' : 'android'}.png`) });
      const txt = await page.innerText('#notes-editor');
      await page.click('#tab-answers');
      assert(ann === 1 && (await page.locator('.card').count()) === cards0 && /កំណត់ត្រាសាកល្បង/.test(txt), `ann ${ann}`);
      return 'ok';
    });
    await step(`[${r.tag}] No network requests (everything local)`, async () => {
      assert(net.length === 0, net.join(', '));
      return 'offline-only';
    });
    await browser.close();
  }
  console.log('Page errors:', errors.length ? errors : 'none');
  console.log(`${n - fails}/${n} passed`);
  process.exit(fails || errors.length ? 1 : 0);
})();
