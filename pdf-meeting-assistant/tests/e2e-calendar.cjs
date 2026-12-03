// TEST-ONLY: v2.0 calendar (ប្រតិទិន) and main navigation — EMULATED devices, no AI involved.
//   tests/run-local-port.sh 5; BASE=http://127.0.0.1:8350/ node tests/e2e-calendar.cjs   [ENGINE=webkit DEVICE="iPhone 15"]
const { chromium, webkit, devices } = require('playwright');
const path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const DEVICE = process.env.DEVICE || 'Galaxy Tab S4 landscape';
const ENGINE = process.env.ENGINE === 'webkit' ? webkit : chromium;
const FIX = path.join(__dirname, 'fixtures');
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) {
  try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 6).join(' / ')}`); failed++; }
}

(async () => {
  const browser = await ENGINE.launch();
  const ctx = await browser.newContext({ ...devices[DEVICE], acceptDownloads: true });
  await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) {} });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const M = (fn, a) => page.evaluate(fn, a);
  const phone = (devices[DEVICE] || {}).viewport && devices[DEVICE].viewport.width < 600;
  const signIn = async () => {
    await page.waitForFunction(() => { const l = document.getElementById('lock'), b = document.getElementById('lock-submit'); return l.hidden || !b.disabled; }, null, { timeout: 30000 });
    if (await page.isVisible('#lock-password')) { await page.fill('#lock-password', 'meeting-pass-2026'); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' }); }
  };
  const today = () => M(async () => (await import('./assets/js/calcore.js')).todayIn());
  const addDays = (d, n) => M(async ([d, n]) => (await import('./assets/js/calcore.js')).addDays(d, n), [d, n]);
  const fillEditor = async (o) => {
    for (const [k, v] of Object.entries(o)) {
      if (k === 'recur' || k === 'category') await page.selectOption(`#cal-form [name=${k}]`, v);
      else await page.fill(`#cal-form [name=${k}]`, v);
    }
  };

  await step('1. Sign-in screen says ChandyDocument; page title and app name changed', async () => {
    await page.goto(BASE);
    await page.waitForSelector('#lock-title');
    const s = await M(() => ({ h1: document.getElementById('lock-title').textContent, title: document.title, logo: !!document.querySelector('.brand-logo'), apple: document.querySelector('meta[name=apple-mobile-web-app-title]').content }));
    assert(s.h1 === 'ChandyDocument' && s.title === 'ChandyDocument' && s.logo && s.apple === 'ChandyDocument', JSON.stringify(s));
    const man = await (await page.request.get(BASE + 'manifest.webmanifest')).json();
    assert(man.name === 'ChandyDocument' && man.id === './' && man.share_target, 'manifest ' + JSON.stringify({ n: man.name, id: man.id }));
    await signIn();
    return 'manifest id unchanged (installed apps update in place)';
  });

  await step('2. Calendar asks for encrypted on-device saving first; then opens empty', async () => {
    await page.click('#appnav [data-nav=calendar]');
    await page.waitForSelector('#calview:not([hidden])');
    assert(await page.isVisible('#cal-need-lib'), 'needs library first');
    await page.click('#cal-enable');
    await page.waitForSelector('#cal-main:not([hidden])', { timeout: 15000 });
    assert(await M(() => window.__mas.library.active && window.__mas.calendar.loaded), 'library on, calendar loaded');
  });

  let t0;
  await step('3. Add a meeting by hand: title, date, time, place, weekly repeat; shows in month and day views', async () => {
    t0 = await today();
    await page.click('#cal-add');
    await fillEditor({ title: 'ប្រជុំបច្ចេកទេសប្រចាំសប្តាហ៍', date: t0, start: '09:00', end: '10:30', location: 'សាលប្រជុំ ក', recur: 'weekly' });
    await page.click('#cal-form button[type=submit]');
    await page.waitForSelector('.cal-detail');
    await page.click('#cal-sheet-close');
    const cells = await M(() => document.querySelectorAll('.cal-cell .cal-ev').length);
    assert(cells >= 4, 'weekly occurrences in month view: ' + cells);
    await page.click('#cal-mode [data-v=day]');
    const day = await M(() => document.querySelector('#cal-body .cal-ev b')?.textContent);
    assert(day === 'ប្រជុំបច្ចេកទេសប្រចាំសប្តាហ៍', 'day view ' + day);
    return cells + ' occurrences shown this month';
  });

  await step('3b. A field tapped right after opening the form keeps the typing (the title is not focused late)', async () => {
    await page.click('#cal-add');
    const r = await M(async () => { const l = document.querySelector('#cal-form [name=location]'); l.focus(); await new Promise((res) => setTimeout(res, 250)); return { active: document.activeElement && document.activeElement.name }; });
    assert(r.active === 'location', 'focus moved to: ' + r.active);
    await page.click('#cal-sheet-close');
  });

  await step('4. A second meeting that overlaps is flagged as a conflict (both views and details)', async () => {
    await page.click('#cal-add');
    await fillEditor({ title: 'ជួបពិភាក្សាជាមួយដៃគូ', date: t0, start: '10:00', end: '11:00' });
    await page.click('#cal-form button[type=submit]');
    await page.waitForSelector('.cal-detail');
    const warn = await M(() => document.querySelector('.cal-detail .cal-note.warn')?.textContent || '');
    await page.click('#cal-sheet-close');
    const tags = await M(() => document.querySelectorAll('#cal-body .cal-tag.conflict').length);
    assert(warn.includes('ប្រជុំបច្ចេកទេស') && tags >= 2, `warn "${warn}" tags ${tags}`);
  });

  await step('5. Edit → reschedule keeps a history line; cancel keeps it visible as cancelled; restore', async () => {
    const id = await M(() => window.__mas.calendar.events.find((e) => e.title === 'ជួបពិភាក្សាជាមួយដៃគូ').id);
    const d2 = await addDays(t0, 1);
    await M((id) => window.__mas.calendar.showEvent(window.__mas.calendar.get(id)), id);
    await page.click('.cal-detail [data-a=edit]');
    await page.fill('#cal-form [name=date]', d2);
    await page.click('#cal-form button[type=submit]');
    await page.waitForSelector('.cal-detail');
    let e = await M((id) => window.__mas.calendar.get(id), id);
    assert(e.date === d2 && e.history.some((h) => h.k === 'h_rescheduled' && h.a.date === t0), 'rescheduled with history');
    page.once('dialog', () => {});
    await page.click('.cal-detail [data-a=cancel]');
    await page.click('#dialog-ok');
    await page.waitForFunction((id) => window.__mas.calendar.get(id).status === 'cancelled', id);
    assert(await page.isVisible('.cal-detail .cal-tag.cancelled'), 'shown as cancelled');
    await page.click('.cal-detail [data-a=restore]');
    e = await M((id) => window.__mas.calendar.get(id), id);
    assert(e.status === 'scheduled' && e.history.length >= 4, 'restored; history ' + e.history.length);
    await page.click('#cal-sheet-close');
  });

  await step('6. Search finds meetings by title, place and Khmer or Latin digits; upcoming list', async () => {
    await page.fill('#cal-search', 'សាលប្រជុំ ក');
    let n = await M(() => document.querySelectorAll('#cal-body .cal-ev').length);
    assert(n >= 1, 'by place ' + n);
    await page.fill('#cal-search', 'ដៃគូ');
    n = await M(() => document.querySelectorAll('#cal-body .cal-ev').length);
    assert(n === 1, 'by title ' + n);
    await page.fill('#cal-search', '');
    await page.click('#cal-mode [data-v=upcoming]');
    n = await M(() => document.querySelectorAll('#cal-body .cal-group').length);
    assert(n >= 2, 'upcoming groups ' + n);
  });

  await step('7. Validation: no title or no date cannot be saved; end before start is refused', async () => {
    await page.click('#cal-add');
    await page.fill('#cal-form [name=title]', '');
    await page.click('#cal-form button[type=submit]');
    assert((await page.textContent('#cal-err')).length > 0, 'needs title');
    await fillEditor({ title: 'x', start: '10:00', end: '09:00' });
    await page.click('#cal-form button[type=submit]');
    assert((await page.textContent('#cal-err')).length > 0, 'end before start');
    await page.click('#cal-form [data-a=close]');
  });

  await step('8. Reminder: due reminder shows an in-app banner once; private wording by default', async () => {
    const r = await M(async () => {
      const C = await import('./assets/js/calcore.js');
      const cal = window.__mas.calendar;
      const ev = cal.events.find((e) => e.title === 'ប្រជុំបច្ចេកទេសប្រចាំសប្តាហ៍');
      const at = C.zonedEpoch(ev.date, ev.start, ev.tz) - 30 * 60000;
      cal.lastCheck = at - 60000; cal.checkReminders(at + 1000);
      const shown = !document.getElementById('cal-alert').hidden, text = document.getElementById('cal-alert-text').textContent;
      document.getElementById('cal-alert-ok').click();
      cal.lastCheck = at - 60000; cal.checkReminders(at + 2000);
      return { shown, text, again: !document.getElementById('cal-alert').hidden, titles: cal.prefs.notifTitles };
    });
    assert(r.shown && r.text.includes('ប្រជុំបច្ចេកទេស') && !r.again && r.titles === false, JSON.stringify(r));
  });

  await step('8b. Reminders: new meetings start with 1 day / 1 hour / 30 minutes before; custom times; defaults; per-device help', async () => {
    await page.click('#cal-add');
    const preset = await M(() => [...document.querySelectorAll('#cal-form input[name=rem]:checked')].map((i) => i.value));
    assert(JSON.stringify(preset) === '["30","60","1440"]' || JSON.stringify(preset.sort()) === JSON.stringify(['1440', '30', '60']), 'default reminders: ' + preset);
    await fillEditor({ title: 'ពិធីសម្ពោធអគារថ្មី', date: await M(() => window.__mas.calendar.selected), start: '08:30', end: '11:00' });
    // custom: 45 minutes before, and 2 days before at 17:00, and the preset "evening before at 19:00"
    await page.fill('#rem-n', '45'); await page.selectOption('#rem-u', '1'); await page.click('[data-rem-add=rel]');
    await page.selectOption('#rem-d', '2'); await page.fill('#rem-t', '17:00'); await page.click('[data-rem-add=abs]');
    await page.check('#cal-form input[name=rem][value="d1@19:00"]');
    await page.click('#cal-form button[type=submit]');
    await page.waitForSelector('.cal-detail');
    const ev = await M(() => window.__mas.calendar.events.find((e) => e.title === 'ពិធីសម្ពោធអគារថ្មី'));
    if (!ev) throw new Error('meeting not saved: ' + JSON.stringify(await M(() => ({ titles: window.__mas.calendar.events.map((e) => e.title).slice(-4), detail: (document.querySelector('.cal-detail')?.textContent || '').slice(0, 120), err: document.getElementById('cal-err')?.textContent || '', form: !!document.getElementById('cal-form') }))));
    assert(JSON.stringify(ev.reminders) === JSON.stringify(['d2@17:00', 1440, 'd1@19:00', 60, 45, 30]), 'stored: ' + JSON.stringify(ev.reminders));
    const detail = await page.textContent('.cal-detail');
    assert(/ល្ងាចមុនមួយថ្ងៃ ម៉ោង ១៩:០០/.test(detail) && /៤៥ នាទីមុន/.test(detail) && /២ ថ្ងៃមុន ម៉ោង ១៧:០០/.test(detail), 'labels in the details');
    // the evening-before reminder fires at 19:00 the day before
    const r = await M(async () => {
      const C = await import('./assets/js/calcore.js'); const cal = window.__mas.calendar;
      const e = cal.events.find((x) => x.title === 'ពិធីសម្ពោធអគារថ្មី');
      const at = C.zonedEpoch(C.addDays(e.date, -1), '19:00');
      cal.lastCheck = at - 60000; cal.checkReminders(at + 1000);
      const t = document.getElementById('cal-alert-text').textContent; document.getElementById('cal-alert-ok').click();
      return t;
    });
    assert(r.includes('ពិធីសម្ពោធអគារថ្មី'), 'evening-before banner: ' + r);
    await page.click('#cal-sheet-close');
    // default reminders: change to "evening before" + 1 hour; a new meeting uses them
    await page.click('#cal-menu');
    await page.click('#actions-list [data-k=defrem]');
    await page.waitForSelector('#cal-defrem');
    for (const v of ['30', '1440']) await page.uncheck(`#cal-defrem input[name=rem][value="${v}"]`);
    await page.check('#cal-defrem input[name=rem][value="d1@19:00"]');
    await page.click('#cal-defrem button[type=submit]');
    await page.waitForSelector('#cal-sheet', { state: 'hidden' });
    await page.click('#cal-add');
    const now = await M(() => [...document.querySelectorAll('#cal-form input[name=rem]:checked')].map((i) => i.value));
    assert(JSON.stringify(now) === JSON.stringify(['60', 'd1@19:00']) || JSON.stringify([...now].sort()) === JSON.stringify(['60', 'd1@19:00']), 'new defaults: ' + now);
    // per-device help from the form
    await page.click('#cal-form [data-a=remhow]');
    await page.waitForSelector('.rem-help');
    const help = await page.textContent('.rem-help');
    assert(/ឧបករណ៍នេះ/.test(help) && /\.ics/.test(help) && (await M(() => document.querySelectorAll('.rem-plat').length)) === 5, 'help: ' + help.slice(0, 120));
    await page.click('.rem-help [data-a=close]');
    return 'stored ' + ev.reminders.join(', ');
  });

  await step('9. Export to the phone calendar: a valid .ics file with the meeting', async () => {
    await M(() => window.__mas.calendar.showEvent(window.__mas.calendar.events[0]));
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.cal-detail [data-a=ics]')]);
    const p = await dl.path();
    const txt = require('fs').readFileSync(p, 'utf8');
    assert(/^BEGIN:VCALENDAR/.test(txt) && txt.includes('RRULE:FREQ=WEEKLY') && txt.includes('BEGIN:VALARM'), txt.slice(0, 120));
    await page.click('#cal-sheet-close');
    assert(/^ChandyDocument-.*\.ics$/.test(dl.suggestedFilename()), 'file name ' + dl.suggestedFilename());
    return dl.suggestedFilename();
  });

  await step('10. Stored encrypted only: the event title is not readable in IndexedDB or localStorage', async () => {
    await M(() => window.__mas.library.flush());
    const leak = await M(async () => {
      const dump = await new Promise((res) => { const r = indexedDB.open('mas-vault'); r.onsuccess = () => { const db = r.result; const tx = db.transaction('kv'); const q = tx.objectStore('kv').get('calendar'); q.onsuccess = () => res(q.result); }; });
      const bytes = new Uint8Array(dump instanceof ArrayBuffer ? dump : dump.buffer || dump);
      const asText = new TextDecoder().decode(bytes);
      const ls = Object.keys(localStorage).map((k) => localStorage.getItem(k)).join(' ');
      return { inIdb: asText.includes('ប្រជុំ'), inLs: ls.includes('ប្រជុំ'), size: bytes.length };
    });
    assert(!leak.inIdb && !leak.inLs && leak.size > 100, JSON.stringify(leak));
  });

  await step('11. Lock and unlock: every meeting comes back (nothing lost on the final save)', async () => {
    const before = await M(() => window.__mas.calendar.events.length);
    await M(() => document.getElementById('btn-lock-now').click());
    await page.waitForSelector('#lock-password', { state: 'visible', timeout: 10000 });
    assert(await M(() => window.__mas.calendar.events.length === 0), 'cleared from memory while locked');
    await page.fill('#lock-password', 'meeting-pass-2026'); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' });
    await page.waitForFunction((n) => window.__mas.calendar.events.length === n, before, { timeout: 15000 });
    return before + ' meetings back';
  });

  await step('12. Home shows today\'s schedule and upcoming meetings; tapping one opens it', async () => {
    await page.click('#appnav [data-nav=home]');
    await page.waitForSelector('#home-sched:not([hidden])');
    const n = await M(() => document.querySelectorAll('#home-today .hs-ev').length);
    assert(n >= 1, 'today list ' + n);
    await page.click('#home-today .hs-ev');
    await page.waitForSelector('.cal-detail');
    await page.click('#cal-sheet-close');
    await page.click('#appnav [data-nav=home]');
  });

  await step('13. A meeting linked to a document opens that document at its page', async () => {
    await page.setInputFiles('#file-input', path.join(FIX, 'khmer-textlayer-long.pdf'));
    await page.waitForFunction(() => window.__mas.state.doc && window.__mas.viewer.pages.length > 1, null, { timeout: 60000 });
    await page.waitForFunction(() => window.__mas.state.doc.libId, null, { timeout: 20000 });
    const id = await M(() => window.__mas.state.doc.libId);
    await M(() => document.getElementById('btn-new').click());
    await page.waitForFunction(() => !window.__mas.state.doc);
    await M((id) => window.__mas.calendar.upsert({ title: 'ប្រជុំមានឯកសារភ្ជាប់', date: window.__mas.calendar.selected, start: '15:00', doc: { id, name: 'khmer-textlayer-long', page: 1 } }), id);
    await page.click('#appnav [data-nav=calendar]');
    await M(() => { const c = window.__mas.calendar; c.showEvent(c.events.find((e) => e.title === 'ប្រជុំមានឯកសារភ្ជាប់')); });
    await page.click('.cal-detail [data-a=doc]');
    await page.waitForFunction((id) => window.__mas.state.doc && window.__mas.state.doc.libId === id && window.__mas.viewer.pages.length, id, { timeout: 30000 });
    await page.waitForFunction(() => window.__mas.viewer.currentPage === 1, null, { timeout: 10000 });
    assert(await M(() => document.getElementById('calview').hidden && !document.getElementById('appnav').offsetParent), 'calendar closed, reader without navigation bar');
    await M(() => document.getElementById('btn-new').click());
    await page.waitForFunction(() => !window.__mas.state.doc);
  });

  await step('14. Navigation reaches every section; reader has no navigation bar; no sideways scroll', async () => {
    const seen = [];
    for (const k of ['docs', 'calendar', 'chat', 'notes', 'home']) {
      const b = await page.$(`#appnav [data-nav=${k}]`);
      if (!b || !(await b.isVisible())) continue;
      await b.click(); await page.waitForTimeout(250);
      seen.push(k);
      const over = await M(() => document.documentElement.scrollWidth - window.innerWidth);
      assert(over <= 1, k + ' sideways ' + over);
      if (k === 'chat' || k === 'notes') {
        // phones: the conversation fills the screen without the bar (v2.0 design); its own tabs lead back
        if (!(await page.isVisible('#appnav [data-nav=home]'))) await page.click('#tab-answers');
        await page.click('#appnav [data-nav=home]');
      }
    }
    return seen.join(', ') + (phone ? ' (phone: scan and settings in the toolbar)' : '');
  });

  await step('15. Delete asks first and removes the meeting; no JavaScript errors', async () => {
    await page.click('#appnav [data-nav=calendar]');
    await M(() => { const c = window.__mas.calendar; c.showEvent(c.events.find((e) => e.title === 'ជួបពិភាក្សាជាមួយដៃគូ')); });
    await page.click('.cal-detail [data-a=delete]');
    await page.click('#dialog-cancel');
    assert(await M(() => !!window.__mas.calendar.events.find((e) => e.title === 'ជួបពិភាក្សាជាមួយដៃគូ')), 'kept after cancel');
    await page.click('.cal-detail [data-a=delete]');
    await page.click('#dialog-ok');
    assert(await M(() => !window.__mas.calendar.events.find((e) => e.title === 'ជួបពិភាក្សាជាមួយដៃគូ')), 'deleted');
    assert(!errors.length, errors.slice(0, 3).join(' | '));
  });

  await browser.close();
  console.log(`\n${passed}/${passed + failed} passed  (${DEVICE}, ${process.env.ENGINE || 'chromium'})`);
  process.exit(failed ? 1 : 0);
})();
