// v1.2 end-to-end tests: indexing, local search, outline, navigation, Back,
// history, AI search / overview / scanned-page reading (against the TEST-ONLY
// mock API), privacy guarantees, and clearing. Runs on Chromium (Android
// tablet) or WebKit (iPhone):
//   node tests/e2e-search.cjs                                   (Galaxy Tab S4, Chromium)
//   ENGINE=webkit DEVICE="iPhone 15" PLAYWRIGHT_BROWSERS_PATH=<dir> node tests/e2e-search.cjs
// Requires tests/run-local.sh and tests/fixtures/khmer-textlayer-long.pdf (make-fixtures.mjs --long).
const pw = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ENGINE = process.env.ENGINE || 'chromium';
const DEVICE = process.env.DEVICE || (ENGINE === 'webkit' ? 'iPhone 15' : 'Galaxy Tab S4 landscape');
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const STORE = process.env.STORE || '/tmp/mas-test-store';
const FIX = path.join(__dirname, 'fixtures');
const SHOTS = path.join(__dirname, '..', 'docs', 'screenshots');
const TAG = ENGINE === 'webkit' ? 'iphone' : 'tablet';
const PHONE = /iPhone|Pixel/.test(DEVICE);
const POINTER = PHONE ? 'touch' : 'pen';

const results = [];
let fails = 0;
async function openNew(page, file) {
  const prev = await page.evaluate(() => (window.__mas && window.__mas.state.doc ? window.__mas.state.doc.docId : null));
  await page.setInputFiles('#file-input', path.join(FIX, file));
  await page.waitForFunction((prev) => window.__mas && window.__mas.state.doc && window.__mas.state.doc.docId !== prev && window.__mas.viewer.pages.length, prev, { timeout: 30000 });
}
async function step(name, fn) {
  try { const i = await fn(); results.push({ name, ok: true, info: i || '' }); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); }
  catch (e) { fails++; results.push({ name, ok: false, info: e.message.split('\n')[0] }); console.log(`FAIL  ${name}  — ${e.message.split('\n')[0]}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const mock = () => { const f = path.join(STORE, 'mock.jsonl'); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []; };
const userText = (r) => r.body.messages[0].content.filter ? JSON.stringify(r.body.messages[0].content) : String(r.body.messages[0].content);

// Ground truth from an independent extractor (pypdf).
const pageOf = (file, needle) => +execFileSync('python3', ['-c', 'import pypdf,sys\nr=pypdf.PdfReader(sys.argv[1])\nprint([i+1 for i,p in enumerate(r.pages) if sys.argv[2] in p.extract_text()][0])', path.join(FIX, file), needle]).toString().trim();

let seed = 3; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
async function draw(page, pts) {
  await page.evaluate(([pts, type]) => {
    const el = document.getElementById('viewer');
    const ev = (n, [x, y], b) => el.dispatchEvent(new PointerEvent(n, { pointerType: type, pointerId: 31, isPrimary: true, clientX: x, clientY: y, button: 0, buttons: b, width: type === 'touch' ? 40 : 1, height: type === 'touch' ? 40 : 1, pressure: b ? 0.5 : 0, bubbles: true, cancelable: true }));
    ev('pointerdown', pts[0], 1); pts.slice(1).forEach((p) => ev('pointermove', p, 1)); ev('pointerup', pts[pts.length - 1], 0);
  }, [pts, POINTER]);
}

(async () => {
  const browser = await pw[ENGINE].launch();
  const ctx = await browser.newContext({ ...pw.devices[DEVICE] });
  await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); /* v1.7: these older suites accept the new "is this the text?" prompt automatically */ document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b && !window.__noAutoConfirm) { window.__autoConfirmed = (window.__autoConfirmed || 0) + 1; b.click(); } }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) {} });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const curPage = () => page.evaluate(() => window.__mas.viewer.currentPage + 1);
  const openNav = async (tab) => {
    if (!(await page.isVisible('#nav'))) await page.click('#btn-search');
    if (tab && await page.getAttribute(`button[data-tab="${tab}"]`, 'aria-selected') !== 'true') await page.click(`button[data-tab="${tab}"]`);
  };
  const closeNav = async () => { if (await page.isVisible('#nav')) await page.click('#nav-close'); };
  const search = async (q) => {
    if (!(await page.isVisible('#nav'))) await page.click('#btn-search');
    if (await page.getAttribute('button[data-tab="results"]', 'aria-selected') !== 'true') await page.click('button[data-tab="results"]');
    await page.fill('#search-input', q);
    await page.click('#search-form button[type="submit"]');
  };
  const PAGE_780 = pageOf('khmer-textlayer-long.pdf', 'មាត្រា ៧៨០.-');

  await step(`[${DEVICE}] Sign in, tap upload button, open 101-page Khmer PDF; reader usable while indexing; progress shown`, async () => {
    await page.goto(BASE);
    await page.fill('#lock-password', 'meeting-pass-2026');
    await page.click('#lock-submit');
    await page.waitForSelector('#app:not([hidden])');
    // Open the file picker by TAPPING the empty-screen upload button (touch), like on the device.
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 10000 }), page.tap('#empty-upload')]);
    const t0 = Date.now();
    await chooser.setFiles(path.join(FIX, 'khmer-textlayer-long.pdf'));
    await page.waitForFunction(() => document.querySelector('.page canvas.pdf'));
    const firstPage = Date.now() - t0;
    const during = await page.evaluate(() => ({ done: window.__mas.indexer.done, total: window.__mas.indexer.total, bar: !document.getElementById('index-bar').hidden }));
    // The reader stays responsive: scroll while indexing.
    const s0 = await page.evaluate(() => document.getElementById('viewer').scrollTop);
    await page.evaluate(() => { document.getElementById('viewer').scrollTop += 900; });
    await page.waitForTimeout(100);
    const s1 = await page.evaluate(() => document.getElementById('viewer').scrollTop);
    await page.waitForFunction(() => window.__mas.indexer.complete, null, { timeout: 120000 });
    const total = Date.now() - t0;
    const st = await page.textContent('#index-status');
    assert(s1 > s0, 'scroll while indexing');
    assert(/១០១/.test(st), 'status shows pages: ' + st);
    return `first page ${firstPage} ms; indexing ${during.done}/${during.total} at first paint (bar ${during.bar}); complete in ${total} ms; ${st.trim()}`;
  });

  await step('Keyword search: exact article number → correct page (vs pypdf), highlight, page indicator', async () => {
    await search('មាត្រា ៧៨០');
    await page.waitForSelector('.res');
    const first = await page.textContent('.res >> nth=0');
    assert(first.includes('មាត្រា ៧៨០'), first.slice(0, 60));
    assert(!first.includes('មាត្រា ៧៨០០'), 'digit boundary');
    await page.click('.res >> nth=0');
    await page.waitForTimeout(500);
    const pg = await curPage();
    const hl = await page.evaluate(() => window.__mas.input.searchHighlight);
    assert(hl && hl.page + 1 === PAGE_780, `highlight page ${hl && hl.page + 1} vs ${PAGE_780}`);
    assert(Math.abs(pg - PAGE_780) <= 1, `viewer page ${pg} vs ${PAGE_780}`);
    const vis = await page.evaluate(() => { const h = window.__mas.input.searchHighlight; const p = window.__mas.viewer.pages[h.page].el.getBoundingClientRect(); const v = document.getElementById('viewer').getBoundingClientRect(); const y = p.top + h.rectsN[0].y0 * p.height; return y > v.top && y < v.bottom; });
    assert(vis, 'highlight visible on screen');
    await page.screenshot({ path: path.join(SHOTS, `v12-${TAG}-jump.png`) });
    return `page ${PAGE_780} (pypdf) = page ${hl.page + 1} (app)`;
  });

  await step('Back button returns to the previous reading position', async () => {
    assert(await page.isVisible('#back-pill'), 'back pill visible');
    await page.click('#back-pill');
    await page.waitForTimeout(300);
    const pg = await curPage();
    assert(pg <= 3, 'back near start, page ' + pg);
    assert(!(await page.isVisible('#back-pill')), 'pill hidden after going back');
    return `back to page ${pg}`;
  });

  await step('Natural-language Khmer question (local, no network) finds the 72-hour rule', async () => {
    const n0 = mock().length;
    await search('តើត្រូវរាយការណ៍ការលេចធ្លាយទិន្នន័យក្នុងរយៈពេលប៉ុន្មានម៉ោង?');
    await page.waitForSelector('.res');
    const t = await page.textContent('.res >> nth=0');
    assert(/លេចធ្លាយ/.test(t), t.slice(0, 80));
    assert(mock().length === n0, 'no API call for local search');
    return 'top: ' + t.trim().slice(0, 50) + '…';
  });

  await step('Outline (មាតិកា): chapters + articles; tapping an entry jumps to the right page', async () => {
    await openNav('toc');
    await page.waitForSelector('.toc-row');
    const n = await page.locator('.toc-row').count();
    await page.screenshot({ path: path.join(SHOTS, `v12-${TAG}-toc.png`) });
    // Expand chapter 20 and open its first article.
    const want = pageOf('khmer-textlayer-long.pdf', 'ជំពូកទី ២០');
    await page.click('.toc-item:has-text("ជំពូកទី ២០") .toc-row');
    await page.waitForTimeout(400);
    const hl = await page.evaluate(() => window.__mas.input.searchHighlight);
    assert(hl && hl.page + 1 === want, `chapter 20 page ${hl && hl.page + 1} vs ${want}`);
    return `${n} top-level rows; chapter 20 → page ${want}`;
  });

  await step('AI search (mock Claude): consent first, only ≤12 short passages sent, invented citation removed', async () => {
    await openNav('results');
    await page.click('#search-mode button[data-v="ai"]');
    const n0 = mock().length;
    await page.fill('#search-input', 'កាតព្វកិច្ចផ្ញើរបាយការណ៍ប្រចាំឆ្នាំ');
    await page.click('#search-form button[type="submit"]');
    await page.waitForSelector('#dialog:not([hidden])');
    const body = await page.textContent('#dialog-body');
    assert(/Anthropic/.test(body), 'consent explains external processing');
    await page.click('#dialog-ok');
    await page.waitForSelector('.ai-answer', { timeout: 20000 });
    const reqs = mock().slice(n0);
    assert(reqs.length === 2, 'expand + rank: ' + reqs.length);
    const expandText = userText(reqs[0]);
    assert(expandText.length < 600, 'expand sends only the query');
    const rankText = userText(reqs[1]);
    const nPass = (rankText.match(/passage id=/g) || []).length;
    assert(nPass <= 12 && nPass > 0 && rankText.length < 25000, `rank: ${nPass} passages, ${rankText.length} chars`);
    const ans = await page.textContent('.ai-answer');
    assert(!/999/.test(ans), 'invented id removed');
    const cites = await page.locator('.ai-answer .cite').count();
    assert(cites >= 1, 'citation chip');
    await page.screenshot({ path: path.join(SHOTS, `v12-${TAG}-ai-search.png`) });
    await page.click('.ai-answer .cite >> nth=0');
    await page.waitForTimeout(400);
    const hl = await page.evaluate(() => window.__mas.input.searchHighlight);
    assert(hl, 'citation navigates');
    return `${nPass} passages (${rankText.length} chars) sent; answer citation → page ${hl.page + 1}`;
  });

  await step('Second AI search does not ask again for this document', async () => {
    await openNav('results');
    await page.fill('#search-input', 'ទណ្ឌកម្ម');
    await page.click('#search-form button[type="submit"]');
    await page.waitForTimeout(300);
    assert(!(await page.isVisible('#dialog:not([hidden])')), 'no second consent');
    await page.waitForSelector('.res', { timeout: 20000 });
    await page.click('#search-mode button[data-v="local"]');
    return 'ok';
  });

  await step('AI Pen still works on a search result (circle → answer card)', async () => {
    await search('ហត្ថលេខាឌីជីថល');
    await page.waitForSelector('.res');
    await page.click('.res >> nth=0');
    await page.waitForTimeout(500);
    const box = await page.evaluate(() => { const h = window.__mas.input.searchHighlight; const p = window.__mas.viewer.pages[h.page].el.getBoundingClientRect(); const r = h.rectsN[0]; return { x0: p.left + r.x0 * p.width, x1: p.left + r.x1 * p.width, y0: p.top + r.y0 * p.height, y1: p.top + r.y1 * p.height }; });
    const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2, rx = (box.x1 - box.x0) / 2 + 30, ry = (box.y1 - box.y0) / 2 + 12;
    const pts = Array.from({ length: 50 }, (_, i) => { const a = Math.PI + i / 49 * 1.9 * Math.PI; return [cx + rx * Math.cos(a) + rnd() * 2, cy + ry * Math.sin(a) + rnd() * 2]; });
    const c0 = await page.locator('.card').count();
    await draw(page, pts);
    await page.waitForFunction((c) => document.querySelectorAll('.card').length > c && document.querySelector('.card.current .card-foot:not([hidden])'), c0, { timeout: 20000 });
    const q = await page.textContent('.card.current .card-quote');
    assert(/ហត្ថលេខា/.test(q), 'circled the search result: ' + q.slice(0, 50));
    return 'quote: ' + q.slice(0, 40) + '…';
  });

  await step('History lists searches + passages; reopening a search costs no API call', async () => {
    await openNav('history');
    const items = await page.locator('.hist').count();
    const txt = await page.textContent('#nav-history');
    assert(items >= 6, 'history items ' + items);
    assert(/✎/.test(txt) && /⌕/.test(txt), 'pen passage + searches present');
    const n0 = mock().length;
    await page.click('.hist:has-text("កាតព្វកិច្ចផ្ញើរបាយការណ៍ប្រចាំឆ្នាំ")');
    await page.waitForSelector('.ai-answer');
    assert(mock().length === n0, 'cached results reused');
    await page.screenshot({ path: path.join(SHOTS, `v12-${TAG}-history.png`) });
    return `${items} entries`;
  });

  await step('សេចក្តីសង្ខេបឯកសារ: consent with cost, outline (not whole PDF) sent, overview card streamed', async () => {
    const n0 = mock().length;
    await openNav();
    await page.click('#btn-overview');
    await page.waitForSelector('#dialog:not([hidden])');
    const body = await page.textContent('#dialog-body');
    assert(/US\$/.test(body), 'cost estimate shown');
    await page.click('#dialog-ok');
    await page.waitForFunction(() => { const c = document.querySelector('.card.current'); return c && /សេចក្តីសង្ខេបឯកសារ/.test(c.textContent) && c.querySelector('.card-foot:not([hidden])'); }, null, { timeout: 20000 });
    const req = mock().slice(n0)[0];
    const txt = userText(req);
    assert(/Pages analysed/.test(txt) && txt.length < 70000, `overview request ${txt.length} chars`);
    const all = fs.statSync(path.join(FIX, 'khmer-textlayer-long.pdf')).size;
    return `outline ${txt.length} chars sent (PDF itself ${Math.round(all / 1024)} KB not sent)`;
  });

  await step('Offline: AI search refuses politely; local search still works', async () => {
    await ctx.setOffline(true);
    await openNav('results');
    await page.click('#search-mode button[data-v="ai"]');
    await page.fill('#search-input', 'ទោស');
    await page.click('#search-form button[type="submit"]');
    await page.waitForSelector('.nav-msg');
    const msg = await page.textContent('.nav-msg');
    await page.click('#search-mode button[data-v="local"]');
    await page.click('#search-form button[type="submit"]');
    await page.waitForSelector('.res');
    await ctx.setOffline(false);
    assert(/អ៊ីនធឺណិត/.test(msg), msg);
    return 'ok';
  });

  await step('Scanned PDF: unreadable pages reported; AI reading (consent + cost) makes them searchable', async () => {
    await closeNav();
    if (await page.isVisible('#btn-new')) { await page.click('#btn-new'); await page.click('#dialog-ok'); }
    await openNew(page, 'khmer-scanned.pdf');
    await page.waitForFunction(() => window.__mas.indexer.complete, null, { timeout: 60000 });
    await openNav('results');
    const st = await page.textContent('#index-status');
    assert(/ស្កេន/.test(st), st);
    await page.click('#btn-transcribe');
    await page.waitForSelector('#dialog:not([hidden])');
    assert(/US\$/.test(await page.textContent('#dialog-body')), 'cost shown');
    await page.click('#dialog-ok');
    await page.waitForFunction(() => /បានអាន/.test(document.getElementById('nav-results').textContent), null, { timeout: 30000 });
    await page.fill('#search-input', 'វិសាលភាព');
    await page.click('#search-form button[type="submit"]');
    await page.waitForSelector('.res');
    const t = await page.textContent('.res >> nth=0');
    assert(/អានដោយ AI/.test(t), 'labelled as read by AI: ' + t.slice(0, 80));
    await page.click('.res >> nth=0');
    await page.waitForTimeout(300);
    const hl = await page.evaluate(() => window.__mas.input.searchHighlight);
    assert(hl && hl.rectsN[0].y0 > 0.3 && hl.rectsN[0].y0 < 0.6, 'approximate band highlighted');
    return 'scanned page searchable after AI reading';
  });

  await step('Garbled-text PDF: pages flagged unreadable (not falsely searchable)', async () => {
    await closeNav();
    if (await page.isVisible('#btn-new')) { await page.click('#btn-new'); await page.click('#dialog-ok'); }
    await openNew(page, 'khmer-draft-subdecree.pdf');
    await page.waitForFunction(() => window.__mas.indexer.complete, null, { timeout: 60000 });
    const st = await page.evaluate(() => window.__mas.indexer.unreadablePages().length);
    assert(st === 2, 'unreadable ' + st);
    return 'ok';
  });

  await step('New document clears index, results, history, highlight and Back', async () => {
    await closeNav();
    if (await page.isVisible('#btn-new')) { await page.click('#btn-new'); await page.click('#dialog-ok'); }
    const st = await page.evaluate(() => ({ h: window.__mas.nav.history.length, r: window.__mas.nav.lastResults, b: window.__mas.nav.backStack.length, hl: window.__mas.input.searchHighlight, p: window.__mas.indexer.idx.paras.size }));
    assert(st.h === 0 && !st.r && st.b === 0 && !st.hl && st.p === 0, JSON.stringify(st));
    return 'all cleared';
  });

  await step('Toolbar fits; drawer layout on this device', async () => {
    const fit = await page.evaluate(() => { const e = document.querySelector('.toolbar'); return e.scrollWidth <= e.clientWidth + 1; });
    await openNew(page, 'khmer-textlayer.pdf');
    await page.waitForFunction(() => window.__mas.indexer.complete, null, { timeout: 60000 });
    await search('ឯកសារ');
    await page.waitForSelector('.res');
    const w = await page.evaluate(() => Math.round(document.getElementById('nav').getBoundingClientRect().width / window.innerWidth * 100));
    await page.screenshot({ path: path.join(SHOTS, `v12-${TAG}-drawer.png`) });
    assert(fit, 'toolbar overflows');
    return `drawer ${w}% of width`;
  });

  await browser.close();
  console.log('Page errors:', errors.length ? errors : 'none');
  fs.writeFileSync(path.join(__dirname, `e2e-search-${TAG}-results.json`), JSON.stringify({ when: new Date().toISOString(), engine: ENGINE, device: DEVICE, results, errors }, null, 1));
  console.log(`${results.length - fails}/${results.length} passed`);
  process.exit(fails ? 1 : 0);
})();
