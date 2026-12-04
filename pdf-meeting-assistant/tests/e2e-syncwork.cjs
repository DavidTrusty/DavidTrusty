// Two-device sync of projects, tasks, drafts, the names register and calendar holidays (v2.4–v3.1 records). Device A
// turns sync on through the real screens; device B joins with the recovery code. Then both change different things
// before syncing — nothing may be lost. Synthetic data only; local test server only.
const pw = require('playwright');
const path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:8370/';
const PW = 'meeting-pass-2026';
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 4).join(' / ')}`); failed++; } }

(async () => {
  const browser = await pw.chromium.launch();
  const errors = [];
  const device = async (preset) => {
    const ctx = await browser.newContext({ ...pw.devices[preset] });
    await ctx.addInitScript(() => { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); localStorage.setItem('mas.lang', '"en"'); });
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(preset + ': ' + e.message));
    await p.goto(BASE);
    await p.waitForFunction(() => window.__mas && !document.getElementById('lock-submit').disabled, null, { timeout: 30000 });
    await p.fill('#lock-password', PW); await p.click('#lock-submit'); await p.waitForSelector('#lock', { state: 'hidden' });
    await p.click('#lib-enable'); await p.waitForSelector('#lib:not([hidden])');
    await p.evaluate(async () => { await window.__mas.work.load(); await window.__mas.writer.load(); });
    return p;
  };
  const tr = (p, k) => p.evaluate((key) => import('./assets/js/i18n.js').then((m) => m.t(key)), k);
  const dialogTitled = (p, title, timeout = 60000) => p.waitForFunction((t) => !document.getElementById('dialog').hidden && document.getElementById('dialog-title').textContent === t, title, { timeout });
  const openSettings = async (p, btn) => { if (await p.evaluate(() => !document.getElementById('settings').hidden)) await p.click('#settings-close'); await p.click('#btn-settings'); await p.waitForFunction((b) => { const e = document.querySelector('#sync-adv ' + b); if (e && !e.hidden) e.closest('details').open = true; return document.querySelector(b + ':not([hidden])'); }, btn, { timeout: 15000 }); await p.waitForSelector(btn + ':not([hidden])', { timeout: 15000 }); };
  const syncNow = (p) => p.evaluate(async () => { await window.__mas.work._q; await window.__mas.writer._q; await window.__mas.library.flush(); return window.__mas.syncui.engine.sync().then(() => 'ok', (e) => e.code); });
  const view = (p) => p.evaluate(() => ({
    projects: window.__mas.work.projects.map((x) => x.name),
    tasks: window.__mas.work.tasks.map((k) => [k.title, k.done ? 1 : 0, k.remind]).sort(),
    drafts: window.__mas.writer.drafts.map((d) => [d.title, d.fmt.header]),
    reg: window.__mas.writer.w.register.map((e) => e.name),
    hol: window.__mas.calendar.holidays.map((h) => h.name),
  }));
  let A, B, code;

  await step('1. Device A: a project, two tasks (one with its own reminder), a formatted draft, a names register, a holiday; sync turned on', async () => {
    A = await device('Galaxy Tab S4 landscape');
    await A.evaluate(async () => {
      const w = window.__mas.work, wr = window.__mas.writer, cal = window.__mas.calendar;
      const p = await w.saveProject({ id: 'p-syn1', name: 'SYNTHETIC project Alpha' });
      await w.saveTask({ id: 't-syn1', title: 'SYNTHETIC task one', project: p.id, due: '2026-12-20', remind: [60] });
      await w.saveTask({ id: 't-syn2', title: 'SYNTHETIC task two', project: p.id });
      await wr.putDraft({ id: 'd-syn1', title: 'SYNTHETIC letter', text: 'SYNTHETIC body', fmt: { header: 'SYNTHETIC HEADER', pageNum: 'right' } });
      wr.w.register = [{ title: 'Dr.', name: 'SYNTHETIC Person One', variants: ['SYNTHETIC Persn One'] }]; await wr.save();
      if (!cal.loaded) await cal.load();
      cal.holidays = [{ date: '2026-12-29', name: 'SYNTHETIC Holiday' }]; cal._dirty();
    });
    await A.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.calDirty; }, null, { timeout: 20000 });
    await openSettings(A, '#btn-sync-on');
    await A.click('#btn-sync-on');
    await A.waitForSelector('#actions:not([hidden])'); await A.click('#actions-list [data-k="go"]');
    await dialogTitled(A, await tr(A, 'syncCodeTitle'), 10000);
    code = (await A.textContent('#dialog-body .sync-code')).trim();
    await A.fill('#dialog-input', code.replace(/-/g, '').slice(-4)); await A.click('#dialog-ok');
    await dialogTitled(A, await tr(A, 'syncDoneTitle')); await A.click('#dialog-ok');
    const v = await view(A);
    return JSON.stringify(v).slice(0, 160);
  });

  await step('2. Device B joins with the recovery code: project, tasks (with reminder), draft format, register and holiday all arrive', async () => {
    B = await device('iPad Pro 11 landscape');
    await openSettings(B, '#btn-sync-join');
    await B.click('#btn-sync-join'); await B.click('#actions-list [data-k="code"]');
    await dialogTitled(B, await tr(B, 'syncJoinCode'), 10000);
    await B.fill('#dialog-input', code); await B.click('#dialog-ok');
    await dialogTitled(B, await tr(B, 'syncDoneTitle')); await B.click('#dialog-ok');
    const [a, b] = [await view(A), await view(B)];
    assert(JSON.stringify(a) === JSON.stringify(b), 'A ' + JSON.stringify(a) + ' / B ' + JSON.stringify(b));
    assert(b.tasks.some((k) => k[0] === 'SYNTHETIC task one' && k[2][0] === 60) && b.drafts[0][1] === 'SYNTHETIC HEADER' && b.reg[0] === 'SYNTHETIC Person One' && b.hol[0] === 'SYNTHETIC Holiday', JSON.stringify(b));
    return 'identical on both devices';
  });

  await step('3. Both change different things before syncing (A renames the project and edits the draft; B ticks a task, adds one and a register name): nothing is lost', async () => {
    await A.evaluate(async () => {
      const w = window.__mas.work; await w.saveProject({ ...w.project('p-syn1'), name: 'SYNTHETIC project Alpha (renamed on A)' });
      const wr = window.__mas.writer; await wr.putDraft({ ...wr.draft('d-syn1'), text: 'SYNTHETIC body edited on A' });
    });
    await B.evaluate(async () => {
      const w = window.__mas.work; await w.toggleTask('t-syn2');
      await w.saveTask({ id: 't-syn3', title: 'SYNTHETIC task three (B)', project: 'p-syn1' });
      const wr = window.__mas.writer; wr.w.register = [...wr.w.register, { title: '', name: 'SYNTHETIC Person Two', variants: [] }]; await wr.save();
    });
    for (const p of [A, B, A, B]) { const r = await syncNow(p); assert(r === 'ok', 'sync ' + r); }
    const [a, b] = [await view(A), await view(B)];
    assert(JSON.stringify(a) === JSON.stringify(b), 'differ: A ' + JSON.stringify(a) + ' / B ' + JSON.stringify(b));
    assert(a.projects[0] === 'SYNTHETIC project Alpha (renamed on A)', 'rename lost: ' + a.projects);
    assert(a.tasks.length === 3 && a.tasks.find((k) => k[0] === 'SYNTHETIC task two')[1] === 1, 'tasks: ' + JSON.stringify(a.tasks));
    assert(a.reg.length === 2, 'register: ' + a.reg);
    const text = await B.evaluate(() => window.__mas.writer.draft('d-syn1').text);
    assert(text === 'SYNTHETIC body edited on A', 'draft text on B: ' + text);
    const conflicts = await A.evaluate(async () => (await window.__mas.syncui.engine.conflicts()).length);
    return `merged on both; ${conflicts} conflict(s) listed`;
  });

  await step('4. No JavaScript errors on either device', async () => { assert(!errors.length, errors.join(' | ')); });
  await browser.close();
  console.log(`\n${passed}/${passed + failed} projects / tasks / drafts sync steps passed`);
  process.exit(failed ? 1 : 0);
})();
