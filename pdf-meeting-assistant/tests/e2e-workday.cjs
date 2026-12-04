// v2.9 — a realistic working day, end to end, across two EMULATED devices (tablet + phone) on one local server.
// Morning briefing → meeting preparation → reading, pen notes and an AI answer in the meeting → minutes with
// confirmed responsibilities → tasks with deadlines → the phone joins sync and finds documents, notes, meetings,
// tasks and drafts → drafting on the phone with a consistency check and Word export → changes travel back to the
// tablet; the server holds nothing readable. SYNTHETIC documents (tests/kcorpus.mjs + fixtures), TEST-ONLY mock AI.
// Recording is covered separately (tests/e2e-record.cjs) because it is off by default.
// Usage: BASE=http://127.0.0.1:83L0/ STORE=/tmp/mas-lane-L node tests/e2e-workday.cjs   (lane with sync on)
const pw = require('playwright');
const path = require('path'); const fs = require('fs'); const os = require('os');
const { execFileSync } = require('child_process');
const BASE = process.env.BASE || 'http://127.0.0.1:8370/';
const STORE = process.env.STORE || '/tmp/mas-lane-7';
const ENGINE = process.env.ENGINE || 'chromium';
const FIX = path.join(__dirname, 'fixtures');
const PW = 'meeting-pass-2026';
const MEET = 'កិច្ចប្រជុំអន្តរក្រសួងស្តីពីធនធានទឹក';
const RECORD = 'កិច្ចប្រជុំបានពិភាក្សាអំពីសេចក្តីព្រាងច្បាប់ធនធានទឹក\nអង្គប្រជុំបានសម្រេចពន្យារពេលដាក់ជូនមួយសប្តាហ៍\nតំណាងក្រសួងបរិស្ថានស្នើឱ្យបន្ថែមជំពូកស្តីពីការការពារ\nនាយកដ្ឋានច្បាប់ទទួលបន្ទុករៀបចំរបាយការណ៍សង្ខេប';
let fails = 0, n = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };

(async () => {
  const { corpus } = await import('./kcorpus.mjs');
  const DOCS = corpus(4);
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mas-day-'));
  const files = DOCS.map((d, i) => { const f = path.join(TMP, `${d.topic}-${String(i).padStart(2, '0')}.txt`); fs.writeFileSync(f, d.text + '\nកិច្ចប្រជុំនឹងធ្វើនៅថ្ងៃទី២០ ខែមីនា ឆ្នាំ២០២៦\n'); return f; });
  files.push(path.join(FIX, 'khmer-textlayer-long.pdf'));

  const browser = await pw[ENGINE].launch();
  const errors = [], reqs = [];
  const device = async (preset, tag) => {
    const ctx = await browser.newContext({ ...pw.devices[preset] });
    await ctx.addInitScript(() => {
      try { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) { /* ignore */ }
      window.__saved = [];
      globalThis.__masSaveFile = async (blob, name) => { const b = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); window.__saved.push({ name, b64: btoa(s) }); return true; };
    });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(tag + ': ' + e.message));
    p.on('request', (r) => { const m = /\/api\/(\w[\w-]*)\.php/.exec(r.url()); if (m && !['session', 'login', 'sync', 'ping', 'logout'].includes(m[1])) { let b = {}; try { b = JSON.parse(r.postData() || '{}'); } catch (_) { /* ignore */ } reqs.push({ dev: tag, api: m[1], op: b.op, body: r.postData() || '' }); } });
    await p.goto(BASE);
    await p.waitForFunction(() => window.__mas && !document.getElementById('lock-submit').disabled, null, { timeout: 30000 });
    await p.fill('#lock-password', PW); await p.click('#lock-submit'); await p.waitForSelector('#lock', { state: 'hidden' });
    await p.click('#lib-enable'); await p.waitForSelector('#lib:not([hidden])');
    return p;
  };
  const step = async (name, fn) => { n++; try { const i = await fn(); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); } catch (e) { fails++; console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 3).join(' / ')}`); for (const p of [A, B].filter(Boolean)) { try { if (await p.isVisible('#actions:not([hidden])')) await p.click('#actions-cancel'); if (await p.isVisible('#dialog:not([hidden])')) await p.click('#dialog-cancel:not([hidden]), #dialog-ok'); } catch (_) { /* ignore */ } } } };
  const okDialog = async (p) => { await p.waitForSelector('#dialog:not([hidden])'); await p.click('#dialog-ok'); await p.waitForSelector('#dialog', { state: 'hidden' }); };
  const sheet = async (p, k) => { await p.waitForSelector('#actions:not([hidden])'); await p.click(`#actions-list [data-k="${k}"]`); };
  const tr = (p, k) => p.evaluate((key) => import('./assets/js/i18n.js').then((m) => m.t(key)), k);
  const dialogTitled = (p, title, timeout = 60000) => p.waitForFunction((t) => !document.getElementById('dialog').hidden && document.getElementById('dialog-title').textContent === t, title, { timeout });
  const syncNow = (p) => p.evaluate(() => window.__mas.syncui.engine.sync().catch((e) => e.code));
  const day = (p, k) => p.evaluate((k) => { const d = new Date(); d.setDate(d.getDate() + k); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }, k);
  const idOf = (p, name) => p.evaluate((name) => { const d = window.__mas.library.all.find((x) => (x.name || '').includes(name) || (x.title || '').includes(name)); return d ? d.id : null; }, name);
  const openWork = async (p, tab) => { if (await p.evaluate(() => !window.__mas.work.isOpen)) await p.click('#appnav [data-nav="work"]'); await p.waitForSelector('#wview:not([hidden]) .w-tabs'); if (tab) await p.click(`#wview [data-wtab="${tab}"]`); };
  const home = async (p) => { await p.evaluate(() => { const m = window.__mas; if (m.writer && m.writer.isOpen) m.writer.close(); if (m.knowledge && m.knowledge.close) m.knowledge.close(); if (m.calendar.isOpen) m.calendar.close(); }); await p.click('#appnav [data-nav="home"]').catch(() => {}); };
  const aiCount = (api, dev) => reqs.filter((r) => r.api === api && (!dev || r.dev === dev)).length;
  let A, B, code, ids = {}, today, tomorrow, evId;

  // ---------------------------------------------------------------- the day before: the library on the tablet
  A = await device('Galaxy Tab S4 landscape', 'tablet');
  await A.setInputFiles('#bulk-files', files);
  await A.waitForSelector('#dialog:not([hidden])'); await A.click('#dialog-ok');
  await A.waitForFunction(() => { const s = window.__mas.importState(); return s && !s.running && s.endedAt; }, null, { timeout: 300000, polling: 300 });
  if (await A.isVisible('#dialog:not([hidden]) #dialog-ok')) await A.click('#dialog-ok');
  for (let t0 = Date.now(); (await A.evaluate(async () => (await window.__mas.library.vault.kvKeys('text:')).length)) < files.length; await A.waitForTimeout(400)) if (Date.now() - t0 > 180000) throw new Error('texts not stored');
  for (let i = 0; i < 4; i++) ids['d' + i] = await idOf(A, path.basename(files[i], '.txt'));
  ids.pdf = await idOf(A, 'khmer-textlayer-long');
  today = await day(A, 0); tomorrow = await day(A, 1);
  const yest = await day(A, -1);
  // what an earlier day left behind: the meeting (from a scanned invitation), a project, a task
  evId = await A.evaluate(async ({ MEET, today, yest, ids }) => {
    const m = window.__mas, c = m.calendar, w = m.work;
    c.upsert({ title: MEET, date: yest, start: '09:00', end: '10:00', notes: 'បានសម្រេចពន្យារការពិភាក្សា' });
    const ev = c.upsert({ title: MEET, date: today, start: '23:30', end: '23:50', location: 'បន្ទប់ B2', doc: { id: ids.d0, name: 'invitation' }, agenda: ['ពិនិត្យសេចក្តីព្រាង', 'ផ្សេងៗ'] });
    await w.saveProject({ id: 'p-day', name: 'គម្រោងធនធានទឹក', docs: [ids.d1, ids.pdf], events: [ev.id], decisions: [{ id: 'dc1', text: 'ប្រើសេចក្តីព្រាងទី២', date: yest }], issues: [{ id: 'is1', text: 'ថវិកាមិនទាន់ច្បាស់', done: false }] });
    await w.saveTask({ id: 't-over', title: 'ផ្ញើរបាយការណ៍', due: yest });
    for (const d of m.library.all) d.openedAt = Date.now();
    return ev.id;
  }, { MEET, today, yest, ids });

  await step('Morning: Work opens on "Today" with the meeting, the overdue task and the meeting\'s documents — built on the device, no AI request', async () => {
    await openWork(A);
    await A.evaluate(() => window.__mas.work.render());
    await A.click('#wview [data-part="morning"]'); await A.waitForSelector('#w-t-meet');
    assert((await A.textContent('#w-t-meet')).includes(MEET), 'meeting listed');
    assert((await A.textContent('#w-t-over')).includes('ផ្ញើរបាយការណ៍'), 'overdue task');
    assert(reqs.length === 0, 'AI requests: ' + reqs.map((r) => r.api).join());
    return 'meeting, overdue task; 0 AI requests';
  });

  await step('Before the meeting: preparation gathers the invitation, project documents, the earlier meeting, the decision and open issue', async () => {
    await A.click(`#w-t-meet [data-prep="${evId}"]`); await A.waitForSelector('#w-prepbox');
    const tx = await A.textContent('#w-prepbox');
    for (const s of ['ពិនិត្យសេចក្តីព្រាង', 'បានសម្រេចពន្យារការពិភាក្សា', 'ប្រើសេចក្តីព្រាងទី២', 'ថវិកាមិនទាន់ច្បាស់']) assert(tx.includes(s), 'missing ' + s);
    const docs = await A.locator('#w-prepbox [data-pdoc]').evaluateAll((els) => els.map((e) => e.dataset.pdoc));
    assert(docs.includes(ids.d0) && docs.includes(ids.d1) && docs.includes(ids.pdf), 'documents: ' + docs.length);
    await A.click('#dialog-cancel'); await A.waitForSelector('#dialog', { state: 'hidden' });
    return `${docs.length} documents gathered, nothing sent`;
  });

  await step('In the meeting: the PDF opens, a pen circle asks the AI about a paragraph and the answer card appears; a handwritten mark and a note are kept', async () => {
    await home(A);
    await A.evaluate((id) => window.__mas.library.open(id), ids.pdf);
    await A.waitForFunction(() => window.__mas.state.doc && window.__mas.viewer.pages.length && window.__mas.indexer.complete, null, { timeout: 60000 });
    const pen = (pts) => A.evaluate((pts) => { const el = document.getElementById('viewer'); const ev = (t, q) => el.dispatchEvent(new PointerEvent(t, { pointerType: 'pen', pointerId: 3, isPrimary: true, clientX: q[0], clientY: q[1], buttons: t === 'pointerup' ? 0 : 1, pressure: t === 'pointerup' ? 0 : 0.5, bubbles: true, cancelable: true })); ev('pointerdown', pts[0]); pts.slice(1).forEach((q) => ev('pointermove', q)); ev('pointerup', pts[pts.length - 1]); }, pts);
    const l = await A.evaluate(async () => { const v = window.__mas.viewer; const m = await v.getTextModel(0); const l = m.lines.filter((x) => x.text.length > 45 && x.x1 - x.x0 > m.wPts * 0.5)[1]; v.scrollToRect(0, { x0: 0, y0: l.y0 / m.hPts - 0.02, x1: 1, y1: l.y1 / m.hPts }, 0.45); await new Promise((r) => setTimeout(r, 300)); const r = v.pages[0].el.getBoundingClientRect(), k = r.width / m.wPts; return { x0: r.left + l.x0 * k, x1: r.left + l.x1 * k, y0: r.top + l.y0 * k, y1: r.top + l.y1 * k }; });
    const cx = (l.x0 + l.x1) / 2, cy = (l.y0 + l.y1) / 2, rx = (l.x1 - l.x0) / 2 + 8, ry = (l.y1 - l.y0) / 2 + 5;
    await A.click('#btn-pen'); await A.waitForTimeout(200);
    await pen(Array.from({ length: 61 }, (_, i) => { const a = Math.PI + i / 60 * 1.05 * 2 * Math.PI; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; }));
    await A.waitForFunction(() => document.querySelectorAll('.card .card-foot:not([hidden])').length >= 1, null, { timeout: 30000 });
    await A.click('#btn-note'); await A.waitForTimeout(200);
    await pen(Array.from({ length: 25 }, (_, i) => [l.x0 + i * 8, l.y1 + 30]));
    await A.evaluate(() => { window.__mas.notes.setHtml('<p>កំណត់ត្រាប្រជុំ WORKDAY-NOTE</p>'); window.__mas.library.markNotesDirty(); });
    await A.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.dirty && !l.saving && !l.notesDirty; }, null, { timeout: 20000 });
    const s = await A.evaluate(() => ({ ann: window.__mas.annotations.count, cards: document.querySelectorAll('.card .card-foot:not([hidden])').length }));
    assert(s.ann >= 1 && s.cards >= 1 && aiCount('ask') === 1, JSON.stringify(s) + ' ask=' + aiCount('ask'));
    await A.evaluate(() => document.getElementById('btn-new').click());
    await A.waitForFunction(() => !window.__mas.state.doc);
    return `1 AI answer, ${s.ann} pen mark(s), notes saved`;
  });

  await step('After the meeting: minutes from the record — only confirmed items; the confirmed responsibility becomes a task with its deadline', async () => {
    await openWork(A, 'write'); await A.waitForSelector('#dview:not([hidden]) #d-minutes');
    await A.click('#d-minutes'); await A.waitForSelector('#dm-rec');
    await A.fill('#dm-info', MEET); await A.fill('#dm-rec', RECORD);
    await okDialog(A); await A.waitForSelector('#dm-review', { timeout: 30000 });
    const rows = await A.locator('#dm-review li').evaluateAll((els) => els.map((e) => ({ g: e.querySelector('input').dataset.g, on: e.querySelector('input').checked, bad: e.classList.contains('bad') })));
    assert(rows.some((r) => r.bad && !r.on), 'an unverified item is left unticked');
    await A.check('#dm-tasks');
    const before = await A.evaluate(() => window.__mas.work.tasks.length);
    await okDialog(A); await A.waitForSelector('#d-text');
    const t = await A.evaluate(() => window.__mas.work.tasks);
    assert(t.length === before + 1 && t[t.length - 1].due && t[t.length - 1].src && t[t.length - 1].src.quote, 'task with deadline and source');
    const d = await A.evaluate(() => window.__mas.writer.draft());
    assert(d.kind === 'minutes' && d.ai, 'minutes draft');
    ids.minutes = d.id; ids.task = t[t.length - 1].id;
    await A.evaluate(async () => { await window.__mas.writer._q; await window.__mas.work._q; });
    return `minutes draft + task due ${t[t.length - 1].due}`;
  });

  await step('Sync is turned on at the tablet: recovery code confirmed, everything sent', async () => {
    await home(A);
    await A.click('#btn-settings'); await A.waitForFunction(() => { const e = document.getElementById('btn-sync-on'); if (!e.hidden) document.getElementById('sync-adv').open = true; return !e.hidden; }, null, { timeout: 15000 });
    await A.click('#btn-sync-on'); await sheet(A, 'go');
    await dialogTitled(A, await tr(A, 'syncCodeTitle'), 10000);
    code = (await A.textContent('#dialog-body .sync-code')).trim();
    await A.fill('#dialog-input', code.replace(/-/g, '').slice(-4)); await A.click('#dialog-ok');
    await dialogTitled(A, await tr(A, 'syncDoneTitle'), 120000); await A.click('#dialog-ok');
    await A.click('#settings-close');
    assert(await A.evaluate(() => window.__mas.syncui.engine.state === 'synced'), 'synced');
    return 'synced';
  });

  await step('Later on the phone: after joining, the documents, notes, meetings, project, tasks and the minutes draft are all there', async () => {
    B = await device('iPhone 13', 'phone');
    await B.click('#btn-settings'); await B.waitForFunction(() => { const e = document.getElementById('btn-sync-join'); if (!e.hidden) document.getElementById('sync-adv').open = true; return !e.hidden; }, null, { timeout: 15000 });
    await B.click('#btn-sync-join'); await sheet(B, 'code');
    await dialogTitled(B, await tr(B, 'syncJoinCode'), 10000);
    await B.fill('#dialog-input', code); await B.click('#dialog-ok');
    await dialogTitled(B, await tr(B, 'syncDoneTitle'), 120000); await B.click('#dialog-ok');
    await B.click('#settings-close');
    await B.waitForFunction(() => window.__mas.work.loaded && window.__mas.writer, null, { timeout: 20000 });
    const s = await B.evaluate(() => { const m = window.__mas; return { docs: m.library.all.length, notes: m.notes.cleanHtml, cal: m.calendar.events.map((e) => e.title), proj: m.work.projects.map((p) => p.id), tasks: m.work.tasks.map((k) => k.id), drafts: (m.writer.drafts || []).map((d) => d.id) }; });
    assert(s.docs === files.length, 'documents: ' + s.docs);
    assert(s.notes.includes('WORKDAY-NOTE') && s.cal.includes(MEET), 'notes / meetings');
    assert(s.proj.includes('p-day') && s.tasks.includes(ids.task) && s.tasks.includes('t-over'), 'project / tasks: ' + JSON.stringify(s.tasks));
    if (!s.drafts.length) await B.evaluate(() => window.__mas.writer.load && window.__mas.writer.load());
    const drafts = await B.evaluate(() => (window.__mas.writer.drafts || []).map((d) => d.id));
    assert(drafts.includes(ids.minutes), 'minutes draft: ' + JSON.stringify(drafts));
    return `${s.docs} documents, ${s.tasks.length} tasks, ${drafts.length} draft(s)`;
  });

  await step('Drafting on the phone: AI first draft, a consistency check against a library document (verified quotes), Word export', async () => {
    await openWork(B, 'write'); await B.waitForSelector('#dview:not([hidden]) #d-ai');
    await B.click('#d-ai'); await B.waitForSelector('#da-ins');
    await B.fill('#da-ins', 'លិខិតជូនដំណឹងអំពីការពន្យារពេលកិច្ចប្រជុំ'); await B.fill('#da-facts', 'កិច្ចប្រជុំនឹងធ្វើនៅថ្ងៃទី១២ ខែមីនា ឆ្នាំ២០២៦');
    await okDialog(B); await B.waitForSelector('#d-text', { timeout: 30000 });
    await B.locator('#d-text').evaluate((el) => { el.value += '\nកិច្ចប្រជុំនឹងធ្វើនៅថ្ងៃទី១២ ខែមីនា ឆ្នាំ២០២៦'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await B.click('#d-cons'); await B.waitForSelector('#dc-list');
    await B.locator(`#dc-list input[value="${ids.d1}"]`).check();
    await okDialog(B);
    await B.waitForSelector('#d-cons-list li', { timeout: 30000 });
    const rows = await B.locator('#d-cons-list li').evaluateAll((els) => els.map((e) => e.classList.contains('bad')));
    assert(rows.includes(false), 'a verified difference: ' + JSON.stringify(rows));
    await B.click('#d-export'); await sheet(B, 'docx');
    await B.waitForFunction(() => window.__saved.length === 1);
    const f = path.join(TMP, 'day.docx'); fs.writeFileSync(f, Buffer.from(await B.evaluate(() => window.__saved[0].b64), 'base64'));
    const out = execFileSync('python3', ['-c', 'import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print(len(z.read("word/document.xml")))', f], { encoding: 'utf8' });
    ids.draftB = await B.evaluate(() => window.__mas.writer.draft().id);
    await B.evaluate(async () => { await window.__mas.writer._q; });
    return `${rows.length} difference(s) listed; valid .docx (${out.trim()} bytes of document.xml)`;
  });

  await step('Back on the tablet: the task completed on the phone and the phone\'s new draft arrive; the tablet\'s edit to the minutes reaches the phone', async () => {
    await home(B);   // an open editor holds incoming draft changes until it is closed (never overwrites typing)
    await B.evaluate(async (id) => { await window.__mas.work.toggleTask(id); await window.__mas.work._q; }, ids.task);
    await A.evaluate(async (id) => { const w = window.__mas.writer; const d = w.drafts.find((x) => x.id === id); await w.putDraft({ ...d, text: d.text + '\nWORKDAY-EDIT-A' }); await w._q; }, ids.minutes);
    for (let i = 0; i < 3; i++) { await syncNow(B); await syncNow(A); }
    await A.waitForFunction(({ t, d }) => { const m = window.__mas; const k = m.work.tasks.find((x) => x.id === t); return k && k.done && m.writer.drafts.some((x) => x.id === d); }, { t: ids.task, d: ids.draftB }, { timeout: 30000 });
    await syncNow(B);
    await B.waitForFunction((id) => { const d = window.__mas.writer.drafts.find((x) => x.id === id); return d && d.text.includes('WORKDAY-EDIT-A'); }, ids.minutes, { timeout: 30000 });
    return 'task done, draft and edit merged both ways';
  });

  await step('The server holds no readable task, note, draft, meeting or document text', async () => {
    const all = [];
    const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); f.isDirectory() ? walk(p) : all.push(fs.readFileSync(p)); } };
    walk(path.join(STORE, 'sync'));
    for (const w of ['WORKDAY-NOTE', 'WORKDAY-EDIT-A', 'ផ្ញើរបាយការណ៍', 'ថវិកាមិនទាន់ច្បាស់', MEET, 'សម្រេចពន្យារពេល', DOCS[1].text.slice(40, 80), code.replace(/-/g, '')]) assert(!all.some((b) => b.includes(Buffer.from(w))), 'readable on server: ' + w.slice(0, 20));
    const logs = fs.readdirSync(STORE).filter((f) => /log/i.test(f)).map((f) => { try { return fs.readFileSync(path.join(STORE, f)); } catch (_) { return Buffer.alloc(0); } });
    assert(!logs.some((b) => b.includes(Buffer.from('សម្រេចពន្យារពេល'))), 'meeting record text in a server log');
    return `${all.length} server files checked`;
  });

  await step('AI use over the whole day: only the explicit steps (1 answer, 1 minutes, 1 draft, 1 consistency check) — nothing in the background', async () => {
    const by = {}; for (const r of reqs) { const k = r.api + (r.op ? ':' + r.op : ''); by[k] = (by[k] || 0) + 1; }
    assert(by.ask === 1 && by['write:minutes'] === 1 && by['write:draft'] === 1 && by['write:consistency'] === 1 && Object.keys(by).length === 4, JSON.stringify(by));
    return JSON.stringify(by);
  });

  await step('No page errors on either device', async () => { assert(!errors.length, errors.slice(0, 3).join(' | ')); return 'none'; });

  console.log(`\n${n - fails}/${n} working-day steps passed (${ENGINE}: tablet + phone)`);
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
