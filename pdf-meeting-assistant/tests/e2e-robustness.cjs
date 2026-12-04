// v1.9 QA — unexpected user actions and hostile conditions. EMULATED (Chromium / WebKit device
// profiles), MOCK Claude API. Requires a server (tests/run-local.sh or BASE + STORE).
//   node tests/e2e-robustness.cjs
//   ENGINE=webkit DEVICE="iPhone 15" PLAYWRIGHT_BROWSERS_PATH=<dir> node tests/e2e-robustness.cjs
const pw = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ENGINE = process.env.ENGINE || 'chromium';
const DEVICE = process.env.DEVICE || 'Galaxy Tab S4 landscape';
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const FIX = path.join(__dirname, 'fixtures');
const PHONE = /iPhone|Pixel|Galaxy S|Z Flip/.test(DEVICE);
const PW = 'meeting-pass-2026';
const results = []; let fails = 0;
async function step(name, fn) {
  try { const i = await fn(); results.push({ name, ok: true, info: i || '' }); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); }
  catch (e) { fails++; results.push({ name, ok: false, info: e.message.split('\n')[0] }); console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 4).join(' / ')}`); if (global.__diag) console.log('      state: ' + await global.__diag().catch((x) => x.message)); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };

(async () => {
  const browser = await pw[ENGINE].launch();
  const ctx = await browser.newContext({ ...pw.devices[DEVICE] });
  await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b) b.click(); }).observe(document.documentElement, { childList: true, subtree: true, attributes: true }); }); } catch (_) {} });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const M = (fn, a) => page.evaluate(fn, a);
  global.__diag = () => M(() => JSON.stringify({ dialog: !document.getElementById('dialog').hidden && document.getElementById('dialog-title').textContent, lock: !document.getElementById('lock').hidden, busy: !!document.querySelector('.busy:not([hidden]), #busy:not([hidden])'), doc: window.__mas && window.__mas.state.doc && window.__mas.state.doc.title }));
  const overflowX = () => M(() => document.documentElement.scrollWidth - window.innerWidth);
  const saved = () => page.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.dirty && !l.saving; }, null, { timeout: 25000 });
  const openNew = async (file) => {
    const prev = await M(() => (window.__mas.state.doc ? window.__mas.state.doc.docId : null));
    await page.setInputFiles('#file-input', file);
    await page.waitForFunction((pv) => window.__mas.state.doc && window.__mas.state.doc.docId !== pv && window.__mas.viewer.pages.length && window.__mas.indexer.complete, prev, { timeout: 90000 });
    await saved();
  };

  await step(`[${DEVICE}] Password typed while the app is still loading is kept; one tap signs in (slow device)`, async () => {
    // hold the app's main script back for 2.5 s, as on a slow tablet or network
    await page.route('**/assets/js/app.js*', async (r) => { await new Promise((q) => setTimeout(q, 2500)); await r.continue(); });
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    const early = await M(() => document.getElementById('lock-submit').disabled);
    await page.fill('#lock-password', PW);
    await page.click('#lock-submit');                       // waits until the button becomes usable
    await page.waitForSelector('#lock', { state: 'hidden', timeout: 30000 });
    await page.unroute('**/assets/js/app.js*');
    assert(early === true, 'the sign-in button is not usable before the app can sign in (no page reload)');
    return 'button disabled until ready · typed password kept · signed in with one tap';
  });

  await step('Empty sign-in tap after locking does nothing harmful; wrong password is refused with a message', async () => {
    await M(() => document.getElementById('btn-lock-now').click());
    await page.waitForSelector('#lock:not([hidden])');
    await page.click('#lock-submit');
    assert(await M(() => document.activeElement === document.getElementById('lock-password')), 'focus returns to the password field');
    await page.fill('#lock-password', 'not-the-password'); await page.click('#lock-submit');
    await page.waitForFunction(() => document.getElementById('lock-msg').textContent.length > 0, null, { timeout: 15000 });
    await page.fill('#lock-password', PW); await page.click('#lock-submit');
    await page.waitForSelector('#lock', { state: 'hidden', timeout: 20000 });
    // v3.1: the wrong password above is reported after signing in (security alert, tested in e2e-sechistory); acknowledge it
    await page.waitForFunction(() => !document.getElementById('dialog').hidden, null, { timeout: 5000 });
    await page.click('#dialog-cancel');
    return 'empty tap → focus; wrong password → message; right password → in; wrong attempt reported';
  });

  let longId = null;
  await step('A document with a very long name: library card, list row, continue card and reader title stay inside their space', async () => {
    await page.click('#lib-enable'); await page.waitForSelector('#lib:not([hidden])');
    const longName = 'សេចក្តីណែនាំស្តីពីនីតិវិធីរៀបចំនិងតាមដានផែនការសកម្មភាពប្រចាំឆ្នាំរបស់ក្រសួង ២០២៦-២០៣០.pdf';   // ~240 bytes: near the 255-byte file-name limit of most file systems
    // the file is handed over as data: Playwright cannot pass a non-ASCII file *path* in this container
    const f = { name: longName, mimeType: 'application/pdf', buffer: fs.readFileSync(path.join(FIX, 'outline', 'guideline.pdf')) };
    await openNew(f);
    longId = await M(() => window.__mas.state.doc.libId);
    const reader = await M(() => ({ ox: document.documentElement.scrollWidth - window.innerWidth, tb: (() => { const t = document.querySelector('.toolbar'); return t.scrollWidth - t.clientWidth; })() }));
    await openNew(path.join(FIX, 'outline', 'report.pdf'));
    await page.click('#btn-new'); await page.waitForTimeout(400);
    const check = async () => M(() => {
      const card = [...document.querySelectorAll('.lib-item')].find((x) => /សេចក្តីណែនាំ/.test(x.textContent));
      const b = card.querySelector('.lib-main b'); const r = card.getBoundingClientRect(); const br = b.getBoundingClientRect();
      const cont = document.querySelector('.hc-main b'); const cr = cont ? cont.getBoundingClientRect() : null; const hc = document.getElementById('home-continue').getBoundingClientRect();
      return { ox: document.documentElement.scrollWidth - window.innerWidth, inside: br.right <= r.right + 1 && br.left >= r.left - 1, lines: Math.round(br.height / parseFloat(getComputedStyle(b).lineHeight)), contInside: !cr || (cr.right <= hc.right + 1) };
    });
    const g = await check();
    await page.click('#lib-view [data-v="list"]'); await page.waitForTimeout(200);
    const l = await check();
    await page.click('#lib-view [data-v="grid"]');
    assert(g.ox <= 1 && l.ox <= 1 && reader.ox <= 1, `sideways scrolling: grid ${g.ox}, list ${l.ox}, reader ${reader.ox}`);
    assert(g.inside && l.inside && g.contInside, 'name stays inside its card / row: ' + JSON.stringify({ g, l }));
    assert(g.lines <= 3 && l.lines <= 3, `name is clamped (grid ${g.lines} lines, list ${l.lines} lines)`);
    return `grid ${g.lines} lines · list ${l.lines} lines · no sideways scroll`;
  });

  await step('Opening a saved document while the device storage refuses writes: it opens, no false "could not open" message', async () => {
    await M(() => { window.__put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function () { throw new DOMException('full', 'QuotaExceededError'); }; });
    await page.click(`.lib-item[data-id="${longId}"] .lib-open`);
    await page.waitForFunction(() => window.__mas.state.doc && window.__mas.viewer.pages.length, null, { timeout: 30000 });
    await page.waitForTimeout(800);
    const d = await M(() => ({ dialog: !document.getElementById('dialog').hidden && document.getElementById('dialog-title').textContent, lib: window.__mas.state.doc.libId }));
    await M(() => { IDBObjectStore.prototype.put = window.__put; });
    assert(!d.dialog && d.lib, 'no error dialog; document open: ' + JSON.stringify(d));
    return 'opened; the next save retries normally';
  });

  await step('Rapid taps: double-tap a library item, 30 quick mode switches, 20 quick tab switches — no error, nothing stuck', async () => {
    await page.click('#btn-new'); await page.waitForTimeout(300);
    const other = await M((id) => [...document.querySelectorAll('.lib-item')].find((x) => x.dataset.id !== id).dataset.id, longId);
    await page.dblclick(`.lib-item[data-id="${other}"] .lib-open`);
    await page.waitForFunction((id) => window.__mas.state.doc && window.__mas.state.doc.libId === id && window.__mas.viewer.pages.length, other, { timeout: 30000 });
    await page.waitForTimeout(500);
    const ids = ['btn-pen', 'btn-note', 'btn-compare', 'btn-scroll'];
    for (let i = 0; i < 30; i++) await page.click('#' + ids[i % 4], { force: false, timeout: 5000 });
    await page.click('#btn-pen');
    const tabs = ['tab-notes', 'tab-chat', 'tab-answers'];
    for (let i = 0; i < 20; i++) await page.click('#' + tabs[i % 3]);
    await page.click('#tab-answers');
    const st = await M(() => ({ mode: window.__mas.input.mode, dialog: !document.getElementById('dialog').hidden, docs: window.__mas.library.docs.length }));
    assert(st.mode === 'pen' && !st.dialog && st.docs === 2, JSON.stringify(st));
    return 'double-tap opened once; modes and tabs follow every tap';
  });

  await step('Open and close the scanner, settings, pen settings, search drawer and full-screen panel 8 times each', async () => {
    for (let i = 0; i < 8; i++) {
      await page.click('#btn-settings'); await page.click('#settings-close');
      await page.click('#btn-search'); await page.waitForSelector('#nav:not([hidden])'); await page.click('#btn-search'); await page.waitForSelector('#nav', { state: 'hidden' });
      if (!PHONE) { await page.click('#panel-expand'); await page.click('#panel-expand'); }
    }
    for (let i = 0; i < 4; i++) {
      await M(() => document.getElementById('btn-scan').click());
      await page.waitForSelector('#scanner:not([hidden])', { timeout: 10000 });
      await page.waitForTimeout(300);
      await M(() => { const c = document.querySelector('#scanner .sc-top button, #sc-close'); c.click(); });
      await page.waitForSelector('#scanner', { state: 'hidden', timeout: 10000 }).catch(async () => { if (await page.isVisible('#dialog:not([hidden])')) await page.click('#dialog-ok'); await page.waitForSelector('#scanner', { state: 'hidden', timeout: 10000 }); });
    }
    const st = await M(() => ({ dialog: !document.getElementById('dialog').hidden, scanner: !document.getElementById('scanner').hidden, settings: !document.getElementById('settings').hidden, doc: !!window.__mas.state.doc }));
    assert(!st.dialog && !st.scanner && !st.settings && st.doc, JSON.stringify(st));
    return 'every sheet opens and closes; document still open';
  });

  await step('A very long AI answer: readable, scrolls inside the panel, no sideways scrolling, buttons still reachable', async () => {
    const long = Array.from({ length: 30 }, (_, i) => `### ផ្នែកទី ${i + 1}\nក្រសួង ស្ថាប័ន ត្រូវរៀបចំផែនការសកម្មភាពប្រចាំឆ្នាំ ដោយផ្អែកលើអាទិភាពនៃគោលនយោបាយរបស់រាជរដ្ឋាភិបាល និងធនធានដែលមាន ហើយត្រូវរាយការណ៍វឌ្ឍនភាពរៀងរាល់ត្រីមាស។ http://example.gov.kh/very/long/path/that/should/wrap/without/breaking/the/layout/${'x'.repeat(60)}`).join('\n\n');
    const sse = `event: meta\ndata: {}\n\n` + long.match(/[\s\S]{1,400}/g).map((c) => `event: delta\ndata: ${JSON.stringify({ text: c })}\n\n`).join('') + `event: done\ndata: ${JSON.stringify({ stopReason: 'end_turn', ms: 900, model: 'mock' })}\n\n`;
    await page.route('**/api/ask.php', (r) => r.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: sse }));
    const ln = await M(async () => { const v = window.__mas.viewer; const m = await v.getTextModel(0); const l = m.lines.filter((x) => x.text.length > 45)[2]; v.scrollToRect(0, { x0: 0, y0: l.y0 / m.hPts - .02, x1: 1, y1: l.y1 / m.hPts }, .45); await new Promise((q) => setTimeout(q, 300)); const b = v.pages[0].el.getBoundingClientRect(); return { x0: b.left + l.x0 / m.wPts * b.width, x1: b.left + l.x1 / m.wPts * b.width, y: b.top + l.y1 / m.hPts * b.height }; });
    const n0 = await M(() => window.__mas.panel.cards.size);
    await page.waitForTimeout(2900);
    await M((ln) => { const el = document.getElementById('viewer'); const ev = (t, x, y, b) => el.dispatchEvent(new PointerEvent(t, { pointerType: 'pen', pointerId: 9, isPrimary: true, clientX: x, clientY: y, buttons: b, pressure: .5, bubbles: true, cancelable: true })); ev('pointerdown', ln.x0, ln.y + 2, 1); for (let i = 1; i <= 24; i++) ev('pointermove', ln.x0 + (ln.x1 - ln.x0) * i / 24, ln.y + 2, 1); ev('pointerup', ln.x1, ln.y + 2, 0); }, ln);
    await page.waitForFunction((n) => window.__mas.panel.cards.size > n && [...window.__mas.panel.cards.values()].pop().status === 'done', n0, { timeout: 25000 });
    await page.unroute('**/api/ask.php');
    const m = await M(() => { const c = [...window.__mas.panel.cards.values()].pop().el; const body = c.querySelector('.card-body'); const cards = document.getElementById('cards'); return { ox: document.documentElement.scrollWidth - window.innerWidth, wide: body.scrollWidth - body.clientWidth, scrolls: cards.scrollHeight > cards.clientHeight, foot: !!c.querySelector('.card-foot button') }; });
    assert(m.ox <= 1 && m.wide <= 1, 'no sideways overflow: ' + JSON.stringify(m));
    assert(m.scrolls && m.foot, 'panel scrolls, actions present: ' + JSON.stringify(m));
    return '30 sections, long link wrapped, panel scrolls';
  });

  if (!PHONE) {
    await step('Rotating the tablet 6 times with Ask AI open: no sideways scroll, pen bar stays on the page, nothing lost', async () => {
      await page.click('#tab-chat'); await page.waitForTimeout(200);
      const vp = page.viewportSize();
      let worst = 0, penOut = 0;
      for (let i = 0; i < 6; i++) {
        await page.setViewportSize(i % 2 ? vp : { width: vp.height, height: vp.width });
        await page.waitForTimeout(450);
        const m = await M(() => { const v = document.getElementById('viewer').getBoundingClientRect(); const f = document.querySelector('.pen-float'); const r = f && !f.hidden ? f.getBoundingClientRect() : null; return { ox: document.documentElement.scrollWidth - window.innerWidth, out: r ? (r.left < v.left - 1 || r.right > v.right + 1 || r.top < v.top - 1 || r.bottom > v.bottom + 1) : false }; });
        worst = Math.max(worst, m.ox); if (m.out) penOut++;
      }
      await page.setViewportSize(vp);
      await page.click('#tab-answers');
      assert(worst <= 1 && penOut === 0, `sideways ${worst}px; pen bar outside the page area ${penOut} times`);
      return '6 rotations clean';
    });
  }

  await step('Open the same 4 documents 5 rounds each (20 openings): memory and page elements stay bounded', async () => {
    await openNew(path.join(FIX, 'khmer-textlayer.pdf'));
    await openNew(path.join(FIX, 'outline', 'circular.pdf'));
    const ids = await M(() => window.__mas.library.docs.map((d) => d.id).slice(0, 4));
    const sample = () => M(() => ({ heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null, nodes: document.getElementsByTagName('*').length, canvases: document.querySelectorAll('canvas').length }));
    let first = null;
    for (let round = 0; round < 5; round++) {
      for (const id of ids) {
        await page.click('#btn-new'); await page.waitForTimeout(150);
        await page.click(`.lib-item[data-id="${id}"] .lib-open`);
        await page.waitForFunction((id) => window.__mas.state.doc && window.__mas.state.doc.libId === id && window.__mas.viewer.pages.length, id, { timeout: 30000 });
      }
      if (round === 0) first = await sample();
    }
    const last = await sample();
    assert(last.nodes < first.nodes * 1.5 + 200 && last.canvases <= first.canvases + 12, 'bounded: ' + JSON.stringify({ first, last }));
    if (first.heap != null) assert(last.heap < first.heap * 1.6 + 30, 'heap bounded: ' + JSON.stringify({ first, last }));
    return `after round 1: ${JSON.stringify(first)} · after round 5: ${JSON.stringify(last)}`;
  });

  await step('No JavaScript errors in the whole run', async () => { assert(errors.length === 0, errors.slice(0, 3).join(' | ')); });
  console.log(`\n${results.length - fails}/${results.length} passed  (${DEVICE}, ${ENGINE})`);
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
