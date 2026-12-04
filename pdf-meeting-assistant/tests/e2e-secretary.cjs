// v2.5 personal secretary in the browser: the "Today" briefing (morning / evening / weekly) built on the device with
// no AI request, the priority inbox with its reasons, meeting preparation from saved data (+ the explicit AI briefing
// limited to the meeting's documents), follow-ups, and AI task suggestions that are checked against the document and
// never added without confirmation. SYNTHETIC library (tests/kcorpus.mjs), TEST-ONLY mock AI.
// Usage: BASE=http://127.0.0.1:83L0/ STORE=/tmp/mas-lane-L node tests/e2e-secretary.cjs   (after tests/run-local-port.sh L)
const pw = require('playwright');
const path = require('path'); const fs = require('fs'); const os = require('os');
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const STORE = process.env.STORE || '/tmp/mas-test';
const ENGINE = process.env.ENGINE || 'chromium';
const DEVICE = process.env.DEVICE || 'Galaxy Tab S4 landscape';
const PW = 'meeting-pass-2026';
let fails = 0, n = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
const MEET = 'កិច្ចប្រជុំអន្តរក្រសួងស្តីពីធនធានទឹក';

(async () => {
  const { corpus } = await import('./kcorpus.mjs');
  const DOCS = corpus(8);
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mas-sec-'));
  const files = DOCS.map((d, i) => { const f = path.join(TMP, `${d.topic}-${String(i).padStart(2, '0')}.txt`); fs.writeFileSync(f, d.text); return f; });
  fs.writeFileSync(path.join(TMP, 'empty-notasks.txt'), 'NOTASKS លិខិតនេះគ្រាន់តែជូនដំណឹងប៉ុណ្ណោះ គ្មានការស្នើសុំអ្វីទេ។\n'); files.push(path.join(TMP, 'empty-notasks.txt'));

  const browser = await pw[ENGINE].launch();
  const ctx = await browser.newContext({ ...pw.devices[DEVICE] });
  await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) { /* ignore */ } });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const reqs = []; page.on('request', (r) => { const m = /\/api\/(knowledge|search-expand|search-rank|ask|compare|chat|handwriting|overview|transcribe|schedule|tasks)\.php/.exec(r.url()); if (m) reqs.push({ api: m[1], body: r.postData() || '' }); });
  const count = (api) => reqs.filter((r) => r.api === api).length;
  const M = (fn, a) => page.evaluate(fn, a);
  const step = async (name, fn) => { n++; try { const i = await fn(); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); } catch (e) { fails++; console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 3).join(' / ')}`); try { if (await page.isVisible('#dialog:not([hidden])')) { await page.keyboard.press('Escape'); if (await page.isVisible('#dialog:not([hidden])')) await page.click('#dialog-ok'); } } catch (_) { /* ignore */ } } };
  const login = async () => { await page.waitForSelector('#lock:not([hidden])'); await page.waitForFunction(() => !document.getElementById('lock-submit').disabled); await page.fill('#lock-password', PW); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' }); };
  const idOf = (i) => M((name) => { const d = window.__mas.library.all.find((x) => (x.name || '').includes(name) || (x.title || '').includes(name)); return d ? d.id : null; }, path.basename(files[i], '.txt'));
  const openWork = async (tab) => { if (await M(() => !window.__mas.work.isOpen)) await page.click('#appnav [data-nav="work"]'); await page.waitForSelector('#wview:not([hidden]) .w-tabs'); if (tab) await page.click(`#wview [data-wtab="${tab}"]`); };
  const day = (k) => M((k) => { const d = new Date(); d.setDate(d.getDate() + k); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }, k);
  const closeDialog = async (sel = '#dialog-ok') => { await page.click(sel); await page.waitForSelector('#dialog', { state: 'hidden' }); };

  await page.goto(BASE);
  await login();
  await page.click('#lib-enable'); await page.waitForSelector('#lib:not([hidden])');
  await page.setInputFiles('#bulk-files', files);
  await page.waitForSelector('#dialog:not([hidden])'); await page.click('#dialog-ok');
  await page.waitForFunction(() => { const s = window.__mas.importState(); return s && !s.running && s.endedAt; }, null, { timeout: 300000, polling: 300 });
  if (await page.isVisible('#dialog:not([hidden]) #dialog-ok')) await page.click('#dialog-ok');
  for (let t0 = Date.now(); (await M(async () => (await window.__mas.library.vault.kvKeys('text:')).length)) < files.length; await page.waitForTimeout(400)) if (Date.now() - t0 > 180000) throw new Error('texts not stored');
  const [d0, d1, d2, d3] = [await idOf(0), await idOf(1), await idOf(2), await idOf(3)];
  const dEmpty = await idOf(8);
  const today = await day(0), tomorrow = await day(1), yest = await day(-1);

  await step('"Today" is the first screen of Work; with nothing saved it says so plainly', async () => {
    await M(async () => { const l = window.__mas.library; for (const d of l.all) { d.openedAt = Date.now(); } });   // nothing "new, unopened" yet
    await openWork();
    assert(await M(() => window.__mas.work.tab === 'today'), 'Today is the default tab');
    await M(() => window.__mas.work.render());
    assert(await page.isVisible('#wview .w-empty'), 'empty briefing message');
    return 'no invented items';
  });

  let evId, prevId;
  await step('Morning briefing: today\'s meeting, a deadline, an overdue task and a follow-up — every line is a saved item, no AI request', async () => {
    const r = await M(async ({ MEET, today, tomorrow, yest, d0, d1, d2 }) => {
      const m = window.__mas, c = m.calendar, w = m.work;
      const prev = c.upsert({ title: MEET, date: yest, start: '09:00', end: '10:00', notes: 'បានសម្រេចពន្យារការពិភាក្សា' });
      const ev = c.upsert({ title: MEET, date: today, start: '23:30', end: '23:45', location: 'បន្ទប់ B2', doc: { id: d0, name: 'invitation' }, agenda: ['ពិនិត្យសេចក្តីព្រាង', 'ផ្សេងៗ'] });
      const up = c.upsert({ title: 'ពិធីបើកសិក្ខាសាលា', date: tomorrow, start: '08:00', end: '09:00' });
      await w.saveProject({ id: 'p-sec', name: 'គម្រោងធនធានទឹក', docs: [d1], events: [ev.id], decisions: [{ id: 'dc1', text: 'ប្រើសេចក្តីព្រាងទី២', date: yest }], issues: [{ id: 'is1', text: 'ថវិកាមិនទាន់ច្បាស់', done: false }] });
      await w.saveTask({ id: 't-over', title: 'ផ្ញើរបាយការណ៍', due: yest });
      await w.saveTask({ id: 't-today', title: 'ពិនិត្យលិខិត', due: today, docs: [d2] });
      await w.saveTask({ id: 't-proj', title: 'រៀបចំកំណត់ហេតុ', due: tomorrow, project: 'p-sec' });
      w.render();
      return { ev: ev.id, prev: prev.id, up: up.id };
    }, { MEET, today, tomorrow, yest, d0, d1, d2 });
    evId = r.ev; prevId = r.prev;
    await page.click('#wview [data-part="morning"]');
    await page.waitForSelector('#w-t-meet');
    assert((await page.locator('#w-t-meet .w-row').count()) === 1 && (await page.textContent('#w-t-meet')).includes(MEET), 'today\'s meeting listed once');
    assert((await page.textContent('#w-t-over')).includes('ផ្ញើរបាយការណ៍'), 'overdue task');
    const dl = await page.textContent('#w-t-dead'); assert(dl.includes('ពិនិត្យលិខិត') && dl.includes('រៀបចំកំណត់ហេតុ'), 'deadlines of the week');
    assert((await page.textContent('#w-t-up')).includes('ពិធីបើកសិក្ខាសាលា'), 'tomorrow\'s meeting under coming meetings');
    assert((await page.locator('#w-t-rel .w-row').count()) === 2, 'documents for today: the invitation and the task\'s document');
    assert(reqs.length === 0, 'AI requests: ' + reqs.map((x) => x.api).join(','));
    return '1 meeting, 1 overdue, 2 deadlines, 2 documents; 0 AI requests';
  });

  await step('Priority inbox gives a reason for every document; a follow-up made from the library menu appears with its reason', async () => {
    M((id) => { window.__mas.work.addFollowUp(id); }, d3);
    await page.waitForSelector('#wfu-title'); await page.fill('#wfu-due', today); await closeDialog();
    await page.waitForFunction(() => window.__mas.work.tasks.some((k) => k.kind === 'followup'));
    await M(() => window.__mas.work.render());
    await page.waitForSelector('#w-t-inbox');
    const rows = await page.locator('#w-t-inbox .w-row').evaluateAll((els) => els.map((e) => ({ why: (e.querySelector('.w-why') || {}).textContent || '', doc: (e.querySelector('[data-doc]') || {}).dataset?.doc })));
    assert(rows.length >= 2 && rows.every((r) => r.why.trim().length > 3), 'every inbox row has a reason: ' + JSON.stringify(rows));
    assert(rows[0].doc === d3 || rows.some((r) => r.doc === d3), 'the follow-up document is in the inbox');
    assert((await page.locator('#w-t-follow .w-row').count()) === 1, 'follow-up section');
    return `${rows.length} documents, e.g. "${rows[0].why.trim()}"`;
  });

  await step('Evening briefing: what was completed today, what is still open, and tomorrow', async () => {
    await M(() => window.__mas.work.toggleTask('t-today'));
    await page.click('#wview [data-part="evening"]');
    await page.waitForSelector('#w-e-done');
    assert((await page.textContent('#w-e-done')).includes('ពិនិត្យលិខិត'), 'completed today');
    assert((await page.textContent('#w-e-open')).includes('ផ្ញើរបាយការណ៍'), 'still open');
    const tm = await page.textContent('#w-e-tom'); assert(tm.includes('ពិធីបើកសិក្ខាសាលា') && tm.includes('រៀបចំកំណត់ហេតុ'), 'tomorrow: ' + tm.slice(0, 120));
    return 'done / open / tomorrow';
  });

  await step('Weekly summary lists completed work, meetings held, outstanding items and the next 7 days', async () => {
    await page.click('#w-week'); await page.waitForSelector('#w-weekly');
    const tx = await page.textContent('#w-weekly');
    assert(tx.includes('ពិនិត្យលិខិត') && tx.includes(MEET) && tx.includes('ផ្ញើរបាយការណ៍') && tx.includes('ពិធីបើកសិក្ខាសាលា'), tx.slice(0, 300));
    await closeDialog();
    assert(reqs.length === 0, 'no AI request for any briefing');
    return 'still 0 AI requests';
  });

  await step('Meeting preparation gathers the invitation, agenda, project documents, the earlier meeting, decisions, open issues and tasks', async () => {
    await page.click('#wview [data-part="morning"]');
    await page.click(`#w-t-meet [data-prep="${evId}"]`); await page.waitForSelector('#w-prepbox');
    const tx = await page.textContent('#w-prepbox');
    for (const [what, s] of [['agenda', 'ពិនិត្យសេចក្តីព្រាង'], ['earlier meeting note', 'បានសម្រេចពន្យារការពិភាក្សា'], ['decision', 'ប្រើសេចក្តីព្រាងទី២'], ['open issue', 'ថវិកាមិនទាន់ច្បាស់'], ['project task', 'រៀបចំកំណត់ហេតុ']]) assert(tx.includes(s), 'missing ' + what);
    const docs = await page.locator('#w-prepbox [data-pdoc]').evaluateAll((els) => els.map((e) => e.dataset.pdoc));
    assert(docs.includes(d0) && docs.includes(d1) && docs.length === 2, 'invitation + project document: ' + docs.length);
    assert(count('knowledge') === 0, 'nothing sent yet');
    return '2 documents, agenda, 1 earlier meeting, 1 decision, 1 issue, 1 task';
  });

  await step('The AI briefing is a separate, explicit step and is limited to that meeting\'s documents', async () => {
    await closeDialog('#dialog-ok');
    await page.waitForSelector('#kview:not([hidden]) #k-scope:not([hidden])', { timeout: 15000 });
    const only = await M(() => [...((window.__mas.knowledge.only || {}).ids || [])]);
    assert(only.length === 2 && only.includes(d0) && only.includes(d1), 'scope: ' + JSON.stringify(only));
    await page.waitForFunction(() => document.getElementById('k-busy').hidden && document.querySelector('#k-out, #k-result, .k-answer'), null, { timeout: 30000 }).catch(() => 0);
    return 'Knowledge Centre opened with 2 documents in scope';
  });

  await step('The same preparation opens from the meeting\'s details in the calendar', async () => {
    await M(({ id, date }) => { const m = window.__mas; m.knowledge.close && m.knowledge.close(); m.calendar.open({ date, eventId: id }); }, { id: evId, date: today });
    await page.waitForSelector('[data-a="prep"]');
    await page.click('[data-a="prep"]'); await page.waitForSelector('#w-prepbox');
    assert((await page.textContent('#w-prepbox')).includes(MEET), 'prep dialog for the event');
    await closeDialog('#dialog-cancel');
    return 'button in event details';
  });

  await step('A document marked "never send to AI" is left out of the AI briefing', async () => {
    await M(async () => { const w = window.__mas.work; await w.saveProject({ ...w.projects.find((p) => p.id === 'p-sec'), ai: 'never' }); });
    const perm = await M((id) => { const m = window.__mas; return m.work.c.aiPerm(m.library.all.find((x) => x.id === id)); }, d1);
    assert(perm === 'never', 'project rule applies to its document: ' + perm);
    await M(() => { const m = window.__mas; if (m.calendar.isOpen) m.calendar.close(); });
    M((id) => { window.__mas.work.showPrep(id); }, evId);
    await page.waitForSelector('#w-prepbox');
    const before = count('knowledge');
    await closeDialog('#dialog-ok');
    await page.waitForFunction(() => window.__mas.knowledge.only, null, { timeout: 10000 });
    const only = await M(() => [...window.__mas.knowledge.only.ids]);
    assert(only.length === 1 && only[0] === d0, 'scope without the protected document: ' + JSON.stringify(only));
    const sent = reqs.slice(before).map((r) => r.body).join('');
    assert(!sent.includes(DOCS[1].text.slice(40, 90)), 'protected text was not sent');
    return 'scope = 1 document';
  });

  await step('Task suggestions: one request, each suggestion shows the words it rests on; an invented quote is flagged and left unticked', async () => {
    await M(() => { const m = window.__mas; m.knowledge.close && m.knowledge.close(); });
    const before = count('tasks');
    M((id) => { window.__mas.work.suggestTasks(id); }, d2);
    await page.waitForSelector('#ws-list', { timeout: 30000 });
    assert(count('tasks') - before === 1, 'one request');
    const rows = await page.locator('#ws-list li').evaluateAll((els) => els.map((e) => ({ bad: e.classList.contains('bad'), on: e.querySelector('input').checked, q: e.querySelector('.k-quote').textContent })));
    assert(rows.length === 3, 'three suggestions: ' + rows.length);
    assert(rows.filter((r) => !r.bad && r.on).length === 2, 'two verified and ticked');
    assert(rows.filter((r) => r.bad && !r.on).length === 1, 'the invented one flagged and unticked');
    assert(await M(() => window.__mas.work.tasks.every((k) => !k.src)), 'nothing added before confirmation');
    return '2 verified, 1 flagged';
  });

  await step('Only the confirmed suggestions become tasks, linked to the document with their source words; asking again marks them as already there', async () => {
    await closeDialog('#dialog-ok');
    await page.waitForFunction(() => window.__mas.work.tasks.filter((k) => k.src).length === 2);
    const ts = await M(() => window.__mas.work.tasks.filter((k) => k.src));
    assert(ts.every((k) => k.docs.includes(k.src.doc) && k.src.quote.length > 5), 'linked with source');
    assert(ts.some((k) => k.kind === 'followup' && k.due === '2026-12-31'), 'the reply became a follow-up with the date from the text');
    M((id) => { window.__mas.work.suggestTasks(id); }, d2);
    await page.waitForSelector('#ws-list');
    const on = await page.locator('#ws-list input:checked').count();
    assert(on === 0, 'duplicates are not ticked again: ' + on);
    await closeDialog('#dialog-cancel');
    assert(await M(() => window.__mas.work.tasks.filter((k) => k.src).length === 2), 'cancel adds nothing');
    return '2 tasks added, 0 duplicates';
  });

  await step('A document with nothing asked gives "no task found" — no task is made up', async () => {
    const before = await M(() => window.__mas.work.tasks.length);
    M((id) => { window.__mas.work.suggestTasks(id); }, dEmpty);
    await page.waitForSelector('#dialog:not([hidden])', { timeout: 30000 });
    assert(!(await page.isVisible('#ws-list')), 'no list');
    await closeDialog();
    assert((await M(() => window.__mas.work.tasks.length)) === before, 'no task added');
    return 'nothing invented';
  });

  await step('Tasks, follow-ups and their source words are stored encrypted; locking clears them from memory and signing in brings them back', async () => {
    await M(() => window.__mas.work._q);
    const raw = await M(() => new Promise((res, rej) => { const o = indexedDB.open('mas-vault'); o.onsuccess = () => { const r = o.result.transaction('kv').objectStore('kv').get('work'); r.onsuccess = () => { const v = r.result; const b = v instanceof ArrayBuffer ? v : v && v.buffer ? v.buffer : null; res(b ? { len: b.byteLength, text: new TextDecoder('utf-8', { fatal: false }).decode(b) } : { len: 0, text: JSON.stringify(v) }); }; r.onerror = () => rej(r.error); }; o.onerror = () => rej(o.error); }));
    assert(raw.len > 200, 'an entry exists: ' + raw.len);
    for (const w of ['ផ្ញើរបាយការណ៍', 'ឆ្លើយតបលិខិតនេះ', 'followup', 'quote']) assert(!raw.text.includes(w), 'readable text in storage: ' + w);
    const before = await M(() => window.__mas.work.tasks.length);
    await M(() => window.__mas.lockNow());
    await page.waitForSelector('#lock:not([hidden])');
    assert((await M(() => window.__mas.work.tasks.length)) === 0, 'still in memory while locked');
    await login();
    await page.waitForFunction((k) => window.__mas.work.loaded && window.__mas.work.tasks.length === k, before, { timeout: 20000 });
    return `${raw.len} bytes unreadable; ${before} tasks back after signing in`;
  });

  await step('No page errors', async () => { assert(!errors.length, errors.join(' | ')); return 'none'; });

  console.log(`\n${n - fails}/${n} secretary steps passed (${ENGINE}, ${DEVICE})`);
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
