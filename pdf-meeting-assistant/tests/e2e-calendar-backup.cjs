// v2.0 — the calendar is part of the encrypted backup (⚙ → Backup) and comes back on a clean device.
// EMULATED tablet, MOCK AI (no AI request is made). One server: BASE (tests/run-local-port.sh lane).
const { chromium, devices } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const FIX = path.join(__dirname, 'fixtures');
const PW = 'meeting-pass-2026';
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 4).join(' / ')}`); failed++; } }

(async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'mas-calbk-'));
  const browser = await chromium.launch();
  const errors = [];
  const device = async () => {
    const ctx = await browser.newContext({ ...devices['Galaxy Tab S4 landscape'], acceptDownloads: true });
    await ctx.addInitScript(() => { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); });
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(BASE);
    await p.waitForFunction(() => window.__mas && !document.getElementById('lock-submit').disabled, null, { timeout: 30000 });
    await p.fill('#lock-password', PW); await p.click('#lock-submit'); await p.waitForSelector('#lock', { state: 'hidden' });
    return p;
  };
  const saved = (p) => p.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.dirty && !l.saving && !l.calDirty; }, null, { timeout: 20000 });
  const titles = (p) => p.evaluate(() => window.__mas.calendar.events.map((e) => e.title + '|' + e.date + '|' + (e.start || '') + '|' + (e.status || '')).sort());
  let file, before;

  await step('1. Device A: saving on, one document, three meetings (one cancelled), then a backup', async () => {
    const p = await device();
    await p.click('#lib-enable'); await p.waitForSelector('#lib:not([hidden])');
    await p.setInputFiles('#file-input', path.join(FIX, 'khmer-textlayer-long.pdf'));
    await p.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.libId, null, { timeout: 60000 });
    await p.evaluate(() => document.getElementById('btn-new').click());
    await p.waitForFunction(() => !window.__mas.state.doc);
    await p.evaluate(() => {
      const c = window.__mas.calendar;
      c.upsert({ title: 'ប្រជុំគណៈកម្មការ', date: '2026-12-21', start: '08:30', end: '11:00', location: 'ក្រសួង' });
      c.upsert({ title: 'សិក្ខាសាលា', date: '2026-12-22', start: '14:30', recur: { freq: 'weekly', interval: 1 } });
      const id = c.upsert({ title: 'ជួបដៃគូ', date: '2026-12-23', start: '10:00' });
      const e = c.events.find((x) => x.title === 'ជួបដៃគូ'); c.upsert({ ...e, status: 'cancelled' });
    });
    await saved(p);
    before = await titles(p);
    assert(before.length === 3, JSON.stringify(before));
    await p.click('#btn-settings');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#btn-backup')]);
    file = path.join(work, 'backup.mas'); fs.copyFileSync(await dl.path(), file);
    await p.click('#dialog-ok'); await p.click('#settings-close');
    await p.context().close();
    return `${before.length} meetings; backup ${Math.round(fs.statSync(file).size / 1024)} KB`;
  });

  await step('2. The backup file does not contain the meeting titles in readable form (encrypted)', async () => {
    const raw = fs.readFileSync(file);
    for (const w of ['ប្រជុំគណៈកម្មការ', 'សិក្ខាសាលា', 'ក្រសួង']) assert(!raw.includes(Buffer.from(w)), 'readable: ' + w);
  });

  await step('3. Device B (clean): restoring the backup brings back every meeting, identical, without AI requests', async () => {
    const p = await device();
    let ai = 0; p.on('request', (r) => { if (/\/api\/(ask|chat|schedule|compare|handwriting)\.php/.test(r.url())) ai++; });
    assert((await titles(p)).length === 0, 'clean device has no meetings');
    await p.click('#btn-settings');
    await p.setInputFiles('#restore-input', file);
    for (let i = 0; i < 60; i++) {
      const st = await p.evaluate(() => { const d = document.getElementById('dialog'), inp = document.getElementById('dialog-input'); return { done: window.__mas.library.active && window.__mas.library.docs.length === 1, dlg: !d.hidden, pw: !d.hidden && !inp.hidden && inp.type === 'password' && inp.value === '' }; });
      if (st.pw) { await p.fill('#dialog-input', PW); await p.click('#dialog-ok'); await p.waitForTimeout(400); continue; }
      if (st.done) { if (st.dlg) await p.click('#dialog-ok'); break; }
      await p.waitForTimeout(500);
    }
    await p.waitForFunction(() => window.__mas.library.docs.length === 1 && window.__mas.calendar.events.length === 3, null, { timeout: 20000 });
    const after = await titles(p);
    assert(JSON.stringify(after) === JSON.stringify(before), JSON.stringify({ before, after }));
    assert(ai === 0, 'AI requests: ' + ai);
    // and it is really stored on device B: lock, unlock, still there
    if (await p.isVisible('#settings:not([hidden])')) await p.click('#settings-close');
    await p.evaluate(() => document.getElementById('btn-lock-now').click()); await p.waitForSelector('#lock:not([hidden])');
    await p.fill('#lock-password', PW); await p.click('#lock-submit'); await p.waitForSelector('#lock', { state: 'hidden' });
    await p.waitForFunction(() => window.__mas.calendar.events.length === 3, null, { timeout: 20000 });
    await p.context().close();
    return after.length + ' meetings restored and kept after locking';
  });

  await step('4. No JavaScript errors', async () => { assert(!errors.length, errors.slice(0, 3).join(' | ')); });
  await browser.close();
  console.log(`\n${passed}/${passed + failed} passed`);
  process.exit(failed ? 1 : 0);
})();
