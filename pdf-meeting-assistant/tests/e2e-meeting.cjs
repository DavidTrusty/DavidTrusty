// v1.5 — realistic ministry-meeting simulation + library / data-safety tests.
// EMULATED: Chromium with a Galaxy Tab S4 profile, SIMULATED camera (fake video),
// MOCK Claude API. Not a physical device, not the live API, not the GoDaddy host.
// Requires tests/run-local.sh. Usage: node tests/e2e-meeting.cjs
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const PW = 'meeting-pass-2026';
const STORE = process.env.STORE || '/tmp/mas-test-store';
const SHOTS = process.env.SHOTS || path.join(__dirname, '..', 'docs', 'screenshots');
const FIX = path.join(__dirname, 'fixtures');
fs.mkdirSync(SHOTS, { recursive: true });
const results = []; let failures = 0;
async function step(name, fn) {
  const t0 = Date.now();
  try { const info = await fn(); results.push({ name, ok: true, ms: Date.now() - t0, info: info || '' }); console.log(`PASS  ${name}${info ? '  — ' + info : ''}`); }
  catch (e) { failures++; results.push({ name, ok: false, info: e.message }); console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 16).join(' / ')}`); if (global.__diag) console.log('      state: ' + await global.__diag().catch((x) => x.message)); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const mock = () => { const f = path.join(STORE, 'mock.jsonl'); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).length : 0; };

(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + path.join(FIX, 'scan', 'camera-tilted.y4m')] });
  const ctx = await browser.newContext({ ...devices['Galaxy Tab S4 landscape'], acceptDownloads: true, permissions: ['camera'] });
  await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); /* v1.7: these older suites accept the new "is this the text?" prompt automatically */ document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b && !window.__noAutoConfirm) { window.__autoConfirmed = (window.__autoConfirmed || 0) + 1; b.click(); } }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) {} });
  let page = await ctx.newPage();
  // diagnostics printed after a failed step (what is on screen), so an intermittent failure can be understood
  global.__diag = () => page.evaluate(() => JSON.stringify({ dialog: !document.getElementById('dialog').hidden && (document.getElementById('dialog-title').textContent + ' | ' + document.getElementById('dialog-body').textContent.slice(0, 160)), lock: !document.getElementById('lock').hidden, msg: document.getElementById('lock-msg').textContent, toast: !document.getElementById('toast').hidden && document.getElementById('toast').textContent, lib: window.__mas && window.__mas.library && { active: window.__mas.library.active, status: window.__mas.library.status } }));
  const errors = [];
  const api = [];
  const wire = (p) => { p.on('pageerror', (e) => errors.push(e.message)); p.on('request', (r) => { if (/\/api\/(ask|search-|overview|transcribe)/.test(r.url())) api.push(r.url()); }); };
  wire(page);
  const M = (fn, arg) => page.evaluate(fn, arg);
  const login = async (pw = PW) => { await page.waitForSelector('#lock:not([hidden])'); await page.fill('#lock-password', pw); await page.click('#lock-submit'); };
  const unlocked = () => page.waitForSelector('#lock', { state: 'hidden', timeout: 20000 });
  const saved = () => page.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.dirty && !l.notesDirty && !l.saving; }, null, { timeout: 20000 });
  const vb = () => M(() => { const r = document.getElementById('viewer').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  const stroke = (pts, type = 'pen', id = 3) => M(([pts, type, id]) => { const el = document.getElementById('viewer'); const ev = (t, [x, y], b) => el.dispatchEvent(new PointerEvent(t, { pointerType: type, pointerId: id, isPrimary: true, clientX: x, clientY: y, buttons: b, width: type === 'touch' ? 40 : 1, height: type === 'touch' ? 40 : 1, bubbles: true, cancelable: true })); ev('pointerdown', pts[0], 1); pts.slice(1).forEach((p) => ev('pointermove', p, 1)); ev('pointerup', pts[pts.length - 1], 0); }, [pts, type, id]);
  const ellipse = (cx, cy, rx, ry) => Array.from({ length: 49 }, (_, i) => { const a = Math.PI + i / 48 * 1.92 * Math.PI; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; });
  const line = (x0, y0, x1, y1) => Array.from({ length: 25 }, (_, i) => [x0 + (x1 - x0) * i / 24, y0 + (y1 - y0) * i / 24]);
  const cardsDone = (n) => page.waitForFunction((n) => document.querySelectorAll('.card .card-foot:not([hidden])').length >= n, n, { timeout: 30000 });
  const lineRect = (i, src) => M(async ([i, src]) => { const v = window.__mas.viewer; const m = await v.getTextModel(i); const l = m.lines.find((x) => new RegExp(src).test(x.text)); if (!l) return null; const p = v.pages[i]; const r = p.el.getBoundingClientRect(); return { x0: r.left + l.x0 / m.wPts * r.width, x1: r.left + l.x1 / m.wPts * r.width, y0: r.top + l.y0 / m.hPts * r.height, y1: r.top + l.y1 / m.hPts * r.height, text: l.text }; }, [i, src]);
  const snapshot = () => M(() => { const m = window.__mas; return { doc: m.state.doc && m.state.doc.title, libId: m.state.doc && m.state.doc.libId, page: m.viewer.currentPage, pages: m.viewer.pageCount, cards: document.querySelectorAll('.card .card-foot:not([hidden])').length, sel: m.state.selections.length, ann: m.annotations.count, bm: m.nav.bookmarks.length, hist: m.nav.history.length, notes: document.getElementById('notes-editor').innerText.replace(/\s+/g, ' ').trim() }; });

  // ============================================================ the meeting
  let docA, target;
  await step('1–2. Open the installed app (service worker active), sign in', async () => {
    await page.goto(BASE);
    await login(); await unlocked();
    await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller || navigator.serviceWorker.ready.then(() => true), null, { timeout: 15000 });
    const man = await M(async () => (await (await fetch('manifest.webmanifest')).json()));
    assert(man.display === 'standalone' && man.icons.length >= 3, 'manifest');
    assert(await page.isVisible('#lib-consent') && await page.isHidden('#lib'), 'home asks permission before saving anything');
    return 'home screen shown; saving is off until permitted';
  });
  await step('Permission: switch on the encrypted library (one tap, explicit)', async () => {
    await page.click('#lib-enable');
    await page.waitForSelector('#lib:not([hidden])');
    const st = await M(async () => ({ active: window.__mas.library.active, persisted: await window.__mas.library.vault.persisted() }));
    assert(st.active, 'active');
    return `library on; persistent storage granted by browser: ${st.persisted}`;
  });
  await step('3–4. Upload the 101-page Khmer document → saved to the library automatically', async () => {
    const t0 = Date.now();
    await page.setInputFiles('#file-input', path.join(FIX, 'khmer-textlayer-long.pdf'));
    await page.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.libId, null, { timeout: 30000 });
    const ms = Date.now() - t0;
    await saved();
    docA = await M(() => window.__mas.state.doc.libId);
    const chip = await page.getAttribute('#save-chip', 'data-state');
    assert(chip === 'saved', 'chip ' + chip);
    return `opened + stored in ${ms} ms (${(fs.statSync(path.join(FIX, 'khmer-textlayer-long.pdf')).size / 1048576).toFixed(1)} MB); indicator “បានរក្សាទុក”`;
  });
  await step('5–6. Search for “មាត្រា ៧៨០” (local, no AI) and jump to the page', async () => {
    await page.waitForFunction(() => window.__mas.indexer.complete, null, { timeout: 60000 });
    const n0 = api.length;
    await page.click('#btn-search');
    await page.fill('#search-input', 'មាត្រា ៧៨០');
    await page.click('#search-form button[type="submit"]');
    await page.waitForSelector('.res');
    await page.click('.res >> nth=0');
    await page.waitForTimeout(700);
    if (await page.isVisible('#nav')) await page.click('#nav-close');
    target = await M(() => window.__mas.viewer.currentPage);
    const r = await lineRect(target, 'មាត្រា ៧៨០');
    assert(r && api.length === n0, 'article on the page, no AI call');
    return `page ${target + 1}`;
  });
  await step('7–8. Circle one paragraph and underline another → two AI answers (mock Claude)', async () => {
    const r = await lineRect(target, 'មាត្រា ៧៨០');
    await stroke(ellipse((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, (r.x1 - r.x0) / 2 + 14, (r.y1 - r.y0) / 2 + 12));
    await cardsDone(1);
    const b = await vb();
    await page.waitForTimeout(2800);   // v1.7: after stylus use a finger draws again after 2.5 s (Balanced)
    await stroke(line(b.x + b.w * 0.25, r.y1 + 120, b.x + b.w * 0.7, r.y1 + 121), 'touch', 5);
    await cardsDone(2);
    await page.screenshot({ path: path.join(SHOTS, 'v15-meeting-answers.png') });
    return '2 answers';
  });
  await step('9. Handwritten notes with the Note Pen (no AI)', async () => {
    const n0 = api.length;
    await page.click('#btn-note');
    const b = await vb();
    await stroke(line(b.x + 80, b.y + b.h * 0.75, b.x + 320, b.y + b.h * 0.78));
    await page.waitForTimeout(2800);  // palm-rejection window after the pen (v1.7: 2.5 s in Balanced)
    await stroke(ellipse(b.x + b.w * 0.6, b.y + b.h * 0.8, 60, 20), 'touch', 6);
    await page.waitForTimeout(800);
    await page.click('#btn-pen');
    assert(await M(() => window.__mas.annotations.count) === 2 && api.length === n0, 'annotations');
    return '2 strokes';
  });
  await step('10–11. Type Khmer meeting notes; insert an AI explanation into the notes; bookmark the page', async () => {
    await page.click('#tab-notes'); await page.click('#notes-editor');
    await page.keyboard.insertText('កិច្ចប្រជុំអន្តរក្រសួង ថ្ងៃទី៣០៖ ត្រូវពិនិត្យមាត្រា ៧៨០');
    await page.keyboard.press('Enter');
    await page.click('#tab-answers');
    await page.click('.card.current button[data-a="note"]');
    await page.click('#btn-search'); await page.click('button[data-tab="toc"]');
    await page.click('#btn-bookmark');
    await page.click('#nav-close');
    await saved();
    const s = await snapshot();
    assert(/មាត្រា ៧៨០/.test(s.notes) && /ទំព័រ/.test(s.notes) && s.bm === 1, JSON.stringify(s).slice(0, 200));
    return `notes ${s.notes.length} chars, 1 bookmark`;
  });
  let before;
  await step('12–13. Scan a separate printed document (simulated camera) → saved as its own document', async () => {
    before = await snapshot();
    await page.click('#btn-scan');
    await page.waitForFunction(() => document.getElementById('sc-video').videoWidth > 0, null, { timeout: 15000 });
    await page.click('#sc-shutter');
    await page.waitForSelector('#sc-edit:not([hidden])', { timeout: 30000 });
    await page.waitForSelector('#sc-busy', { state: 'hidden' });
    await page.click('#sc-confirm');
    await page.waitForFunction(() => document.getElementById('sc-video').videoWidth > 0, null, { timeout: 15000 });
    await page.click('#sc-shutter');
    await page.waitForSelector('#sc-edit:not([hidden])', { timeout: 30000 });
    await page.waitForSelector('#sc-busy', { state: 'hidden' });
    await page.click('#sc-confirm-open');
    await page.waitForFunction((a) => window.__mas.state.doc && window.__mas.state.doc.scan && window.__mas.state.doc.libId && window.__mas.state.doc.libId !== a, docA, { timeout: 40000 });
    await saved();
    const b = await vb();
    await stroke(ellipse(b.x + b.w / 2, b.y + b.h * 0.35, b.w * 0.3, 40), 'touch', 7);
    await cardsDone(1);
    await saved();
    const n = await M(() => window.__mas.library.docs.length);
    assert(n === 2, 'library has 2 documents: ' + n);
    return '2-page scan stored; AI answer on the scan saved';
  });
  await step('14. Switch between both documents (home → document) — each comes back exactly as left, no confirmation dialogs', async () => {
    await page.click('#btn-new');
    await page.waitForSelector('#lib-list .lib-item');
    assert(await page.isHidden('#dialog'), 'no dialog when going home');
    await page.screenshot({ path: path.join(SHOTS, 'v15-library.png') });
    await page.click(`.lib-item[data-id="${docA}"] .lib-open`);
    await page.waitForFunction((a) => window.__mas.state.doc && window.__mas.state.doc.libId === a && window.__mas.viewer.pageCount > 50, docA, { timeout: 40000 });
    await page.waitForTimeout(900);
    const s = await snapshot();
    assert(s.page === before.page && s.cards === 2 && s.sel === 2 && s.ann === 2 && s.bm === 1 && s.notes === before.notes, `${JSON.stringify(s).slice(0, 220)} vs page ${before.page}`);
    // and back to the scan
    await page.click('#btn-new');
    await page.click('.lib-item:not([data-id="' + docA + '"]) .lib-open');
    await page.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.scan, null, { timeout: 40000 });
    await page.waitForTimeout(600);
    const sc = await snapshot();
    assert(sc.pages === 2 && sc.cards === 1, JSON.stringify(sc).slice(0, 160));
    await page.click('#btn-new');
    await page.click(`.lib-item[data-id="${docA}"] .lib-open`);
    await page.waitForFunction((a) => window.__mas.state.doc && window.__mas.state.doc.libId === a && window.__mas.viewer.pageCount > 50, docA, { timeout: 40000 });
    return `document A: page ${s.page + 1}, 2 answers, 2 strokes, bookmark; scan: 2 pages, 1 answer`;
  });
  await step('15–16. Internet drops: reading, handwriting and notes keep working and saving; AI waits; reconnect → answer arrives', async () => {
    await ctx.setOffline(true);
    await page.waitForSelector('#offline-bar:not([hidden])');
    await page.click('#btn-note');
    const b = await vb();
    await stroke(line(b.x + 100, b.y + b.h * 0.2, b.x + 300, b.y + b.h * 0.22));
    await page.click('#btn-pen');
    await page.click('#tab-notes'); await page.click('#notes-editor'); await page.keyboard.insertText(' — បន្ថែមពេលគ្មានអ៊ីនធឺណិត'); await page.click('#tab-answers');
    await saved();
    await stroke(ellipse(b.x + b.w * 0.5, b.y + b.h * 0.58, b.w * 0.3, 30));
    await page.waitForFunction(() => window.__mas.state.queued && document.querySelectorAll('.card').length === 3, null, { timeout: 10000 });
    const waitTxt = await page.textContent('.card.current .card-state');
    assert(/អ៊ីនធឺណិត/.test(waitTxt), 'waiting text: ' + waitTxt);
    await ctx.setOffline(false);
    await cardsDone(3);
    await saved();
    return 'offline work saved locally; queued answer sent on reconnect';
  });
  await step('17. Lock (inactivity) and unlock with the password — nothing lost, key dropped while locked', async () => {
    const b4 = await snapshot();
    await M(() => document.getElementById('btn-lock-now').click());
    await page.waitForSelector('#lock:not([hidden])');
    await page.waitForFunction(() => !window.__mas.library.active);
    const cached = await M(async () => !!(await new Promise((res) => { const r = window.__mas.library.vault.db.transaction('meta').objectStore('meta').get('cache'); r.onsuccess = () => res(r.result); })));
    await page.fill('#lock-password', 'wrong-password'); await page.click('#lock-submit');
    await page.waitForFunction(() => document.getElementById('lock-msg').textContent.length > 0);
    await login(); await unlocked();
    const a = await snapshot();
    assert(!cached, 'device key must not stay cached while locked');
    assert(JSON.stringify(a) === JSON.stringify(b4), 'state changed across lock: ' + JSON.stringify(a).slice(0, 200));
    return 'identical state after unlock';
  });
  let final;
  await step('18–19. Close the app and relaunch → sign in → saved documents, notes, marks, answers, bookmark, position intact', async () => {
    final = await snapshot();
    await saved();
    await page.close();
    page = await ctx.newPage(); wire(page);
    await page.goto(BASE);
    await page.waitForSelector('#app:not([hidden]), #lock:not([hidden])');
    await page.waitForTimeout(600);
    await page.waitForFunction(() => { const l = document.getElementById('lock'), b = document.getElementById('lock-submit'); return l.hidden || !b.disabled; }, null, { timeout: 30000 }).catch(() => {}); /* v2.0: wait for the app's sign-in decision (see TESTING-REPORT) */ if (await page.isVisible('#lock')) { await login(); await unlocked(); }
    await page.waitForSelector('#lib-list .lib-item');
    const items = await page.locator('.lib-item').count();
    const cont = await page.textContent(`.lib-item[data-id="${docA}"] small`);
    await page.click(`.lib-item[data-id="${docA}"] .lib-open`);
    await page.waitForFunction((a) => window.__mas.state.doc && window.__mas.state.doc.libId === a && window.__mas.viewer.pageCount > 50, docA, { timeout: 40000 });
    await page.waitForTimeout(900);
    const s = await snapshot();
    assert(items === 2, 'documents ' + items);
    assert(s.page === final.page && s.cards === 3 && s.ann === 3 && s.bm === 1 && s.notes === final.notes, JSON.stringify(s).slice(0, 240));
    assert(new RegExp(String(final.page + 1).replace(/\d/g, (d) => '០១២៣៤៥៦៧៨៩'[d])).test(cont), 'home shows continue page: ' + cont);
    // restored answers need no new AI call; "explain more" on a restored answer still works
    const n0 = api.length;
    await page.click('.card.current button[data-a="more"]');
    await page.waitForFunction(() => document.querySelector('.card.current .card-detail') && document.querySelector('.card.current .card-foot:not([hidden])'), null, { timeout: 30000 });
    assert(api.length === n0 + 1, 'one detail request');
    await page.screenshot({ path: path.join(SHOTS, 'v15-restored.png') });
    return `2 documents; “${cont.trim().slice(0, 40)}”; page ${s.page + 1}, 3 answers, 3 strokes, notes ${s.notes.length} chars`;
  });
  await step('20. Export the meeting notes (Word + TXT)', async () => {
    await page.click('#tab-notes');
    const [d1] = await Promise.all([page.waitForEvent('download'), page.click('#notes button[data-cmd="export-docx"]')]);
    const xml = execFileSync('unzip', ['-p', await d1.path(), 'word/document.xml']).toString('utf8');
    const [d2] = await Promise.all([page.waitForEvent('download'), page.click('#notes button[data-cmd="export-txt"]')]);
    const txt = fs.readFileSync(await d2.path(), 'utf8');
    await page.click('#tab-answers');
    assert(/មាត្រា ៧៨០/.test(xml) && /បន្ថែមពេលគ្មានអ៊ីនធឺណិត/.test(txt), 'content');
    return `${d1.suggestedFilename()}, ${d2.suggestedFilename()}`;
  });

  // ============================================================ offline launch, data safety
  await step('Offline launch (no internet at all): app shell from the service worker, password opens saved documents, AI clearly unavailable', async () => {
    await saved();
    await M(() => document.getElementById('btn-lock-now').click());
    await page.waitForSelector('#lock:not([hidden])');
    await ctx.setOffline(true);
    await page.reload();
    await page.waitForSelector('#lock:not([hidden])', { timeout: 20000 });
    const prompt = await page.textContent('#lock-sub');
    await page.fill('#lock-password', 'nope-nope'); await page.click('#lock-submit');
    await page.waitForFunction(() => document.getElementById('lock-msg').textContent.length > 0);
    await login(); await unlocked();
    await page.click(`.lib-item[data-id="${docA}"] .lib-open`);
    await page.waitForFunction(() => window.__mas.viewer.pageCount > 50 && document.querySelector('.page canvas.pdf'), null, { timeout: 40000 });
    await page.waitForTimeout(700);
    const s = await snapshot();
    const bar = await page.isVisible('#offline-bar');
    await ctx.setOffline(false);
    assert(/អ៊ីនធឺណិត/.test(prompt) && s.cards === 3 && s.ann === 3 && bar, JSON.stringify({ prompt, s, bar }).slice(0, 240));
    return 'opened and readable offline; offline bar shown';
  });
  await step('Back online after an offline unlock → AI needs a normal sign-in (session is never faked)', async () => {
    await page.reload();
    await page.waitForSelector('#app:not([hidden]), #lock:not([hidden])');
    await page.waitForTimeout(500);
    await page.waitForFunction(() => { const l = document.getElementById('lock'), b = document.getElementById('lock-submit'); return l.hidden || !b.disabled; }, null, { timeout: 30000 }).catch(() => {}); /* v2.0: wait for the app's sign-in decision (see TESTING-REPORT) */ if (await page.isVisible('#lock')) { await login(); await unlocked(); }
    const s = await M(() => ({ offline: window.__mas.state.offline, auth: window.__mas.state.session.authenticated }));
    assert(!s.offline && s.auth, JSON.stringify(s));
    return 'online session re-established';
  });
  await step('Failed save is reported in red and retried — never shown as saved', async () => {
    await page.click(`.lib-item[data-id="${docA}"] .lib-open`);
    await page.waitForFunction(() => window.__mas.viewer.pageCount > 50, null, { timeout: 40000 });
    await M(() => { window.__put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function () { throw new DOMException('full', 'QuotaExceededError'); }; });
    await page.click('#btn-note');
    const b = await vb();
    await stroke(line(b.x + 100, b.y + b.h * 0.5, b.x + 280, b.y + b.h * 0.52));
    await page.click('#btn-pen');
    await page.waitForFunction(() => document.getElementById('save-chip').dataset.state === 'failed', null, { timeout: 10000 });
    const txt = await page.textContent('#save-text'); const toast = await page.textContent('#toast');
    await page.screenshot({ path: path.join(SHOTS, 'v15-save-failed.png') });
    const ann = await M(() => window.__mas.annotations.count);
    await M(() => { IDBObjectStore.prototype.put = window.__put; });
    await page.click('#save-chip');                  // tap = retry now
    await saved();
    assert(/មិនបាន/.test(txt) && /ពេញ/.test(toast) && ann === 4, JSON.stringify({ txt, toast, ann }));
    return `“${txt}” + reason shown; work kept on screen; saved after storage recovered`;
  });
  await step('Unexpected closure right after writing (no time to idle): work written on “app hidden” survives', async () => {
    await page.click('#tab-notes'); await page.click('#notes-editor'); await page.keyboard.insertText(' ចុងក្រោយ');
    await page.click('#btn-note'); await page.click('#tab-answers');
    const b = await vb();
    await stroke(line(b.x + 100, b.y + b.h * 0.6, b.x + 280, b.y + b.h * 0.62));
    // the OS hides the app (switching apps / closing): the page gets visibilitychange → hidden
    await M(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForTimeout(400);
    await page.close();
    page = await ctx.newPage(); wire(page);
    await page.goto(BASE);
    await page.waitForSelector('#app:not([hidden]), #lock:not([hidden])');
    await page.waitForTimeout(500);
    await page.waitForFunction(() => { const l = document.getElementById('lock'), b = document.getElementById('lock-submit'); return l.hidden || !b.disabled; }, null, { timeout: 30000 }).catch(() => {}); /* v2.0: wait for the app's sign-in decision (see TESTING-REPORT) */ if (await page.isVisible('#lock')) { await login(); await unlocked(); }
    await page.click(`.lib-item[data-id="${docA}"] .lib-open`);
    await page.waitForFunction(() => window.__mas.viewer.pageCount > 50, null, { timeout: 40000 });
    await page.waitForTimeout(600);
    const s = await snapshot();
    assert(s.ann === 5 && /ចុងក្រោយ/.test(s.notes), JSON.stringify(s).slice(0, 200));
    return '5 strokes and the last words of the notes are there';
  });
  await step('Opening the same file again does not duplicate it: the saved copy opens', async () => {
    await page.click('#btn-new');
    await page.setInputFiles('#file-input', path.join(FIX, 'khmer-textlayer-long.pdf'));
    await page.waitForFunction((a) => window.__mas.state.doc && window.__mas.state.doc.libId === a, docA, { timeout: 40000 });
    assert(await M(() => window.__mas.library.docs.length) === 2, 'still 2');
    return 'ok';
  });
  await step('Library: rename, folder, favourite, search by name, dates, export, delete with confirmation', async () => {
    await page.click('#btn-new');
    await page.waitForSelector('.lib-item');
    const menu = async (id, key) => { await page.click(`.lib-item[data-id="${id}"] .lib-more`); await page.click(`#actions-list [data-k="${key}"]`); };
    await menu(docA, 'rename');
    await page.fill('#dialog-input', 'ច្បាប់ស្តីពីការគ្រប់គ្រងឯកសារ'); await page.click('#dialog-ok');
    await menu(docA, 'folder');
    await page.fill('#dialog-input', 'កិច្ចប្រជុំថ្ងៃទី៣០'); await page.click('#dialog-ok');
    await page.click(`.lib-item[data-id="${docA}"] .lib-star`);
    await page.waitForSelector('#lib-chips .chip');
    await page.click('#lib-chips .chip >> nth=1');           // ★ important
    const favOnly = await page.locator('.lib-item').count();
    await page.click('#lib-chips .chip >> nth=0');
    await page.click(`.lib-item[data-id="${docA}"] .lib-more`);
    const note = await page.textContent('#actions-list .action-note');
    await page.click('#actions-cancel');
    const [dl] = await Promise.all([page.waitForEvent('download'), menu(docA, 'export')]);
    const same = fs.statSync(await dl.path()).size === fs.statSync(path.join(FIX, 'khmer-textlayer-long.pdf')).size;
    const scanId = await M((a) => window.__mas.library.docs.find((d) => d.id !== a).id, docA);
    const [dl2] = await Promise.all([page.waitForEvent('download'), menu(scanId, 'export')]);
    const py = fs.existsSync('/tmp/claude-0/build/venv/bin/python') ? '/tmp/claude-0/build/venv/bin/python' : 'python3';
    const scanPages = execFileSync(py, ['-c', 'import sys,pypdf; print(len(pypdf.PdfReader(sys.argv[1]).pages))', await dl2.path()]).toString().trim();
    await menu(scanId, 'delete'); await page.click('#dialog-cancel');
    const kept = await page.locator('.lib-item').count();
    const title = await page.textContent(`.lib-item[data-id="${docA}"] b`);
    assert(title === 'ច្បាប់ស្តីពីការគ្រប់គ្រងឯកសារ' && favOnly === 1 && same && scanPages === '2' && kept === 2 && /បង្កើត/.test(note), JSON.stringify({ title, favOnly, same, scanPages, kept, note }));
    return `renamed, folder + ★ filter, original file exported byte-identical size, scan exported as ${scanPages}-page PDF, delete needs confirmation`;
  });
  let backupFile;
  await step('Backup → delete everything on the device → restore: documents, marks, answers and notes return', async () => {
    await page.click('#btn-settings');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-backup')]);
    backupFile = path.join(require('os').tmpdir(), 'test.masbackup');
    fs.copyFileSync(await dl.path(), backupFile);
    await page.click('#dialog-ok');
    const raw = fs.readFileSync(backupFile);
    assert(!raw.includes(Buffer.from('ច្បាប់ស្តីពី')) && !raw.includes(Buffer.from('%PDF-1')), 'backup must be encrypted');
    await page.click('#btn-lib-disable'); await page.click('#dialog-ok');
    await page.waitForFunction(() => !window.__mas.library.exists);
    await page.click('#settings-close');
    assert(await page.isVisible('#lib-consent'), 'back to the permission card');
    await page.click('#btn-settings');
    await page.setInputFiles('#restore-input', backupFile);
    // library is off → restoring first asks to switch it on (password confirmed by the server), then the backup password
    await page.waitForSelector('#dialog:not([hidden])'); await page.fill('#dialog-input', PW); await page.click('#dialog-ok');
    await page.waitForFunction(() => window.__mas.library.active, null, { timeout: 15000 });
    await page.waitForFunction(() => !document.getElementById('dialog').hidden && document.getElementById('dialog-input').type === 'password' && document.getElementById('dialog-input').value === '', null, { timeout: 15000 });
    await page.fill('#dialog-input', PW); await page.click('#dialog-ok');
    await page.waitForFunction(() => window.__mas.library.docs.length === 2, null, { timeout: 60000 });
    await page.click('#dialog-ok');
    await page.click('#settings-close');
    await page.click(`.lib-item[data-id="${docA}"] .lib-open`);
    await page.waitForFunction(() => window.__mas.viewer.pageCount > 50, null, { timeout: 40000 });
    await page.waitForTimeout(700);
    const s = await snapshot();
    assert(s.cards === 3 && s.ann === 5 && s.bm === 1 && /ចុងក្រោយ/.test(s.notes) && s.doc === 'ច្បាប់ស្តីពីការគ្រប់គ្រងឯកសារ', JSON.stringify(s).slice(0, 240));
    return `backup ${(fs.statSync(backupFile).size / 1048576).toFixed(1)} MB (encrypted); everything restored`;
  });
  await step('Browser clears its storage (eviction): the app says so plainly and offers restore — no silent empty library', async () => {
    await saved();
    await M(async () => { const l = window.__mas.library; await l.flush(); l.vault.db.close(); await new Promise((res) => { const r = indexedDB.deleteDatabase('mas-vault'); r.onsuccess = r.onerror = r.onblocked = () => res(); }); });
    await page.reload();
    await page.waitForSelector('#app:not([hidden]), #lock:not([hidden])');
    await page.waitForTimeout(500);
    await page.waitForFunction(() => { const l = document.getElementById('lock'), b = document.getElementById('lock-submit'); return l.hidden || !b.disabled; }, null, { timeout: 30000 }).catch(() => {}); /* v2.0: wait for the app's sign-in decision (see TESTING-REPORT) */ if (await page.isVisible('#lock')) { await login(); await unlocked(); }
    await page.waitForSelector('#lib-warn:not([hidden])');
    const w = await page.textContent('#lib-warn');
    assert(/លែងមាន/.test(w) && await page.isVisible('#lib-lost-restore'), w);
    return w.trim().slice(0, 70) + '…';
  });
  await step('Password change: saved documents follow the new password; the old one no longer opens them', async () => {
    // fresh library with one small document
    await page.click('#lib-lost-dismiss');
    await page.click('#lib-enable');
    // signed in from a remembered session → the password is asked once and checked by the server
    await page.waitForSelector('#dialog:not([hidden])'); await page.fill('#dialog-input', 'wrong-one'); await page.click('#dialog-ok');
    await page.waitForTimeout(900);
    assert(await M(() => !window.__mas.library.exists), 'wrong password must not create the vault');
    await page.click('#lib-enable');
    await page.waitForSelector('#dialog:not([hidden])'); await page.fill('#dialog-input', PW); await page.click('#dialog-ok');
    await page.waitForSelector('#lib:not([hidden])');
    await page.setInputFiles('#file-input', path.join(FIX, 'khmer-textlayer.pdf'));
    await page.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.libId, null, { timeout: 30000 });
    await saved();
    const dlg = async (v) => { await page.waitForSelector('#dialog:not([hidden])'); await page.fill('#dialog-input', v); await page.click('#dialog-ok'); await page.waitForTimeout(150); };
    await page.click('#btn-settings'); await page.click('#btn-change-pw');
    await dlg(PW); await dlg('New-Meeting-Pass-2027'); await dlg('New-Meeting-Pass-2027');
    await page.waitForFunction(() => /ថ្មី/.test(document.getElementById('dialog-body').textContent));
    await page.click('#dialog-ok');
    await page.click('#btn-lock-now');
    await login(PW);
    await page.waitForFunction(() => document.getElementById('lock-msg').textContent.length > 0);
    await login('New-Meeting-Pass-2027'); await unlocked();
    // v3.1: this step itself made two wrong attempts ('wrong-one' above and the old password just now), so the app
    // correctly shows its "wrong passwords since your last sign-in" alert (tested in e2e-sechistory). Acknowledge it.
    await page.waitForFunction(() => !document.getElementById('dialog').hidden, null, { timeout: 5000 });
    assert(/2/.test(await page.textContent('#dialog-body')), 'security alert should name the 2 wrong attempts');
    await page.click('#dialog-cancel');
    const ok = await M(() => window.__mas.library.active && window.__mas.library.docs.length === 1);
    // change back for the other test suites
    await page.click('#btn-settings'); await page.click('#btn-change-pw');
    await dlg('New-Meeting-Pass-2027'); await dlg(PW); await dlg(PW);
    await page.click('#dialog-ok'); await page.click('#settings-close');
    assert(ok, 'library opens with the new password');
    return 'ok (password restored afterwards)';
  });
  await step('Password reset on the server (not on this device): sign-in asks once for the previous password, then the saved documents open', async () => {
    const setPw = (pw) => execFileSync('php', ['-r', 'require "app/bootstrap.php"; Auth::setPassword($argv[1]);', pw], { cwd: path.join(__dirname, '..'), env: { ...process.env, APP_ENV: 'test', APP_TEST_CONFIG: JSON.stringify({ storage_dir: STORE }) } });
    setPw('Server-Reset-Pass-2028');
    await page.reload();
    await page.waitForSelector('#lock:not([hidden])');           // every session was signed out by the reset
    await page.fill('#lock-password', 'Server-Reset-Pass-2028'); await page.click('#lock-submit');
    await page.waitForSelector('#dialog.over-lock:not([hidden])', { timeout: 15000 });
    const clickable = await M(() => { const b = document.getElementById('dialog-ok').getBoundingClientRect(); const e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !!(e && e.closest('#dialog')); });
    await page.fill('#dialog-input', 'not-the-old-one'); await page.click('#dialog-ok');
    await page.waitForFunction(() => document.getElementById('lock-msg').textContent.length > 0 && !document.getElementById('dialog').hidden);
    await page.fill('#dialog-input', PW); await page.click('#dialog-ok');
    await unlocked();
    const ok = await M(() => window.__mas.library.active && window.__mas.library.docs.length === 1);
    // from now on the new password alone opens them
    await M(() => document.getElementById('btn-lock-now').click());
    await page.waitForSelector('#lock:not([hidden])');
    await page.fill('#lock-password', 'Server-Reset-Pass-2028'); await page.click('#lock-submit'); await unlocked();
    const ok2 = await M(() => window.__mas.library.active);
    setPw(PW);                                                    // restore for the other suites
    await page.reload(); await login(); 
    await page.waitForSelector('#dialog.over-lock:not([hidden])'); await page.fill('#dialog-input', 'Server-Reset-Pass-2028'); await page.click('#dialog-ok'); await unlocked();
    assert(clickable && ok && ok2, JSON.stringify({ clickable, ok, ok2 }));
    return 'dialog is in front of the sign-in screen; wrong old password refused; documents opened';
  });
  await step('Settings: “Test AI connection” reports model, time, tokens and cost (mock API here)', async () => {
    await page.click('#btn-settings'); await page.click('#btn-ai-test');
    await page.waitForFunction(() => /✓|✗/.test(document.getElementById('ai-status').textContent), null, { timeout: 20000 });
    const t = await page.textContent('#ai-status');
    await page.click('#settings-close');
    assert(/✓/.test(t) && /claude-/.test(t), t);
    return t.slice(0, 90);
  });

  console.log('\nPage errors:', errors.length ? errors : 'none');
  fs.writeFileSync(path.join(__dirname, 'e2e-meeting-results.json'), JSON.stringify({ when: new Date().toISOString(), emulated: true, results, pageErrors: errors }, null, 1));
  await browser.close();
  console.log(`\n${results.length - failures}/${results.length} passed`);
  process.exit(failures || errors.length ? 1 : 0);
})();
