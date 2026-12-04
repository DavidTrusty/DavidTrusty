// v2.4 multi-document reading: tabs for the documents opened in this session, a second saved document shown
// read-only side by side with its own zoom and page, resizable divider, «ask about both», small-phone alternative.
// SYNTHETIC fixtures, TEST-ONLY mock AI.
// Usage: BASE=http://127.0.0.1:83L0/ STORE=/tmp/mas-lane-L node tests/e2e-multidoc.cjs   (after tests/run-local-port.sh L)
const pw = require('playwright');
const path = require('path'); const fs = require('fs');
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const ENGINE = process.env.ENGINE || 'chromium';
const DEVICE = process.env.DEVICE || 'Galaxy Tab S4 landscape';
const PW = 'meeting-pass-2026';
const FX = path.join(__dirname, 'fixtures');
const FILES = [path.join(FX, 'khmer-textlayer-long.pdf'), path.join(FX, 'khmer-draft-subdecree.pdf'), path.join(FX, 'docs/khmer-meeting.docx'), path.join(FX, 'docs/photo-1.jpg')];
let fails = 0, n = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };

(async () => {
  const browser = await pw[ENGINE].launch();
  const ctx = await browser.newContext({ ...pw.devices[DEVICE] });
  await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) { /* ignore */ } });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const reqs = []; page.on('request', (r) => { const m = /\/api\/(knowledge|search-expand|search-rank|ask|compare|chat|handwriting|overview|transcribe|schedule)\.php/.exec(r.url()); if (m) reqs.push({ api: m[1], body: r.postData() || '' }); });
  const M = (fn, a) => page.evaluate(fn, a);
  const step = async (name, fn) => { n++; try { const i = await fn(); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); } catch (e) { fails++; console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 3).join(' / ')}`); } };
  const idByName = (name) => M((name) => { const d = window.__mas.library.all.find((x) => (x.name || '').includes(name)); return d ? d.id : null; }, name);
  const openLib = async (id) => { await M((id) => window.__mas.library.open(id), id); await page.waitForFunction((id) => window.__mas.state.doc && window.__mas.state.doc.libId === id && window.__mas.viewer.pages.length > 0, id, { timeout: 60000 }); };
  const narrow = (page.viewportSize() || { width: 1000 }).width <= 760;

  await page.goto(BASE);
  await page.waitForSelector('#lock:not([hidden])'); await page.waitForFunction(() => !document.getElementById('lock-submit').disabled);
  await page.fill('#lock-password', PW); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' });
  await page.click('#lib-enable'); await page.waitForSelector('#lib:not([hidden])');
  await page.setInputFiles('#bulk-files', FILES);
  await page.waitForSelector('#dialog:not([hidden])'); await page.click('#dialog-ok');
  await page.waitForFunction(() => { const s = window.__mas.importState(); return s && !s.running && s.endedAt; }, null, { timeout: 300000, polling: 300 });
  if (await page.isVisible('#dialog:not([hidden]) #dialog-ok')) await page.click('#dialog-ok');
  const [A, B, C, P] = [await idByName('khmer-textlayer-long'), await idByName('khmer-draft-subdecree'), await idByName('khmer-meeting.docx'), await idByName('photo-1')];

  await step('Tabs list the documents opened in this session; tapping a tab switches and keeps each reading position', async () => {
    assert(A && B && C && P, 'four documents saved');
    await openLib(A);
    await page.waitForSelector('#doc-tabs:not([hidden]) .doc-tab.on');
    await M(() => window.__mas.viewer.goToPage(3));
    await page.waitForFunction(() => window.__mas.viewer.currentPage === 3);
    await openLib(B);
    assert(await page.locator('#doc-tabs .doc-tab[data-tab]').count() === 2, 'two tabs');
    await page.click(`#doc-tabs .doc-tab[data-tab="${A}"]`);
    await page.waitForFunction((id) => window.__mas.state.doc && window.__mas.state.doc.libId === id && window.__mas.viewer.pages.length > 3, A, { timeout: 60000 });
    await page.waitForFunction(() => window.__mas.viewer.currentPage === 3, null, { timeout: 15000 });
    assert(await M((id) => document.querySelector('#doc-tabs .doc-tab.on').dataset.tab === id, A), 'current tab marked');
    return 'A (page 4) ↔ B; position restored';
  });

  await step('«Side by side» opens a second saved document read-only next to the first; both are visible', async () => {
    await page.click('#tab-side');
    await page.waitForSelector('#actions:not([hidden]) .action-item');
    await page.click(`#actions .action-item[data-k="${B}"]`);
    await page.waitForFunction(() => window.__mas.refpane.isOpen && window.__mas.refpane.viewer.pages.length > 0 && window.__mas.refpane.viewer.pages.some((p) => p.canvas), null, { timeout: 60000 });
    const g = await M(() => { const a = document.getElementById('viewer').getBoundingClientRect(), b = document.getElementById('refpane').getBoundingClientRect(); return { a: [a.left, a.width], b: [b.left, b.width], ro: !!document.querySelector('#refpane .lib-badge'), main: window.__mas.state.doc.libId, ref: window.__mas.refpane.docId }; });
    assert(g.main === A && g.ref === B, 'main stays A, second is B');
    assert(g.ro, 'marked read-only');
    if (!narrow) assert(g.a[1] > 200 && g.b[1] > 200 && g.b[0] >= g.a[0] + g.a[1] - 2, 'two panes next to each other: ' + JSON.stringify(g));
    return narrow ? 'second document covers the first (small screen)' : `first ${Math.round(g.a[1])} px, second ${Math.round(g.b[1])} px`;
  });

  await step('Zoom and page of the second document are independent of the first', async () => {
    const before = await M(() => ({ s: window.__mas.viewer.scale, p: window.__mas.viewer.currentPage, rs: window.__mas.refpane.viewer.scale }));
    await page.click('#ref-zin'); await page.click('#ref-zin');
    await M(() => window.__mas.refpane.viewer.goToPage(1));
    await page.waitForFunction(() => window.__mas.refpane.viewer.currentPage === 1);
    const after = await M(() => ({ s: window.__mas.viewer.scale, p: window.__mas.viewer.currentPage, rs: window.__mas.refpane.viewer.scale, label: document.getElementById('ref-page').textContent }));
    assert(after.rs > before.rs * 1.3, 'second zoomed: ' + JSON.stringify([before, after]));
    assert(Math.abs(after.s - before.s) < 1e-6 && after.p === before.p, 'first unchanged: ' + JSON.stringify([before, after]));
    assert(/2|២/.test(after.label), 'page shown: ' + after.label);
    return after.label;
  });

  if (!narrow) await step('The divider resizes the panes and the width is remembered', async () => {
    const box = await page.locator('#ref-split').boundingBox();
    const w0 = await M(() => document.getElementById('refpane').getBoundingClientRect().width);
    await page.mouse.move(box.x + box.width / 2, box.y + 200); await page.mouse.down(); await page.mouse.move(box.x - 120, box.y + 220, { steps: 6 }); await page.mouse.up();
    const w1 = await M(() => document.getElementById('refpane').getBoundingClientRect().width);
    assert(w1 > w0 + 80, `wider: ${w0} → ${w1}`);
    assert(Math.abs(Number(await M(() => localStorage.getItem('mas.ref.w'))) - w1) < 3, 'remembered');
    return `${Math.round(w0)} → ${Math.round(w1)} px`;
  });
  else await step('Small screen: ‹ shows the first document again and a button brings the second back', async () => {
    await page.click('#ref-back');
    assert(await page.isVisible('#ref-chip') && !(await page.isVisible('#ref-viewer')), 'second hidden, chip shown');
    await page.click('#ref-chip');
    assert(await page.isVisible('#ref-viewer'), 'second shown again');
  });

  await step('A Word document and a photograph also open as the second document', async () => {
    for (const id of [C, P]) {
      await M((id) => window.__mas.refpane.open(id), id);
      await page.waitForFunction((id) => window.__mas.refpane.docId === id && window.__mas.refpane.viewer.pages.length > 0, id, { timeout: 60000 });
    }
    const k = await M(() => window.__mas.refpane.viewer.kind);
    assert(k === 'image', 'photo shown: ' + k);
    assert(await M((id) => window.__mas.state.doc.libId === id, A), 'first document untouched');
    return 'docx and jpg';
  });

  await step('The pen and AI tools still act on the first document only; the second makes no request and is not changed', async () => {
    const r0 = reqs.length;
    const st0 = await M(async (id) => JSON.stringify(await window.__mas.library.vault.loadState(id)), P);
    await M(() => { window.__mas.refpane.viewer.viewerEl.scrollTop += 300; });   // scrolled directly: the mouse wheel does not exist on mobile WebKit
    await page.waitForTimeout(150);
    const inkInRef = await M(() => window.__mas.refpane.viewer.pages.filter((p) => p.ink && p.ink.width > 0).length);
    const st1 = await M(async (id) => JSON.stringify(await window.__mas.library.vault.loadState(id)), P);
    assert(reqs.length === r0, 'requests were made');
    assert(st0 === st1 && inkInRef === 0, 'second document state unchanged');
    return '0 requests';
  });

  await step('Switching the first document keeps the second; choosing the second as a tab closes the pane', async () => {
    await M((id) => window.__mas.refpane.open(id), B);
    await page.waitForFunction((id) => window.__mas.refpane.docId === id, B, { timeout: 60000 });
    await openLib(C);
    assert(await M((id) => window.__mas.refpane.isOpen && window.__mas.refpane.docId === id, B), 'second still B');
    if (narrow) { if (await page.isVisible('#ref-back')) await page.click('#ref-back'); }
    await page.click(`#doc-tabs .doc-tab[data-tab="${B}"]`);
    await page.waitForFunction((id) => window.__mas.state.doc && window.__mas.state.doc.libId === id, B, { timeout: 60000 });
    assert(await M(() => !window.__mas.refpane.isOpen), 'pane closed: the document is now the first one');
  });

  await step('«Ask AI about both documents» opens the Knowledge Centre limited to the two', async () => {
    await M((id) => window.__mas.refpane.open(id), A);
    await page.waitForFunction((id) => window.__mas.refpane.docId === id, A, { timeout: 60000 });
    await page.click('#ref-ask');
    await page.waitForSelector('#kview:not([hidden]) #k-scope:not([hidden])', { timeout: 30000 });
    const only = await M(() => [...window.__mas.knowledge.only.ids].sort());
    assert(JSON.stringify(only) === JSON.stringify([A, B].sort()), 'scope: ' + JSON.stringify(only));
    assert(await M(() => !window.__mas.refpane.isOpen), 'pane closed with the reader');
    return 'scope = the two documents';
  });

  await step('Locking closes the second document and forgets the tabs', async () => {
    await openLib(A); await M((id) => window.__mas.refpane.open(id), B);
    await page.waitForFunction(() => window.__mas.refpane.isOpen);
    await M(() => window.__mas.lockNow());
    await page.waitForSelector('#lock:not([hidden])');
    assert(await M(() => !window.__mas.refpane.isOpen && !document.getElementById('refpane') && document.querySelectorAll('#doc-tabs .doc-tab').length === 0), 'nothing left');
  });

  await step('No page errors', async () => { assert(errors.length === 0, errors.join(' | ')); return 'none'; });
  console.log(`\n${n - fails}/${n} multi-document steps passed (${ENGINE}, ${DEVICE})`);
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
