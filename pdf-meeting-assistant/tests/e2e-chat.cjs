// v1.8 — "សួរ AI" (Ask AI) conversation panel and handwritten questions, end-to-end.
// EMULATED: Chromium (Galaxy Tab S4 profile) or WebKit (iPhone / iPad profiles), SYNTHETIC pen and
// finger pointer events (no physical S Pen / Apple Pencil), MOCK Claude API (answers and the
// "handwriting reading" are canned — this suite does NOT measure real handwriting accuracy).
// Requires tests/run-local.sh.
//   node tests/e2e-chat.cjs
//   ENGINE=webkit DEVICE="iPhone 15" PLAYWRIGHT_BROWSERS_PATH=<dir> node tests/e2e-chat.cjs
//   ENGINE=webkit DEVICE="iPad Pro 11 landscape" PLAYWRIGHT_BROWSERS_PATH=<dir> node tests/e2e-chat.cjs
const pw = require('playwright');
const fs = require('fs');
const path = require('path');

const ENGINE = process.env.ENGINE || 'chromium';
const DEVICE = process.env.DEVICE || (ENGINE === 'webkit' ? 'iPhone 15' : 'Galaxy Tab S4 landscape');
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const STORE = process.env.STORE || '/tmp/mas-test-store';
const FIX = path.join(__dirname, 'fixtures');
const SHOTS = path.join(__dirname, '..', 'docs', 'screenshots');
const PHONE = /iPhone|Pixel/.test(DEVICE);
const TAG = PHONE ? 'iphone' : /iPad/.test(DEVICE) ? 'ipad' : 'tablet';
const results = []; let fails = 0;
async function step(name, fn) {
  try { const i = await fn(); results.push({ name, ok: true, info: i || '' }); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); }
  catch (e) { fails++; results.push({ name, ok: false, info: e.message.split('\n')[0] }); console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 6).join(' / ')}`); if (global.__diag) console.log('      state: ' + await global.__diag().catch((x) => x.message)); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const mockAll = () => { const f = path.join(STORE, 'mock.jsonl'); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []; };
const lastMsg = (r) => r.body.messages[r.body.messages.length - 1];
const userText = (r) => lastMsg(r).content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
const imagesOf = (r) => lastMsg(r).content.filter((b) => b.type === 'image').length;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await pw[ENGINE].launch();
  const ctx = await browser.newContext({ ...pw.devices[DEVICE], acceptDownloads: true, ...(ENGINE === 'chromium' ? { permissions: ['clipboard-read', 'clipboard-write'] } : {}) });
  await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b && !window.__noAutoConfirm) b.click(); }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) {} });
  let page = await ctx.newPage();
  const errors = [];
  const api = [];                 // every AI request the browser makes
  const wire = (p) => {
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('request', (r) => { const m = /\/api\/(ask|compare|chat|handwriting|search-ai|search-terms|overview|transcribe)\.php/.exec(r.url()); if (m) api.push({ k: m[1], t: Date.now() }); });
  };
  wire(page);
  const count = (k) => api.filter((x) => !k || x.k === k).length;
  /** The app's own rate limit (12 AI requests a minute) applies to tests too: wait when the next n would exceed it. */
  const pace = async (n = 1) => { for (;;) { const recent = api.filter((x) => Date.now() - x.t < 63000); if (recent.length + n <= 10) return; await sleep(recent[0].t + 63500 - Date.now()); } };
  const M = (fn, arg) => page.evaluate(fn, arg);
  const chat = () => M(() => { const c = window.__mas.chat; const v = c.conv; return { scope: c.scope, kind: c.kind, n: c.requestCount, busy: !!c.busy, mode: c.inputMode, msgs: v ? v.msgs.map((m) => ({ role: m.role, text: m.text || '', scope: m.scope, err: m.error || '', hw: !!m.hw, unc: !!m.uncertain, action: m.action || '', refs: (m.refs || []).length })) : [], general: c.general.length, doc: c.docConvs.length, strokes: c.pad.strokes.length, padH: document.getElementById('hw-pad').offsetHeight, full: c.root.classList.contains('hw-full') }; });
  global.__diag = async () => JSON.stringify({ send: await M(() => { const b = document.getElementById('hw-send'); const r = b.getBoundingClientRect(); const c = window.__mas.chat; return { dis: b.disabled, r: [r.left, r.top, r.width, r.height].map(Math.round), vh: innerHeight, strokes: c.pad.strokes.length, cur: !!c.pad.cur, layout: document.getElementById('workspace').className, dlg: !document.getElementById('dialog').hidden }; }), ...(await chat()), online: await M(() => navigator.onLine), api: api.map((x) => x.k).join(',') });
  const answered = (n) => page.waitForFunction((n) => { const c = window.__mas.chat; return !c.busy && c.conv && c.conv.msgs.filter((m) => m.role === 'assistant' && m.text && !m.error).length >= n; }, n, { timeout: 25000 });
  const idle = () => page.waitForFunction(() => !window.__mas.chat.busy, null, { timeout: 25000 });
  const saved = () => page.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.dirty && !l.saving && !l.chatsDirty; }, null, { timeout: 20000 });
  const openNew = async (file) => {
    const prev = await M(() => (window.__mas && window.__mas.state.doc ? window.__mas.state.doc.docId : null));
    await page.setInputFiles('#file-input', file);
    await page.waitForFunction((prev) => window.__mas && window.__mas.state.doc && window.__mas.state.doc.docId !== prev && window.__mas.viewer.pages.length, prev, { timeout: 60000 });
    await page.waitForFunction(() => window.__mas.indexer.complete, null, { timeout: 120000 });
  };
  const showChat = async () => { await M(() => window.__mas.chat.show()); await page.waitForTimeout(250); };
  const typeQ = async (text) => { await M(() => window.__mas.chat.setInputMode('type')); await page.fill('#chat-text', text); await page.click('#chat-send'); };
  /** Synthetic handwriting in the pad: n loops per line on the given lines (pen or finger). */
  const write = (opts = {}) => M((o) => {
    const el = document.querySelector('.hw-canvas'); const r = el.getBoundingClientRect();
    const type = o.type || 'pen', size = o.size || (type === 'touch' ? 22 : 1);
    const ev = (t, x, y, p) => el.dispatchEvent(new PointerEvent(t, { pointerType: type, pointerId: o.id || 5, isPrimary: true, clientX: x, clientY: y, button: 0, buttons: t === 'pointerup' ? 0 : 1, width: size, height: size, pressure: p, bubbles: true, cancelable: true }));
    const lines = o.lines || [0.3];
    for (const ly of lines) for (let s = 0; s < (o.n || 4); s++) {
      const x0 = r.left + 26 + s * Math.min(58, (r.width - 70) / (o.n || 4)), y0 = (o.abs ? r.top + ly : r.top + r.height * ly);
      ev('pointerdown', x0, y0, 0.3);
      for (let i = 1; i < 36; i++) ev('pointermove', x0 + 15 * Math.sin(i / 4) + i * 0.7, y0 + 16 * Math.cos(i / 5) - 16, type === 'pen' ? 0.25 + 0.5 * Math.abs(Math.sin(i / 9)) : 0.5);
      ev('pointerup', x0 + 26, y0, 0);
    }
  }, opts);
  /** Engine-independent fault injection: answer a given API path with a fixed status/body (WebKit's service worker hides requests from page.route). */
  const fake = (name, status, body) => M(([name, status, body]) => { if (!window.__realFetch) window.__realFetch = window.fetch.bind(window); window.fetch = (u, o) => (String(u).includes(name) ? Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })) : window.__realFetch(u, o)); }, [name, status, body]);
  const unfake = () => M(() => { if (window.__realFetch) window.fetch = window.__realFetch; });
  const hwMode = async () => { await page.click('.chat-mode [data-m="hw"]'); await page.waitForTimeout(250); };
  const unlock = async () => { await page.fill('#lock-password', 'meeting-pass-2026'); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' }); };
  const stroke = (pts, type = 'pen', id = 3) => M(([pts, type, id]) => { const el = document.getElementById('viewer'); const ev = (t, [x, y], b) => el.dispatchEvent(new PointerEvent(t, { pointerType: type, pointerId: id, isPrimary: true, clientX: x, clientY: y, buttons: b, width: 1, height: 1, pressure: b ? 0.5 : 0, bubbles: true, cancelable: true })); ev('pointerdown', pts[0], 1); pts.slice(1).forEach((p) => ev('pointermove', p, 1)); ev('pointerup', pts[pts.length - 1], 0); }, [pts, type, id]);
  const line = (x0, y0, x1, y1) => Array.from({ length: 25 }, (_, i) => [x0 + (x1 - x0) * i / 24, y0 + (y1 - y0) * i / 24]);
  const bodyLine = (pg, n) => M(async ([pg, n]) => {
    const v = window.__mas.viewer; const m = await v.getTextModel(pg);
    const l = m.lines.filter((x) => x.text.length > 45)[n]; const p = v.pages[pg];
    v.scrollToRect(pg, { x0: 0, y0: Math.max(0, l.y0 / m.hPts - 0.02), x1: 1, y1: l.y1 / m.hPts }, 0.45);
    await new Promise((r) => setTimeout(r, 250));
    const r = p.el.getBoundingClientRect();
    return { x0: r.left + l.x0 / m.wPts * r.width, x1: r.left + l.x1 / m.wPts * r.width, y0: r.top + l.y0 / m.hPts * r.height, y1: r.top + l.y1 / m.hPts * r.height, text: l.text };
  }, [pg, n]);
  const underline = async (pg, n) => { const r = await bodyLine(pg, n); await stroke(line(r.x0 + 2, r.y1 + 2, r.x1 - 2, r.y1 + 2)); return r; };
  const docView = async () => { if (PHONE) { await M(() => { const b = document.getElementById('tab-answers'); if (b) b.click(); }); await M(() => { if (window.__mas.viewer && document.getElementById('viewer').getBoundingClientRect().height < 200) document.getElementById('panel-collapse') && document.getElementById('panel-collapse').click(); }); await page.waitForTimeout(200); } };

  // ------------------------------------------------------------------ without a document
  await step(`[${DEVICE}] Sign in; «សួរ AI» opens from the home screen with no document; only "General question" is available`, async () => {
    await page.goto(BASE); await unlock();
    await page.click('#lib-enable'); await page.waitForSelector('#lib:not([hidden])');
    const toolbar = await M(() => [...document.querySelectorAll('#topbar button, .topbar button')].filter((b) => b.getBoundingClientRect().width > 0).length);
    await page.click('#home-chat');
    await page.waitForSelector('#chat:not([hidden])');
    const st = await M(() => [...document.querySelectorAll('#chat-scope button')].map((b) => ({ s: b.dataset.s, dis: b.disabled, on: b.getAttribute('aria-checked') })));
    assert(st.find((x) => x.s === 'general').on === 'true' && st.filter((x) => x.s !== 'general').every((x) => x.dis), 'scopes without a document: ' + JSON.stringify(st));
    assert(/សួរ AI/.test(await page.textContent('#tab-chat')), 'tab label');
    assert(/វាយអក្សរ/.test(await page.textContent('.chat-mode [data-m="type"]')) && /សរសេរដោយដៃ/.test(await page.textContent('.chat-mode [data-m="hw"]')), 'input mode labels');
    return `visible toolbar buttons ${toolbar}; scopes ${st.map((x) => x.s + (x.dis ? '(off)' : '')).join(' ')}`;
  });

  await step('Typing, editing and clearing a question sends nothing (0 AI requests)', async () => {
    const n0 = mockAll().length;
    await page.fill('#chat-text', 'តើអនុក្រឹត្យ'); await page.fill('#chat-text', ''); await page.fill('#chat-text', 'What is a sub-decree');
    await page.waitForTimeout(1200);
    await page.fill('#chat-text', '');
    assert(count() === 0 && mockAll().length === n0, 'requests while typing: ' + count());
    return '0 requests';
  });

  await step('Typed Khmer general question → answer; the request carries no document content', async () => {
    const n0 = mockAll().length;
    await pace(); await typeQ('តើអនុក្រឹត្យ និងប្រកាស ខុសគ្នាដូចម្តេច?'); await answered(1);
    const c = await chat();
    assert(c.msgs.length === 2 && /ចម្លើយទី 1/.test(c.msgs[1].text), 'answer shown: ' + JSON.stringify(c.msgs));
    const reqs = mockAll().slice(n0);
    assert(reqs.length === 1 && count('chat') === 1, 'exactly one request');
    const txt = userText(reqs[0]);
    assert(/<scope>general<\/scope>/.test(txt) && !/<passages>|<document_title>|<outline>/.test(txt), 'general request has no document blocks');
    assert(/ខុសគ្នាដូចម្តេច/.test(txt), 'question sent');
    assert(JSON.stringify(reqs[0].body.system).includes('សួរ AI'), 'conversation system prompt');
    assert(!/sk-test-mock/.test(await page.content()), 'API key not in the page');
    await page.screenshot({ path: path.join(SHOTS, `v18-${TAG}-chat-general.png`) });
    return `1 request; ${reqs[0].body.messages.length} message(s)`;
  });

  await step('English follow-up question: earlier turns are sent as short history, answer continues the conversation', async () => {
    const n0 = mockAll().length;
    await pace(); await typeQ('Please give one example of each.'); await answered(2);
    const r = mockAll().slice(n0)[0];
    assert(r.body.messages.length === 3 && r.body.messages[0].role === 'user' && r.body.messages[1].role === 'assistant', 'history: ' + r.body.messages.map((m) => m.role).join(','));
    assert(/ខុសគ្នាដូចម្តេច/.test(JSON.stringify(r.body.messages[0])) && /one example/.test(userText(r)), 'history + new question');
    const c = await chat();
    assert(/ចម្លើយទី 2/.test(c.msgs[3].text), 'second answer');
    return 'messages sent: user, assistant, user';
  });

  // ------------------------------------------------------------------ handwriting
  await step('Handwrite mode: a finger writes when no stylus is in use (auto); writing sends nothing', async () => {
    const n = count();
    await hwMode();
    const box = await page.locator('#hw-pad').boundingBox();
    assert(box.height >= 150 && box.width >= 240, `writing area ${Math.round(box.width)}×${Math.round(box.height)}`);
    await write({ type: 'touch', n: 3, id: 21 });
    let c = await chat();
    assert(c.strokes === 3, 'finger strokes: ' + c.strokes);
    await page.click('#hw-clear');
    assert((await chat()).strokes === 0, 'cleared');
    await page.click('#hw-undo');
    assert((await chat()).strokes === 3, 'undo brings the cleared writing back');
    await page.click('#hw-clear');
    assert(count() === n, 'no request');
    return `pad ${Math.round(box.width)}×${Math.round(box.height)} px; 3 finger strokes; clear + undo`;
  });

  await step('Pen writing (synthetic S Pen / Pencil events): smooth pressure ink, undo, redo, eraser — still 0 requests', async () => {
    const n = count(), m0 = mockAll().length;
    await write({ n: 5 });
    let c = await chat();
    const s0 = c.strokes;
    assert(s0 === 5, 'pen strokes: ' + s0);
    const ink = await M(() => { const s = window.__mas.chat.pad.strokes[0]; return { pts: s.pts.length, widths: new Set(s.pts.map((p) => (p.w || 0).toFixed(2))).size }; });
    assert(ink.pts > 10 && ink.widths > 2, 'pressure-sensitive width varies: ' + JSON.stringify(ink));
    await page.click('#hw-undo'); assert((await chat()).strokes === 4, 'undo');
    await page.click('#hw-redo'); assert((await chat()).strokes === 5, 'redo');
    await page.click('#hw-eraser');
    // drag the eraser across the first loop
    await M(() => { const el = document.querySelector('.hw-canvas'); const r = el.getBoundingClientRect(); const ev = (t, x, y) => el.dispatchEvent(new PointerEvent(t, { pointerType: 'pen', pointerId: 6, isPrimary: true, clientX: x, clientY: y, button: 0, buttons: t === 'pointerup' ? 0 : 1, pressure: 0.5, bubbles: true, cancelable: true })); const y = r.top + r.height * 0.3 - 16; ev('pointerdown', r.left + 10, y); for (let i = 0; i <= 12; i++) ev('pointermove', r.left + 10 + i * 5, y + (i % 2) * 14); ev('pointerup', r.left + 70, y); });
    c = await chat();
    assert(c.strokes < 5, 'eraser removed ink: ' + c.strokes);
    await page.click('#hw-undo'); assert((await chat()).strokes === 5, 'undo restores erased ink');
    await page.click('#hw-eraser');
    await page.waitForTimeout(1500);
    assert(count() === n && mockAll().length === m0, 'no AI request while writing, erasing, undoing');
    return `5 strokes, ${ink.pts} points in the first, ${ink.widths} distinct widths; 0 requests`;
  });

  await step('Palm rejection in the writing area: a resting hand while the stylus is in use leaves no ink', async () => {
    const before = (await chat()).strokes;
    // "the stylus is in use" lasts 2.5 s after the pen was last seen (PALM_LEVELS.normal.navOnlyMs); on a loaded CI
    // runner the previous step can end longer ago than that, after which fingers may draw again (by design). So the pen
    // hovers over the pad first (no ink) and the touches follow 0.9 s later — past the 0.7 s grace period, inside the
    // stylus-in-use window — which is the situation this step is about.
    await M(() => new Promise((res) => {
      const el = document.querySelector('.hw-canvas'); const r = el.getBoundingClientRect();
      el.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'pen', pointerId: 5, isPrimary: true, clientX: r.left + 40, clientY: r.top + 20, buttons: 0, pressure: 0, bubbles: true }));
      setTimeout(res, 900);
    }));
    await write({ type: 'touch', n: 1, size: 64, id: 31, lines: [0.7] });          // wide contact while the stylus is in use
    await write({ type: 'touch', n: 1, size: 20, id: 32, lines: [0.7] });          // small touch while the stylus is in use → not ink
    const after = (await chat()).strokes;
    assert(after === before, `palm/finger ink while the pen is in use: ${after - before}`);
    return 'wide contact and stray finger ignored';
  });

  await step('Several lines: the writing area grows near the bottom edge, can be resized, and full-screen writing keeps the ink', async () => {
    const h0 = (await chat()).padH;
    await write({ n: 3, lines: [h0 - 20], abs: true });
    let c = await chat();
    assert(c.padH > h0, `pad grew (${h0} → ${c.padH})`);
    assert(c.strokes === 8, 'strokes kept: ' + c.strokes);
    await page.click('#hw-full'); await page.waitForTimeout(300);
    c = await chat();
    const vp = page.viewportSize();
    assert(c.full && c.padH > vp.height * 0.55, `full-screen pad ${c.padH} of ${vp.height}`);
    assert(c.strokes === 8, 'ink kept in full screen');
    const btn = await M(() => ['hw-send', 'hw-convert', 'hw-undo', 'hw-clear', 'hw-full'].map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return r.width > 30 && r.height >= 40 && r.bottom <= window.innerHeight + 1 && r.right <= window.innerWidth + 1; }));
    assert(btn.every(Boolean), 'full-screen controls reachable: ' + btn);
    await write({ n: 2, lines: [0.8] });
    await page.screenshot({ path: path.join(SHOTS, `v18-${TAG}-handwriting-full.png`) });
    await page.click('#hw-full'); await page.waitForTimeout(300);
    c = await chat();
    assert(!c.full && c.strokes === 10, 'back from full screen with all ink');
    return `auto-grow ${h0}→${c.padH} px; full-screen; 10 strokes kept`;
  });

  await step('Workflow B — «បម្លែងជាអក្សរ»: ONE reading request, editable text, unclear words flagged, nothing answered yet', async () => {
    const n0 = mockAll().length, a0 = count();
    await pace(); await page.click('#hw-convert');
    await page.waitForFunction(() => document.getElementById('chat-text').value.length > 5 && !document.getElementById('chat-type').hidden, null, { timeout: 20000 });
    const val = await page.inputValue('#chat-text');
    assert(/របាយការណ៍/.test(val) && /\[\?\]/.test(val), 'recognised text with the unclear mark: ' + val);
    const warn = await M(() => { const e = document.getElementById('chat-unc'); return { hidden: e.hidden, cls: e.className, text: e.textContent }; });
    assert(!warn.hidden && /warn/.test(warn.cls) && warn.text.length > 10, 'uncertainty warning shown: ' + JSON.stringify(warn));
    const reqs = mockAll().slice(n0);
    assert(reqs.length === 1 && count('handwriting') === 1 && count() === a0 + 1, 'exactly one request (the reading)');
    assert(reqs[0].body.messages[0].content.some((b) => b.type === 'image'), 'the handwriting image was sent');
    assert(/never guess|do not guess|not invent|Never invent|\[\?\]/i.test(JSON.stringify(reqs[0].body.system)), 'reading prompt forbids guessing');
    assert((await chat()).msgs.length === 4, 'no question was submitted by converting');
    return `text “${val}”; warning “${warn.text.slice(0, 40)}…”`;
  });

  await step('Workflow B — correct the text, then send: the corrected text is the question (no image, 1 request)', async () => {
    const n0 = mockAll().length;
    await page.fill('#chat-text', 'តើរបាយការណ៍ត្រូវដាក់ជូននៅពេលណា?');
    await pace(); await page.click('#chat-send'); await answered(3);
    const r = mockAll().slice(n0);
    assert(r.length === 1 && imagesOf(r[0]) === 0 && /ដាក់ជូននៅពេលណា\?/.test(userText(r[0])), 'corrected text sent without an image');
    const c = await chat();
    assert(c.msgs[4].text === 'តើរបាយការណ៍ត្រូវដាក់ជូននៅពេលណា?' && !c.msgs[4].hw, 'user bubble is the corrected text');
    return '1 request, text only';
  });

  await step('Workflow A — «ផ្ញើសំណួរ»: handwriting read AND answered in ONE request; the reading is shown and flagged as unclear', async () => {
    const n0 = mockAll().length, a0 = count();
    await hwMode(); await page.waitForTimeout(2900);
    await write({ n: 5 });
    assert(count() === a0, 'nothing sent before Send is pressed');
    await pace(); await page.click('#hw-send'); await answered(4);
    const r = mockAll().slice(n0);
    assert(r.length === 1 && count() === a0 + 1 && api[api.length - 1].k === 'chat', `one request (${r.length})`);
    assert(imagesOf(r[0]) === 1 && /handwritten question/.test(userText(r[0])), 'image + handwriting note');
    const c = await chat();
    const u = c.msgs[6], a = c.msgs[7];
    assert(u.hw && /របាយការណ៍ត្រូវដាក់ជូន\[\?\]/.test(u.text) && u.unc, 'reading in the question bubble, flagged: ' + JSON.stringify(u));
    assert(!/សំណួរដែលអានបាន/.test(a.text) && /ចម្លើយទី/.test(a.text), 'reading line removed from the answer: ' + a.text.slice(0, 60));
    const dom = await M(() => { const m = [...document.querySelectorAll('.chat-msg.user')].pop(); return { img: !!m.querySelector('img.chat-hwimg'), unc: (m.querySelector('.chat-read small') || {}).textContent || '' }; });
    assert(dom.img && /មិនច្បាស់/.test(dom.unc), 'thumbnail + "unclear" notice: ' + JSON.stringify(dom));
    assert(c.strokes === 0, 'pad cleared after sending');
    await page.screenshot({ path: path.join(SHOTS, `v18-${TAG}-handwritten-answer.png`) });
    return '1 request with 1 image; reading shown with the unclear-word notice';
  });

  await step('Unreadable handwriting: the user is told, nothing is invented, the ink stays for another try', async () => {
    await write({ n: 2 });
    await fake('api/handwriting.php', 200, { readable: false, text: '', uncertain: [], language: 'km' });
    await page.click('#hw-convert');
    await page.waitForFunction(() => /អានអក្សរដៃមិនច្បាស់/.test(document.body.innerText), null, { timeout: 8000 });
    await unfake();
    const c = await chat();
    assert(c.strokes === 2 && c.mode === 'hw' && (await page.inputValue('#chat-text')) === '', 'ink kept, no text invented');
    await page.click('#hw-clear');
    return 'message shown; ink kept; text box empty';
  });

  // ------------------------------------------------------------------ with a document
  let docTitle = '';
  await step('Open a Khmer document: "Current document" becomes available; the general conversation stays separate', async () => {
    if (PHONE) await M(() => { const b = document.getElementById('tab-answers'); b && b.click(); });
    await saved();
    await openNew(path.join(FIX, 'outline', 'guideline.pdf'));
    await saved();
    docTitle = await M(() => window.__mas.state.doc.title);
    await showChat();
    await M(() => window.__mas.chat.setScope('document'));
    const c = await chat();
    assert(c.scope === 'document' && c.msgs.length === 0 && c.general === 1 && c.doc === 0, 'document conversation is new and separate: ' + JSON.stringify({ scope: c.scope, msgs: c.msgs.length, g: c.general, d: c.doc }));
    const dis = await M(() => [...document.querySelectorAll('#chat-scope button')].map((b) => b.dataset.s + ':' + b.disabled).join(' '));
    assert(/document:false/.test(dis) && /selection:true/.test(dis), 'scopes: ' + dis);
    return dis;
  });

  await step('Document question asks for consent first; declining sends nothing', async () => {
    const n0 = mockAll().length, a0 = count();
    await typeQ('តើក្រសួងត្រូវរាយការណ៍នៅពេលណា?');
    await page.waitForSelector('#dialog:not([hidden])', { timeout: 5000 });
    const txt = await M(() => document.getElementById('dialog').innerText);
    assert(/Claude|Anthropic|AI/.test(txt), 'consent text: ' + txt.slice(0, 80));
    await page.click('#dialog-cancel');
    await idle(); await page.waitForTimeout(500);
    assert(count() === a0 && mockAll().length === n0, 'nothing sent after declining');
    assert((await chat()).msgs.length === 0, 'no dangling message');
    return 'declined → 0 requests';
  });

  let docReq = null;
  await step('Document question (consent given): relevant passages are retrieved ON THE DEVICE and only those are sent — not the whole document', async () => {
    const n0 = mockAll().length;
    await typeQ('តើក្រសួងត្រូវរាយការណ៍នៅពេលណា?');
    await page.waitForSelector('#dialog:not([hidden])', { timeout: 5000 });
    await page.click('#dialog-ok');
    await pace(); await answered(1);
    const r = mockAll().slice(n0);
    assert(r.length === 1, 'one request (retrieval is local): ' + r.length);
    docReq = r[0];
    const txt = userText(docReq);
    const ids = [...txt.matchAll(/^\[(\d+)\] \(/gm)].map((m) => +m[1]);
    assert(/<scope>document<\/scope>/.test(txt) && ids.length >= 2 && ids.length <= 8, 'passages sent: ' + ids);
    assert(/<document_title>/.test(txt) && /<outline>/.test(txt), 'title and outline for orientation');
    const full = await M(() => [...window.__mas.indexer.idx.paras.values()].map((p) => p.text).join('').length);
    const sent = txt.length;
    assert(/ទំព័រ/.test(txt), 'passage labels carry the page');
    return `${ids.length} passages, ${sent} chars sent; document has ${full} chars of text; consent asked once`;
  });

  await step('References: only passages that were really sent become clickable; an invented number is dropped; general knowledge is marked', async () => {
    const info = await M(() => { const m = [...document.querySelectorAll('.chat-msg.assistant')].pop(); return { cites: [...m.querySelectorAll('.chat-cite')].map((b) => b.textContent + '|' + b.title), text: m.querySelector('.chat-body').innerText, html: m.querySelector('.chat-body').innerHTML }; });
    assert(info.cites.length === 2, 'two reference chips: ' + info.cites);
    assert(!/99/.test(info.text), 'invented [99] not shown: ' + info.text);
    assert(info.cites.every((c) => /ទំព័រ/.test(c)), 'chips show the page: ' + info.cites);
    assert(/ចំណេះដឹងទូទៅ \(មិនមែនពីឯកសារ\)/.test(info.text) && /<strong>|<b>/.test(info.html), 'general-knowledge paragraph is labelled');
    const want = await M(() => { const c = window.__mas.chat.conv; const a = c.msgs[c.msgs.length - 1]; return a.refs[1]; });
    await page.click('.chat-msg.assistant:last-of-type .chat-cite >> nth=1');
    await page.waitForTimeout(700);
    const nav = await M(() => { const i = window.__mas.input; return { hl: i.searchHighlight && i.searchHighlight.page, cur: window.__mas.viewer.currentPage !== undefined ? window.__mas.viewer.currentPage : null }; });
    assert(nav.hl === want.page, `reference navigates to page ${want.page + 1} (highlight on ${nav.hl})`);
    const vis = await M((pg) => { const r = window.__mas.viewer.pages[pg].el.getBoundingClientRect(); return r.bottom > 0 && r.top < window.innerHeight; }, want.page);
    assert(vis, 'the supporting page is on screen');
    if (!PHONE) await page.screenshot({ path: path.join(SHOTS, `v18-${TAG}-chat-document.png`) });
    await showChat();
    return `chips: ${info.cites.map((c) => c.split('|')[0]).join(', ')}; [99] dropped; tap → page ${want.page + 1}`;
  });

  await step('Handwritten question about the document: read first, then local retrieval with the read text (2 requests, no image in the second)', async () => {
    const n0 = mockAll().length, a0 = count();
    await hwMode(); await page.waitForTimeout(300);
    await write({ n: 4 });
    await pace(2); await page.click('#hw-send'); await answered(2);
    const r = mockAll().slice(n0);
    assert(r.length === 2 && count() === a0 + 2, 'two requests: ' + r.length);
    assert(r[0].body.messages[0].content.some((b) => b.type === 'image') && imagesOf(r[1]) === 0, 'image only in the reading request');
    assert(/របាយការណ៍ត្រូវដាក់ជូន/.test(userText(r[1])) && /<passages>\n\[1\]/.test(userText(r[1])), 'read text + retrieved passages in the answer request');
    const c = await chat();
    assert(c.msgs[2].hw && c.msgs[2].unc && c.msgs[3].refs >= 2, 'bubble flagged; refs kept');
    await M(() => window.__mas.chat.setInputMode('type'));
    return 'reading → retrieval → answer';
  });

  let selText = '';
  await step('Selected passage: «សួរបន្ត» on an answer card continues with that passage — no need to mark it again', async () => {
    await docView();
    await M(() => { if (window.__mas.input.mode !== 'pen') document.getElementById('btn-pen').click(); });
    const cards0 = await M(() => window.__mas.panel.cards.size);
    await page.waitForTimeout(2900);
    await pace(); const ln = await underline(0, 2);
    selText = ln.text;
    await page.waitForFunction((n) => window.__mas.panel.cards.size > n && [...window.__mas.panel.cards.values()].pop().status === 'done', cards0, { timeout: 25000 });
    const n0 = mockAll().length;
    await M(() => { const c = [...window.__mas.panel.cards.values()].pop(); c.el.querySelector('[data-a="ask"]').click(); });
    await page.waitForTimeout(400);
    let c = await chat();
    assert(c.scope === 'selection', 'scope switched to the selected passage: ' + c.scope);
    const ctxLine = await page.textContent('#chat-context');
    assert(ctxLine.includes(selText.slice(0, 12)), 'context line shows the passage: ' + ctxLine.slice(0, 80));
    assert(mockAll().length === n0, 'opening the conversation costs nothing');
    await pace(); await typeQ('តើចំណុចនេះមានន័យយ៉ាងណាសម្រាប់មន្ទីរ?'); await answered(3);
    const r = mockAll().slice(n0);
    const txt = userText(r[0]);
    const ids = [...txt.matchAll(/^\[(\d+)\] \(/gm)].map((m) => +m[1]);
    assert(r.length === 1 && /<scope>selection<\/scope>/.test(txt) && ids.length === 1, 'exactly the selected passage: ' + ids);
    assert(txt.includes(selText.slice(0, 20)), 'selected text sent');
    assert(!/<outline>/.test(txt), 'no outline for a selected passage');
    // follow-up without selecting again
    const n1 = mockAll().length;
    await pace(); await typeQ('And what is the deadline?'); await answered(4);
    const t2 = userText(mockAll().slice(n1)[0]);
    assert(t2.includes(selText.slice(0, 20)) && mockAll().slice(n1)[0].body.messages.length >= 3, 'follow-up keeps the passage and the history');
    return `passage “${selText.slice(0, 24)}…” sent as [1]; follow-up reused it`;
  });

  await step('Quick actions: សង្ខេប · ពន្យល់បន្ថែម · ផ្តល់ឧទាហរណ៍ · រៀបចំចម្លើយសម្រាប់អង្គប្រជុំ (one tap, one request)', async () => {
    const labels = await M(() => [...document.querySelectorAll('#chat-quick button')].filter((b) => !b.hidden).map((b) => b.textContent.trim()));
    for (const l of ['សង្ខេប', 'ពន្យល់បន្ថែម', 'ផ្តល់ឧទាហរណ៍', 'រៀបចំចម្លើយសម្រាប់អង្គប្រជុំ']) assert(labels.includes(l), `quick action ${l}: ${labels}`);
    assert(!labels.includes('ប្រៀបធៀប'), 'Compare is offered only when two passages are in play');
    const n0 = mockAll().length;
    await pace(); await page.click('#chat-quick [data-q="meeting"]'); await answered(5);
    const r = mockAll().slice(n0);
    assert(r.length === 1 && /prepare a short verbal response/i.test(userText(r[0])), 'meeting action instruction');
    const c = await chat();
    const a = c.msgs[c.msgs.length - 1], u = c.msgs[c.msgs.length - 2];
    assert(u.action === 'meeting' && /អង្គប្រជុំ/.test(a.text), 'meeting-ready answer');
    return labels.join(' · ');
  });

  await step('Compared passages: «សួរបន្ត» on the comparison card sends A and B; «ប្រៀបធៀប» appears', async () => {
    await docView();
    await page.click('#btn-compare');
    await page.waitForTimeout(2900);
    await underline(0, 1); await page.waitForFunction(() => window.__mas.compare.status === 'b', null, { timeout: 10000 });
    await pace(); await underline(1, 1);
    await page.waitForFunction(() => window.__mas.compare.status === 'done', null, { timeout: 30000 });
    const n0 = mockAll().length;
    await M(() => { const c = window.__mas.compare; const card = window.__mas.panel.cards.get(c.shown || c.cur.id); card.el.querySelector('[data-a="ask"]').click(); });
    await page.waitForTimeout(400);
    const labels = await M(() => [...document.querySelectorAll('#chat-quick button')].filter((b) => !b.hidden).map((b) => b.dataset.q));
    assert(labels.includes('compare'), 'compare action offered: ' + labels);
    await pace(); await typeQ('តើខ្លឹមសារទាំងពីរនេះផ្ទុយគ្នាទេ?'); await idle();
    const txt = userText(mockAll().slice(n0)[0]);
    const lab = [...txt.matchAll(/^\[(\d+)\] \(([^)]*)\)/gm)].map((m) => m[1] + ':' + m[2].slice(0, 3));
    assert(lab.length === 2 && /^1:A/.test(lab[0]) && /^2:B/.test(lab[1]), 'A and B sent as [1] and [2]: ' + lab);
    const cites = await M(() => [...[...document.querySelectorAll('.chat-msg.assistant')].pop().querySelectorAll('.chat-cite')].map((b) => b.textContent));
    assert(cites.length === 2 && /A/.test(cites[0]) && /B/.test(cites[1]), 'references name A and B: ' + cites);
    await M(() => { if (window.__mas.input.mode === 'compare') document.getElementById('btn-pen').click(); });
    return 'passages ' + lab.join(', ');
  });

  await step('General question while a document is open: no document title, passage or outline leaves the device', async () => {
    await showChat();
    await M(() => window.__mas.chat.setScope('general'));
    let c = await chat();
    assert(c.kind === 'general' && c.msgs.length === 8, 'back in the general conversation with its history: ' + c.msgs.length);
    const n0 = mockAll().length;
    await pace(); await typeQ('តើ «សេចក្តីសម្រេច» ជាអ្វី?'); await answered(5);
    const r = mockAll().slice(n0)[0];
    const all = JSON.stringify(r.body.messages);
    assert(!/<passages>|<document_title>|<outline>/.test(all), 'no document blocks');
    assert(!all.includes(selText.slice(0, 20)) && !(docTitle && docTitle.length > 6 && all.includes(docTitle)), 'no document text or title');
    return 'request contains only the conversation';
  });

  await step('Copy an answer and add it to the meeting notes (no AI request)', async () => {
    const a0 = count();
    await page.click('.chat-msg.assistant:last-of-type [data-a="note"]');
    await page.waitForTimeout(300);
    const notes = await M(() => (document.getElementById('notes-editor') || document.querySelector('.notes [contenteditable]')).innerText);
    assert(/សេចក្តីសម្រេច/.test(notes) && /ចម្លើយទី/.test(notes), 'question and answer in the notes: ' + notes.slice(-120));
    let clip = 'n/a';
    if (ENGINE === 'chromium') { await page.click('.chat-msg.assistant:last-of-type [data-a="copy"]'); await page.waitForTimeout(200); clip = await M(() => navigator.clipboard.readText()); assert(/ចម្លើយទី/.test(clip), 'clipboard: ' + clip.slice(0, 40)); }
    assert(count() === a0, 'no request');
    return `notes updated; clipboard ${clip === 'n/a' ? 'not readable in WebKit automation' : 'ok'}`;
  });

  // ------------------------------------------------------------------ failures
  await step('Offline: a typed question is kept with a clear message and nothing is sent; Retry works when the internet returns', async () => {
    const a0 = count();
    await ctx.setOffline(true);
    await typeQ('តើ «ប្រកាស» ចុះហត្ថលេខាដោយអ្នកណា?'); await idle();
    let c = await chat();
    const last = c.msgs[c.msgs.length - 1];
    assert(last.err === 'offline' && c.msgs[c.msgs.length - 2].text.includes('ប្រកាស'), 'offline bubble, question kept');
    assert(count() === a0, 'no request while offline');
    assert(/គ្មានអ៊ីនធឺណិត/.test(await page.textContent('.chat-msg.err')), 'Khmer offline message');
    // handwriting offline: the ink is not lost
    await hwMode(); await page.waitForTimeout(200); await write({ type: ENGINE === 'webkit' ? 'pen' : 'pen', n: 2 });
    try { await page.click('#hw-send', { timeout: 8000 }); } catch (e) { await ctx.setOffline(false); throw e; }
    await page.waitForTimeout(400);
    c = await chat();
    assert(c.strokes === 2 && count() === a0, 'handwriting kept offline, nothing sent');
    await page.click('#hw-clear'); await M(() => window.__mas.chat.setInputMode('type'));
    await ctx.setOffline(false); await page.waitForTimeout(300);
    await pace(); await page.click('.chat-msg.err [data-a="retry"]'); await answered(6);
    c = await chat();
    assert(!c.msgs.some((m) => m.err), 'answer after retry');
    return 'offline → kept → retry → answered';
  });

  await step('API failures: server error and rate limit show a Khmer message with Retry; Stop keeps what has arrived; no half-saved answers', async () => {
    await fake('api/chat.php', 502, { error: 'api_error' });
    await typeQ('សំណួរសាកល្បងទី១'); await idle();
    let c = await chat();
    assert(c.msgs[c.msgs.length - 1].err === 'api_error', 'server error surfaced: ' + JSON.stringify(c.msgs[c.msgs.length - 1]));
    assert(await page.locator('.chat-msg.err [data-a="retry"]').count() === 1, 'retry offered');
    await unfake();
    await fake('api/chat.php', 429, { error: 'rate_minute' });
    await page.click('.chat-msg.err [data-a="retry"]'); await idle();
    c = await chat();
    assert(/rate/.test(c.msgs[c.msgs.length - 1].err), 'rate limit surfaced: ' + c.msgs[c.msgs.length - 1].err);
    const msg = await page.textContent('.chat-msg.err');
    assert(/[ក-៿]{4}/.test(msg), 'Khmer error text: ' + msg.slice(0, 60));
    await unfake();
    const stored = await M(() => window.__mas.chat.serializeGeneral().pop().msgs.length);
    assert(stored === 12, 'failed turns are not stored: ' + stored);
    // The simulated answer normally streams in ~160 ms, too short to press Stop reliably under load (WebKit
    // polls less often): this one answer is streamed slowly (mock 'slow' mode, 3 s per piece) so Stop really
    // lands in the middle. The checks themselves are unchanged.
    const MODE = path.join(STORE, 'mock.json.mode');
    fs.writeFileSync(MODE, 'slow');
    await pace(); await page.click('.chat-msg.err [data-a="retry"]');
    await page.waitForFunction(() => { const c = window.__mas.chat; const m = c.conv.msgs[c.conv.msgs.length - 1]; return c.busy && m.text && m.text.length > 8; }, null, { timeout: 15000 })
      .catch(async (e) => { try { fs.unlinkSync(MODE); } catch (_) { /* gone */ } throw new Error('streaming answer did not start: ' + JSON.stringify(await M(() => { const c = window.__mas.chat; const m = c.conv.msgs[c.conv.msgs.length - 1]; return { busy: !!c.busy, role: m.role, len: (m.text || '').length, err: m.error || '' }; })) + ' api: ' + api.slice(-4).map((x) => x.k + '@' + (Date.now() - x.t)).join(',')); });
    try { fs.unlinkSync(MODE); } catch (_) { /* gone */ }
    await page.click('#chat-send');                                   // now the Stop button
    await idle();
    c = await chat();
    const lastA = c.msgs[c.msgs.length - 1];
    assert(lastA.role === 'assistant' && lastA.text.length > 8 && !lastA.err, 'partial answer kept after Stop');
    return '502 → message + retry; 429 → message; Stop keeps the partial answer';
  });

  // ------------------------------------------------------------------ saving
  let before = null;
  await step('Conversations are saved in the encrypted library: general ones with the app, document ones with the document', async () => {
    await saved();
    before = await M(() => ({ g: window.__mas.chat.serializeGeneral(), d: window.__mas.chat.serializeDoc(), lib: window.__mas.state.doc.libId }));
    assert(before.g.length === 1 && before.d.length === 1 && before.d[0].msgs.length >= 12, `general ${before.g.length}, document ${before.d.length} (${before.d[0].msgs.length} messages)`);
    const raw = await M(async () => { const dbs = await indexedDB.databases(); let hit = 0; for (const d of dbs) { const db = await new Promise((res, rej) => { const r = indexedDB.open(d.name); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); for (const s of [...db.objectStoreNames]) { const all = await new Promise((res) => { const r = db.transaction(s).objectStore(s).getAll(); r.onsuccess = () => res(r.result); r.onerror = () => res([]); }); const dump = JSON.stringify(all, (k, v) => (v instanceof ArrayBuffer || ArrayBuffer.isView(v) ? '[bin]' : v)); if (/ចម្លើយទី|សេចក្តីសម្រេច|ខុសគ្នាដូចម្តេច/.test(dump)) hit++; } db.close(); } return hit; });
    assert(raw === 0, 'conversation text is not readable in the stored data (encrypted): ' + raw);
    const hwSaved = before.g[0].msgs.find((m) => m.hw);
    assert(hwSaved && hwSaved.hw.length < 60000 && !('hwData' in hwSaved), 'only a small thumbnail of the handwriting is stored');
    return `general: ${before.g[0].msgs.length} messages; document: ${before.d[0].msgs.length} messages; stored encrypted`;
  });

  await step('After closing and reopening the app, conversations are restored with 0 AI requests; references still navigate', async () => {
    await page.close();
    page = await ctx.newPage(); wire(page);
    const a0 = count(), n0 = mockAll().length;
    await page.goto(BASE);
    await page.waitForSelector('#app:not([hidden]), #lock:not([hidden])'); await page.waitForTimeout(600);
    await page.waitForFunction(() => { const l = document.getElementById('lock'), b = document.getElementById('lock-submit'); return l.hidden || !b.disabled; }, null, { timeout: 30000 }).catch(() => {}); /* v2.0: wait for the app's sign-in decision (see TESTING-REPORT) */ if (await page.isVisible('#lock')) await unlock();
    await page.waitForSelector('#lib-list .lib-item', { timeout: 20000 });
    await page.click('#home-chat'); await page.waitForTimeout(600);
    let c = await chat();
    assert(c.kind === 'general' && c.msgs.length === before.g[0].msgs.length, `general conversation restored (${c.msgs.length}/${before.g[0].msgs.length})`);
    assert(await page.locator('.chat-msg.user img.chat-hwimg').count() >= 1, 'handwriting thumbnail restored');
    if (PHONE) await M(() => { const b = document.getElementById('tab-answers'); b && b.click(); });
    await M((id) => { document.querySelector(`.lib-item[data-id="${id}"] .lib-open`).click(); }, before.lib);
    await page.waitForFunction(() => window.__mas.state.doc && window.__mas.viewer.pages.length, null, { timeout: 60000 });
    await page.waitForFunction(() => window.__mas.chat.docConvs.length > 0, null, { timeout: 20000 });
    await showChat(); await M(() => window.__mas.chat.setScope('document'));
    c = await chat();
    assert(c.kind === 'doc' && c.msgs.length === before.d[0].msgs.length, `document conversation restored (${c.msgs.length})`);
    assert(count() === a0 && mockAll().length === n0, `reopening used ${count() - a0} AI requests`);
    const chip = page.locator('.chat-cite').first();
    await chip.scrollIntoViewIfNeeded(); await chip.click(); await page.waitForTimeout(500);
    assert(await M(() => !!window.__mas.input.searchHighlight), 'restored reference still navigates');
    assert(count() === a0, 'navigation costs nothing');
    await showChat();
    return `general ${before.g[0].msgs.length} + document ${before.d[0].msgs.length} messages restored; 0 requests`;
  });

  await step('Continue an earlier discussion: the follow-up carries a short history (bounded), consent is not asked again', async () => {
    const n0 = mockAll().length;
    await pace(); await typeQ('សូមបញ្ជាក់បន្ថែមអំពីចំណុចទីមួយ។'); await answered(1);
    await page.waitForTimeout(300);
    assert(await page.locator('#dialog:not([hidden]) #dialog-ok').count() === 0, 'no second consent prompt');
    const r = mockAll().slice(n0)[0];
    assert(r.body.messages.length >= 3 && r.body.messages.length <= 9, 'bounded history: ' + r.body.messages.length);
    const histChars = r.body.messages.slice(0, -1).reduce((s, m) => s + JSON.stringify(m.content).length, 0);
    assert(histChars < 16000, 'history size ' + histChars);
    assert(!/\[\d\]/.test(JSON.stringify(r.body.messages.slice(0, -1))), 'old reference numbers are not replayed as if they were current');
    return `${r.body.messages.length} messages, history ${histChars} chars`;
  });

  await step('New conversation, list of saved conversations, export, and delete with confirmation', async () => {
    const a0 = count();
    await page.click('#chat-new');
    let c = await chat();
    assert(c.msgs.length === 0, 'new conversation is empty');
    await pace(); await typeQ('សំណួរថ្មីមួយ'); await answered(1);
    assert((await chat()).doc === 2, 'two document conversations');
    await page.click('#chat-title'); await page.waitForTimeout(300);
    const items = await M(() => [...document.querySelectorAll('#actions:not([hidden]) .action-item')].map((b) => b.textContent.trim()).filter(Boolean));
    assert(items.filter((x) => /សំណួរ/.test(x)).length >= 2, 'both conversations listed: ' + items);
    await M(() => { const bs = [...document.querySelectorAll('#actions:not([hidden]) .action-item')]; bs.find((b) => /រាយការណ៍នៅពេលណា/.test(b.textContent)).click(); });
    await page.waitForTimeout(300);
    c = await chat();
    assert(c.msgs.length > 10, 'earlier conversation reopened: ' + c.msgs.length);
    const text = await M(() => window.__mas.chat.textOf(window.__mas.chat.conv));
    assert(/■/.test(text) && /□ AI:/.test(text) && /ទំព័រ/.test(text) && !/\[1\]/.test(text), 'export text has questions, answers and page references');
    // delete: cancel keeps, confirm removes
    const pick = async (re) => { await page.click('#chat-menu'); await page.waitForTimeout(250); await M((src) => { const re = new RegExp(src); [...document.querySelectorAll('#actions:not([hidden]) .action-item')].find((b) => re.test(b.textContent)).click(); }, re); await page.waitForTimeout(300); };
    await pick('លុប|Delete');
    await page.click('#dialog-cancel');
    await page.waitForTimeout(200);
    assert((await chat()).doc === 2, 'cancel keeps the conversation');
    await pick('លុប|Delete');
    await page.click('#dialog-ok');
    await page.waitForTimeout(300);
    c = await chat();
    assert(c.doc === 1 && c.msgs.length === 2, 'deleted after confirmation; the other conversation remains');
    await saved();
    assert(count() === a0 + 1, 'only the one new question used the AI');
    return `export ${text.length} chars; delete confirmed`;
  });

  await step('Locking the app stops and hides the conversation; nothing can be sent while locked', async () => {
    const a0 = count();
    await M(() => { document.getElementById('btn-lock-now').click(); });
    await page.waitForSelector('#lock:not([hidden])', { timeout: 8000 });
    await M(() => window.__mas.chat.send({ text: 'x' }));
    await page.waitForTimeout(500);
    assert(count() === a0, 'no request while locked');
    await unlock();
    return 'locked → 0 requests';
  });

  await step(`Layout on ${DEVICE}: no sideways scrolling, touch-sized controls, readable Khmer labels, writing area large enough`, async () => {
    await page.waitForTimeout(500);
    if (await M(() => !window.__mas.state.doc)) { await page.click('#home-chat'); } else await showChat();
    await page.waitForTimeout(300);
    await hwMode();
    const m = await M(() => {
      const q = (s) => document.querySelector(s).getBoundingClientRect();
      const vis = [...document.querySelectorAll('#chat button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !b.closest('[hidden]'); });
      const small = vis.filter((b) => { const r = b.getBoundingClientRect(); return r.height < 36 || r.width < 36; }).map((b) => b.id || b.textContent.trim().slice(0, 12));
      const clipped = vis.filter((b) => b.scrollWidth > b.clientWidth + 2 && !b.closest('.chat-title') && !b.classList.contains('chat-title')).map((b) => b.id || b.textContent.trim().slice(0, 14));
      const off = vis.filter((b) => { const r = b.getBoundingClientRect(); return (r.right > window.innerWidth + 1 || r.left < -1) && !b.closest('.chat-quick'); }).map((b) => b.id || b.textContent.trim().slice(0, 12));
      return { sx: document.documentElement.scrollWidth - window.innerWidth, pad: [Math.round(q('#hw-pad').width), Math.round(q('#hw-pad').height)], log: Math.round(q('#chat-log').height), small, clipped, off, panel: Math.round(q('#chat').width) };
    });
    assert(m.sx <= 1, 'horizontal overflow ' + m.sx);
    assert(m.small.length === 0, 'small controls: ' + m.small);
    assert(m.off.length === 0, 'controls off screen: ' + m.off);
    assert(m.clipped.length === 0, 'clipped labels: ' + m.clipped);
    assert(m.pad[1] >= 150 && m.pad[0] >= 240, 'writing area ' + m.pad);
    assert(m.log >= 60, 'conversation still visible above the writing area: ' + m.log);
    await page.screenshot({ path: path.join(SHOTS, `v18-${TAG}-chat-handwrite.png`) });
    await M(() => window.__mas.chat.setInputMode('type'));
    return `panel ${m.panel} px; pad ${m.pad.join('×')}; log ${m.log} px`;
  });

  await step('No JavaScript errors during the whole run', async () => { assert(errors.length === 0, errors.slice(0, 3).join(' | ')); return `${count()} AI requests in total (chat ${count('chat')}, handwriting ${count('handwriting')}, other ${count() - count('chat') - count('handwriting')})`; });

  fs.writeFileSync(path.join(__dirname, `e2e-chat-${TAG}.json`), JSON.stringify({ device: DEVICE, engine: ENGINE, note: 'EMULATED device, synthetic pointer events, MOCK AI (canned answers and canned handwriting reading)', results }, null, 1));
  console.log(`\n${results.length - fails}/${results.length} passed  (${DEVICE}, ${ENGINE})`);
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
