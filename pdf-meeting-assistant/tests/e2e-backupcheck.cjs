// v3.1 — backup and recovery verification through the real screens: a new backup is decrypted and checked
// before it is offered for saving; "Check a backup file" accepts the right password, refuses a wrong one and
// reports a damaged (altered) file; with sync on, "Check my recovery code" confirms the right code and rejects
// a well-formed wrong one. Nothing is written by the checks. EMULATED tablet, local server, synthetic PDF only.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:8370/';
const FIX = path.join(__dirname, 'fixtures');
const PW = 'meeting-pass-2026';
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 3).join(' / ')}`); failed++; } }

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mas-bkchk-'));
  const ctx = await browser.newContext({ ...devices['Galaxy Tab S4 landscape'] });
  await ctx.addInitScript(() => {
    localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true');
    window.__saved = [];
    globalThis.__masSaveFile = async (blob, name) => { const b = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); window.__saved.push({ name, b64: btoa(s) }); return true; };
  });
  const A = await ctx.newPage(); A.on('pageerror', (e) => errors.push(e.message));
  const tr = (k, v) => A.evaluate(([key, v]) => import('./assets/js/i18n.js').then((m) => m.t(key, v)), [k, v]);
  const dialogOpen = () => A.waitForSelector('#dialog:not([hidden])', { timeout: 60000 });
  const closeDialog = async () => { await A.click('#dialog-ok'); await A.waitForSelector('#dialog', { state: 'hidden' }); };
  const openSettings = async (btn) => { if (await A.evaluate(() => !document.getElementById('settings').hidden)) await A.click('#settings-close'); await A.click('#btn-settings'); await A.waitForFunction((b) => { const e = document.querySelector('#sync-adv ' + b); if (e && !e.hidden) e.closest('details').open = true; return document.querySelector(b + ':not([hidden])'); }, btn, { timeout: 15000 }); await A.waitForSelector(btn + ':not([hidden])', { timeout: 15000 }); };
  const checkFile = async (file, pw) => {
    await A.setInputFiles('#backup-check-input', file);
    await A.waitForFunction(() => !document.getElementById('dialog').hidden && document.getElementById('dialog-input').type === 'password', null, { timeout: 15000 });
    await A.fill('#dialog-input', pw); await A.click('#dialog-ok');
    await A.waitForFunction(() => !document.getElementById('dialog').hidden && document.getElementById('dialog-input').hidden, null, { timeout: 60000 });
    return { ok: !!(await A.$('#dialog-body .ok-line')), warn: !!(await A.$('#dialog-body .warn-line')), text: (await A.textContent('#dialog-body')).trim() };
  };
  let file, tampered;

  await step('1. Making a backup: every record is decrypted and checked first; the saved message says so', async () => {
    await A.goto(BASE);
    await A.waitForFunction(() => window.__mas && !document.getElementById('lock-submit').disabled, null, { timeout: 30000 });
    await A.fill('#lock-password', PW); await A.click('#lock-submit'); await A.waitForSelector('#lock', { state: 'hidden' });
    await A.click('#lib-enable'); await A.waitForSelector('#lib:not([hidden])');
    await A.setInputFiles('#file-input', path.join(FIX, 'khmer-textlayer.pdf'));
    await A.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.libId, null, { timeout: 60000 });
    await A.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.dirty && !l.saving; }, null, { timeout: 20000 });
    await openSettings('#btn-backup');
    await A.click('#btn-backup');
    await dialogOpen();
    await A.waitForSelector('#dialog-body .ok-line', { timeout: 30000 });
    const chk = await A.evaluate(() => window.__mas.library.lastBackupCheck);
    assert(chk && chk.bad === 0 && chk.docs === 1 && chk.items >= 2, JSON.stringify(chk));
    const saved = await A.evaluate(() => window.__saved.filter((s) => /\.masbackup$/.test(s.name)));
    assert(saved.length === 1, 'saved ' + saved.length);
    file = path.join(tmp, 'synthetic.masbackup');
    fs.writeFileSync(file, Buffer.from(saved[0].b64, 'base64'));
    const okText = await A.textContent('#dialog-body .ok-line');
    await closeDialog();
    return okText.trim().slice(0, 80);
  });

  await step('2. "Check a backup file" with the right password: all records good, nothing changed in the library', async () => {
    const before = await A.evaluate(() => window.__mas.library.docs.length);
    const r = await checkFile(file, PW);
    assert(r.ok && !r.warn, r.text);
    assert(r.text.includes(await tr('backupCheckNote')), 'note shown');
    await closeDialog();
    assert(await A.evaluate(() => window.__mas.library.docs.length) === before, 'library changed');
    return r.text.slice(0, 80);
  });

  await step('3. A wrong password is refused with the wrong-password message', async () => {
    const r = await checkFile(file, 'not-the-password');
    assert(!r.ok && r.text.includes(await tr('backupBadPw')), r.text);
    await closeDialog();
    return 'refused';
  });

  await step('4. An altered file (one byte changed in a record) is reported as damaged, not as good', async () => {
    const b = fs.readFileSync(file);
    b[b.length - 20] ^= 0x5a;
    tampered = path.join(tmp, 'tampered.masbackup');
    fs.writeFileSync(tampered, b);
    const r = await checkFile(tampered, PW);
    assert(r.warn && !r.ok, r.text);
    await closeDialog();
    const direct = await A.evaluate(async (b64) => { const u = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); return window.__mas.library.vault.verifyBackup(new Blob([u]), null); }, b.toString('base64'));
    assert(direct.bad >= 1, JSON.stringify(direct));
    return `${direct.bad} damaged record(s) found`;
  });

  let code;
  await step('5. Sync on: "Check my recovery code" confirms the right code', async () => {
    await openSettings('#btn-sync-on');
    await A.click('#btn-sync-on');
    await A.waitForSelector('#actions:not([hidden])');
    await A.click('#actions-list [data-k="go"]');
    await A.waitForSelector('#dialog:not([hidden]) .sync-code', { timeout: 15000 });
    code = (await A.textContent('#dialog-body .sync-code')).trim();
    await A.fill('#dialog-input', code.replace(/-/g, '').slice(-4)); await A.click('#dialog-ok');
    await A.waitForFunction((t) => !document.getElementById('dialog').hidden && document.getElementById('dialog-title').textContent === t, await tr('syncDoneTitle'), { timeout: 90000 });
    await closeDialog();
    await openSettings('#btn-sync-check');
    await A.click('#btn-sync-check');
    await A.waitForFunction(() => !document.getElementById('dialog').hidden && document.getElementById('dialog-input').type === 'text');
    await A.fill('#dialog-input', code.toLowerCase()); await A.click('#dialog-ok');
    await A.waitForSelector('#dialog-body .ok-line, #dialog-body .warn-line', { timeout: 30000 });
    const text = (await A.textContent('#dialog-body')).trim();
    assert(text === await tr('syncCheckOk'), text);
    await closeDialog();
    return text.slice(0, 80);
  });

  await step('6. A wrong code is caught: a mistyped one as malformed, a valid but different one as not matching', async () => {
    const alpha = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const typo = code.replace(/[A-Z2-9]/, (c) => alpha[(alpha.indexOf(c) + 1) % alpha.length]);
    await A.click('#btn-sync-check');
    await A.waitForFunction(() => !document.getElementById('dialog').hidden && document.getElementById('dialog-input').type === 'text');
    await A.fill('#dialog-input', typo); await A.click('#dialog-ok');
    await A.waitForFunction((w) => [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes(w)), await tr('syncBadCode'), { timeout: 10000 });
    const other = await A.evaluate(() => import('./assets/js/synccrypto.js').then((m) => m.newRecoveryCode()));
    assert(other !== code, 'same code generated');
    await A.click('#btn-sync-check');
    await A.waitForFunction(() => !document.getElementById('dialog').hidden && document.getElementById('dialog-input').type === 'text');
    await A.fill('#dialog-input', other); await A.click('#dialog-ok');
    await A.waitForSelector('#dialog-body .warn-line', { timeout: 30000 });
    const text = (await A.textContent('#dialog-body')).trim();
    assert(text === await tr('syncCheckNo'), text);
    await closeDialog();
    return 'typo refused; other code: ' + text.slice(0, 60);
  });

  await step('7. No JavaScript errors', async () => { assert(!errors.length, errors.join(' | ')); });
  fs.rmSync(tmp, { recursive: true, force: true });
  await browser.close();
  console.log(`\n${passed}/${passed + failed} backup / recovery verification steps passed`);
  process.exit(failed ? 1 : 0);
})();
