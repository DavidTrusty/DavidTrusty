// v3.1 calendar additions through the real screens: public holidays from an owner-supplied list (nothing computed),
// replacing a year only after confirmation, bad lines reported, a warning (not a block) for a meeting on a holiday;
// travel time → "leave by" in the details and a "time to leave" reminder; meeting outcome; maps only on an explicit
// tap after a notice, sending the address only. SYNTHETIC holiday names and dates (not an official list).
const { chromium, devices } = require('playwright');
const BASE = process.env.BASE || 'http://127.0.0.1:8370/';
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 4).join(' / ')}`); failed++; } }

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Galaxy Tab S4 landscape'] });
  await ctx.addInitScript(() => { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); localStorage.setItem('mas.lang', '"en"'); });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const M = (fn, a) => page.evaluate(fn, a);
  const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  const signIn = async () => {
    await page.waitForFunction(() => { const l = document.getElementById('lock'), b = document.getElementById('lock-submit'); return l.hidden || !b.disabled; }, null, { timeout: 30000 });
    if (await page.isVisible('#lock-password')) { await page.fill('#lock-password', 'meeting-pass-2026'); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' }); }
  };
  const toastHas = (txt) => page.waitForFunction((w) => [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes(w)), txt, { timeout: 10000 });
  const openHolidays = async () => {
    await page.click('#cal-menu');
    await page.click('#actions-list [data-k="hol"]');
    await page.waitForSelector('#actions:not([hidden]) #actions-list [data-k="add"]');
  };
  let t0, h1, h2, h3;

  await step('1. Holidays: paste a list (one line, one 3-day range, one bad line); bad line reported; days marked in the month', async () => {
    await page.goto(BASE); await signIn();
    await page.click('#appnav [data-nav=calendar]');
    await page.click('#cal-enable');
    await page.waitForSelector('#cal-main:not([hidden])', { timeout: 15000 });
    t0 = await M(async () => (await import('./assets/js/calcore.js')).todayIn());
    // dates inside the month on screen so the month view shows them
    const first = t0.slice(0, 8) + '01';
    h1 = addDays(first, 9); h2 = addDays(first, 19); h3 = addDays(first, 21);
    await openHolidays();
    await page.click('#actions-list [data-k="add"]');
    await page.waitForSelector('#hol-text');
    await page.fill('#hol-text', `# synthetic test list\n${h1} SYNTHETIC Holiday One\n${h2}..${h3} SYNTHETIC Three Days\nnot a date line`);
    await page.click('#dialog-ok');
    await page.waitForSelector('#dialog:not([hidden]) .warn-line', { timeout: 10000 });     // the bad line is shown before adding
    const warn = await page.textContent('#dialog-body');
    assert(warn.includes('not a date line'), warn);
    await page.click('#dialog-ok');
    await toastHas('2 holidays added');
    const cells = await M(([a, b, c]) => [a, b, c].map((d) => { const el = document.querySelector(`.cal-cell[data-date="${d}"]`); return el && el.classList.contains('hol') ? el.querySelector('.cal-hol').textContent : null; }), [h1, h2, h3]);
    assert(cells[0] === 'SYNTHETIC Holiday One' && cells[1] === 'SYNTHETIC Three Days' && cells[2] === 'SYNTHETIC Three Days', JSON.stringify(cells));
    return 'marked: ' + cells.join(' | ');
  });

  await step('2. Importing the same year again asks before replacing; cancelling keeps the list unchanged', async () => {
    await openHolidays();
    await page.click('#actions-list [data-k="add"]');
    await page.waitForSelector('#hol-text');
    await page.fill('#hol-text', `${h1} SYNTHETIC Replacement`);
    await page.click('#dialog-ok');
    await page.waitForFunction(() => !document.getElementById('dialog').hidden && /will be replaced/.test(document.getElementById('dialog-body').textContent), null, { timeout: 10000 });
    const body = await page.textContent('#dialog-body');
    await page.click('#dialog-cancel');
    const n = await M(() => window.__mas.calendar.holidays.length);
    assert(n === 2, 'holidays ' + n);
    return body.trim().slice(0, 70);
  });

  await step('3. A new meeting on a holiday gets a warning first; saving again keeps the date (a warning, not a block)', async () => {
    await page.click('#cal-add');
    await page.fill('#cal-form [name=title]', 'SYNTHETIC meeting on a holiday');
    await page.fill('#cal-form [name=date]', h1);
    await page.click('#cal-form button[type=submit]');
    await page.waitForFunction(() => /public holiday/.test(document.getElementById('cal-err').textContent), null, { timeout: 5000 });
    assert(!(await page.$('.cal-detail')), 'saved without warning');
    await page.click('#cal-form button[type=submit]');
    await page.waitForSelector('.cal-detail');
    const dl = await page.textContent('.cal-dl');
    assert(dl.includes('SYNTHETIC Holiday One'), dl);
    await page.click('#cal-sheet-close');
    return 'warned, then saved';
  });

  let evId;
  await step('4. Travel time and outcome: details show "Leave by 08:20 (40 min travel)" and the outcome', async () => {
    const d = addDays(t0, 2);
    await page.click('#cal-add');
    await page.fill('#cal-form [name=title]', 'SYNTHETIC Ministry meeting');
    await page.fill('#cal-form [name=date]', d);
    await page.fill('#cal-form [name=start]', '09:00');
    await page.fill('#cal-form [name=location]', 'SYNTHETIC Building 12, Phnom Penh');
    await page.fill('#cal-form [name=travelMin]', '40');
    await page.fill('#cal-form [name=outcome]', 'SYNTHETIC outcome: proposal accepted');
    await page.click('#cal-form button[type=submit]');
    await page.waitForSelector('.cal-detail');
    const txt = await page.textContent('.cal-detail');
    assert(txt.includes('Leave by 08:20 (40 min travel)') && txt.includes('SYNTHETIC outcome: proposal accepted'), txt.slice(0, 400));
    evId = await M(() => window.__mas.calendar.events.find((e) => e.title === 'SYNTHETIC Ministry meeting').id);
    return 'leave-by and outcome shown';
  });

  await step('5. "Time to leave" reminder fires once at start minus travel time', async () => {
    const r = await M(async (id) => {
      const C = await import('./assets/js/calcore.js');
      const cal = window.__mas.calendar, ev = cal.get(id);
      const at = C.zonedEpoch(ev.date, '08:20', ev.tz);
      cal.lastCheck = at - 30000; cal.checkReminders(at + 1000);
      const first = document.getElementById('cal-alert').hidden ? '' : document.getElementById('cal-alert-text').textContent;
      cal._hideAlert(); cal.lastCheck = at + 1000; cal.checkReminders(at + 20000);
      return { first, again: !document.getElementById('cal-alert').hidden };
    }, evId);
    assert(/time to leave/.test(r.first) && !r.again, JSON.stringify(r));
    return r.first;
  });

  await step('6. Maps: a notice first; cancelling sends nothing; OK opens maps with the ADDRESS only (no title)', async () => {
    await M(() => { window.__opened = []; window.open = (u) => { window.__opened.push(u); return null; }; });
    await page.click('.cal-detail [data-a="map"]');
    await page.waitForSelector('#dialog:not([hidden])');
    const notice = await page.textContent('#dialog-body');
    assert(notice.includes('SYNTHETIC Building 12') && !notice.includes('Ministry meeting'), notice);
    await page.click('#dialog-cancel');
    assert((await M(() => window.__opened.length)) === 0, 'opened after cancel');
    await page.click('.cal-detail [data-a="map"]');
    await page.waitForSelector('#dialog:not([hidden])');
    await page.click('#dialog-ok');
    const urls = await M(() => window.__opened);
    assert(urls.length === 1 && urls[0].startsWith('https://www.google.com/maps/search/?api=1&query=') && decodeURIComponent(urls[0]).includes('SYNTHETIC Building 12') && !decodeURIComponent(urls[0]).includes('Ministry'), JSON.stringify(urls));
    await page.click('#cal-sheet-close');
    return urls[0].slice(0, 60) + '…';
  });

  await step('7. After locking and signing in again, holidays, travel time and outcome are still there (encrypted library)', async () => {
    await page.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.calDirty; }, null, { timeout: 20000 });
    await page.reload(); await signIn();
    await page.waitForFunction(() => window.__mas.calendar.loaded, null, { timeout: 20000 });
    const r = await M((id) => ({ hol: window.__mas.calendar.holidays.length, ev: window.__mas.calendar.get(id) }), evId);
    assert(r.hol === 2 && r.ev.travelMin === 40 && /accepted/.test(r.ev.outcome), JSON.stringify({ hol: r.hol, t: r.ev && r.ev.travelMin }));
    return '2 holidays, travel 40 min, outcome kept';
  });

  await step('8. Removing a year asks first and removes only that year', async () => {
    await page.click('#appnav [data-nav=calendar]');
    await page.waitForSelector('#cal-main:not([hidden])');
    await openHolidays();
    await page.click(`#actions-list [data-k="rm:${h1.slice(0, 4)}"]`);
    await page.waitForSelector('#dialog:not([hidden])');
    await page.click('#dialog-ok');
    assert((await M(() => window.__mas.calendar.holidays.length)) === 0, 'not removed');
    return 'removed';
  });

  await step('9. No JavaScript errors', async () => { assert(!errors.length, errors.join(' | ')); });
  await browser.close();
  console.log(`\n${passed}/${passed + failed} calendar additions steps passed`);
  process.exit(failed ? 1 : 0);
})();
