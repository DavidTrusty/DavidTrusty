// v2.1 — two-step sign-in through the real screens: turning it on with an authenticator code (computed here from
// the key shown on screen, RFC 6238), signing in with a code, a wrong code, a used code, a backup code (once only),
// guessing codes being locked out like passwords, turning it off. EMULATED tablet, local server, no AI requests.
const { chromium, devices } = require('playwright');
const crypto = require('crypto');
const BASE = process.env.BASE || 'http://127.0.0.1:8370/';
const PW = 'meeting-pass-2026';
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 3).join(' / ')}`); failed++; } }
const b32 = (s) => { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = ''; for (const c of s.replace(/\s/g, '')) bits += A.indexOf(c).toString(2).padStart(5, '0'); const out = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out); };
const totp = (secret, step) => { const msg = Buffer.alloc(8); msg.writeUInt32BE(Math.floor(step / 2 ** 32), 0); msg.writeUInt32BE(step % 2 ** 32, 4); const h = crypto.createHmac('sha1', b32(secret)).update(msg).digest(); const o = h[19] & 15; return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, '0'); };
const nowStep = () => Math.floor(Date.now() / 30000);

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const fresh = async () => {
    const ctx = await browser.newContext({ ...devices['Galaxy Tab S4 landscape'] });
    await ctx.addInitScript(() => { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); });
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(BASE);
    await p.waitForFunction(() => window.__mas && !document.getElementById('lock-submit').disabled, null, { timeout: 30000 });
    return p;
  };
  const tr = (p, k) => p.evaluate((key) => import('./assets/js/i18n.js').then((m) => m.t(key)), k);
  const signInPw = async (p) => { await p.fill('#lock-password', PW); await p.click('#lock-submit'); };
  const msg = (p) => p.textContent('#lock-msg');
  let secret, backup, p;

  await step('1. Turning on: key shown, one code from the app + the password, ten backup codes shown once', async () => {
    p = await fresh();
    await signInPw(p); await p.waitForSelector('#lock', { state: 'hidden' });
    await p.click('#btn-settings');
    await p.waitForSelector('#btn-2fa-on:not([hidden])', { timeout: 10000 });
    await p.click('#btn-2fa-on');
    await p.waitForSelector('#dialog:not([hidden]) .sync-code');
    secret = (await p.textContent('#dialog-body .sync-code')).trim();
    assert(/^([A-Z2-7]{4} ){7}[A-Z2-7]{4}$/.test(secret), 'key ' + secret);
    assert((await p.getAttribute('#dialog-body a', 'href')).startsWith('otpauth://totp/'), 'authenticator link');
    await p.fill('#dialog-input', totp(secret, nowStep())); await p.click('#dialog-ok');
    await p.waitForFunction(() => document.getElementById('dialog-input').type === 'password');
    await p.fill('#dialog-input', PW); await p.click('#dialog-ok');
    await p.waitForSelector('#dialog-body .otp-codes', { timeout: 10000 });
    backup = (await p.textContent('#dialog-body .otp-codes')).trim().split('\n');
    assert(backup.length === 10, backup.join(','));
    await p.click('#dialog-ok');
    await p.waitForFunction(() => !document.getElementById('btn-2fa-off').hidden, null, { timeout: 10000 });
    await p.context().close();
  });

  await step('2. Signing in now asks for a code after the right password; a wrong code is refused', async () => {
    p = await fresh();
    await signInPw(p);
    await p.waitForSelector('#lock-otp:not([hidden])', { timeout: 10000 });
    assert((await msg(p)) === await tr(p, 'otpPrompt'), await msg(p));
    await p.fill('#lock-otp', '000000'); await p.click('#lock-submit');
    await p.waitForFunction((w) => document.getElementById('lock-msg').textContent === w, await tr(p, 'otpWrong'));
    assert(!(await p.isHidden('#lock')), 'still locked');
  });

  await step('3. The right code signs in; the same code cannot be used again', async () => {
    const code = totp(secret, nowStep() + 1);
    await p.fill('#lock-otp', code); await p.click('#lock-submit');
    await p.waitForSelector('#lock', { state: 'hidden', timeout: 10000 });
    // v3.1: step 2's wrong code is reported after this sign-in ("wrong passwords or codes since your last sign-in",
    // tested in e2e-sechistory); acknowledge the alert so the later Settings steps can be reached.
    await p.waitForFunction((w) => !document.getElementById('dialog').hidden && document.getElementById('dialog-title').textContent === w, await tr(p, 'secAlertTitle'), { timeout: 5000 });
    await p.click('#dialog-cancel');
    const q = await fresh();
    await signInPw(q); await q.waitForSelector('#lock-otp:not([hidden])');
    await q.fill('#lock-otp', code); await q.click('#lock-submit');
    await q.waitForFunction((w) => document.getElementById('lock-msg').textContent === w, await tr(q, 'otpWrong'));
    await q.context().close();
  });

  await step('4. A backup code works once only', async () => {
    const q = await fresh();
    await signInPw(q); await q.waitForSelector('#lock-otp:not([hidden])');
    await q.fill('#lock-otp', backup[0].toLowerCase()); await q.click('#lock-submit');
    await q.waitForSelector('#lock', { state: 'hidden', timeout: 10000 });
    await q.context().close();
    const r = await fresh();
    await signInPw(r); await r.waitForSelector('#lock-otp:not([hidden])');
    await r.fill('#lock-otp', backup[0]); await r.click('#lock-submit');
    await r.waitForFunction((w) => document.getElementById('lock-msg').textContent === w, await tr(r, 'otpWrong'));
    await r.context().close();
  });

  await step('5. Guessing codes is locked out like guessing passwords', async () => {
    const q = await fresh();
    let locked = false;
    for (let i = 0; i < 8 && !locked; i++) {
      const r = await q.evaluate(async (pw) => { const s = await (await fetch('api/session.php')).json(); const res = await fetch('api/login.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf }, body: JSON.stringify({ password: pw, otp: String(100000 + Math.floor(Math.random() * 899999)) }) }); return (await res.json()).error; }, PW);
      locked = r === 'locked';
    }
    assert(locked, 'not locked after 8 wrong codes');
    await q.context().close();
  });

  await step('5b. In Settings, the right password with wrong codes cannot reset the lock-out', async () => {
    const fs = require('fs'), path = require('path'), store = process.env.STORE || '/tmp/mas-lane-7';
    for (const f of fs.readdirSync(store)) if (/^throttle[_/]/.test(f)) fs.rmSync(path.join(store, f), { force: true });
    let last = '';
    for (let i = 0; i < 8 && last !== 'locked'; i++) {
      last = await p.evaluate(async (pw) => { const s = await (await fetch('api/session.php')).json(); const r = await fetch('api/totp.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf }, body: JSON.stringify({ a: 'disable', password: pw, code: String(100000 + Math.floor(Math.random() * 899999)) }) }); return (await r.json()).error; }, PW);
    }
    assert(last === 'locked', 'not locked: ' + last);
  });

  await step('6. Turning off needs the password and a code', async () => {
    // the lockout from step 5 is per address and lasts minutes: clear it the way an administrator would (test store only)
    const fs = require('fs'), path = require('path'), store = process.env.STORE || '/tmp/mas-lane-7';
    for (const f of fs.readdirSync(store)) if (/^throttle[_/]/.test(f)) fs.rmSync(path.join(store, f), { force: true });
    await p.click('#btn-settings');
    await p.waitForSelector('#btn-2fa-off:not([hidden])', { timeout: 10000 });
    await p.click('#btn-2fa-off');
    await p.fill('#dialog-input', PW); await p.click('#dialog-ok');
    await p.waitForFunction(() => document.getElementById('dialog-input').type === 'text');
    await p.fill('#dialog-input', backup[1]); await p.click('#dialog-ok');
    await p.waitForSelector('#btn-2fa-on:not([hidden])', { timeout: 10000 });
    const q = await fresh();
    await signInPw(q); await q.waitForSelector('#lock', { state: 'hidden', timeout: 10000 });
    await q.context().close();
  });

  await step('7. No page errors', async () => { assert(!errors.length, errors.join(' | ')); });
  console.log(`\ne2e-totp: ${passed} passed, ${failed} failed`);
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
