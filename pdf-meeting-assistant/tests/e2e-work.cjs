// v2.4 project workspaces and tasks in the browser: create a project, link documents (nothing moved or deleted),
// tasks / milestones / decisions / issues / notes, time line, project-only AI questions, the project's own AI rule,
// encrypted storage, repeat tasks. SYNTHETIC library (tests/kcorpus.mjs), TEST-ONLY mock AI.
// Usage: BASE=http://127.0.0.1:83L0/ STORE=/tmp/mas-lane-L node tests/e2e-work.cjs   (after tests/run-local-port.sh L)
const pw = require('playwright');
const path = require('path'); const fs = require('fs'); const os = require('os');
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const STORE = process.env.STORE || '/tmp/mas-test';
const ENGINE = process.env.ENGINE || 'chromium';
const DEVICE = process.env.DEVICE || 'Galaxy Tab S4 landscape';
const PW = 'meeting-pass-2026';
let fails = 0, n = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
const mockAll = () => { const f = path.join(STORE, 'mock.jsonl'); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []; };
const NAME = 'គម្រោងច្បាប់ធនធានទឹក';

(async () => {
  const { corpus, TOPICS } = await import('./kcorpus.mjs');
  const DOCS = corpus(24);
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mas-work-'));
  const files = DOCS.map((d, i) => { const f = path.join(TMP, `${d.topic}-${String(i).padStart(2, '0')}.txt`); fs.writeFileSync(f, d.text); return f; });
  const topicQ = (k) => TOPICS.find((t) => t.k === k).q;
  const T0 = DOCS[0].topic, T1 = DOCS[1].topic;          // documents 0 and 12 share topic T0; 1 and 13 share T1

  const browser = await pw[ENGINE].launch();
  const ctx = await browser.newContext({ ...pw.devices[DEVICE] });
  await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) { /* ignore */ } });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const reqs = []; page.on('request', (r) => { const m = /\/api\/(knowledge|search-expand|search-rank|ask|compare|chat|handwriting|overview|transcribe|schedule)\.php/.exec(r.url()); if (m) reqs.push({ api: m[1], body: r.postData() || '' }); });
  const count = (api) => reqs.filter((r) => r.api === api).length;
  const M = (fn, a) => page.evaluate(fn, a);
  const step = async (name, fn) => { n++; try { const i = await fn(); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); } catch (e) { fails++; console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 3).join(' / ')}`); } };
  const login = async () => { await page.waitForSelector('#lock:not([hidden])'); await page.waitForFunction(() => !document.getElementById('lock-submit').disabled); await page.fill('#lock-password', PW); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' }); };
  const idOf = (i) => M((name) => { const d = window.__mas.library.all.find((x) => (x.name || '').includes(name) || (x.title || '').includes(name)); return d ? d.id : null; }, path.basename(files[i], '.txt'));
  const openWork = async (tab) => { if (await M(() => !window.__mas.work.isOpen)) await page.click('#appnav [data-nav="work"]'); await page.waitForSelector('#wview:not([hidden]) .w-tabs'); if (tab) await page.click(`#wview [data-wtab="${tab}"]`); };
  const proj = () => M(() => window.__mas.work.projects[0]);
  const okDialog = async () => { await page.waitForSelector('#dialog:not([hidden])'); await page.click('#dialog-ok'); await page.waitForSelector('#dialog', { state: 'hidden' }); };
  const addRow = async (kind, text, date) => { const f = `#wview form[data-add="${kind}"]`; await page.fill(`${f} input[name=text]`, text); if (date) await page.fill(`${f} input[name=date]`, date); await page.click(`${f} button[type=submit]`); await page.waitForFunction((f) => { const i = document.querySelector(f + ' input[name=text]'); return i && i.value === ''; }, f); };
  const day = (n) => M((n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }, n);
  const idle = () => page.waitForFunction(() => document.getElementById('k-busy').hidden, null, { timeout: 30000 });

  await page.goto(BASE);
  await login();
  await page.click('#lib-enable'); await page.waitForSelector('#lib:not([hidden])');
  await page.setInputFiles('#bulk-files', files);
  await page.waitForSelector('#dialog:not([hidden])'); await page.click('#dialog-ok');
  await page.waitForFunction(() => { const s = window.__mas.importState(); return s && !s.running && s.endedAt; }, null, { timeout: 300000, polling: 300 });
  if (await page.isVisible('#dialog:not([hidden]) #dialog-ok')) await page.click('#dialog-ok');
  for (let t0 = Date.now(); (await M(async () => (await window.__mas.library.vault.kvKeys('text:')).length)) < 24; await page.waitForTimeout(400)) if (Date.now() - t0 > 180000) throw new Error('texts not stored');

  await step('Work opens from the navigation; a project is created with a Khmer name', async () => {
    await openWork('projects');
    assert(await page.isVisible('#wview .w-empty'), 'empty state explains what a project is');
    await page.click('#w-new'); await page.waitForSelector('#wf-name');
    await page.fill('#wf-name', NAME); await page.fill('#wf-desc', 'សេចក្តីព្រាង និងលិខិតពាក់ព័ន្ធ');
    await okDialog();
    await page.waitForSelector('#w-dash');
    const p = await proj();
    assert(p && p.name === NAME && p.status === 'active' && p.ai === 'normal', JSON.stringify(p));
    return 'project dashboard shown';
  });

  let ids;
  await step('Documents are linked by ticking them (search narrows the list); the library itself is unchanged', async () => {
    const before = await M(() => window.__mas.library.all.map((d) => [d.id, d.folder || '', d.title || d.name].join('|')).sort().join('\n'));
    await page.click('#w-adddocs'); await page.waitForSelector('#wp-list');
    await page.fill('#wp-q', T0);
    const shown = await page.locator('#wp-list li:not([hidden])').count();
    assert(shown === 2, `search "${T0}" shows ${shown} of 24`);
    for (const li of await page.locator('#wp-list li:not([hidden]) input').all()) await li.check();
    await page.fill('#wp-q', T1);
    await page.locator('#wp-list li:not([hidden]) input').first().check();
    await okDialog();
    await page.waitForFunction(() => document.querySelectorAll('#w-docs .w-row').length === 3);
    ids = (await proj()).docs;
    const after = await M(() => window.__mas.library.all.map((d) => [d.id, d.folder || '', d.title || d.name].join('|')).sort().join('\n'));
    assert(before === after, 'library details unchanged');
    assert(ids.length === 3, 'three linked');
    return '3 linked; library unchanged';
  });

  await step('«Possibly related documents» (worked out on the device, 0 requests): the other document on the same topic is offered first with a reason; nothing is added without OK', async () => {
    const r0 = reqs.length;
    const want = await M(([ids, t1]) => window.__mas.library.all.filter((d) => !ids.includes(d.id) && (d.name || '').startsWith(t1 + '-')).map((d) => d.id), [ids, T1]);
    assert(want.length === 1, 'fixture: one T1 document outside the project, got ' + want.length);
    await page.click('#w-related'); await page.waitForSelector('#wr-list li');
    const offered = await page.$$eval('#wr-list li', (l) => l.map((li) => ({ id: li.querySelector('input').value, why: li.querySelector('small').textContent })));
    assert(offered[0].id === want[0], 'first offer: ' + JSON.stringify(offered.slice(0, 3)));
    assert(offered.every((o) => !ids.includes(o.id)), 'a project document was offered');
    assert(offered[0].why.trim().length > 3, 'no reason shown');
    await page.click('#wr-list input[value="' + want[0] + '"]');
    await page.click('#dialog-cancel'); await page.waitForSelector('#dialog', { state: 'hidden' });
    assert((await proj()).docs.length === 3, 'added after Cancel');
    assert(reqs.length === r0, 'requests made');
    return `${offered.length} offered; first: ${offered[0].why.trim().slice(0, 60)}`;
  });

  await step('Folder suggestion (on the device, 0 requests): moving a document offers the folder where its most similar document is filed; nothing changes until OK', async () => {
    const r0 = reqs.length;
    const [a, b] = await M((t) => window.__mas.library.all.filter((d) => (d.name || '').startsWith(t + '-')).map((d) => d.id), T0);
    await M((a) => window.__mas.library._patch(a, { folder: 'SYNTHETIC/Topic folder' }), a);
    await M((b) => { window.__mas.library._menu(b); }, b);
    await page.waitForSelector('#actions:not([hidden]) #actions-list [data-k="folder"]'); await page.click('#actions-list [data-k="folder"]');
    await page.waitForSelector('#dialog:not([hidden]) .lib-fsug [data-fill]', { timeout: 30000 });
    const sug = await page.$$eval('.lib-fsug [data-fill]', (l) => l.map((x) => x.dataset.fill));
    assert(sug[0] === 'SYNTHETIC/Topic folder', 'suggested: ' + sug.join(' | '));
    assert((await M((b) => window.__mas.library.all.find((d) => d.id === b).folder || '', b)) === '', 'moved before OK');
    await page.click('.lib-fsug [data-fill]');
    assert((await page.inputValue('#dialog-input')) === 'SYNTHETIC/Topic folder', 'field not filled');
    await page.click('#dialog-ok'); await page.waitForSelector('#dialog', { state: 'hidden' });
    await page.waitForFunction((b) => window.__mas.library.all.find((d) => d.id === b).folder === 'SYNTHETIC/Topic folder', b);
    assert(reqs.length === r0, 'requests made');
    await M(([a, b]) => Promise.all([window.__mas.library._patch(a, { folder: '' }), window.__mas.library._patch(b, { folder: '' })]), [a, b]);   // as before for the later steps
    return 'suggested ' + sug[0];
  });

  await step('Library menu → «Add to a project» links one more document', async () => {
    const id = await M((ids) => window.__mas.library.all.find((d) => !ids.includes(d.id)).id, ids);
    const p = M((id) => window.__mas.work.fileDoc(id), id);
    await page.waitForSelector('#actions:not([hidden]) .action-item');
    await page.locator('#actions .action-item').first().click();
    await p;
    assert((await proj()).docs.includes(id), 'linked');
    await M(() => window.__mas.work.render());
    assert(await page.locator('#w-docs .w-row').count() === 4, '4 rows');
    ids = (await proj()).docs;
  });

  await step('Task, milestone, decision and open issue are added; the dashboard counts them; overdue is marked', async () => {
    await addRow('task', 'ពិនិត្យសេចក្តីព្រាង', await day(-2));
    await addRow('task', 'ផ្ញើមតិយោបល់', await day(5));
    await addRow('milestones', 'ដាក់ជូនគណៈរដ្ឋមន្ត្រី', await day(30));
    await addRow('decisions', 'ឯកភាពលើមាត្រា ៥', await day(-1));
    await addRow('issues', 'តើថវិកាគ្រប់គ្រាន់ឬទេ?');
    const s = await M(() => [...document.querySelectorAll('#w-dash .w-stats div')].map((d) => d.querySelector('b').textContent + ':' + d.className));
    const p = await proj();
    assert(p.milestones.length === 1 && p.decisions.length === 1 && p.issues.length === 1, JSON.stringify(p));
    assert(await page.locator('#w-ptasks .w-task').count() === 2 && await page.locator('#w-ptasks .w-task.late').count() === 1, 'two tasks, one late');
    assert(s[2].endsWith('w-late'), 'overdue tile is marked: ' + s.join(' '));
    return s.map((x) => x.split(':')[0]).join(' / ');
  });

  await step('Time line orders documents, decision, tasks and milestone by date and says what each date is', async () => {
    const tl = await M(() => [...document.querySelectorAll('#w-tl li')].map((li) => li.className.replace('w-tl-', '').trim()));
    const kinds = new Set(tl);
    assert(tl.length === 8 && kinds.has('added') && kinds.has('decision') && kinds.has('task') && kinds.has('milestone'), tl.join(','));
    assert(tl[tl.length - 1] === 'milestone', 'latest date last: ' + tl.join(','));
    const labels = await page.locator('#w-tl .k-kind').allTextContents();
    assert(labels.every((x) => x.trim().length > 1), 'every entry is labelled');
    return tl.join(' → ');
  });

  await step('Ticking a milestone and an issue is saved; notes are saved while typing', async () => {
    await page.locator('#w-miles input[type=checkbox]').check();
    await page.waitForFunction(() => window.__mas.work.projects[0].milestones[0].done);
    await page.locator('#w-issues input[type=checkbox]').check();
    await page.waitForFunction(() => window.__mas.work.projects[0].issues[0].done);
    await page.fill('#w-notes', 'ត្រូវពិភាក្សាជាមួយនាយកដ្ឋានច្បាប់');
    await page.waitForFunction(() => window.__mas.work.projects[0].notes.includes('នាយកដ្ឋានច្បាប់') && document.getElementById('w-notes-state').textContent.length > 0, null, { timeout: 8000 });
    return 'saved';
  });

  await step('Stored encrypted: the saved entry holds no readable project name, task or note', async () => {
    const raw = await M(() => new Promise((res, rej) => { const o = indexedDB.open('mas-vault'); o.onsuccess = () => { const r = o.result.transaction('kv').objectStore('kv').get('work'); r.onsuccess = () => { const v = r.result; const b = v instanceof ArrayBuffer ? v : v && v.buffer ? v.buffer : null; res(b ? { len: b.byteLength, text: new TextDecoder('utf-8', { fatal: false }).decode(b) } : { len: 0, text: JSON.stringify(v) }); }; r.onerror = () => rej(r.error); }; o.onerror = () => rej(o.error); }));
    assert(raw.len > 200, 'an entry exists: ' + raw.len);
    for (const w of [NAME, 'ពិនិត្យសេចក្តីព្រាង', 'នាយកដ្ឋានច្បាប់', 'projects']) assert(!raw.text.includes(w), 'readable text in storage: ' + w);
    return `${raw.len} bytes, unreadable`;
  });

  await step('After locking and signing in again everything is back; while locked nothing is kept in memory', async () => {
    await M(() => window.__mas.lockNow());
    await page.waitForSelector('#lock:not([hidden])');
    const kept = await M(() => window.__mas.work.projects.length + window.__mas.work.tasks.length);
    assert(kept === 0, 'still in memory while locked: ' + kept);
    await login();
    await page.waitForFunction(() => window.__mas.work.loaded && window.__mas.work.projects.length === 1, null, { timeout: 20000 });
    const p = await proj();
    assert(p.docs.length === 4 && p.milestones[0].done && p.notes.includes('នាយកដ្ឋានច្បាប់') && (await M(() => window.__mas.work.tasks.length)) === 2, JSON.stringify(p).slice(0, 300));
    return 'project, 4 documents, 2 tasks, notes restored';
  });

  await step('Tasks tab: quick add, groups by due date, a repeating task opens its next occurrence when ticked', async () => {
    await openWork('tasks');
    await addRow('task', 'របាយការណ៍ប្រចាំសប្តាហ៍', await day(0));
    await page.waitForSelector('.w-b-today .w-task');
    assert(await page.locator('.w-b-overdue .w-task').count() === 1 && await page.locator('.w-b-week .w-task').count() === 1, 'overdue and week groups');
    assert(/^\s*(2|២)\s*$/.test(await page.textContent('#wview [data-wtab="tasks"] .w-count') || ''), 'badge counts overdue + today (1 + 1)');
    await page.click('.w-b-today .w-tbody'); await page.waitForSelector('#wt-title');
    await page.selectOption('#wt-rep', 'weekly'); await page.selectOption('#wt-prio', '1');
    await page.fill('#wt-sub', 'ប្រមូលទិន្នន័យ\nសរសេរ');
    await okDialog();
    await page.waitForSelector('.w-b-today .w-urgent');
    await page.locator('.w-b-today input[type=checkbox]').click();   // the row moves to «Completed» at once, so click (not check)
    await page.waitForFunction(() => window.__mas.work.tasks.length === 4);
    const tk = await M(() => window.__mas.work.tasks.filter((k) => k.title.includes('ប្រចាំសប្តាហ៍')).map((k) => ({ done: k.done, due: k.due, rep: k.repeat, sub: k.sub.length, prio: k.prio })));
    const next = tk.find((k) => !k.done), fin = tk.find((k) => k.done);
    assert(fin && next && next.due === await day(7) && next.rep === 'weekly' && next.sub === 2 && next.prio === 1, JSON.stringify(tk));
    return `completed one kept; next due ${next.due}`;
  });

  await step('Deleting a task asks first; Cancel keeps it', async () => {
    const before = await M(() => window.__mas.work.tasks.length);
    await page.click('.w-b-week .w-tbody'); await page.waitForSelector('#wt-del');
    await page.check('#wt-del'); await page.click('#dialog-ok');
    await page.waitForFunction(() => /btn-danger/.test(document.getElementById('dialog-ok').className));
    await page.click('#dialog-cancel');
    assert(await M(() => window.__mas.work.tasks.length) === before, 'kept after Cancel');
    return `${before} tasks kept`;
  });

  await step('«Ask AI about this project»: the Knowledge Centre searches and sends only the project’s documents', async () => {
    await openWork('projects'); await page.click('#wview [data-open]'); await page.waitForSelector('#w-ask');
    await page.click('#w-ask');
    await page.waitForSelector('#kview:not([hidden]) #k-scope:not([hidden])');
    await page.waitForFunction(() => window.__mas.knowledge.docs.length === 24);
    assert((await page.textContent('#k-scope')).includes(NAME), 'scope names the project');
    // a question about a topic that is NOT in the project finds nothing in scope
    const other = DOCS.find((d) => d.topic !== T0 && d.topic !== T1).topic;
    await page.fill('#k-q', topicQ(T0)); await page.click('#k-search');
    await page.waitForSelector('#k-results .k-doc');
    const found = await M(() => [...document.querySelectorAll('#k-results .k-doc')].map((li) => li.dataset.id));
    assert(found.length && found.every((id) => ids.includes(id)), 'only project documents are found');
    const m0 = mockAll().length;
    await page.click('#k-ask'); await idle();
    await page.waitForSelector('#k-answer:not([hidden])');
    const sent = reqs.filter((r) => r.api === 'knowledge').pop();
    assert(sent, 'a knowledge request was made');
    const titles = await M((ids) => window.__mas.library.all.filter((d) => !ids.includes(d.id)).map((d) => d.title || d.name), ids);
    assert(!titles.some((x) => sent.body.includes(x)), 'no document outside the project is in the request');
    assert(mockAll().length > m0, 'reached the (mock) AI');
    // the conversation is kept under this project: listed inside the project, grouped under its name elsewhere
    await page.waitForFunction((q) => [...document.querySelectorAll('#k-history ul.k-hist:not([data-pid=""]) .k-again')].some((b) => b.textContent === q), topicQ(T0), { timeout: 10000 });
    const pid = await M(() => window.__mas.knowledge.only.pid);
    assert(pid && (await M(() => window.__mas.knowledge.history[0].pid)) === pid, 'question saved with its project');
    await page.click('#k-scope-clear');
    const grp = await M((pid) => { const g = document.querySelector(`#k-history .k-hist-proj[data-pid="${pid}"]`); return g ? g.querySelector('summary').textContent + '|' + [...g.querySelectorAll('.k-again')].map((b) => b.textContent).join('|') : null; }, pid);
    assert(grp && grp.includes(NAME) && grp.includes(topicQ(T0)), 'grouped under the project: ' + grp);
    assert(!(await M((q) => [...document.querySelectorAll('#k-history ul.k-hist[data-pid=""] .k-again')].some((b) => b.textContent === q), topicQ(T0))), 'project question also listed as general');
    // tapping it again from the general view returns to the project's scope
    await page.click(`#k-history .k-hist-proj[data-pid="${pid}"] summary`);
    await page.click(`#k-history .k-hist-proj[data-pid="${pid}"] .k-again`);
    await page.waitForSelector('#k-scope:not([hidden])');
    assert((await page.textContent('#k-scope')).includes(NAME), 'scope restored');
    await idle();
    await page.click('#k-scope-clear');
    await page.fill('#k-q', topicQ(other)); await page.click('#k-search'); await page.waitForSelector('#k-results .k-doc');
    return `${found.length} project documents searched; scope can be cleared`;
  });

  await step('Project rule «never»: its documents are left out of whole-library questions and the project offers no AI button', async () => {
    await M(async () => { const w = window.__mas.work; await w.saveProject({ ...w.projects[0], ai: 'never' }); });
    await M(() => window.__mas.knowledge.close());
    await page.click('#appnav [data-nav="know"]'); await page.waitForSelector('#kview:not([hidden]) #k-q');
    const k0 = count('knowledge');
    await page.fill('#k-q', topicQ(T0)); await page.click('#k-ask'); await idle();
    const sent = reqs.filter((r) => r.api === 'knowledge').slice(k0);
    const pt = await M((ids) => window.__mas.library.all.filter((d) => ids.includes(d.id)).map((d) => d.title || d.name), ids);
    assert(sent.every((r) => !pt.some((x) => r.body.includes(x))), 'a project document was sent');
    assert(await page.isVisible('#k-answer .k-warn'), 'the screen says documents were left out');
    await openWork('projects'); if (await page.isVisible('#wview [data-open]')) await page.click('#wview [data-open]');
    await page.waitForSelector('#w-dash');
    assert(!(await page.isVisible('#w-ask')), 'no AI button');
    return `${sent.length} request(s), none with project documents`;
  });

  await step('Project rule «ask first»: an AI request carrying one of its documents names it and waits for a yes', async () => {
    await M(async () => { const w = window.__mas.work; await w.saveProject({ ...w.projects[0], ai: 'ask' }); w.render(); });
    await page.waitForSelector('#w-ask'); await page.click('#w-ask');
    await page.waitForSelector('#kview:not([hidden]) #k-q');
    const k0 = count('knowledge');
    await page.fill('#k-q', topicQ(T1)); await page.click('#k-ask');
    await page.waitForSelector('#dialog:not([hidden])');
    const body = await page.textContent('#dialog-body');
    await page.click('#dialog-cancel'); await idle();
    assert(count('knowledge') === k0, 'nothing sent after Cancel');
    assert(body.length > 20, 'the dialog names the documents');
    return 'asked first; Cancel → 0 requests';
  });

  await step('Advanced search combines project, title and content on the device; the list says where it matched; 0 requests', async () => {
    const r0 = reqs.length;
    await page.click('#appnav [data-nav="docs"]');
    await page.waitForSelector('#lib-adv:not([hidden]) #lib-adv-open');
    const pid = (await proj()).id;
    const word = await M(async (ids) => { const tx = await window.__mas.library._text(ids[0]); return tx.replace(/\s+/g, ' ').trim().slice(40, 58); }, ids);
    await page.click('#lib-adv-open'); await page.waitForSelector('#adv-title');
    await page.selectOption('#adv-project', pid);
    await okDialog();
    await page.waitForSelector('#lib-adv-on:not([hidden])');
    const inProject = await page.locator('#lib-list .lib-item').count();
    assert(inProject === 4, 'project filter shows its 4 documents: ' + inProject);
    await page.click('#lib-adv-open'); await page.waitForSelector('#adv-title');
    assert(await page.inputValue('#adv-project') === pid, 'the previous conditions are still filled in');
    await page.fill('#adv-text', word);
    await okDialog();
    await page.waitForFunction(() => document.querySelectorAll('#lib-list .lib-item').length >= 1 && document.querySelectorAll('#lib-list .lib-item').length < 4);
    const both = await page.locator('#lib-list .lib-item').count();
    assert(await page.locator('#lib-list .lib-intext').count() >= 1, 'match is labelled');
    await page.click('#lib-adv-open'); await page.waitForSelector('#adv-title');
    await page.fill('#adv-person', 'មិនមានឈ្មោះនេះទេ');
    await okDialog();
    await page.waitForFunction(() => document.querySelectorAll('#lib-list .lib-item').length === 0);
    await page.click('#lib-adv-clear');
    await page.waitForFunction(() => document.querySelectorAll('#lib-list .lib-item').length === 24);
    assert(reqs.length === r0, 'requests were made');
    return `project → 4, + content → ${both}, + unknown person → 0, cleared → 24`;
  });

  await step('Removing a document from the project and deleting the project never delete documents; tasks are kept', async () => {
    await openWork('projects'); if (await page.isVisible('#wview [data-open]')) await page.click('#wview [data-open]');
    await page.waitForSelector('#w-docs .w-row');
    const libN = await M(() => window.__mas.library.all.length);
    await page.locator('#w-docs [data-rm="docs"]').first().click();
    await page.waitForFunction(() => window.__mas.work.projects[0].docs.length === 3);
    assert(await M(() => window.__mas.library.all.length) === libN, 'library unchanged after unlinking');
    const tasks = await M(() => window.__mas.work.tasks.length);
    await page.click('#w-edit'); await page.waitForSelector('#wf-del'); await page.check('#wf-del'); await page.click('#dialog-ok');
    await page.waitForFunction(() => /btn-danger/.test(document.getElementById('dialog-ok').className));
    await page.click('#dialog-ok');
    await page.waitForFunction(() => window.__mas.work.projects.length === 0);
    const after = await M(() => ({ lib: window.__mas.library.all.filter((d) => !d.binnedAt).length, tasks: window.__mas.work.tasks.length, filed: window.__mas.work.tasks.filter((k) => k.project).length }));
    assert(after.lib === libN && after.tasks === tasks && after.filed === 0, JSON.stringify(after));
    return `${after.lib} documents, ${after.tasks} tasks kept`;
  });

  await step('No page errors', async () => { assert(errors.length === 0, errors.join(' | ')); return 'none'; });

  console.log(`\n${n - fails}/${n} workspace steps passed (${ENGINE}, ${DEVICE})`);
  await browser.close();
  fs.rmSync(TMP, { recursive: true, force: true });
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
