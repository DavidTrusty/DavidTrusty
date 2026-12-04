// TEST-ONLY: v2.0 AI schedule reading → calendar. SIMULATED AI: answers come from tests/mock-anthropic.mjs,
// which returns the correct reading of each SYNTHETIC test document (tests/fixtures/schedule, built by
// tests/make-schedule-fixtures.cjs). This tests the app's handling of the answers (review screen, checks,
// duplicates, reschedules, cancellations, linking) — not the real model's reading accuracy (see tests/schedule-eval.mjs).
//   tests/run-local-port.sh 5; BASE=http://127.0.0.1:8350/ STORE=/tmp/mas-lane-5 node tests/e2e-schedule.cjs
const { chromium, webkit, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const DEVICE = process.env.DEVICE || 'Galaxy Tab S4 landscape';
const ENGINE = process.env.ENGINE === 'webkit' ? webkit : chromium;
const FX = path.join(__dirname, 'fixtures', 'schedule');
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) {
  try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n')[0]}`); failed++; }
}

(async () => {
  const browser = await ENGINE.launch();
  // WebKit: Playwright cannot intercept requests of a page controlled by a service worker, and steps 9–14
  // replace the server answer with page.route — so the service worker is off there (Chromium keeps it).
  const ctx = await browser.newContext({ ...devices[DEVICE], ...(process.env.ENGINE === 'webkit' ? { serviceWorkers: 'block' } : {}) });
  await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) {} });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const M = (fn, a) => page.evaluate(fn, a);
  let aiCalls = 0; const aiTimes = []; page.on('request', (r) => { if (r.url().includes('/api/schedule.php')) { aiCalls++; aiTimes.push(Date.now()); } });
  // the app allows 12 AI requests a minute (a real protection, not changed for tests): wait when the next read would exceed 10
  const pace = async () => { for (;;) { const recent = aiTimes.filter((t) => Date.now() - t < 63000); if (recent.length < 10) return; await page.waitForTimeout(recent[0] + 63500 - Date.now()); } };
  const events = () => M(() => window.__mas.calendar.events.map((e) => ({ id: e.id, t: e.title, d: e.date, s: e.start, st: e.status, cat: e.category, doc: e.doc && e.doc.id, h: e.history.map((x) => x.k) })));
  const open = async (file) => {
    const name = path.basename(file);
    await page.setInputFiles('#file-input', { name, mimeType: name.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg', buffer: fs.readFileSync(path.join(FX, file)) });
    await page.waitForFunction((n) => window.__mas.state.doc && window.__mas.state.doc.name === n && window.__mas.viewer.pages.length, name, { timeout: 60000 });
  };
  const readSchedule = async () => {
    await pace();
    await page.click('#btn-sched');
    await page.waitForSelector('.sr-card, .sr-busy .cal-none', { timeout: 30000 }).catch(async (e) => { throw new Error('no review: ' + JSON.stringify(await M(() => ({ doc: window.__mas.state.doc && window.__mas.state.doc.name, sheet: !document.getElementById('cal-sheet').hidden, body: (document.getElementById('cal-sheet-body')?.textContent || '').slice(0, 300) })))); });
    return M(() => [...document.querySelectorAll('.sr-card')].map((c) => ({
      on: c.querySelector('[data-pick]').checked, kind: c.querySelector('.sr-kind').className.replace('sr-kind k-', ''),
      title: c.querySelector('[data-k=title]')?.value, date: c.querySelector('[data-k=date]')?.value, start: c.querySelector('[data-k=start]')?.value,
      unc: [...c.querySelectorAll('.sr-f.uncertain [data-k]')].map((i) => i.dataset.k), conflict: !!c.querySelector('.cal-note.warn:not(.sr-check)'), dress: c.querySelector('[data-k=dressCode]')?.value || '', checks: [...c.querySelectorAll('.sr-check')].map((x) => x.textContent), rsvp: !!c.querySelector('[data-rsvp]'),
      hint: c.querySelector('.sr-hint')?.textContent || '', quote: c.querySelector('.cal-quote')?.textContent || '',
    })));
  };
  const add = async () => { await page.click('#sr-add'); await page.waitForFunction(() => /✓/.test(document.querySelector('#cal-sheet-body h2')?.textContent || ''), null, { timeout: 15000 }); await page.click('#cal-sheet [data-a=close]'); };
  const home = async () => { if (await M(() => !!window.__mas.state.doc)) await M(() => document.getElementById('btn-new').click()); await page.waitForFunction(() => !window.__mas.state.doc); };

  await step('1. Sign in; switch on encrypted saving', async () => {
    await page.goto(BASE);
    await page.waitForFunction(() => window.__mas && !document.getElementById('lock-submit').disabled, null, { timeout: 30000 });
    await page.fill('#lock-password', 'meeting-pass-2026'); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' });
    await M(() => window.__mas.library.enable());
    await page.waitForFunction(() => window.__mas.library.active && window.__mas.calendar.loaded);
  });

  await step('2. Label-table invitation (PDF): 16 Dec, 14:30 kept as 24-hour; clear → simplified confirm; added and linked', async () => {
    await open('invite-table.pdf');
    const c = await readSchedule();
    assert(c.length === 1 && c[0].kind === 'new' && c[0].on, JSON.stringify(c));
    assert(c[0].date === '2026-12-16' && c[0].start === '14:30' && !c[0].unc.length, JSON.stringify(c[0]));
    assert(c[0].hint.includes('ធ្នូ') && c[0].quote.includes('១៤:៣០'), 'Khmer date shown and source passage: ' + c[0].hint);
    assert(await page.isVisible('.cal-note.ok'), 'simplified confirmation banner');
    await add();
    const e = (await events()).find((x) => x.d === '2026-12-16');
    const libId = await M(() => window.__mas.state.doc.libId);
    assert(e && e.doc && e.doc === libId && e.s === '14:30', JSON.stringify(e));
    return c[0].hint;
  });

  await step('2b. Presiding official (អធិបតីភាព): exact honorific, name and position kept; shown in details, upcoming list, home and reminder; editable', async () => {
    const r = await M(async () => {
      const cal = window.__mas.calendar, ev = cal.events.find((x) => x.date === '2026-12-16');
      const out = { chair: ev.chair, name: ev.chairName, title: ev.chairTitle };
      cal.showEvent(ev, ev.date);
      const box = document.querySelector('#cal-sheet .cal-chair');
      out.detail = box ? box.textContent.replace(/\s+/g, ' ').trim() : '';
      out.firstAfterTitle = !!document.querySelector('#cal-sheet .cal-dtitle ~ .cal-chair');
      cal._closeSheet();
      out.upcoming = cal._renderUpcoming(30).includes('cal-chair-s');
      const t = document.createElement('div'), l = document.createElement('div'); cal.renderHome(t, l);
      out.home = (l.querySelector('.cal-chair-s') || {}).textContent || '';
      cal._notify({ occ: { ev, date: ev.date }, minutesBefore: 30, key: 'test-chair' });
      out.alert = document.getElementById('cal-alert-text').textContent; cal._hideAlert();
      cal.edit(ev);
      const f = document.getElementById('cal-form');
      out.form = [f.chair.value, f.chairName.value, f.chairTitle.value, f.querySelector('.cal-chairset legend').textContent];
      return out;
    });
    const NAME = 'ឯកឧត្តម ចាន់ សាកល្បង', POS = 'រដ្ឋមន្ត្រីក្រសួងសាកល្បងអធិការកិច្ច';
    assert(r.chair === NAME + ' ' + POS && r.name === NAME && r.title === POS, 'saved: ' + JSON.stringify([r.chair, r.name, r.title]));
    assert(r.detail.includes('អធិបតីភាព') && r.detail.includes(NAME) && r.detail.includes(POS) && r.firstAfterTitle, 'details: ' + r.detail);
    assert(r.upcoming && r.home.includes(NAME), 'upcoming / home: ' + r.home);
    assert(r.alert.includes(NAME), 'reminder: ' + r.alert);
    assert(r.form[0] === r.chair && r.form[1] === NAME && r.form[2] === POS && r.form[3] === 'អធិបតីភាព', 'form: ' + JSON.stringify(r.form));
    // edit: a new full text drops a name part that no longer appears in it; saving keeps the meeting otherwise unchanged
    await page.fill('#cal-form [name=chair]', 'ឯកឧត្តម ថ្មី សាកល្បង ' + POS);
    await page.click('#cal-form button[type=submit]');
    const after = await M(() => { const e = window.__mas.calendar.events.find((x) => x.date === '2026-12-16'); return [e.chair, e.chairName, e.chairTitle, e.start, e.doc && !!e.doc.id]; });
    assert(after[0] === 'ឯកឧត្តម ថ្មី សាកល្បង ' + POS && after[1] === '' && after[2] === POS && after[3] === '14:30' && after[4], 'after edit: ' + JSON.stringify(after));
    await M(() => { const cal = window.__mas.calendar; const e = cal.events.find((x) => x.date === '2026-12-16'); cal.upsert({ ...e, chair: 'ឯកឧត្តម ចាន់ សាកល្បង រដ្ឋមន្ត្រីក្រសួងសាកល្បងអធិការកិច្ច', chairName: 'ឯកឧត្តម ចាន់ សាកល្បង' }); cal._closeSheet(); });
    return r.detail;
  });

  await step('3. Letter-style invitation (phone scan, image only): meeting + reply-by reminder; reference and issue dates ignored', async () => {
    await home(); await open('invite-letter-scan.jpg');
    const c = await readSchedule();
    assert(c.length === 1 && c[0].date === '2026-12-18' && c[0].start === '08:30' && c[0].rsvp, JSON.stringify(c));
    await add();
    const ev = await events();
    assert(ev.some((x) => x.d === '2026-12-18' && x.s === '08:30') && ev.some((x) => x.d === '2026-12-15' && x.cat === 'deadline'), JSON.stringify(ev));
  });

  await step('4. The same letter again → recognised as already in the calendar, not selected, nothing added', async () => {
    const before = (await events()).length;
    const c = await readSchedule();
    assert(c.length === 1 && c[0].kind === 'duplicate' && !c[0].on, JSON.stringify(c));
    assert(await page.isDisabled('#sr-add'), 'add disabled when nothing is selected');
    await page.click('#cal-sheet [data-a=close]');
    assert((await events()).length === before, 'nothing added');
  });

  await step('5. Two-day programme → three sessions; the one on 18 Dec morning is flagged as a clash', async () => {
    await home(); await open('programme.pdf');
    const c = await readSchedule();
    assert(c.length === 3 && c.every((x) => x.on), JSON.stringify(c.map((x) => x.date + ' ' + x.start)));
    assert(c[2].date === '2026-12-18' && c[2].conflict && !c[0].conflict, 'conflict on the third: ' + JSON.stringify(c.map((x) => x.conflict)));
    assert(c[1].start === '14:00', '2:00 រសៀល → 14:00: ' + c[1].start);
    await add();
    return '3 added';
  });

  await step('6. Postponement notice → updates the existing 18 Dec meeting to 23 Dec 14:00 (history kept, no duplicate)', async () => {
    await home(); await open('postpone.pdf');
    const before = (await events()).length;
    const c = await readSchedule();
    assert(c.length === 1 && c[0].kind === 'reschedule' && c[0].date === '2026-12-23', JSON.stringify(c));
    assert(await M(() => document.querySelector('.sr-choice input[data-mode=update]').checked), 'update existing is the default');
    await add();
    const ev = await events();
    const moved = ev.find((x) => x.d === '2026-12-23' && x.s === '14:00');
    assert(moved && moved.h.includes('h_rescheduled') && !ev.some((x) => x.d === '2026-12-18' && x.s === '08:30' && x.cat === 'meeting' && x.t.startsWith('កិច្ចប្រជុំគណៈ')) && ev.length === before, JSON.stringify(ev));
  });

  await step('7. Cancellation notice → the 16 Dec meeting is marked cancelled (kept, not deleted)', async () => {
    await home(); await open('cancel.pdf');
    const c = await readSchedule();
    assert(c.length === 1 && c[0].kind === 'cancellation' && c[0].on, JSON.stringify(c));
    await add();
    const e = (await events()).find((x) => x.d === '2026-12-16');
    assert(e && e.st === 'cancelled' && e.h.includes('h_cancelled'), JSON.stringify(e));
  });

  await step('8. A report (no meeting) → clear message; "add manually" opens the editor linked to the document', async () => {
    await home(); await open('report.pdf');
    await page.click('#btn-sched');
    await page.waitForSelector('.sr-busy .cal-none', { timeout: 30000 });
    await page.click('#cal-sheet [data-a=manual]');
    await page.waitForSelector('#cal-form');
    await page.click('#cal-form [data-a=close]');
  });

  await step('9. Never invent: an answer without a date is highlighted and cannot be added until a date is entered', async () => {
    await page.route('**/api/schedule.php', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ is_schedule: true, document_ref: '', organizer: '', timezone: '', notes: '', events: [{ title: 'ប្រជុំគ្មានកាលបរិច្ឆេទ', date: '', end_date: '', date_text: '', start_time: '09:00', end_time: '', time_text: 'ម៉ោង ៩:០០', location: '', room: '', organizer: '', chair: '', participants: [], agenda: [], instructions: '', ref_no: '', status: 'scheduled', previous_date: '', previous_start_time: '', rsvp_date: '', rsvp_text: '', contact: '', source_page: 1, source_quote: 'ម៉ោង ៩:០០ ព្រឹក', confidence: 'medium', uncertain_fields: [] }], meta: { models: ['mock'] } }) }));
    const c = await readSchedule();
    assert(c[0].unc.includes('date') && !c[0].date, 'date missing and highlighted: ' + JSON.stringify(c[0]));
    await page.click('#sr-add');
    assert((await page.textContent('#sr-err')).length > 0, 'refused without a date');
    await page.fill('.sr-card [data-k=date]', '2026-12-29');
    await add();
    const e = (await events()).find((x) => x.t === 'ប្រជុំគ្មានកាលបរិច្ឆេទ');
    assert(e && e.d === '2026-12-29', JSON.stringify(e));
    await page.unroute('**/api/schedule.php');
  });

  await step('10. A date that is not in the quoted passage is marked uncertain (the AI cannot slip one in)', async () => {
    await page.route('**/api/schedule.php', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ is_schedule: true, timezone: '', notes: '', events: [{ title: 'ការប្រជុំ', date: '2026-12-30', end_date: '', date_text: '', start_time: '10:00', end_time: '', time_text: '', location: '', room: '', organizer: '', chair: '', participants: [], agenda: [], instructions: '', ref_no: '', status: 'scheduled', previous_date: '', previous_start_time: '', rsvp_date: '', rsvp_text: '', contact: '', source_page: 1, source_quote: 'ថ្ងៃទី២៨ ខែធ្នូ ឆ្នាំ២០២៦ ម៉ោង ១០:០០', confidence: 'high', uncertain_fields: [] }], meta: {} }) }));
    const c = await readSchedule();
    assert(c[0].unc.includes('date') && !c[0].unc.includes('start'), JSON.stringify(c[0]));
    assert(!(await page.isVisible('.cal-note.ok')), 'no simplified confirmation when something is uncertain');
    await page.click('#cal-sheet [data-a=close]');
    await page.unroute('**/api/schedule.php');
  });

  await step('11. "Show in document" goes to the page; the toolbar button brings the review back unchanged', async () => {
    await home(); await open('workshop-letter.pdf');
    await readSchedule();
    await page.fill('.sr-card [data-k=room]', 'សាល C (កែ)');
    await page.click('.sr-page');
    await page.waitForFunction(() => document.getElementById('cal-sheet').hidden);
    await page.click('#btn-sched');
    await page.waitForSelector('.sr-card');
    assert(await page.inputValue('.sr-card [data-k=room]') === 'សាល C (កែ)', 'edits kept');
    await add();
    return 'workshop added';
  });

  await step('12. Home "scan a schedule" → choose a file → it is read automatically after opening', async () => {
    await home();
    const calls = aiCalls;
    await page.click('#home-sched-scan');
    await page.waitForSelector('#actions:not([hidden])');
    const fc = page.waitForEvent('filechooser');
    await page.click('#actions-list [data-k=file]');
    const chooser = await fc;
    await chooser.setFiles({ name: 'invite-letter.pdf', mimeType: 'application/pdf', buffer: fs.readFileSync(path.join(FX, 'invite-letter.pdf')) });
    await page.waitForSelector('.sr-card', { timeout: 60000 });
    assert(aiCalls === calls + 1, 'one AI request');
    await page.click('#cal-sheet [data-a=close]');
  });

  await step('13. The library menu offers "read schedule into calendar"', async () => {
    await home();
    await page.click('#lib-list .lib-item .lib-more');
    const items = await M(() => [...document.querySelectorAll('#actions-list [data-k]')].map((b) => b.dataset.k));
    await page.click('#actions-cancel');
    assert(items.includes('sched'), items.join(','));
  });

  await step('14. A server error shows a clear message with "try again", which then succeeds', async () => {
    await open('invite-table.pdf').catch(async () => { await page.click('#lib-list .lib-item .lib-open'); });
    await page.waitForFunction(() => window.__mas.state.doc && window.__mas.viewer.pages.length, null, { timeout: 30000 });
    let n = 0;
    await page.route('**/api/schedule.php', (r) => (n++ === 0 ? r.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"api_overloaded"}' }) : r.continue()));
    await page.click('#btn-sched');
    await page.waitForSelector('#cal-sheet [data-a=retry]', { timeout: 30000 });
    await page.click('#cal-sheet [data-a=retry]');
    await page.waitForSelector('.sr-card', { timeout: 30000 });
    await page.click('#cal-sheet [data-a=close]');
    await page.unroute('**/api/schedule.php');
  });

  if (ENGINE === chromium) await step('15. Android "Share to ChandyDocument": a shared file opens after sign-in and can be read at once', async () => {
    await home();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await page.waitForFunction(() => window.__mas && (document.getElementById('lock').hidden || !document.getElementById('lock-submit').disabled), null, { timeout: 30000 });
    if (await page.isVisible('#lock-password')) { await page.fill('#lock-password', 'meeting-pass-2026'); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' }); }
    const b64 = fs.readFileSync(path.join(FX, 'workshop-letter.pdf')).toString('base64');
    const res = await M(async (b64) => {
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const fd = new FormData(); fd.append('files', new File([bin], 'shared-workshop.pdf', { type: 'application/pdf' }));
      const r = await fetch('./?share-target=1', { method: 'POST', body: fd, redirect: 'manual' });
      return { type: r.type, controlled: !!navigator.serviceWorker.controller };
    }, b64);
    assert(res.controlled, 'service worker controls the page');
    await page.goto(BASE + '?shared=1');
    await page.waitForFunction(() => window.__mas && (document.getElementById('lock').hidden || !document.getElementById('lock-submit').disabled), null, { timeout: 30000 });
    if (await page.isVisible('#lock-password')) { await page.fill('#lock-password', 'meeting-pass-2026'); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' }); }
    await page.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.name === 'shared-workshop.pdf', null, { timeout: 30000 });
    await page.waitForSelector('#dialog:not([hidden])');
    await page.click('#dialog-ok');
    await page.waitForSelector('.sr-card', { timeout: 30000 });
    const left = await M(async () => (await caches.keys()).includes('mas-share-inbox'));
    assert(!left, 'the shared file is not left in the browser cache');
    await page.click('#cal-sheet [data-a=close]');
  });

  // v2.0 date safety and new layouts (synthetic letters H–L of tests/make-schedule-fixtures.cjs)
  const evFull = (pred) => M((src) => window.__mas.calendar.events.filter(new Function('e', 'return ' + src)).map((e) => ({ d: e.date, s: e.start, en: e.end, dress: e.dressCode, rem: e.reminders, st: e.status })), pred);
  await step('15a. Same-day letter: the meeting date equals the issue date → highlighted with "please check", no quick confirm; dress code kept', async () => {
    await home(); await open('sameday.pdf');
    const c = await readSchedule();
    assert(c.length === 1 && c[0].date === '2026-12-10' && c[0].start === '15:00', JSON.stringify(c));
    assert(c[0].unc.includes('date') && c[0].checks.some((t) => /ថ្ងៃចេញលិខិត/.test(t)), 'issue-date warning: ' + JSON.stringify(c[0]));
    assert(!(await page.isVisible('.cal-note.ok')), 'no simplified confirmation');
    assert(c[0].dress === 'ឯកសណ្ឋានរាជការ', 'dress code: ' + c[0].dress);
    await add();
    const e = await evFull("e.date === '2026-12-10'");
    assert(e.length === 1 && e[0].dress === 'ឯកសណ្ឋានរាជការ' && e[0].s === '15:00', JSON.stringify(e));
    return c[0].checks[0];
  });
  await step('15b. Letter without a meeting date (only the issue date and a deadline) → the date stays empty and cannot be added as is', async () => {
    await home(); await open('no-date.pdf');
    const c = await readSchedule();
    assert(c.length === 1 && !c[0].date && !c[0].start && c[0].unc.includes('date'), JSON.stringify(c));
    await page.click('#sr-add');
    assert((await page.textContent('#sr-err')).length > 0, 'refused without a date');
    assert(!(await evFull("e.date === '2026-12-11' || e.date === '2026-12-24'")).length, 'neither the issue date nor the deadline became a meeting');
    await page.click('#cal-sheet [data-a=close]');
  });
  await step('15c. The printed weekday does not match the date → the date is highlighted with a clear explanation', async () => {
    await home(); await open('weekday-mismatch.pdf');
    const c = await readSchedule();
    assert(c.length === 1 && c[0].date === '2026-12-23' && c[0].unc.includes('date'), JSON.stringify(c));
    assert(c[0].checks.some((t) => /ច័ន្ទ/.test(t) && /ពុធ/.test(t)), 'weekday warning: ' + JSON.stringify(c[0].checks));
    await page.click('#cal-sheet [data-a=close]');
    return c[0].checks.find((t) => /ច័ន្ទ/.test(t));
  });
  await step('15d. Unfamiliar layout (English e-mail): 29 Dec 14:00–16:30, reply-by 22 Dec, dress code; the e-mail\'s sent date is not the meeting', async () => {
    await home(); await open('email-en.pdf');
    const c = await readSchedule();
    assert(c.length === 1 && c[0].date === '2026-12-29' && c[0].start === '14:00' && c[0].rsvp && !c[0].checks.length, JSON.stringify(c));
    assert(c[0].dress === 'business attire', 'dress: ' + c[0].dress);
    await add();
    const e = await evFull("e.date === '2026-12-29' && e.start === '14:00'");
    assert(e.length === 1 && e[0].en === '16:30' && e[0].dress === 'business attire', JSON.stringify(e));
    assert(!(await evFull("e.date === '2026-12-11'")).length, 'sent date not used');
  });
  await step('15e. Numbered memo (Khmer numerals): morning meeting, evening event (៦:៣០ ល្ងាច → 18:30) with dress code, and a cancellation', async () => {
    await home(); await open('numbered-multi.pdf');
    const c = await readSchedule();
    assert(c.length === 3, JSON.stringify(c));
    assert(c[0].date === '2026-12-22' && c[0].start === '07:30' && c[1].date === '2026-12-22' && c[1].start === '18:30', JSON.stringify(c.map((x) => [x.date, x.start])));
    assert(c[1].dress === 'សម្លៀកបំពាក់ប្រពៃណីខ្មែរ' && !c[0].dress, 'dress only on the evening event: ' + JSON.stringify(c.map((x) => x.dress)));
    assert(!c.some((x) => x.checks.length), 'no date warnings: ' + JSON.stringify(c.map((x) => x.checks)));
    await page.click('#cal-sheet [data-a=close]');
    return 'third card: ' + c[2].kind + (c[2].on ? ' (selected)' : ' (not selected)');
  });

  await step('16. Every added meeting links to a saved document; no JavaScript errors', async () => {
    const ev = await events();
    const libIds = await M(() => window.__mas.library.docs.map((d) => d.id));
    const unlinked = ev.filter((e) => !e.doc || !libIds.includes(e.doc));
    assert(!unlinked.length, 'unlinked: ' + JSON.stringify(unlinked));
    assert(!errors.length, errors.slice(0, 3).join(' | '));
    return ev.length + ' calendar entries, ' + aiCalls + ' schedule requests';
  });

  await browser.close();
  console.log(`\n${passed}/${passed + failed} passed  (${DEVICE}, ${process.env.ENGINE || 'chromium'})`);
  process.exit(failed ? 1 : 0);
})();
