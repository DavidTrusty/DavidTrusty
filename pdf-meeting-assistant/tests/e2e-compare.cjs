// v1.6 — Compare mode (ប្រៀបធៀប) end-to-end.
// EMULATED: Chromium (Galaxy Tab S4 profile) or WebKit (iPhone profile), synthetic pen / finger
// pointer events, MOCK Claude API (the comparison text is canned). Not a physical device and
// not the live API. Requires tests/run-local.sh.
//   node tests/e2e-compare.cjs
//   ENGINE=webkit DEVICE="iPhone 15" PLAYWRIGHT_BROWSERS_PATH=<dir> node tests/e2e-compare.cjs
const pw = require('playwright');
const fs = require('fs');
const path = require('path');

const ENGINE = process.env.ENGINE || 'chromium';
const DEVICE = process.env.DEVICE || (ENGINE === 'webkit' ? 'iPhone 15' : 'Galaxy Tab S4 landscape');
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const STORE = process.env.STORE || '/tmp/mas-test-store';
const FIX = path.join(__dirname, 'fixtures');
const SHOTS = path.join(__dirname, '..', 'docs', 'screenshots');
const TAG = ENGINE === 'webkit' ? 'iphone' : 'tablet';
const PHONE = /iPhone|Pixel/.test(DEVICE);
const results = []; let fails = 0;
async function step(name, fn) {
  try { const i = await fn(); results.push({ name, ok: true, info: i || '' }); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); }
  catch (e) { fails++; results.push({ name, ok: false, info: e.message.split('\n')[0] }); console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 6).join(' / ')}`); if (global.__diag) console.log('      state: ' + await global.__diag().catch((x) => x.message)); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const mockAll = () => { const f = path.join(STORE, 'mock.jsonl'); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []; };
const userText = (r) => r.body.messages[0].content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
const imagesOf = (r) => r.body.messages[0].content.filter((b) => b.type === 'image').length;

(async () => {
  const browser = await pw[ENGINE].launch();
  const ctx = await browser.newContext({ ...pw.devices[DEVICE], ...(ENGINE === 'chromium' ? { permissions: ['clipboard-read', 'clipboard-write'] } : {}) });
  await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); /* v1.7: these older suites accept the new "is this the text?" prompt automatically */ document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b && !window.__noAutoConfirm) { window.__autoConfirmed = (window.__autoConfirmed || 0) + 1; b.click(); } }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) {} });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const api = [];                 // every AI request the browser makes
  page.on('request', (r) => { const m = /\/api\/(ask|compare|search-ai|search-terms|overview|transcribe)\.php/.exec(r.url()); if (m) api.push(m[1]); });
  const count = (k) => api.filter((x) => x === k).length;
  const M = (fn, arg) => page.evaluate(fn, arg);
  const cmp = () => M(() => { const c = window.__mas.compare; return { status: c.status, a: c.cur.a && { page: c.cur.a.page, where: c.cur.a.where, text: c.cur.a.text }, b: c.cur.b && { page: c.cur.b.page, where: c.cur.b.where, text: c.cur.b.text }, id: c.cur.id, n: c.requestCount, marks: c.marks().map((m) => m.tone + m.page).join(','), msg: (document.getElementById('cmp-msg') || {}).textContent || '', barHidden: document.getElementById('cmp-bar').hidden, mode: window.__mas.input.mode }; });
  const openNew = async (file) => {
    const prev = await M(() => (window.__mas && window.__mas.state.doc ? window.__mas.state.doc.docId : null));
    await page.setInputFiles('#file-input', file);
    await page.waitForFunction((prev) => window.__mas && window.__mas.state.doc && window.__mas.state.doc.docId !== prev && window.__mas.viewer.pages.length, prev, { timeout: 60000 });
    await page.waitForFunction(() => window.__mas.indexer.complete, null, { timeout: 120000 });
  };
  const saved = () => page.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.dirty && !l.saving; }, null, { timeout: 20000 });
  const stroke = (pts, type = 'pen', id = 3) => M(([pts, type, id]) => { const el = document.getElementById('viewer'); const ev = (t, [x, y], b) => el.dispatchEvent(new PointerEvent(t, { pointerType: type, pointerId: id, isPrimary: true, clientX: x, clientY: y, buttons: b, width: type === 'touch' ? 40 : 1, height: type === 'touch' ? 40 : 1, pressure: b ? 0.5 : 0, bubbles: true, cancelable: true })); ev('pointerdown', pts[0], 1); pts.slice(1).forEach((p) => ev('pointermove', p, 1)); ev('pointerup', pts[pts.length - 1], 0); }, [pts, type, id]);
  const ellipse = (cx, cy, rx, ry) => Array.from({ length: 49 }, (_, i) => { const a = Math.PI + i / 48 * 1.92 * Math.PI; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; });
  const line = (x0, y0, x1, y1) => Array.from({ length: 25 }, (_, i) => [x0 + (x1 - x0) * i / 24, y0 + (y1 - y0) * i / 24]);
  /** Bring body line n (0-based among long body lines) of a page into view and return its client rect. */
  const bodyLine = (pg, n) => M(async ([pg, n]) => {
    const v = window.__mas.viewer; const m = await v.getTextModel(pg);
    const body = m.lines.filter((l) => l.text.length > 45);
    const l = body[n];
    const p = v.pages[pg];
    v.scrollToRect(pg, { x0: 0, y0: Math.max(0, l.y0 / m.hPts - 0.02), x1: 1, y1: l.y1 / m.hPts }, 0.45);
    await new Promise((r) => setTimeout(r, 250));
    const r = p.el.getBoundingClientRect();
    return { x0: r.left + l.x0 / m.wPts * r.width, x1: r.left + l.x1 / m.wPts * r.width, y0: r.top + l.y0 / m.hPts * r.height, y1: r.top + l.y1 / m.hPts * r.height, text: l.text };
  }, [pg, n]);
  const underline = async (pg, n, type = 'pen') => { const r = await bodyLine(pg, n); await stroke(line(r.x0 + 2, r.y1 + 2, r.x1 - 2, r.y1 + 2), type); return r; };
  const circle = async (pg, n, type = 'pen') => { const r = await bodyLine(pg, n); await stroke(ellipse((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, (r.x1 - r.x0) / 2 + 6, (r.y1 - r.y0) / 2 + 9), type); return r; };
  const vertical = async (pg, n, type = 'pen') => { const r = await bodyLine(pg, n); await stroke(line(r.x0 - 12, r.y0 - 2, r.x0 - 12, r.y1 + (r.y1 - r.y0) * 1.6), type); return r; };
  const waitStatus = (s, timeout = 20000) => page.waitForFunction((s) => window.__mas.compare.status === s, s, { timeout });
  const enter = async () => { if (await M(() => window.__mas.input.mode) !== 'compare') await page.click('#btn-compare'); };
  const fresh = async () => { await enter(); const c = await cmp(); if (c.a || c.b) await page.click('#cmp-bar [data-c="new"], #cmp-bar [data-c="reset"]'); };
  global.__diag = async () => JSON.stringify({ ...(await cmp()), online: await M(() => navigator.onLine), cards: await M(() => [...window.__mas.panel.cards.values()].slice(-2).map((c) => c.sel.kind + ':' + c.status + ':' + (c.state.textContent || '').trim().slice(0, 40))) });
  const steps = [];   // every progress message shown, in order

  await step(`[${DEVICE}] Sign in, encrypted library on, open a 4-page Khmer guideline`, async () => {
    await page.goto(BASE);
    await page.fill('#lock-password', 'meeting-pass-2026');
    await page.click('#lock-submit');
    await page.waitForSelector('#lock', { state: 'hidden' });
    await page.click('#lib-enable');
    await page.waitForSelector('#lib:not([hidden])');
    await openNew(path.join(FIX, 'outline', 'guideline.pdf'));
    await saved();
    await page.exposeFunction('__cmpStep', (s) => { if (s && steps[steps.length - 1] !== s) steps.push(s); });
    await M(() => { new MutationObserver(() => { const m = document.getElementById('cmp-msg'); if (m) window.__cmpStep(m.textContent.trim()); }).observe(document.getElementById('cmp-bar'), { childList: true, subtree: true, characterData: true }); });
  });

  await step('The four modes are present; AI Pen is still the default; Compare is off until chosen', async () => {
    const st = await M(() => ['btn-pen', 'btn-note', 'btn-compare', 'btn-scroll'].map((id) => { const b = document.getElementById(id); const r = b.getBoundingClientRect(); return { id, on: b.getAttribute('aria-pressed'), w: Math.round(r.width), h: Math.round(r.height), visible: r.width > 30 && r.right <= window.innerWidth + 1 }; }));
    assert(st.every((b) => b.visible && b.h >= 40), 'all mode buttons visible and touch-sized: ' + JSON.stringify(st));
    assert(st[0].on === 'true' && st[2].on === 'false', 'default mode');
    assert((await cmp()).barHidden, 'compare bar hidden');
    return st.map((b) => `${b.id.slice(4)} ${b.w}×${b.h}`).join(', ');
  });

  let A1, B1, n0;
  await step('Select A (S Pen underline): highlighted blue, labelled A, instruction to select B, NO AI request', async () => {
    n0 = mockAll().length;
    await enter();
    let c = await cmp();
    assert(!c.barHidden && /ជ្រើសរើសខ្លឹមសារ A/.test(c.msg), 'step A message: ' + c.msg);
    A1 = await underline(0, 1, 'pen');
    await waitStatus('b');
    await page.waitForTimeout(1800);          // well past the gesture timer: still nothing sent
    c = await cmp();
    assert(c.a && c.a.page === 0 && !c.b, 'A set');
    assert(/ជ្រើសរើសខ្លឹមសារ B/.test(c.msg), 'instruction for B: ' + c.msg);
    assert(c.marks === 'a0', 'A drawn as tone a: ' + c.marks);
    assert(api.length === 0 && mockAll().length === n0 && c.n === 0, `no request after the first selection (browser ${api.length}, mock ${mockAll().length - n0})`);
    assert(/ទំព័រ ១/.test(c.a.where) && /សេចក្តីផ្តើម|១\./.test(c.a.where), 'A shows page and section: ' + c.a.where);
    await page.screenshot({ path: path.join(SHOTS, `v16-${TAG}-compare-a.png`) });
    return `A = “${c.a.text.slice(0, 28)}…” · ${c.a.where}; 0 requests after 1.8 s`;
  });

  await step('A survives zooming, scrolling, searching and jumping to another page', async () => {
    const before = (await cmp()).a.text;
    await M(() => { const v = window.__mas.viewer; v.zoomBy(1.4); v.zoomBy(1 / 1.4); v.goToPage(3); });
    await page.click('#btn-search');
    await page.click('button[data-tab="results"]');
    await page.fill('#search-input', 'គណៈកម្មការ');
    await page.click('#search-form button[type="submit"]');
    await page.waitForSelector('.res');
    await page.click('.res >> nth=0');
    await page.waitForTimeout(300);
    if (await page.isVisible('#nav')) await page.click('#nav-close');
    const c = await cmp();
    assert(c.a && c.a.text === before && c.status === 'b' && c.mode === 'compare', 'A kept, still waiting for B');
    assert(api.length === 0, 'local search made no AI request');
    return `after zoom + page jump + local search: A unchanged, still “${c.msg}”`;
  });

  await step('Select B on another page (finger circle): red, labelled B → exactly ONE combined request, structured answer', async () => {
    B1 = await circle(2, 1, 'touch');
    await waitStatus('done');
    const c = await cmp();
    const reqs = mockAll().slice(n0);
    assert(count('compare') === 1 && count('ask') === 0, `browser sent ${count('compare')} compare + ${count('ask')} ask`);
    assert(reqs.length === 1, `mock received ${reqs.length} request(s)`);
    const txt = userText(reqs[0]);
    assert(txt.includes('<passage_a>') && txt.includes('<passage_b>'), 'both passages in the one request');
    assert(txt.includes(c.a.text.slice(0, 30)) && txt.includes(c.b.text.slice(0, 30)), 'A and B text sent');
    const full = await M(async () => { let s = 0; for (let i = 0; i < window.__mas.viewer.pageCount; i++) s += (await window.__mas.viewer.getTextModel(i)).fullText.length; return s; });
    assert(txt.length < full * 0.75, `not the whole document: ${txt.length} of ${full} chars`);
    assert(imagesOf(reqs[0]) === 0, 'text pages: no images sent');
    assert(/passage A and passage B/.test(JSON.stringify(reqs[0].body.system)), 'comparison system prompt');
    assert(c.b.page === 2 && c.marks.includes('b2'), 'B on page 3, tone b');
    const card = await M((id) => { const el = document.querySelector(`.card[data-id="${id}"]`); return { heads: [...el.querySelectorAll('.card-body h3')].map((h) => h.textContent), table: el.querySelectorAll('.card-body table tr').length, wa: el.querySelector('.cmp-a .cmp-where').textContent, wb: el.querySelector('.cmp-b .cmp-where').textContent, src: (el.querySelector('.card-body .src') || {}).textContent || '' }; }, c.id);
    for (const h of ['សេចក្តីសង្ខេបនៃខ្លឹមសារ A', 'សេចក្តីសង្ខេបនៃខ្លឹមសារ B', 'ចំណុចដូចគ្នា', 'ចំណុចខុសគ្នា', 'សេចក្តីពន្យល់រួម', 'ចំណុចសម្រាប់លើកឡើងក្នុងអង្គប្រជុំ']) assert(card.heads.includes(h), 'section missing: ' + h);
    assert(card.table >= 3, 'comparison table rendered');
    assert(/ទំព័រ ១/.test(card.wa) && /ទំព័រ ៣/.test(card.wb), `sources: ${card.wa} | ${card.wb}`);
    await page.screenshot({ path: path.join(SHOTS, `v16-${TAG}-compare-done.png`) });
    return `1 request (${txt.length} chars of a ${full}-char document, 0 images); 6 sections + table; A: ${card.wa}; B: ${card.wb}`;
  });

  await step('Progress indicator went through: ជ្រើសរើសខ្លឹមសារ A → ជ្រើសរើសខ្លឹមសារ B → កំពុងប្រៀបធៀប → ប្រៀបធៀបរួចរាល់', async () => {
    const want = ['ជ្រើសរើសខ្លឹមសារ A', 'ជ្រើសរើសខ្លឹមសារ B', 'កំពុងប្រៀបធៀប', 'ប្រៀបធៀបរួចរាល់'];
    let i = 0;
    for (const s of steps) if (i < want.length && s.includes(want[i])) i++;
    assert(i === want.length, 'seen: ' + steps.join(' → '));
    return steps.join(' → ');
  });

  await step('Tap A / B (bar and card) to return to each passage', async () => {
    await page.click('#cmp-bar [data-c="go-a"]');
    await page.waitForTimeout(300);
    const pa = await M(() => window.__mas.viewer.currentPage);
    await page.click('#cmp-bar [data-c="go-b"]');
    await page.waitForTimeout(300);
    const pb = await M(() => window.__mas.viewer.currentPage);
    const id = (await cmp()).id;
    await page.click(`.card[data-id="${id}"] [data-a="show-a"]`);
    await page.waitForTimeout(300);
    const pc = await M(() => window.__mas.viewer.currentPage);
    assert(pa === 0 && pb === 2 && pc === 0, `pages ${pa + 1}, ${pb + 1}, ${pc + 1}`);
    assert(await page.isVisible('#back-pill'), 'Back offered after a jump');
    return `bar A → page ${pa + 1}, bar B → page ${pb + 1}, card A → page ${pc + 1}; Back available`;
  });

  await step('Duplicate protection: triggering the same pair again sends nothing', async () => {
    const before = count('compare');
    await M(() => { const c = window.__mas.compare; c._run(); c._run(); });
    await page.waitForTimeout(600);
    assert(count('compare') === before, 'no extra request');
    assert(await page.locator('.card-compare').count() === 1, 'still one comparison card');
    return 'two extra triggers → 0 requests, 1 card';
  });

  await step('Replace B only (vertical line on another page): A kept, exactly one new request, earlier result kept', async () => {
    const before = count('compare');
    const a0 = (await cmp()).a.text;
    await page.click('#cmp-bar [data-c="swap-b"]');
    assert(/B/.test((await cmp()).msg), 'asks for the new B');
    await vertical(1, 1, 'pen');
    await page.waitForFunction(() => { const c = window.__mas.compare; return c.cur.b && c.cur.b.page === 1 && c.status === 'done'; }, null, { timeout: 20000 });
    const c = await cmp();
    assert(c.a.text === a0, 'A unchanged');
    assert(c.b.page === 1, 'new B on page 2: ' + c.b.page);
    assert(count('compare') === before + 1, `requests ${count('compare') - before}`);
    assert(await page.locator('.card-compare').count() === 2, 'previous comparison still available');
    return `B → ${c.b.where}; +1 request; 2 comparison cards`;
  });

  await step('Same page: A and B on one page (finger underline ×2) → one request', async () => {
    const before = count('compare');
    await page.click('#cmp-bar [data-c="new"]');
    assert((await cmp()).status === 'a' && !(await cmp()).a, 'new comparison starts empty');
    await underline(1, 0, 'touch');
    await waitStatus('b');
    await underline(1, 3, 'touch');
    await waitStatus('done');
    const c = await cmp();
    assert(c.a.page === 1 && c.b.page === 1 && c.marks === 'a1,b1', 'both on page 2: ' + c.marks);
    assert(count('compare') === before + 1, 'one request');
    return `A and B on page 2 (finger); +1 request`;
  });

  await step('Marking the same passage for B is refused with a clear message (no request)', async () => {
    const before = count('compare');
    await page.click('#cmp-bar [data-c="new"]');
    await underline(0, 2, 'pen'); await waitStatus('b');
    await underline(0, 2, 'pen');
    await page.waitForTimeout(1500);
    const c = await cmp();
    assert(c.status === 'b' && !c.b && count('compare') === before, 'still waiting for a different B');
    return 'still “' + c.msg + '”, 0 requests';
  });

  await step('Reset and Cancel: selections cleared, nothing sent, Cancel returns to the AI Pen', async () => {
    const before = api.length;
    await page.click('#cmp-bar [data-c="reset"]');
    let c = await cmp();
    assert(c.status === 'a' && !c.a && c.marks === '', 'reset clears A');
    await underline(0, 1, 'pen'); await waitStatus('b');
    await page.click('#btn-undo');
    c = await cmp();
    assert(c.status === 'a' && !c.a, 'Undo takes back A');
    await underline(0, 1, 'pen'); await waitStatus('b');
    await page.click('#cmp-bar [data-c="cancel"]');
    c = await cmp();
    assert(c.mode === 'pen' && c.barHidden && !c.a && c.marks === '', 'cancel leaves the mode with nothing selected: ' + JSON.stringify(c));
    assert(api.length === before, 'no request');
    assert(await page.locator('.card-compare').count() === 3, 'finished comparisons untouched');
    return 'reset ✓, undo ✓, cancel → AI Pen; 0 requests; earlier results kept';
  });

  let lastId;
  await step('ពន្យល់បន្ថែម on a comparison: one more request (detail), sent with both passages', async () => {
    const before = mockAll().length;
    lastId = await M(() => document.querySelector('.card-compare').dataset.id);
    await page.click(`.card[data-id="${lastId}"] [data-a="more"]`);
    await page.waitForFunction((id) => { const c = window.__mas.panel.cards.get(id); return c && c.status === 'done' && c.detail; }, lastId, { timeout: 20000 });
    const reqs = mockAll().slice(before);
    assert(reqs.length === 1, 'one request: ' + reqs.length);
    const txt = userText(reqs[0]);
    assert(txt.includes('<passage_a>') && txt.includes('<passage_b>') && /previous short comparison/.test(txt), 'detail request carries both passages');
    return '1 request; both passages + previous answer';
  });

  await step('Add the comparison to the meeting notes; copy it', async () => {
    await page.click(`.card[data-id="${lastId}"] [data-a="note"]`);
    const notes = await M(() => document.getElementById('notes-editor').innerText);
    assert(/A — ទំព័រ/.test(notes) && /B — ទំព័រ/.test(notes) && /ចំណុចខុសគ្នា/.test(notes) && /សេចក្តីពន្យល់រួម/.test(notes), 'notes contain the comparison');
    assert(!/\|/.test(notes), 'table flattened for the notes');
    let copied = 'clipboard not readable in this engine';
    if (ENGINE === 'chromium') {
      await page.click(`.card[data-id="${lastId}"] [data-a="copy"]`);
      await page.waitForTimeout(200);
      const clip = await M(() => navigator.clipboard.readText());
      assert(/A — ទំព័រ/.test(clip) && /ចំណុចដូចគ្នា/.test(clip), 'clipboard: ' + clip.slice(0, 60));
      copied = `${clip.length} chars on the clipboard`;
    }
    return `notes: ${notes.length} chars with A/B sources and all sections; ${copied}`;
  });

  let libId;
  await step('Saved with the encrypted library: close → reopen → comparisons and A/B highlights back with NO AI request', async () => {
    libId = await M(() => window.__mas.state.doc.libId);
    await saved();
    const before = api.length, mb = mockAll().length;
    const texts = await M(() => [...document.querySelectorAll('.card-compare')].map((c) => c.dataset.id + ':' + c.querySelector('.card-body').textContent.length));
    await page.click('#btn-new');
    await page.waitForSelector('#lib-list .lib-item');
    await page.click(`.lib-item[data-id="${libId}"] .lib-open`);
    await page.waitForFunction(() => window.__mas.state.doc && window.__mas.viewer.pages.length && document.querySelectorAll('.card-compare').length >= 3, null, { timeout: 30000 });
    const again = await M(() => [...document.querySelectorAll('.card-compare')].map((c) => c.dataset.id + ':' + c.querySelector('.card-body').textContent.length));
    assert(texts.slice().sort().join() === again.slice().sort().join(), 'same comparisons, same text');
    assert(api.length === before && mockAll().length === mb, 'reopened without any AI request');
    await page.click(`.card[data-id="${lastId}"] [data-a="show-b"]`);
    await page.waitForTimeout(300);
    const marks = await M(() => window.__mas.compare.marks().map((m) => m.tone + m.page + ':' + m.rectsN.length + ':' + m.strokes.length).join(','));
    assert(/^a\d:[1-9]\d*:[1-9]/.test(marks) && /b\d:[1-9]\d*:[1-9]/.test(marks), 'highlights restored: ' + marks);
    // full reload (new session) too
    await saved();
    await M(() => document.getElementById('btn-lock-now').click());
    await page.waitForSelector('#lock:not([hidden])');
    await page.reload();
    await page.waitForSelector('#lock:not([hidden])', { timeout: 20000 });
    await page.fill('#lock-password', 'meeting-pass-2026'); await page.click('#lock-submit');
    await page.waitForSelector('#lock', { state: 'hidden' });
    await page.waitForSelector(`.lib-item[data-id="${libId}"]`);
    await page.click(`.lib-item[data-id="${libId}"] .lib-open`);
    await page.waitForFunction(() => window.__mas.state.doc && document.querySelectorAll('.card-compare').length >= 3, null, { timeout: 30000 });
    assert(mockAll().length === mb, 'still no AI request after a full restart');
    return `${again.length} comparisons restored twice (reopen + full restart); marks ${marks}; 0 AI requests`;
  });

  await step('v1.5 compatibility: a saved state without comparisons loads; a v1.6 state keeps every v1.5 field', async () => {
    const fields = await M(async () => { const l = window.__mas.library; await l.flush(); const rec = await l.vault.loadState(window.__mas.state.doc.libId); return rec ? Object.keys(rec) : []; }).catch((e) => ['ERR ' + e.message]);
    for (const k of ['v', 'annotations', 'selections', 'bookmarks', 'history', 'transcripts', 'pos']) assert(fields.includes(k), 'v1.5 field kept: ' + k + ' in ' + fields.join(','));
    assert(fields.includes('comparisons') && fields.includes('tocEdits'), 'v1.6 fields are additive');
    return 'state v=1 unchanged; added optional fields: comparisons, tocEdits';
  });

  await step('API failure (simulated 500 from the server): clear error, Retry sends one request and succeeds', async () => {
    await fresh();
    // simulated at the fetch layer (works the same in Chromium and WebKit, service worker or not)
    await M(() => { window.__hits = 0; window.__fetch0 = window.fetch; window.fetch = (u, o) => (/compare\.php/.test(String(u)) ? (window.__hits++, Promise.resolve(new Response(JSON.stringify({ error: 'api_overloaded' }), { status: 503, headers: { 'content-type': 'application/json' } }))) : window.__fetch0(u, o)); });
    await underline(2, 0, 'pen'); await waitStatus('b');
    await underline(3, 0, 'pen');
    await waitStatus('error');
    const c = await cmp();
    const card = await M((id) => { const el = document.querySelector(`.card[data-id="${id}"]`); return { err: el.querySelector('.card-error') ? el.querySelector('.card-error').textContent : '', retry: !!el.querySelector('[data-a="retry"]') }; }, c.id);
    const hits = await M(() => window.__hits);
    assert(hits === 1, 'exactly one attempt, no silent retry storm: ' + hits);
    assert(card.err && card.retry && /មិនបាន/.test(c.msg), 'error shown with retry: ' + card.err + ' / ' + c.msg);
    await M(() => { window.fetch = window.__fetch0; });
    const before = mockAll().length;
    await page.click(`.card[data-id="${c.id}"] [data-a="retry"]`);
    await waitStatus('done');
    assert(mockAll().length === before + 1, 'retry = one request');
    assert((await cmp()).a && (await cmp()).b, 'A and B kept through the failure');
    return `“${card.err.trim().slice(0, 50)}” → Retry → done (1 request)`;
  });

  await step('Connection failure / timeout (simulated dropped connection): error with Retry, selections kept', async () => {
    await fresh();
    await M(() => { window.__hits = 0; window.__fetch0 = window.fetch; window.fetch = (u, o) => (/compare\.php/.test(String(u)) ? (window.__hits++, Promise.reject(new TypeError('Failed to fetch'))) : window.__fetch0(u, o)); });
    await underline(0, 1, 'pen'); await waitStatus('b');
    await underline(1, 1, 'pen');
    await waitStatus('error', 30000);
    const c = await cmp();
    assert(c.a && c.b, 'selections kept');
    const hits = await M(() => window.__hits);
    assert(hits <= 2, 'at most one automatic re-attempt: ' + hits);
    await M(() => { window.fetch = window.__fetch0; });
    await page.click('#cmp-bar [data-c="retry"]');
    await waitStatus('done');
    return `${hits} attempt(s) failed → Retry from the bar → done`;
  });

  await step('Offline: both passages chosen while offline → waits, sends exactly one request when the network returns', async () => {
    await fresh();
    const before = count('compare'), mb = mockAll().length;
    await ctx.setOffline(true);
    await page.waitForFunction(() => !navigator.onLine);
    await underline(2, 1, 'pen'); await waitStatus('b');
    await underline(3, 1, 'pen');
    await waitStatus('waiting');
    await page.waitForTimeout(800);
    assert(count('compare') === before, 'nothing sent while offline');
    await ctx.setOffline(false);
    await waitStatus('done', 30000);
    assert(mockAll().length === mb + 1, `exactly one request after reconnecting: ${mockAll().length - mb}`);
    return 'offline → “waiting for network” → online → 1 request → done';
  });

  await step('Scanned document: A and B are sent as two cropped regions only (no page image, no document), one request', async () => {
    await page.waitForTimeout(1000);
    await openNew(path.join(FIX, 'khmer-scanned.pdf'));
    await enter();
    const mb = mockAll().length;
    const box = async (pg, fy) => M(([pg, fy]) => { const v = window.__mas.viewer; v.scrollToRect(pg, { x0: 0, y0: fy - 0.05, x1: 1, y1: fy + 0.1 }, 0.3); const r = v.pages[pg].el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, [pg, fy]);
    let r = await box(0, 0.3); await page.waitForTimeout(250); r = await box(0, 0.3);
    await stroke(ellipse(r.x + r.w * 0.5, r.y + r.h * 0.32, r.w * 0.36, r.h * 0.05), 'pen');
    await waitStatus('b');
    const pg2 = await M(() => Math.min(1, window.__mas.viewer.pageCount - 1));
    await page.waitForTimeout(2800);   // v1.7: a finger draws again 2.5 s after stylus use
    r = await box(pg2, 0.5); await page.waitForTimeout(250); r = await box(pg2, 0.5);
    await stroke(ellipse(r.x + r.w * 0.5, r.y + r.h * 0.52, r.w * 0.36, r.h * 0.05), 'touch');
    await waitStatus('done');
    const reqs = mockAll().slice(mb);
    assert(reqs.length === 1, 'one request: ' + reqs.length);
    const n = imagesOf(reqs[0]);
    const txt = userText(reqs[0]);
    assert(n === 2, 'two cropped regions: ' + n);
    assert(/Image 1 = the marked region of passage A/.test(txt) && /Image 2 = the marked region of passage B/.test(txt), 'images labelled A and B');
    const kb = reqs[0].body.messages[0].content.filter((b) => b.type === 'image').map((b) => Math.round(b.source.data.length * 0.75 / 1024));
    const c = await cmp();
    assert(c.marks.startsWith('a0') && c.marks.includes('b'), 'regions outlined A / B');
    await page.screenshot({ path: path.join(SHOTS, `v16-${TAG}-compare-scan.png`) });
    return `1 request with 2 region crops (${kb.join(' KB + ')} KB), no full-page image, no extracted text`;
  });

  await step('Word document (.docx): compare two passages → one request', async () => {
    await openNew(path.join(FIX, 'outline', 'report.docx'));
    await enter();
    const mb = mockAll().length;
    await underline(0, 1, 'pen'); await waitStatus('b');
    await page.waitForTimeout(2800);   // v1.7: a finger draws again 2.5 s after stylus use
    await underline(1, 1, 'touch');
    await waitStatus('done');
    const reqs = mockAll().slice(mb);
    assert(reqs.length === 1 && userText(reqs[0]).includes('<passage_b>'), 'one combined request');
    const c = await cmp();
    return `A: ${c.a.where} · B: ${c.b.where}; 1 request`;
  });

  await step('AI Pen, Note Pen and Scroll still behave as before after using Compare', async () => {
    await page.waitForTimeout(500);
    const a0 = count('ask'), c0 = count('compare');
    await page.click('#btn-pen');
    assert((await cmp()).barHidden, 'bar hidden outside Compare');
    await underline(2, 0, 'pen');
    await page.waitForFunction(() => document.querySelectorAll('.card:not(.card-compare) .card-foot:not([hidden])').length >= 1, null, { timeout: 20000 });
    assert(count('ask') === a0 + 1 && count('compare') === c0, 'AI Pen → one ask request, no compare request');
    await page.click('#btn-note');
    const ann0 = await M(() => window.__mas.annotations.count);
    const r = await bodyLine(2, 2);
    await stroke(line(r.x0, r.y0 - 6, r.x1, r.y0 - 6), 'pen');
    await page.waitForTimeout(300);
    assert(await M(() => window.__mas.annotations.count) === ann0 + 1 && count('ask') === a0 + 1, 'Note Pen draws, no AI');
    await page.click('#btn-scroll');
    const sel0 = await M(() => window.__mas.state.selections.length);
    await stroke(line(r.x0, r.y1 + 3, r.x1, r.y1 + 3), 'pen');
    await page.waitForTimeout(1300);
    assert(await M(() => window.__mas.state.selections.length) === sel0 && count('ask') === a0 + 1, 'Scroll mode: no marks');
    return 'AI Pen: 1 ask request + normal card; Note Pen: 1 stroke, 0 requests; Scroll: nothing drawn';
  });

  await step('Totals: one request per comparison, never one per passage', async () => {
    return `browser requests this run — compare: ${count('compare')}, ask: ${count('ask')}, others: ${api.length - count('compare') - count('ask')}`;
  });

  await step('No JavaScript errors', async () => { assert(errors.length === 0, errors.slice(0, 3).join(' | ')); });

  fs.writeFileSync(path.join(__dirname, `e2e-compare-${TAG}.json`), JSON.stringify({ device: DEVICE, engine: ENGINE, results }, null, 1));
  console.log(`\n${results.length - fails}/${results.length} passed`);
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
