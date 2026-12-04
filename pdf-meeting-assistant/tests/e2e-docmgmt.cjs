// v2.2 document management in the browser: the text of a saved document is kept (encrypted, on the device),
// duplicate warning, details (category / status / classification / date / tags), on-device suggestions, related
// documents with reasons, linking a revision as a version and making an older version current, recycle bin
// (restore, permanent delete), and the AI rules by classification (confidential asks, restricted never sends,
// general questions unaffected) against the TEST-ONLY mock AI.
// All letters are SYNTHETIC, generated below — never real documents.
// Usage: BASE=http://127.0.0.1:83L0/ STORE=/tmp/mas-lane-L node tests/e2e-docmgmt.cjs   (after tests/run-local-port.sh L)
const pw = require('playwright');
const path = require('path'); const fs = require('fs'); const os = require('os');
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const STORE = process.env.STORE || '/tmp/mas-test';
const ENGINE = process.env.ENGINE || 'chromium';
const DEVICE = process.env.DEVICE || 'Galaxy Tab S4 landscape';
const FIX = path.join(__dirname, 'fixtures');
const PW = 'meeting-pass-2026';
let fails = 0, n = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
const mockAll = () => { const f = path.join(STORE, 'mock.jsonl'); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []; };

// ------------------------------------------------------------------ synthetic letters
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mas-docmgmt-'));
const head = 'ព្រះរាជាណាចក្រកម្ពុជា\nជាតិ សាសនា ព្រះមហាក្សត្រ\nក្រសួងសាកល្បងឌីជីថល\n';
const body = (extra) => [
  'សូមគោរពជូន ឯកឧត្តម ប្រធាននាយកដ្ឋានសាកល្បង',
  'ក្រសួងសាកល្បងឌីជីថល សូមជម្រាបជូនថា សិក្ខាសាលាស្តីពីការគ្រប់គ្រងឯកសារអេឡិចត្រូនិក នឹងប្រព្រឹត្តទៅនៅសាលប្រជុំធំ។',
  'អង្គសិក្ខាសាលានឹងពិភាក្សាអំពីការរក្សាទុកឯកសារ ការស្វែងរក និងការការពារព័ត៌មាន។',
  extra,
  'អាស្រ័យដូចបានជម្រាបជូនខាងលើ សូមឯកឧត្តមមេត្តាជ្រាប និងចូលរួមដោយក្តីអនុគ្រោះ។',
  'សូមឯកឧត្តមទទួលនូវការគោរពដ៏ខ្ពង់ខ្ពស់អំពីខ្ញុំ។',
].join('\n');
const LETTERS = {
  'letter-a.txt': head + 'លេខ ១២៣/២៥ សសក\nកម្មវត្ថុ៖ ការអញ្ជើញចូលរួមសិក្ខាសាលាសាកល្បង\nថ្ងៃទី១៥ ខែមករា ឆ្នាំ២០២៥\n' + body('សិក្ខាសាលានឹងចាប់ផ្តើមនៅម៉ោង ៨:០០ ព្រឹក។'),
  'letter-b.txt': head + 'លេខ ២០៤/២៥ សសក\nកម្មវត្ថុ៖ របាយការណ៍លទ្ធផលសិក្ខាសាលាសាកល្បង\nយោង៖ លិខិតលេខ ១២៣/២៥ សសក\nថ្ងៃទី៣ ខែកុម្ភៈ ឆ្នាំ២០២៥\n'
    + 'របាយការណ៍នេះសង្ខេបលទ្ធផលសំខាន់ៗ ការចូលរួម និងអនុសាសន៍សម្រាប់ជំហានបន្ទាប់ ដែលខុសពីលិខិតអញ្ជើញទាំងស្រុង។\nតារាងចំនួនអ្នកចូលរួមតាមនាយកដ្ឋាន និងការវាយតម្លៃគុណភាព។',
  'letter-a-rev.txt': head + 'លេខ ១២៣/២៥ សសក\nកម្មវត្ថុ៖ ការអញ្ជើញចូលរួមសិក្ខាសាលាសាកល្បង\nថ្ងៃទី១៦ ខែមករា ឆ្នាំ២០២៥\n' + body('សិក្ខាសាលានឹងចាប់ផ្តើមនៅម៉ោង ៩:០០ ព្រឹក (កែប្រែ)។'),
};
for (const [f, txt] of Object.entries(LETTERS)) fs.writeFileSync(path.join(TMP, f), txt);
fs.copyFileSync(path.join(TMP, 'letter-a.txt'), path.join(TMP, 'letter-a-copy.txt'));

(async () => {
  const browser = await pw[ENGINE].launch();
  const ctx = await browser.newContext({ ...pw.devices[DEVICE] });
  await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b) b.click(); }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }); } catch (_) {} });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const ai = []; page.on('request', (r) => { const m = /\/api\/(ask|compare|chat|handwriting|overview|search-rank)\.php/.exec(r.url()); if (m) ai.push(m[1]); });
  const M = (fn, a) => page.evaluate(fn, a);
  const step = async (name, fn) => { n++; try { const i = await fn(); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); } catch (e) { fails++; console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 3).join(' / ')}`); console.log('      state: ' + JSON.stringify(await M(() => { const c = window.__mas.chat; const v = c.conv; return { busy: !!c.busy, scope: c.scope, dlg: !document.getElementById('dialog').hidden, acts: !document.getElementById('actions').hidden, msgs: v ? v.msgs.map((m) => [m.role, (m.text || '').slice(0, 60), m.error || '']) : [] }; }).catch((x) => x.message))); } };
  const saved = () => page.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.dirty && !l.notesDirty && !l.saving; }, null, { timeout: 20000 });
  const libDoc = (id) => M((id) => { const d = window.__mas.library.all.find((x) => x.id === id); return d ? { ...d } : null; }, id);
  const textOf = (id) => M((id) => window.__mas.library._text(id), id);
  const home = async () => { if (await M(() => !!window.__mas.state.doc)) { await M(() => document.getElementById('btn-new').click()); } await page.waitForSelector('#lib:not([hidden])'); await page.waitForTimeout(200); };
  const openFile = async (file) => {
    const prev = await M(() => (window.__mas.state.doc ? window.__mas.state.doc.docId : null));
    await page.setInputFiles('#file-input', file);
    await page.waitForFunction((prev) => { const d = window.__mas.state.doc; return d && d.docId !== prev && d.libId; }, prev, { timeout: 60000 });
    await saved();
    const id = await M(() => window.__mas.state.doc.libId);
    // the text is stored once the pages are read
    // (polled from here: a page function returning a Promise would count as "true" at once)
    for (let t0 = Date.now(); !(await textOf(id)).length; await page.waitForTimeout(300)) if (Date.now() - t0 > 90000) throw new Error('text not stored for ' + id);
    return id;
  };
  const menu = async (id, key) => {
    await home();
    if (await page.isVisible('[data-chip="all"]')) await page.click('[data-chip="all"]');
    await page.click(`.lib-item[data-id="${id}"] .lib-more`);
    await page.waitForSelector('#actions:not([hidden])');
    await page.click(`#actions-list [data-k="${key}"]`);
  };
  const sheet = async (key) => { await page.waitForSelector(`#actions:not([hidden]) #actions-list [data-k="${key}"]`); await page.click(`#actions-list [data-k="${key}"]`); };
  const dialogOk = async () => { await page.waitForSelector('#dialog:not([hidden])'); await page.click('#dialog-ok'); await page.waitForSelector('#dialog', { state: 'hidden' }); };
  const dialogText = async () => { await page.waitForSelector('#dialog:not([hidden])'); return page.textContent('#dialog-body'); };

  await page.goto(BASE);
  await page.waitForSelector('#lock:not([hidden])'); await page.fill('#lock-password', PW); await page.click('#lock-submit');
  await page.waitForSelector('#lock', { state: 'hidden', timeout: 20000 });
  await page.click('#lib-enable'); await page.waitForSelector('#lib:not([hidden])');
  const ids = {};

  await step('PDF with a text layer: once its pages are read the text is kept with the document (encrypted, this device), with hash and original name', async () => {
    ids.pdf = await openFile(path.join(FIX, 'khmer-textlayer.pdf'));
    const d = await libDoc(ids.pdf), t = await textOf(ids.pdf);
    const raw = await M((id) => window.__mas.library.vault.kvGet('text:' + id).then((r) => r && r.source), ids.pdf);
    assert(/[ក-៿]/.test(t) && raw === 'pdf', 'text stored: ' + t.length + ' ' + raw);
    assert(/^[0-9a-f]{64}$/.test(d.sha256 || '') && d.origName === 'khmer-textlayer.pdf', JSON.stringify({ sha: d.sha256, o: d.origName }));
    return `${t.length} characters of Khmer text`;
  });

  await step('Synthetic letters saved; the same file again is saved too, with a duplicate warning (nothing deleted)', async () => {
    for (const f of ['letter-a.txt', 'letter-b.txt', 'letter-a-rev.txt']) ids[f] = await openFile(path.join(TMP, f));
    const toasts = [];
    // every message the library shows (a later toast can replace this one within the same moment)
    await M(() => { window.__toasts = []; const c = window.__mas.library.c; const o = c.toast; c.toast = (m, ms) => { window.__toasts.push(m); return o(m, ms); }; });
    ids.copy = await openFile(path.join(TMP, 'letter-a-copy.txt'));
    await page.waitForFunction(() => window.__toasts.some((x) => /ដូចគ្នា|identical/.test(x)), null, { timeout: 5000 }).catch(() => {});   // shown shortly after saving
    toasts.push(...(await M(() => window.__toasts)));
    const a = await libDoc(ids['letter-a.txt']), c = await libDoc(ids.copy);
    assert(a.sha256 === c.sha256 && a.id !== c.id, 'two documents with one hash');
    assert(toasts.some((x) => /ដូចគ្នា|identical/.test(x)), 'duplicate toast: ' + JSON.stringify(toasts));
    return '4 letters, duplicate warned';
  });

  await step('Recycle bin: delete moves to the bin (hidden from the list), restore brings it back, permanent delete asks and removes it', async () => {
    await menu(ids.copy, 'delete');
    const body = await dialogText(); assert(/letter-a-copy/.test(body) && /ស្វ័យប្រវត្តិ|automatically/.test(body), 'bin dialog names the document and says nothing is removed automatically: ' + body);
    await dialogOk(); await page.waitForTimeout(300);
    let s = await M((id) => ({ inList: !!document.querySelector(`.lib-item[data-id="${id}"]`), chip: (document.querySelector('[data-chip="bin"]') || {}).textContent || '' }), ids.copy);
    assert(!s.inList && /\(១\)|\(1\)/.test(s.chip), 'binned: ' + JSON.stringify(s));
    await page.click('[data-chip="bin"]'); await page.waitForSelector(`.lib-item[data-id="${ids.copy}"]`);
    await page.click(`.lib-item[data-id="${ids.copy}"] .lib-more`); await sheet('restore'); await page.waitForTimeout(300);
    s = await libDoc(ids.copy); assert(!s.binnedAt, 'restored');
    assert(await page.isVisible(`.lib-item[data-id="${ids.copy}"]`), 'back in the list');
    await menu(ids.copy, 'delete'); await dialogOk(); await page.waitForTimeout(300);
    await page.click('[data-chip="bin"]'); await page.click(`.lib-item[data-id="${ids.copy}"] .lib-more`); await sheet('purge');
    await dialogText(); await dialogOk(); await page.waitForTimeout(500);
    const gone = await M(async (id) => { const l = window.__mas.library; const all = await l.vault.listDocs(); return { meta: all.some((d) => d.id === id), text: !!(await l.vault.kvGet('text:' + id)) }; }, ids.copy);
    assert(!gone.meta && !gone.text, 'purged: ' + JSON.stringify(gone));
    return 'bin → restore → bin → deleted permanently (and its text)';
  });

  await step('Details: category, status, classification, document date and tags are saved and shown as labels', async () => {
    await menu(ids['letter-b.txt'], 'details');
    await page.waitForSelector('#dm-cat');
    await page.selectOption('#dm-cat', 'report'); await page.selectOption('#dm-status', 'review'); await page.selectOption('#dm-class', 'internal');
    await page.fill('#dm-date', '2025-02-03'); await page.fill('#dm-tags', 'សិក្ខាសាលា, Workshop, សិក្ខាសាលា');
    await dialogOk(); await page.waitForTimeout(300);
    const d = await libDoc(ids['letter-b.txt']);
    assert(d.category === 'report' && d.status === 'review' && d.classification === 'internal' && d.docDate === '2025-02-03', JSON.stringify(d));
    assert(JSON.stringify(d.tags) === JSON.stringify(['សិក្ខាសាលា', 'Workshop']), 'tags de-duplicated: ' + JSON.stringify(d.tags));
    const badges = await page.$$eval(`.lib-item[data-id="${ids['letter-b.txt']}"] .lib-badge`, (b) => b.map((x) => x.className));
    assert(badges.some((c) => /st-review/.test(c)) && badges.some((c) => /cl-internal/.test(c)), 'badges: ' + badges);
    return badges.length + ' labels';
  });

  await step('Suggestions (on the device): category, document date and tags ticked; renaming unticked, original name kept', async () => {
    const n0 = ai.length;
    const before = await libDoc(ids['letter-a.txt']);
    await menu(ids['letter-a.txt'], 'suggest');
    const body = await dialogText();
    const boxes = await page.$$eval('#dialog-body [data-sug]', (b) => b.map((x) => [x.dataset.sug, x.checked]));
    const map = Object.fromEntries(boxes);
    assert(map.name === false && map.cat === true && map.date === true, 'suggestion boxes: ' + JSON.stringify(boxes) + ' ' + body);
    assert(/អញ្ជើញ|nvitation/.test(body) && /2025-01-15/.test(body), 'invitation + date suggested: ' + body);
    await dialogOk(); await page.waitForTimeout(300);
    const d = await libDoc(ids['letter-a.txt']);
    assert(d.category === 'invitation' && d.docDate === '2025-01-15' && d.title === before.title && d.origName === 'letter-a.txt', JSON.stringify({ c: d.category, dd: d.docDate, t: d.title, o: d.origName }));
    assert(ai.length === n0, 'no AI request for suggestions');
    return `category ${d.category}, date ${d.docDate}, ${(d.tags || []).length} tags; name unchanged`;
  });

  await step('Related documents list the reason (refers to letter no. 123/25); a likely revision can be linked as version 2', async () => {
    await menu(ids['letter-b.txt'], 'related');
    await page.waitForSelector('#actions:not([hidden])');
    const items = await page.$$eval('#actions-list .action-item', (b) => b.map((x) => [x.dataset.k, x.textContent]));
    const a = items.find(([k]) => k === ids['letter-a.txt']);
    assert(a && /123\/25/.test(a[1]) && /យោង|refers/.test(a[1]), 'reason shown: ' + JSON.stringify(items));
    await page.click('#actions-cancel');
    // the revised invitation: related to letter A as a probable revision → link
    await menu(ids['letter-a-rev.txt'], 'related');
    await sheet(ids['letter-a.txt']);
    await page.waitForSelector('#actions:not([hidden]) [data-k="link"]');
    const note = await page.textContent('#actions-list .action-note');
    await page.click('#actions-list [data-k="link"]'); await page.waitForTimeout(400);
    const rev = await libDoc(ids['letter-a-rev.txt']);
    assert(rev.versionOf === ids['letter-a.txt'] && rev.version === 2, JSON.stringify({ v: rev.versionOf, n: rev.version }));
    await home();
    const vis = await M((ids) => ({ a: !!document.querySelector(`.lib-item[data-id="${ids[0]}"]`), r: !!document.querySelector(`.lib-item[data-id="${ids[1]}"]`), badge: (document.querySelector(`.lib-item[data-id="${ids[1]}"]`) || document.body).textContent }), [ids['letter-a.txt'], ids['letter-a-rev.txt']]);
    assert(!vis.a && vis.r && /២ កំណែ|2 versions/.test(vis.badge), 'only the current version listed: ' + JSON.stringify({ a: vis.a, r: vis.r }));
    return note.trim();
  });

  await step('Versions: the older version can be made current again (nothing deleted)', async () => {
    await menu(ids['letter-a-rev.txt'], 'versions');
    await sheet(ids['letter-a.txt']); await sheet('current'); await page.waitForTimeout(400);
    await home();
    const vis = await M((ids) => ({ a: !!document.querySelector(`.lib-item[data-id="${ids[0]}"]`), r: !!document.querySelector(`.lib-item[data-id="${ids[1]}"]`) }), [ids['letter-a.txt'], ids['letter-a-rev.txt']]);
    const both = await M(async (ids) => { const all = await window.__mas.library.vault.listDocs(); return ids.every((id) => all.some((d) => d.id === id)); }, [ids['letter-a.txt'], ids['letter-a-rev.txt']]);
    assert(vis.a && !vis.r && both, JSON.stringify({ ...vis, both }));
    return 'version 1 current; version 2 kept';
  });

  await step('One-tap version comparison (on the device, nothing sent): the changed sentences are shown as removed / added', async () => {
    const before = ai.length;
    await menu(ids['letter-a-rev.txt'] , 'versions').catch(async () => { await menu(ids['letter-a.txt'], 'versions'); });
    await sheet(ids['letter-a-rev.txt']); await sheet('cmp');
    await page.waitForSelector('#cmp-diff');
    const r = await M(() => ({ count: document.getElementById('cmp-count').textContent, del: [...document.querySelectorAll('#cmp-diff .cmp-del')].map((e) => e.textContent), add: [...document.querySelectorAll('#cmp-diff .cmp-add')].map((e) => e.textContent), skip: document.querySelectorAll('#cmp-diff .cmp-skip').length }));
    await page.click('#dialog-ok');
    assert(r.del.some((x) => /៨:០០/.test(x)) && r.add.some((x) => /៩:០០/.test(x)) && r.del.some((x) => /១៥/.test(x)) && r.add.some((x) => /១៦/.test(x)), JSON.stringify(r));
    assert(r.del.length === 2 && r.add.length === 2 && r.skip >= 1, 'only the two changed lines: ' + JSON.stringify(r));
    assert(ai.length === before, 'a comparison sent an AI request');
    return r.count;
  });

  await step('Recently viewed: opened documents newest first; Timeline: ordered by the document\'s own date where known, labelled, with month headings', async () => {
    await home();
    await page.click('[data-chip="all"]');
    await page.click('[data-chip="recent"]'); await page.waitForTimeout(200);
    const rec = await M(() => { const L = window.__mas.library; const ids = [...document.querySelectorAll('#lib-list .lib-item')].map((e) => e.dataset.id); const tm = (id) => { const d = L.all.find((x) => x.id === id); return Math.max(d.openedAt || 0, d.lastOpenedAt || 0); }; return { ids, times: ids.map(tm), meta: document.querySelector('#lib-list .lib-item small').textContent }; });
    assert(rec.ids.length >= 3 && rec.times.every((t, i) => t > 0 && (i === 0 || rec.times[i - 1] >= t)), 'newest first: ' + JSON.stringify(rec.times));
    assert(/បានបើក|opened/.test(rec.meta), 'says when it was opened: ' + rec.meta);
    await page.click('[data-chip="time"]'); await page.waitForTimeout(200);
    const tl = await M(() => ({ heads: [...document.querySelectorAll('#lib-list .lib-month')].map((e) => e.textContent), rows: [...document.querySelectorAll('#lib-list .lib-item')].map((e) => ({ id: e.dataset.id, meta: e.querySelector('small').textContent })) }));
    const dated = tl.rows.filter((r) => /កាលបរិច្ឆេទឯកសារ|document date/.test(r.meta)), added = tl.rows.filter((r) => !/កាលបរិច្ឆេទឯកសារ|document date/.test(r.meta) && /បានបន្ថែម|added/.test(r.meta));
    assert(tl.heads.length >= 2 && dated.length >= 1 && added.length >= 1, JSON.stringify({ heads: tl.heads, dated: dated.length, added: added.length }));
    assert(tl.rows.findIndex((r) => r === added[0]) < tl.rows.findIndex((r) => r === dated[0]), 'documents dated 2025 come after those added now (newest first)');
    await page.click('[data-chip="all"]');
    return `${rec.ids.length} recent · timeline months ${tl.heads.join(', ')} · ${dated.length} by document date, ${added.length} by date added`;
  });

  // ---------------------------------------------------------------- AI rules by classification
  const setClass = async (id, c) => { await menu(id, 'details'); await page.waitForSelector('#dm-class'); await page.selectOption('#dm-class', c); await dialogOk(); await page.waitForTimeout(300); };
  const openDoc = async (id) => { await home(); await page.click(`.lib-item[data-id="${id}"] .lib-open`); await page.waitForFunction((id) => window.__mas.state.doc && window.__mas.state.doc.libId === id && window.__mas.indexer.complete, id, { timeout: 60000 }); };
  const ask = async (scope, q) => {
    await M((s) => { window.__mas.chat.show(); window.__mas.chat.setScope(s); window.__mas.chat.setInputMode('type'); }, scope);
    await page.waitForTimeout(250);
    await page.fill('#chat-text', q); await page.click('#chat-send');
    // the one-time disclosure for document questions (existing v1.8 behaviour) is accepted once
    await page.waitForTimeout(300);
    if (await page.isVisible('#dialog:not([hidden])') && /សួរអំពីឯកសារនេះ|Ask about this document/.test(await page.textContent('#dialog-title'))) await dialogOk();
  };
  const chatIdle = () => page.waitForFunction(() => !window.__mas.chat.busy, null, { timeout: 25000 });
  const lastMsg = () => M(() => { const v = window.__mas.chat.conv; const m = v && v.msgs[v.msgs.length - 1]; return m ? { role: m.role, text: m.text || '', err: m.error || '' } : null; });

  await step('Restricted document: a document question is never sent (0 requests), the reason is shown; a general question still works', async () => {
    await setClass(ids.pdf, 'restricted');
    await openDoc(ids.pdf);
    const n0 = ai.length, m0 = mockAll().length;
    await ask('document', 'តើឯកសារនេះនិយាយអំពីអ្វី?'); await chatIdle(); await page.waitForTimeout(400);
    const m = await lastMsg();
    assert(ai.length === n0 && mockAll().length === m0, 'nothing sent: ' + (ai.length - n0));
    assert(m && /not_allowed|កម្រិតសម្ងាត់|classification/.test(m.err + m.text), 'reason shown: ' + JSON.stringify(m));
    await ask('general', 'តើអនុក្រឹត្យ និងប្រកាស ខុសគ្នាដូចម្តេច?'); await chatIdle();
    const g = mockAll().slice(m0);
    assert(g.length === 1 && /<scope>general<\/scope>/.test(JSON.stringify(g[0].body)), 'general question sent: ' + g.length);
    return 'document question blocked; general question answered';
  });

  await step('Restricted document: reading its schedule (pages sent to the AI) is refused as well — no request', async () => {
    // still open and restricted. v2.3 review: schedule reading and AI reading of scanned pages also carry the document
    const m0 = mockAll().length; let sched = 0;
    const on = (r) => { if (/\/api\/(schedule|transcribe)\.php/.test(r.url())) sched++; };
    page.on('request', on);
    const r = await M(() => window.__mas.scheduleRaw().then(() => 'sent', (e) => e.code || String(e)));
    page.off('request', on);
    assert(r === 'not_allowed' && sched === 0 && mockAll().length === m0, `result ${r}, requests ${sched}`);
    return r;
  });

  await step('Confidential document: asks first naming the document; "Cancel" sends nothing, "Send" sends once and is remembered', async () => {
    await setClass(ids.pdf, 'confidential');
    await openDoc(ids.pdf);
    const m0 = mockAll().length;
    await ask('document', 'សូមសង្ខេបផ្នែកនេះ');
    const body = await dialogText();
    assert(/khmer-textlayer|សម្ងាត់/.test(body), 'names the document: ' + body);
    await page.click('#dialog-cancel'); await chatIdle(); await page.waitForTimeout(300);
    assert(mockAll().length === m0, 'cancel sends nothing');
    await ask('document', 'សូមសង្ខេបផ្នែកនេះ'); await dialogOk(); await chatIdle();
    assert(mockAll().length === m0 + 1, 'sent once after Send: ' + (mockAll().length - m0));
    await ask('document', 'ចុះផ្នែកបន្ទាប់?'); await page.waitForTimeout(300);
    const asked = await page.isVisible('#dialog:not([hidden])');
    await chatIdle();
    assert(!asked && mockAll().length === m0 + 2, 'remembered for the document: ' + JSON.stringify({ asked, n: mockAll().length - m0 }));
    return 'asked once, cancel respected, then sent';
  });

  await step('Normal document again: no prompt', async () => {
    await setClass(ids.pdf, 'normal');
    await openDoc(ids.pdf);
    const m0 = mockAll().length;
    await ask('document', 'តើឯកសារនេះនិយាយអំពីអ្វី?'); await page.waitForTimeout(300);
    const asked = await page.isVisible('#dialog:not([hidden])');
    await chatIdle();
    assert(!asked && mockAll().length === m0 + 1, JSON.stringify({ asked }));
    return 'sent without asking';
  });

  await step('Every document a request carries is checked: a restricted document on either side of a comparison blocks it; a confidential one is named', async () => {
    await openDoc(ids['letter-b.txt']);          // normal document open
    await setClass(ids.pdf, 'restricted'); await openDoc(ids['letter-b.txt']);
    const before = ai.length;
    const blocked = await M((id) => window.__mas.aiGuard('api/compare.php', {}, [id]), ids.pdf);
    assert(blocked === false, 'restricted second document not blocked');
    await setClass(ids.pdf, 'normal');
    // (the PDF's confirmation from the step above is still remembered for 15 minutes, so another document is used)
    const other = ids['letter-a.txt'];
    await setClass(other, 'confidential'); await openDoc(ids['letter-b.txt']);
    const p = M((id) => window.__mas.aiGuard('api/compare.php', {}, [id]), other);
    const body = await dialogText();
    assert(/letter-a/.test(body), 'names the other document: ' + body);
    await page.click('#dialog-cancel');
    assert((await p) === false && ai.length === before, 'cancel sends nothing');
    await setClass(other, 'normal');
    return 'restricted → refused; confidential → asked by name, Cancel = nothing sent';
  });

  await step('No page errors', async () => { assert(!errors.length, errors.join(' | ')); return '0'; });
  await browser.close();
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
