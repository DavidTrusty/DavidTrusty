// v2.1 — unlock with fingerprint / face, using Chromium's VIRTUAL authenticator (CDP WebAuthn domain, with the PRF
// extension and "user verified" on). This checks the app's logic end to end; it is NOT a test of a real fingerprint
// reader or Face ID — that needs a physical device. Local server, synthetic password, no AI requests.
// WebAuthn needs a domain name (not an IP address), so the page is opened on http://localhost.
const { chromium, devices } = require('playwright');
const BASE = (process.env.BASE || 'http://127.0.0.1:8380/').replace('127.0.0.1', 'localhost');
const PW = 'meeting-pass-2026', NEWPW = 'meeting-pass-2027-new';
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 3).join(' / ')}`); failed++; } }

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Galaxy Tab S4 landscape'] });
  await ctx.addInitScript(() => { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); });
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: {
    protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true,
    isUserVerified: true, hasPrf: true, automaticPresenceSimulation: true } });
  const tr = (k) => p.evaluate((key) => import('./assets/js/i18n.js').then((m) => m.t(key)), k);
  const lockMsg = (w) => p.waitForFunction((x) => document.getElementById('lock-msg').textContent === x, w, { timeout: 15000 });
  const lock = async () => { await p.evaluate(() => window.__mas.lockNow ? window.__mas.lockNow() : null); };
  await p.goto(BASE);
  await p.waitForFunction(() => window.__mas && !document.getElementById('lock-submit').disabled, null, { timeout: 30000 });

  await step('1. Off by default: no fingerprint button on the sign-in screen', async () => {
    assert(await p.isHidden('#lock-bio'), 'button shown');
    await p.fill('#lock-password', PW); await p.click('#lock-submit');
    await p.waitForSelector('#lock', { state: 'hidden', timeout: 15000 });
  });

  await step('2. Settings: a wrong password is refused; the right one turns it on (stored encrypted, not readable)', async () => {
    await p.click('#btn-settings');
    await p.waitForSelector('#btn-bio-on:not([hidden])', { timeout: 10000 });
    await p.click('#btn-bio-on'); await p.fill('#dialog-input', 'wrong-password-x'); await p.click('#dialog-ok');
    await p.waitForFunction((w) => document.getElementById('dialog-body').textContent.includes(w), await tr('wrongPassword'));
    await p.click('#dialog-ok');
    await p.click('#btn-bio-on'); await p.fill('#dialog-input', PW); await p.click('#dialog-ok');
    await p.waitForSelector('#btn-bio-off:not([hidden])', { timeout: 15000 });
    const stored = await p.evaluate(() => localStorage.getItem('mas.bio.v1'));
    assert(stored && !stored.includes(PW) && !stored.includes(btoa(PW)), 'stored value holds the password in readable form');
    return 'stored ' + stored.length + ' characters, encrypted';
  });

  await step('3. Locked: the button appears; it signs in with the fingerprint (virtual) and nothing typed', async () => {
    await p.click('#settings-close').catch(() => p.evaluate(() => { document.getElementById('settings').hidden = true; }));
    await lock();
    await p.waitForSelector('#lock:not([hidden])');
    await p.waitForSelector('#lock-bio:not([hidden])');
    assert((await p.inputValue('#lock-password')) === '', 'password field not empty');
    await p.click('#lock-bio');
    await p.waitForSelector('#lock', { state: 'hidden', timeout: 15000 });
    assert((await p.inputValue('#lock-password')) === '', 'password was put into the field');
    // v3.1: step 2's wrong password is reported after this sign-in (security alert, tested in e2e-sechistory); acknowledge it
    await p.waitForFunction((w) => !document.getElementById('dialog').hidden && document.getElementById('dialog-title').textContent === w, await tr('secAlertTitle'), { timeout: 5000 });
    await p.click('#dialog-cancel');
  });

  await step('4. After a password change it switches itself off and says so', async () => {
    await lock(); await p.waitForSelector('#lock-bio:not([hidden])');
    await p.click('#lock-bio');
    await p.waitForSelector('#lock', { state: 'hidden', timeout: 15000 }).catch(async (e) => { throw new Error('still locked: ' + await p.textContent('#lock-msg')); });
    await p.click('#btn-settings');
    await p.click('#btn-change-pw');
    for (const v of [PW, NEWPW, NEWPW]) { await p.waitForSelector('#dialog:not([hidden]) #dialog-input'); await p.fill('#dialog-input', v); await p.click('#dialog-ok'); await p.waitForTimeout(150); }
    await p.waitForFunction((w) => document.getElementById('dialog-body').textContent.includes(w), await tr('bioPwChanged'), { timeout: 20000 });
    await p.click('#dialog-ok');
    assert(!(await p.evaluate(() => localStorage.getItem('mas.bio.v1'))), 'still stored');
  });

  await step('5. A stale stored password (changed on another device) is dropped with a clear message', async () => {
    // turn on with the new password, then change it on the server only (as another device would)
    await p.waitForSelector('#btn-bio-on:not([hidden])', { timeout: 10000 });
    await p.click('#btn-bio-on'); await p.fill('#dialog-input', NEWPW); await p.click('#dialog-ok');
    await p.waitForSelector('#btn-bio-off:not([hidden])', { timeout: 15000 });
    await p.evaluate(async ([a, b]) => { await fetch('api/change-password.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': (await (await fetch('api/session.php')).json()).csrf }, body: JSON.stringify({ current: a, new: b }) }); }, [NEWPW, PW]);
    await p.evaluate(() => { document.getElementById('settings').hidden = true; });
    await lock(); await p.waitForSelector('#lock-bio:not([hidden])');
    await p.click('#lock-bio');
    await lockMsg(await tr('bioStale'));
    assert(await p.isHidden('#lock-bio'), 'button still shown');
    await p.fill('#lock-password', PW); await p.click('#lock-submit');
    await p.waitForSelector('#lock', { state: 'hidden', timeout: 15000 });
    // v3.1: the stale stored password was a wrong attempt; it is reported after this sign-in — acknowledge it
    await p.waitForFunction((w) => !document.getElementById('dialog').hidden && document.getElementById('dialog-title').textContent === w, await tr('secAlertTitle'), { timeout: 5000 });
    await p.click('#dialog-cancel');
  });

  // Last on purpose: after one unverified attempt Chromium's virtual authenticator keeps refusing even when set back to
  // "verified" (checked with a bare page outside the app), so nothing can run after this step.
  await step('6. If the person is not verified (finger not recognised), nothing unlocks', async () => {
    await p.waitForSelector('#lock', { state: 'hidden' });
    await p.click('#btn-settings');
    await p.waitForSelector('#btn-bio-on:not([hidden])', { timeout: 10000 });
    await p.click('#btn-bio-on'); await p.fill('#dialog-input', PW); await p.click('#dialog-ok');
    await p.waitForSelector('#btn-bio-off:not([hidden])', { timeout: 15000 });
    await p.evaluate(() => { document.getElementById('settings').hidden = true; });
    await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false });
    await lock(); await p.waitForSelector('#lock-bio:not([hidden])');
    await p.click('#lock-bio');
    await p.waitForFunction(() => document.getElementById('lock-msg').textContent !== '', null, { timeout: 70000 });
    await p.waitForTimeout(1500);
    assert(!(await p.isHidden('#lock')), 'unlocked without verification');
    assert(await p.evaluate(() => !!localStorage.getItem('mas.bio.v1')), 'a refused fingerprint must not switch the option off');
    return await p.textContent('#lock-msg');
  });

  await step('7. No page errors', async () => { assert(!errors.length, errors.join(' | ')); });
  console.log(`\ne2e-bio: ${passed} passed, ${failed} failed`);
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
