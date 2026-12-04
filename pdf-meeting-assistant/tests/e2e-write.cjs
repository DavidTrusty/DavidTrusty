// v2.6 official writing and v2.7 minutes in the browser: templates, AI first draft with placeholders, wording
// suggestions that are checked and applied only when accepted, versions and tracked changes, translation beside the
// original, a copy of a library document (original untouched), consistency check, minutes from a meeting record
// with verified quotes, Word export (valid file, read back by the app's own Word reader), encrypted storage.
// SYNTHETIC text (tests/kcorpus.mjs and made-up lines), TEST-ONLY mock AI.
// Usage: BASE=http://127.0.0.1:83L0/ STORE=/tmp/mas-lane-L node tests/e2e-write.cjs   (after tests/run-local-port.sh L)
const pw = require('playwright');
const path = require('path'); const fs = require('fs'); const os = require('os');
const { execFileSync } = require('child_process');
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const ENGINE = process.env.ENGINE || 'chromium';
const DEVICE = process.env.DEVICE || 'Galaxy Tab S4 landscape';
const PW = 'meeting-pass-2026';
let fails = 0, n = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
const TPL = 'ព្រះរាជាណាចក្រកម្ពុជា\nជាតិ សាសនា ព្រះមហាក្សត្រ\nសូមគោរពជូន [ឈ្មោះអ្នកទទួល]\nកម្មវត្ថុ៖ [កម្មវត្ថុ]';
const INS = 'លិខិតអញ្ជើញចូលរួមកិច្ចប្រជុំពិនិត្យសេចក្តីព្រាងច្បាប់';
const FACTS = 'កិច្ចប្រជុំធ្វើនៅថ្ងៃទី១២ ខែមីនា ឆ្នាំ២០២៦';
const RECORD = 'កិច្ចប្រជុំបានពិភាក្សាអំពីសេចក្តីព្រាងច្បាប់ធនធានទឹក\nអង្គប្រជុំបានសម្រេចពន្យារពេលដាក់ជូនមួយសប្តាហ៍\nតំណាងក្រសួងបរិស្ថានស្នើឱ្យបន្ថែមជំពូកស្តីពីការការពារ\nនាយកដ្ឋានច្បាប់ទទួលបន្ទុករៀបចំរបាយការណ៍សង្ខេប';

(async () => {
  const { corpus } = await import('./kcorpus.mjs');
  const DOCS = corpus(3);
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mas-write-'));
  const files = DOCS.map((d, i) => { const f = path.join(TMP, `${d.topic}-${String(i).padStart(2, '0')}.txt`); fs.writeFileSync(f, d.text + '\nកិច្ចប្រជុំនឹងធ្វើនៅថ្ងៃទី២០ ខែមីនា ឆ្នាំ២០២៦\n'); return f; });

  const browser = await pw[ENGINE].launch();
  const ctx = await browser.newContext({ ...pw.devices[DEVICE] });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) { /* ignore */ }
    window.__saved = [];
    globalThis.__masSaveFile = async (blob, name) => { const b = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); window.__saved.push({ name, type: blob.type, b64: btoa(s) }); return true; };
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const reqs = []; page.on('request', (r) => { const m = /\/api\/(write|knowledge|ask|compare|chat|tasks|overview|search-rank)\.php/.exec(r.url()); if (m) { let b = {}; try { b = JSON.parse(r.postData() || '{}'); } catch (_) { /* ignore */ } reqs.push({ api: m[1], op: b.op, body: b }); } });
  const ops = (op) => reqs.filter((r) => r.api === 'write' && r.op === op).length;
  const M = (fn, a) => page.evaluate(fn, a);
  const step = async (name, fn) => { n++; try { const i = await fn(); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); } catch (e) { fails++; console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 3).join(' / ')}`); try { if (await page.isVisible('#actions:not([hidden])')) await page.click('#actions-cancel'); if (await page.isVisible('#dialog:not([hidden])')) await page.click('#dialog-ok'); } catch (_) { /* ignore */ } } };
  const login = async () => { await page.waitForSelector('#lock:not([hidden])'); await page.waitForFunction(() => !document.getElementById('lock-submit').disabled); await page.fill('#lock-password', PW); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' }); };
  const okDialog = async () => { await page.waitForSelector('#dialog:not([hidden])'); await page.click('#dialog-ok'); await page.waitForSelector('#dialog', { state: 'hidden' }); };
  const sheet = async (k) => { await page.waitForSelector('#actions:not([hidden])'); await page.click(`#actions-list [data-k="${k}"]`); };
  const idle = () => page.waitForFunction(() => document.getElementById('loading-doc').hidden, null, { timeout: 30000 });
  const text = () => page.inputValue('#d-text');
  const cur = () => M(() => window.__mas.writer.draft());
  const stored = () => M(async () => { const w = window.__mas.writer; await w._q; return new Promise((res, rej) => { const o = indexedDB.open('mas-vault'); o.onsuccess = () => { const r = o.result.transaction('kv').objectStore('kv').get('write'); r.onsuccess = () => { const v = r.result; const b = v instanceof ArrayBuffer ? v : v && v.buffer ? v.buffer : null; res(b ? { len: b.byteLength, text: new TextDecoder('utf-8', { fatal: false }).decode(b) } : { len: 0, text: JSON.stringify(v || null) }); }; r.onerror = () => rej(r.error); }; o.onerror = () => rej(o.error); }); });
  const idOf = (i) => M((name) => { const d = window.__mas.library.all.find((x) => (x.name || '').includes(name) || (x.title || '').includes(name)); return d ? d.id : null; }, path.basename(files[i], '.txt'));

  await page.goto(BASE);
  await login();
  await page.click('#lib-enable'); await page.waitForSelector('#lib:not([hidden])');
  await page.setInputFiles('#bulk-files', files);
  await page.waitForSelector('#dialog:not([hidden])'); await page.click('#dialog-ok');
  await page.waitForFunction(() => { const s = window.__mas.importState(); return s && !s.running && s.endedAt; }, null, { timeout: 300000, polling: 300 });
  if (await page.isVisible('#dialog:not([hidden]) #dialog-ok')) await page.click('#dialog-ok');
  for (let t0 = Date.now(); (await M(async () => (await window.__mas.library.vault.kvKeys('text:')).length)) < files.length; await page.waitForTimeout(400)) if (Date.now() - t0 > 180000) throw new Error('texts not stored');
  const d0 = await idOf(0), d1 = await idOf(1);

  await step('Writing opens from Work; an approved template is saved with its own format', async () => {
    await page.click('#appnav [data-nav="work"]'); await page.waitForSelector('#wview:not([hidden]) .w-tabs');
    await page.click('#wview [data-wtab="write"]'); await page.waitForSelector('#dview:not([hidden]) #d-new');
    assert(await page.isVisible('#dview .w-empty'), 'empty list message');
    await page.click('#d-tpl-new'); await page.waitForSelector('#dt-name');
    await page.fill('#dt-name', 'គំរូលិខិតអញ្ជើញ'); await page.fill('#dt-text', TPL);
    await page.fill('#df-font', 'Khmer OS Battambang'); await page.fill('#df-top', '2'); await page.fill('#df-margin', '2');
    await okDialog();
    await page.waitForSelector('#d-tpls .w-row');
    const tp = await M(() => window.__mas.writer.templates[0]);
    assert(tp.text === TPL && tp.fmt.font === 'Khmer OS Battambang' && tp.fmt.centerTop === 2 && tp.fmt.margin === 2, JSON.stringify(tp.fmt));
    return 'template stored';
  });

  await step('AI first draft: one request with the instructions, facts and template; missing facts stay as [ … ] and the draft is labelled as AI wording', async () => {
    await page.click('#d-ai'); await page.waitForSelector('#da-ins');
    await page.selectOption('#da-tpl', { index: 1 }); await page.fill('#da-ins', INS); await page.fill('#da-facts', FACTS);
    await okDialog(); await page.waitForSelector('#d-text', { timeout: 30000 });
    assert(ops('draft') === 1, 'draft requests: ' + ops('draft'));
    const b = reqs.find((r) => r.op === 'draft').body;
    assert(b.instructions === INS && b.facts === FACTS && b.template === TPL, 'request content');
    const tx = await text();
    assert(tx.startsWith(TPL.split('\n').slice(0, 2).join('\n')), 'follows the template head');
    assert(tx.includes('[សូមបំពេញ៖ លេខលិខិត]') && tx.includes(FACTS), 'placeholder and given fact');
    assert(await page.isVisible('#d-aiwarn') && await page.isVisible('#d-ph'), 'AI warning and unfilled-items notice');
    const d = await cur();
    assert(d.ai === true && d.fmt.font === 'Khmer OS Battambang' && d.status === 'draft', 'draft record');
    return 'placeholder kept, AI label shown';
  });

  await step('Typing is saved by itself and stored encrypted (no readable draft text in storage)', async () => {
    await page.fill('#d-name', 'លិខិតអញ្ជើញប្រជុំ');
    await page.locator('#d-text').evaluate((el) => { el.value += '\nបន្ទាត់បន្ថែមដោយអ្នកនិពន្ធ'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.waitForFunction(() => !window.__mas.writer._timer, null, { timeout: 5000 });
    const raw = await stored();
    assert(raw.len > 300, 'entry exists: ' + raw.len);
    for (const w of ['លិខិតអញ្ជើញប្រជុំ', 'បន្ទាត់បន្ថែម', 'drafts', 'Battambang']) assert(!raw.text.includes(w), 'readable in storage: ' + w);
    return `${raw.len} bytes, unreadable`;
  });

  let before;
  await step('Wording check: one request; suggestions are listed, the invented one cannot be applied, and nothing changes yet', async () => {
    before = await text();
    await page.click('#d-check'); await sheet('both'); await idle(); await page.waitForSelector('#d-sugs li');
    assert(ops('review') === 1, 'review requests: ' + ops('review'));
    const rows = await page.locator('#d-sugs li').evaluateAll((els) => els.map((e) => ({ bad: e.classList.contains('bad'), acc: !!e.querySelector('[data-acc]'), del: e.querySelector('del').textContent })));
    assert(rows.length === 3 && rows.filter((r) => !r.bad && r.acc).length === 2, JSON.stringify(rows));
    assert(rows.filter((r) => r.bad && !r.acc).length === 1, 'the invented suggestion has no accept button');
    assert(await page.isVisible('#d-notes'), 'fact notes to check yourself');
    assert((await text()) === before && (await cur()).text === before, 'text unchanged');
    assert(await page.isDisabled('#d-apply'), 'apply disabled with nothing accepted');
    return '2 usable, 1 refused';
  });

  await step('Accept one, reject the other: only the accepted wording changes; the earlier text is kept as a version and shown as tracked changes', async () => {
    await page.click('#d-sugs [data-acc="0"]');
    await page.click('#d-apply');
    await page.waitForSelector('#d-diff');
    const tx = await text();
    assert(tx === before.replace('ជំរាបជូន', 'ជម្រាបជូន'), 'only the accepted change');
    assert(tx.includes('សូមជួយពិនិត្យ'), 'the rejected suggestion was not applied');
    const d = await cur();
    assert(d.versions.length >= 1 && d.versions[d.versions.length - 1].text === before, 'version kept');
    const diff = await page.locator('#d-diff').evaluate((el) => ({ del: [...el.querySelectorAll('del')].map((x) => x.textContent).join('|'), ins: [...el.querySelectorAll('ins')].map((x) => x.textContent).join('|') }));
    assert(diff.ins.length > 0, 'insertions marked: ' + JSON.stringify(diff));
    return `changes: -${diff.del.length} +${diff.ins.length} characters marked`;
  });

  await step('If the text is edited after a check, the suggestions are not applied (asked to check again); a version can be restored', async () => {
    await page.click('#d-check'); await sheet('formal'); await idle(); await page.waitForSelector('#d-sugs li');
    await page.locator('#d-text').evaluate((el) => { el.value = 'កែ ' + el.value; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.click('#d-acc-all'); await page.click('#d-apply');
    await page.waitForFunction(() => !document.getElementById('d-panel') || document.getElementById('d-panel').hidden);
    assert((await text()).includes('សូមជួយពិនិត្យ'), 'not applied on a changed text');
    await page.click('#d-changes'); await page.waitForSelector('#d-vers [data-restore]');
    await page.locator('#d-vers [data-restore]').last().click();
    await page.waitForFunction((b) => document.getElementById('d-text').value === b, before);
    return 'restored the first version';
  });

  await step('Translation: one request; shown beside the original, which is unchanged; uncertain terms listed; can be kept as a new draft', async () => {
    const orig = await text();
    await page.click('#d-tr'); await sheet('en'); await idle(); await page.waitForSelector('#d-trtext');
    assert(ops('translate') === 1 && reqs.find((r) => r.op === 'translate').body.to === 'en', 'one request to English');
    assert((await text()) === orig, 'original unchanged');
    const tr = await page.inputValue('#d-trtext');
    assert(tr.includes('[English]') && tr.split('\n').length === orig.split('\n').length, 'translation line by line');
    assert(await page.isVisible('#d-unc'), 'uncertain terms');
    const firstId = (await cur()).id;
    await page.click('#d-tr-draft'); await page.waitForFunction((id) => { const w = window.__mas.writer; return w.drafts.length === 2 && w.id && w.id !== id; }, firstId);
    const d = await cur();
    assert(d.ai && d.text === tr, 'new draft holds the translation, labelled AI');
    return 'kept as a second draft';
  });

  await step('A copy of a library document can be edited; the original text and file are untouched', async () => {
    const recBefore = await M(async (id) => JSON.stringify(await window.__mas.library.textRecord(id)), d0);
    await M((id) => { window.__mas.writer.fromDocument(id); }, d0);
    await page.waitForFunction((id) => { const d = window.__mas.writer.draft(); return d && d.source && d.source.doc === id; }, d0);
    await page.waitForSelector('#d-text');
    await page.locator('#d-text').evaluate((el) => { el.value = el.value.replace(/^.*\n/, 'បន្ទាត់ដែលបានកែ\n'); el.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.waitForFunction(() => !window.__mas.writer._timer);
    assert((await M(async (id) => JSON.stringify(await window.__mas.library.textRecord(id)), d0)) === recBefore, 'the document text record changed');
    await page.click('#d-changes'); await page.waitForSelector('#d-diff ins');
    return 'copy edited, original identical';
  });

  await step('A document under a "never send to AI" rule: its copy is not sent for a wording check (no request)', async () => {
    await M(async (id) => { const w = window.__mas.work; if (!w.loaded) await w.load(); await w.saveProject({ id: 'p-secret', name: 'សម្ងាត់', docs: [id], ai: 'never' }); }, d0);
    const k = ops('review');
    await page.click('#d-check'); await sheet('both');
    await page.waitForTimeout(600); await idle();
    if (await page.isVisible('#dialog:not([hidden])')) await page.click('#dialog-ok');
    assert(ops('review') === k, 'a request was sent for a protected document');
    assert(!(await page.isVisible('#d-sugs')), 'no suggestions shown');
    await M(async () => { const w = window.__mas.work; w.w.projects = w.w.projects.filter((p) => p.id !== 'p-secret'); await w.save(); });
    return '0 requests';
  });

  await step('Consistency check against another document: both quotes are checked; an invented quote is flagged; nothing is changed', async () => {
    const tx = await text();
    await page.locator('#d-text').evaluate((el) => { el.value += '\nកិច្ចប្រជុំនឹងធ្វើនៅថ្ងៃទី១២ ខែមីនា ឆ្នាំ២០២៦'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.click('#d-cons'); await page.waitForSelector('#dc-list');
    await page.locator(`#dc-list input[value="${d1}"]`).check();
    await okDialog(); await idle(); await page.waitForSelector('#d-cons-list li');
    assert(ops('consistency') === 1, 'one request');
    const rows = await page.locator('#d-cons-list li').evaluateAll((els) => els.map((e) => ({ bad: e.classList.contains('bad'), q: [...e.querySelectorAll('.k-quote')].map((x) => x.classList.contains('bad')) })));
    assert(rows.length === 2 && rows[0].bad === false && rows[1].bad === true && rows[1].q[1] === true, JSON.stringify(rows));
    assert((await text()).startsWith(tx), 'draft unchanged by the check');
    return '1 verified difference (12 vs 20), 1 flagged';
  });

  await step('Minutes from a meeting record: decisions, proposals and responsibilities each show their source words; the invented decision is unticked; a proposal is not listed as a decision', async () => {
    await page.click('#d-back'); await page.waitForSelector('#d-minutes');
    await page.click('#d-minutes'); await page.waitForSelector('#dm-rec');
    await page.fill('#dm-info', 'កិច្ចប្រជុំពិនិត្យសេចក្តីព្រាងច្បាប់'); await page.fill('#dm-rec', RECORD);
    await okDialog(); await page.waitForSelector('#dm-review', { timeout: 30000 });
    assert(ops('minutes') === 1, 'one request');
    const rows = await page.locator('#dm-review li').evaluateAll((els) => els.map((e) => ({ g: e.querySelector('input').dataset.g, on: e.querySelector('input').checked, bad: e.classList.contains('bad'), t: e.textContent })));
    const dec = rows.filter((r) => r.g === 'dec'), pro = rows.filter((r) => r.g === 'pro'), res = rows.filter((r) => r.g === 'res');
    assert(dec.length === 2 && dec[0].on && !dec[0].bad && dec[1].bad && !dec[1].on, 'decisions: ' + JSON.stringify(dec.map((r) => [r.on, r.bad])));
    assert(pro.length === 1 && pro[0].t.includes('ស្នើ') && !dec.some((r) => r.t.includes('តំណាងក្រសួងបរិស្ថានស្នើ')), 'proposal kept apart');
    assert(res.length === 1 && res[0].on, 'responsibility');
    await page.check('#dm-tasks');
    await page.check('#dm-cal');            // v3.1: the stated deadline also goes into the calendar
    const tasksBefore = await M(() => window.__mas.work.tasks.length);
    await okDialog(); await page.waitForSelector('#d-text');
    const tx = await text();
    assert(tx.includes('សម្រេចពន្យារពេល') && !tx.includes('គ្មានក្នុងកំណត់ត្រា'), 'only confirmed items in the minutes');
    assert(tx.includes('មិនទាន់អនុម័ត') || tx.includes('not approved'), 'headed as an AI draft, not approved');
    const d = await cur(); assert(d.kind === 'minutes' && d.ai, 'minutes draft');
    assert(d.record === RECORD, 'v3.1: the meeting record is kept with the minutes (for transcript search)');
    const tasks = await M(() => window.__mas.work.tasks);
    assert(tasks.length === tasksBefore + 1 && tasks[tasks.length - 1].due === '2026-12-20' && tasks[tasks.length - 1].src.quote.includes('ទទួលបន្ទុក'), 'task added from the confirmed responsibility');
    const ev = await M(() => window.__mas.calendar.events.filter((e) => e.category === 'deadline' && e.date === '2026-12-20').map((e) => ({ ai: e.ai, q: e.source && e.source.quote, unc: e.uncertain })));
    assert(ev.length === 1 && ev[0].ai && ev[0].q.includes('ទទួលបន្ទុក') && ev[0].unc.includes('date'), 'deadline in the calendar: ' + JSON.stringify(ev));
    return '1 decision, 1 proposal, 1 responsibility → 1 task + 1 calendar deadline';
  });

  let docxText;
  await step('Word export: a valid .docx with the Khmer text and the draft\'s font; plain-text export too', async () => {
    docxText = await text();
    await page.click('#d-export'); await sheet('docx');
    await page.waitForFunction(() => window.__saved.length === 1);
    await page.click('#d-export'); await sheet('txt');
    await page.waitForFunction(() => window.__saved.length === 2);
    const saved = await M(() => window.__saved);
    const f = path.join(TMP, 'out.docx'); fs.writeFileSync(f, Buffer.from(saved[0].b64, 'base64'));
    const out = execFileSync('python3', ['-c', 'import zipfile,sys,xml.dom.minidom as M\nz=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None\nd=M.parseString(z.read("word/document.xml"))\nprint("|".join(z.namelist()))\nprint("\\n".join("".join(t.firstChild.data for t in p.getElementsByTagName("w:t") if t.firstChild) for p in d.getElementsByTagName("w:p")))', f], { encoding: 'utf8' });
    const [names, ...body] = out.replace(/\n$/, '').split('\n');
    assert(names === '[Content_Types].xml|_rels/.rels|word/document.xml', 'parts: ' + names);
    assert(body.join('\n') === docxText, 'text in the Word file differs');
    assert(/\.docx$/.test(saved[0].name) && /\.txt$/.test(saved[1].name), 'file names');
    assert(Buffer.from(saved[1].b64, 'base64').toString('utf8').replace(/^﻿/, '') === docxText, 'txt content');
    return `${saved[0].name} (${Buffer.from(saved[0].b64, 'base64').length} bytes)`;
  });

  await step('A Word copy saved into the library is read back by the app\'s own Word reader with the same text', async () => {
    const nBefore = await M(() => window.__mas.library.all.length);
    await page.click('#d-export'); await sheet('lib');
    await okDialog();
    await page.waitForFunction((k) => window.__mas.library.all.length === k + 1, nBefore, { timeout: 60000 });
    await page.waitForFunction(() => { const s = window.__mas.importState(); return s && !s.running; }, null, { timeout: 60000 });
    if (await page.isVisible('#dialog:not([hidden]) #dialog-ok')) await page.click('#dialog-ok');
    const rec = await M(async () => { const l = window.__mas.library; const d = [...l.all].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0]; for (let i = 0; i < 100; i++) { const r = await l.textRecord(d.id); if (r && r.t) return { name: d.name, t: r.t }; await new Promise((r2) => setTimeout(r2, 200)); } return { name: d.name, t: '' }; });
    const norm = (s) => s.replace(/\s+/g, ' ').trim();
    assert(/\.docx$/.test(rec.name), 'a .docx in the library: ' + rec.name);
    assert(norm(rec.t) === norm(docxText), 'read-back text differs: ' + rec.t.length + ' vs ' + docxText.length);
    return 'round trip identical (ignoring line spacing)';
  });

  await step('Format: header, footer, page numbers and a logo (synthetic PNG) appear in the Word export; plain exports stay unchanged in structure', async () => {
    // a 40x20 synthetic PNG made here (no real letterhead)
    const zlib = require('zlib');
    const crc = (b) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let x = 0xffffffff; for (const v of b) x = t[(x ^ v) & 255] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
    const chunk = (ty, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
    const ih = Buffer.alloc(13); ih.writeUInt32BE(40, 0); ih.writeUInt32BE(20, 4); ih[8] = 8; ih[9] = 2;
    const raw = Buffer.alloc(20 * (1 + 40 * 3)); for (let y = 0; y < 20; y++) for (let x = 0; x < 40; x++) raw[y * 121 + 1 + x * 3] = 200;
    const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
    const logoFile = path.join(TMP, 'synthetic-logo.png'); fs.writeFileSync(logoFile, png);
    await page.click('#d-more'); await sheet('format');
    await page.waitForSelector('#df-header');
    await page.fill('#df-header', 'SYNTHETIC MINISTRY HEADER');
    await page.fill('#df-footer', 'SYNTHETIC footer line');
    await page.selectOption('#df-pnum', 'center');
    await page.setInputFiles('#df-logo', logoFile);
    await page.waitForFunction(() => /40/.test(document.getElementById('df-logo-msg').textContent), null, { timeout: 5000 });
    await okDialog();
    const fmt = await M(() => { const w = window.__mas.writer; return w.drafts.find((d) => d.id === w.id).fmt; });
    assert(fmt.header === 'SYNTHETIC MINISTRY HEADER' && fmt.pageNum === 'center' && fmt.logo && fmt.logo.w === 40 && fmt.logo.h === 20, JSON.stringify({ ...fmt, logo: fmt.logo && { w: fmt.logo.w, h: fmt.logo.h } }));
    const n0 = await M(() => window.__saved.length);
    await page.click('#d-export'); await sheet('docx');
    await page.waitForFunction((n) => window.__saved.length === n + 1, n0);
    const saved = await M(() => window.__saved);
    const f = path.join(TMP, 'out-fmt.docx'); fs.writeFileSync(f, Buffer.from(saved[saved.length - 1].b64, 'base64'));
    const out = execFileSync('python3', ['-c', 'import sys,docx\nd=docx.Document(sys.argv[1]);s=d.sections[0]\nh=" ".join(p.text for p in s.header.paragraphs)\nft=s.footer._element.xml\nprint(h);print(len(s.header._element.findall(".//{http://schemas.openxmlformats.org/drawingml/2006/picture}pic")));print("SYNTHETIC footer line" in ft, "PAGE" in ft)', f], { encoding: 'utf8' });
    const [h, pics, ftr] = out.trim().split('\n');
    assert(h.includes('SYNTHETIC MINISTRY HEADER') && pics === '1' && ftr === 'True True', out);
    return 'header text, 1 logo picture, footer text and PAGE field (python-docx)';
  });

  await step('Names and titles register: kept encrypted, checked on the device (0 requests); a wrong spelling and a wrong title are flagged and fixed only on «Use»', async () => {
    const id = await M(() => window.__mas.writer.id), r0 = reqs.length;
    await page.click('#d-back'); await page.waitForSelector('#d-reg');
    await page.click('#d-reg'); await page.waitForSelector('#dr-text');
    await page.fill('#dr-text', 'ឯកឧត្តម | សុខ សុវណ្ណារ៉ា | សុខ សុវណ្ណរ៉ា\nលោកជំទាវ | ចាន់ ធីតាវង្ស\nnot | a | valid | line');
    await page.click('#dialog-ok');
    await page.waitForFunction(() => /could not be read|មិនអាចអានបាន/.test(document.getElementById('dialog-body').textContent));
    await okDialog();
    await page.waitForFunction(() => window.__mas.writer.w.register.length === 2);
    await page.click(`[data-draft="${id}"]`); await page.waitForSelector('#d-text');
    const before = await text();
    await page.fill('#d-text', before + '\nSYNTHETIC: ឯកឧត្តម សុខ សុវណ្ណរ៉ា និង ឯកឧត្តម ចាន់ ធីតាវង្ស ។');
    await page.click('#d-names'); await page.waitForSelector('#d-names-list li');
    const kinds = await page.$$eval('#d-names-list li .k-kind', (l) => l.map((x) => x.textContent));
    assert(kinds.length === 2, 'issues: ' + kinds.join(' | '));
    assert((await text()).includes('សុខ សុវណ្ណរ៉ា'), 'changed before «Use»');
    await page.click('#d-names-list [data-fix="0"]');
    await page.waitForFunction(() => document.querySelectorAll('#d-names-list li').length === 1);
    await page.click('#d-names-list [data-fix="0"]');
    await page.waitForFunction(() => document.querySelectorAll('#d-names-list li').length === 0);
    const after = await text();
    assert(after.endsWith('SYNTHETIC: ឯកឧត្តម សុខ សុវណ្ណារ៉ា និង លោកជំទាវ ចាន់ ធីតាវង្ស ។'), 'fixed text: ' + after.slice(-80));
    assert(reqs.length === r0, 'requests were made: ' + (reqs.length - r0));
    const raw = await stored();
    assert(raw.len > 0 && !raw.text.includes('ធីតាវង្ស'), 'register readable in storage');
    // put the draft back as it was, so the following steps see the same text
    await page.fill('#d-text', before); await page.click('#d-pclose');
    await M(() => { window.__mas.writer._typed(); window.__mas.writer._flush(); });
    return kinds.join(', ') + ' → both fixed';
  });

  await step('Print / Save as PDF: the draft is laid out on A4 with its header, footer, page numbers and logo (Chromium PDF engine)', async () => {
    if (ENGINE !== 'chromium') return 'skipped: PDF output is checked with the Chromium engine only';
    await M(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });   // keep the print layout instead of a dialog
    const long = await M(() => { const w = window.__mas.writer, d = w.draft(); return { ...d, text: Array.from({ length: 70 }, (_, i) => `SYNTHETICLINE${i + 1} ` + 'កិច្ចប្រជុំពិនិត្យសេចក្តីព្រាង').join('\n') }; });
    await M((d) => window.__mas.writer._print(d), long);
    assert((await M(() => window.__printed)) === 1, 'print not called');
    const pdf = await page.pdf({ preferCSSPageSize: true });
    const f = path.join(TMP, 'print.pdf'); fs.writeFileSync(f, pdf);
    const txt = execFileSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' });
    const pages = txt.split('\f').filter((p) => p.trim());
    const info = execFileSync('pdfinfo', [f], { encoding: 'utf8' });
    assert(/Page size:.*\(A4\)/.test(info), 'not A4: ' + (info.match(/Page size:.*/) || [''])[0]);
    assert(pages.length >= 2, 'pages ' + pages.length);
    assert(txt.includes('SYNTHETICLINE1 ') && txt.includes('SYNTHETICLINE70'), 'all lines printed');
    assert(/កិច្ចប្រជុំ/.test(txt), 'Khmer text not extractable from the PDF');
    const every = pages.every((p) => p.includes('SYNTHETIC MINISTRY HEADER') && p.includes('SYNTHETIC footer line'));
    const numbered = /(^|\s)2(\s|$)/m.test(pages[1].replace(/SYNTHETICLINE\d+/g, ''));
    const imgs = execFileSync('pdfimages', ['-list', f], { encoding: 'utf8' }).trim().split('\n').length - 2;
    assert(every && numbered, `header/footer on every page: ${every}, page number on page 2: ${numbered}`);
    assert(imgs >= 1, 'logo not in the PDF');
    await M(() => window.dispatchEvent(new Event('afterprint')));
    return `${pages.length} A4 pages, header + footer on each, numbered, logo, Khmer text extractable`;
  });

  await step('Status is a label of this app (not an approval); locking clears drafts from memory and signing in brings them back', async () => {
    await page.selectOption('#d-status', 'approved');
    await page.waitForFunction(() => window.__mas.writer.draft().status === 'approved');
    assert((await page.textContent('#dview')).match(/មិនមែនជាការអនុម័តផ្លូវការ|not an official approval/), 'disclaimer shown');
    const k = await M(async () => { await window.__mas.writer._q; return window.__mas.writer.drafts.length; });
    await M(() => window.__mas.lockNow());
    await page.waitForSelector('#lock:not([hidden])');
    assert((await M(() => window.__mas.writer.drafts.length)) === 0, 'drafts still in memory while locked');
    await login();
    await M(() => window.__mas.writer.load());
    assert((await M(() => window.__mas.writer.drafts.length)) === k, 'drafts after signing in');
    assert(await M(() => window.__mas.writer.drafts.some((d) => d.status === 'approved')), 'status kept');
    return `${k} drafts back`;
  });

  await step('No page errors', async () => { assert(!errors.length, errors.join(' | ')); return 'none'; });

  console.log(`\n${n - fails}/${n} writing steps passed (${ENGINE}, ${DEVICE})`);
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
