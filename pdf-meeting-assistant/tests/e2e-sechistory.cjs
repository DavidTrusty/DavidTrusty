// v3.1 — sign-in and access history through the real screens: wrong passwords are recorded and reported after the
// next sign-in; the history lists events and signed-in sessions with shortened addresses and no secrets; one other
// session can be signed out; "sign out all other devices" needs the password and ends the other sessions while this
// one stays signed in. EMULATED tablet + phone contexts, local server, no AI requests.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const BASE = process.env.BASE || 'http://127.0.0.1:8370/';
const STORE = process.env.STORE || '/tmp/mas-lane-7';
const PW = 'meeting-pass-2026';
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 3).join(' / ')}`); failed++; } }

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const fresh = async (dev = 'Galaxy Tab S4 landscape') => {
    const ctx = await browser.newContext({ ...devices[dev] });
    await ctx.addInitScript(() => { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); });
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(BASE);
    await p.waitForFunction(() => window.__mas && !document.getElementById('lock-submit').disabled, null, { timeout: 30000 });
    return p;
  };
  const tr = (p, k) => p.evaluate((key) => import('./assets/js/i18n.js').then((m) => m.t(key)), k);
  const signIn = async (p, pw) => { await p.fill('#lock-password', pw); await p.click('#lock-submit'); };
  const api = (p, a, extra = {}) => p.evaluate(([a, extra]) => import('./assets/js/ai.js').then((m) => m.postJson('api/security.php', { a, ...extra }).then((r) => r, (e) => ({ error: e.code, status: e.status }))), [a, extra]);
  let A, B;

  await step('1. Two wrong passwords, then the right one: a warning names the 2 wrong attempts', async () => {
    A = await fresh();
    for (let i = 0; i < 2; i++) {
      await signIn(A, 'not-the-password-' + i);
      await A.waitForFunction((w) => document.getElementById('lock-msg').textContent === w, await tr(A, 'wrongPassword'), { timeout: 15000 });
    }
    await signIn(A, PW);
    await A.waitForSelector('#lock', { state: 'hidden', timeout: 15000 });
    await A.waitForSelector('#dialog:not([hidden])', { timeout: 10000 });
    const title = await A.textContent('#dialog-title'), body = await A.textContent('#dialog-body');
    assert(title === await tr(A, 'secAlertTitle'), title);
    assert(/\b2\b|២/.test(body), body);
    return body.slice(0, 90);
  });

  await step('2. "View history" from the warning: events newest first, wrong passwords marked, shortened address, browser name', async () => {
    await A.click('#dialog-ok');
    await A.waitForSelector('#sec-events tbody tr', { timeout: 10000 });
    const rows = await A.$$eval('#sec-events tbody tr', (trs) => trs.map((r) => ({ bad: r.classList.contains('sec-bad'), cells: [...r.cells].map((c) => c.textContent) })));
    assert(rows.length >= 3, 'rows ' + rows.length);
    assert(rows[0].cells[1] === await tr(A, 'sec_login_ok') && !rows[0].bad, JSON.stringify(rows[0]));
    assert(rows[1].bad && rows[2].bad && rows[1].cells[1] === await tr(A, 'sec_login_fail'), JSON.stringify(rows.slice(1, 3)));
    assert(/^127\.0\.0\.x$/.test(rows[0].cells[2]), rows[0].cells[2]);
    assert(/Chrome · Android/.test(rows[0].cells[3]), rows[0].cells[3]);
    const sess = await A.$$eval('#sec-sessions li', (l) => l.map((x) => x.textContent));
    assert(sess.length === 1 && sess[0].includes(await tr(A, 'secThis')), JSON.stringify(sess));
    await A.click('#dialog-ok');
    return rows.length + ' events';
  });

  await step('3. The stored history holds no password, no code and no full address', async () => {
    const raw = fs.readFileSync(STORE + '/security-log.json', 'utf8') + fs.readFileSync(STORE + '/sessions.json', 'utf8');
    assert(!raw.includes(PW) && !raw.includes('not-the-password'), 'password text stored');
    assert(!/127\.0\.0\.1/.test(raw), 'full address stored');
    return raw.length + ' bytes checked';
  });

  await step('4. A second device (phone) signs in; the tablet sees it and signs it out; the phone is refused at once', async () => {
    B = await fresh('Pixel 7');
    await signIn(B, PW);
    await B.waitForSelector('#lock', { state: 'hidden', timeout: 15000 });
    await A.click('#btn-settings');
    await A.waitForSelector('#set-sec:not([hidden])', { timeout: 10000 });
    await A.click('#btn-sec-history');
    await A.waitForSelector('#sec-sessions [data-revoke]', { timeout: 10000 });
    const n = await A.$$eval('#sec-sessions li', (l) => l.length);
    assert(n === 2, 'sessions ' + n);
    await A.click('#sec-sessions [data-revoke]');
    await A.waitForFunction(() => !document.querySelector('#sec-sessions [data-revoke]'), null, { timeout: 10000 });
    await A.click('#dialog-ok');
    const r = await api(B, 'history');
    assert(r.status === 401, JSON.stringify(r));
    const mine = await api(A, 'history');
    assert(mine.ok && mine.events[0].type === 'session_revoked', JSON.stringify(mine.events && mine.events[0]));
    return 'phone refused (401)';
  });

  await step('5. "Sign out all other devices": a wrong password is refused and recorded; the right one ends the other session, this one stays', async () => {
    await B.reload();
    await B.waitForFunction(() => window.__mas && !document.getElementById('lock-submit').disabled, null, { timeout: 30000 });
    await signIn(B, PW);
    await B.waitForSelector('#lock', { state: 'hidden', timeout: 15000 });
    if (!(await B.isHidden('#dialog'))) await B.click('#dialog-ok');
    await A.click('#btn-sec-others');
    await A.waitForFunction(() => document.getElementById('dialog-input').type === 'password' && !document.getElementById('dialog').hidden);
    await A.fill('#dialog-input', 'wrong-password-x'); await A.click('#dialog-ok');
    await A.waitForFunction((w) => [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes(w)), await tr(A, 'wrongPassword'), { timeout: 10000 });
    assert((await api(B, 'history')).ok, 'phone still signed in after a wrong password');
    await A.click('#btn-sec-others');
    await A.waitForFunction(() => document.getElementById('dialog-input').type === 'password' && !document.getElementById('dialog').hidden);
    await A.fill('#dialog-input', PW); await A.click('#dialog-ok');
    await A.waitForFunction((w) => [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes(w)), await tr(A, 'secOthersDone'), { timeout: 10000 });
    const rb = await api(B, 'history');
    assert(rb.status === 401, 'phone ' + JSON.stringify(rb));
    const ra = await api(A, 'history');
    assert(ra.ok, 'tablet signed out too');
    const types = ra.events.slice(0, 3).map((e) => e.type);
    assert(types[0] === 'sessions_revoked' && types.includes('password_check_fail'), types.join(','));
    return types.join(', ');
  });

  await step('6. History needs sign-in and the CSRF token', async () => {
    const r = await B.evaluate(() => fetch('api/security.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"a":"history"}' }).then((x) => x.status));
    assert(r === 403 || r === 401, 'status ' + r);
    return 'status ' + r;
  });

  await step('7. No JavaScript errors', async () => { assert(!errors.length, errors.join(' | ')); });
  await browser.close();
  console.log(`\n${passed}/${passed + failed} sign-in history steps passed`);
  process.exit(failed ? 1 : 0);
})();
