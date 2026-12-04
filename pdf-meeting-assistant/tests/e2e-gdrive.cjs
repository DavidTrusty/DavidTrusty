// Google Docs / Drive import (exists since v1.3, optional — only when the administrator configures a Google Cloud OAuth
// client). Google itself cannot be reached from the test machine and no Google account is used: the official Google
// scripts are replaced by small stand-ins (Playwright route interception) that behave like the documented API, and the
// Drive download is answered with synthetic test files. What is checked is the app's side: the button, the scope it
// asks for, that a Google Doc is exported as Word, that the file goes to the device and NOT to our server, that the
// token is revoked afterwards, cancel, and a failed download. A real Google sign-in must be checked on a device.
// Usage: MAS_EXTRA_CONFIG='"google_client_id":"test-client.apps.googleusercontent.com","google_api_key":"test-key","google_app_id":"123456"' \
//        bash tests/run-local-port.sh L; BASE=… node tests/e2e-gdrive.cjs
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:8370/';
const FIX = path.join(__dirname, 'fixtures');
const PW = 'meeting-pass-2026';
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 4).join(' / ')}`); failed++; } }

const GAPI = `window.gapi = { load: (name, cb) => { window.__gapiLoaded = name; setTimeout(cb, 0); } };`;
const GSI = `window.google = window.google || {};
window.google.accounts = { oauth2: {
  initTokenClient: (o) => { window.__tokenReq = { client_id: o.client_id, scope: o.scope }; return { requestAccessToken: () => setTimeout(() => o.callback({ access_token: 'tok-SYNTHETIC' }), 0) }; },
  revoke: (tok, cb) => { (window.__revoked = window.__revoked || []).push(tok); cb && cb(); } } };
window.google.picker = {
  ViewId: { DOCS: 'docs' }, Action: { PICKED: 'picked', CANCEL: 'cancel' },
  DocsView: class { setIncludeFolders() { return this; } setMimeTypes(m) { window.__mimes = m; return this; } },
  PickerBuilder: class {
    setAppId(a) { window.__appId = a; return this; } setOAuthToken(t) { return this; } setDeveloperKey(k) { window.__devKey = k; return this; }
    addView() { return this; } setLocale() { return this; } setCallback(cb) { this.cb = cb; return this; }
    build() { const cb = this.cb; return { setVisible: () => setTimeout(() => cb(window.__pick || { action: 'cancel' }), 0) }; } } };`;

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Galaxy Tab S4 landscape'] });
  await ctx.addInitScript(() => { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); localStorage.setItem('mas.lang', '"en"'); });
  const drive = [];       // requests that reached the (stand-in) Drive API
  let driveStatus = 200;
  await ctx.route(/^https:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());     // registered first = tried last (Playwright): nothing else outside may be reached
  await ctx.route('https://apis.google.com/js/api.js', (r) => r.fulfill({ contentType: 'application/javascript', body: GAPI }));
  await ctx.route('https://accounts.google.com/gsi/client', (r) => r.fulfill({ contentType: 'application/javascript', body: GSI }));
  await ctx.route('https://www.googleapis.com/drive/v3/files/**', (r) => {
    drive.push({ url: r.request().url(), auth: r.request().headers().authorization || '' });
    if (driveStatus !== 200) return r.fulfill({ status: driveStatus, body: 'no' });
    if (/alt=media$/.test(r.request().url())) return r.fulfill({ contentType: 'application/pdf', body: fs.readFileSync(path.join(FIX, 'khmer-textlayer.pdf')) });
    r.fulfill({ contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', body: fs.readFileSync(path.join(FIX, 'docs', 'khmer-meeting.docx')) });
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const posts = []; page.on('request', (r) => { if (r.method() === 'POST' && r.url().startsWith(BASE)) posts.push({ url: r.url(), size: (r.postDataBuffer() || Buffer.alloc(0)).length }); });
  const M = (fn, a) => page.evaluate(fn, a);
  const home = async () => { if (await M(() => !!window.__mas.state.doc)) { await page.waitForFunction(() => window.__mas.state.doc.libId, null, { timeout: 30000 }); await M(() => document.getElementById('btn-new').click()); try { await page.waitForFunction(() => !window.__mas.state.doc, null, { timeout: 15000 }); } catch (e) { throw new Error('home: ' + JSON.stringify(await M(() => ({ doc: window.__mas.state.doc.name, lib: window.__mas.state.doc.libId, dlg: document.getElementById('dialog').hidden ? '' : document.getElementById('dialog-title').textContent })))); } } await page.waitForSelector('#btn-gdocs', { state: 'visible' }); };

  await step('1. Signed in: the session offers Google only because the administrator configured it; the policy allows Google hosts', async () => {
    await page.goto(BASE);
    await page.waitForFunction(() => window.__mas && !document.getElementById('lock-submit').disabled, null, { timeout: 30000 });
    await page.fill('#lock-password', PW); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' });
    await page.click('#lib-enable'); await page.waitForSelector('#lib:not([hidden])');
    const g = await M(() => window.__mas.state.session.google);
    assert(g && g.clientId === 'test-client.apps.googleusercontent.com' && g.appId === '123456', JSON.stringify(g));
    const csp = (await (await fetch(BASE)).headers.get('content-security-policy')) || '';
    assert(/script-src[^;]*https:\/\/apis\.google\.com/.test(csp) && /connect-src[^;]*https:\/\/www\.googleapis\.com/.test(csp), 'CSP: ' + csp.slice(0, 200));
    return 'client configured';
  });

  await step('2. A Google Doc picked: asks only for the drive.file scope, exports it as Word with the token, opens it on the device; token revoked', async () => {
    await M(() => { window.__pick = { action: 'picked', docs: [{ id: 'doc SYNTHETIC/1', name: 'SYNTHETIC Google Doc', mimeType: 'application/vnd.google-apps.document' }] }; });
    const p0 = posts.length;
    await page.click('#btn-gdocs');
    try { await page.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.name === 'SYNTHETIC Google Doc.docx', null, { timeout: 30000 }); }
    catch (e) { throw new Error('not opened: ' + JSON.stringify(await M(() => ({ doc: window.__mas.state.doc && window.__mas.state.doc.name, tok: window.__tokenReq, gapi: window.__gapiLoaded, dlg: document.getElementById('dialog').hidden ? '' : document.getElementById('dialog-body').textContent.slice(0, 200), loading: !document.getElementById('loading-doc').hidden }))) + ' drive=' + drive.length); }
    const s = await M(() => ({ tok: window.__tokenReq, revoked: window.__revoked, key: window.__devKey, gapi: window.__gapiLoaded }));
    assert(s.tok.scope === 'https://www.googleapis.com/auth/drive.file' && s.tok.client_id === 'test-client.apps.googleusercontent.com', JSON.stringify(s.tok));
    assert(s.gapi === 'picker' && s.key === 'test-key', JSON.stringify(s));
    const d = drive[drive.length - 1];
    assert(d.url.includes('/files/doc%20SYNTHETIC%2F1/export?mimeType=application%2Fvnd.openxmlformats-officedocument.wordprocessingml.document') && d.auth === 'Bearer tok-SYNTHETIC', JSON.stringify(d));
    assert(s.revoked && s.revoked.includes('tok-SYNTHETIC'), 'token not revoked');
    const big = posts.slice(p0).filter((p) => p.size > 2000);
    assert(!big.length, 'the file was sent to our server: ' + JSON.stringify(big));
    const txt = await M(() => document.getElementById('viewer').textContent.length);
    assert(txt > 50, 'document text not shown');
    return 'exported as .docx, opened, token revoked, nothing uploaded';
  });

  await step('3. A PDF picked: downloaded as it is (alt=media), not exported', async () => {
    await M(() => { window.__pick = { action: 'picked', docs: [{ id: 'pdf1', name: 'SYNTHETIC.pdf', mimeType: 'application/pdf' }] }; });
    const n = drive.length;
    await home(); await page.click('#btn-gdocs');
    try { await page.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.name === 'SYNTHETIC.pdf', null, { timeout: 30000 }); }
    catch (e) { throw new Error('not opened: ' + JSON.stringify(await M(() => ({ doc: window.__mas.state.doc && window.__mas.state.doc.name, dlg: document.getElementById('dialog').hidden ? '' : document.getElementById('dialog-title').textContent + ': ' + document.getElementById('dialog-body').textContent.slice(0, 200) }))) + ' drive=' + JSON.stringify(drive.slice(n))); }
    assert((await M(() => window.__revoked.length)) >= 2, 'token not revoked');
    const d = drive[n];
    assert(d && /\/files\/pdf1\?alt=media$/.test(d.url), JSON.stringify(d));
    return 'alt=media, PDF opened';
  });

  await step('4. Cancel in the picker: nothing downloaded, nothing opened, token revoked', async () => {
    await M(() => { window.__pick = { action: 'cancel' }; });
    const n = drive.length, rv = await M(() => window.__revoked.length);
    await home(); await page.click('#btn-gdocs');
    await page.waitForFunction((rv) => window.__revoked.length > rv, rv, { timeout: 10000 });
    assert(drive.length === n, 'downloaded after cancel');
    await page.waitForTimeout(500);
    assert(await M(() => !window.__mas.state.doc), 'a document opened');
    return 'nothing happened';
  });

  await step('5. A failed download shows the help message (no crash) and the token is still revoked', async () => {
    driveStatus = 403;
    await M(() => { window.__pick = { action: 'picked', docs: [{ id: 'gone', name: 'SYNTHETIC gone', mimeType: 'application/vnd.google-apps.document' }] }; });
    const rv = await M(() => window.__revoked.length);
    await home(); await page.click('#btn-gdocs');
    await page.waitForSelector('#dialog:not([hidden])');
    assert(/Google/.test(await page.textContent('#dialog-title')), await page.textContent('#dialog-title'));
    assert((await M(() => window.__revoked.length)) > rv, 'token not revoked after a failure');
    await page.click('#dialog-ok');
    assert(await M(() => document.getElementById('loading-doc').hidden), 'loading screen left open');
    return 'help shown';
  });

  await step('6. No JavaScript errors', async () => { assert(!errors.length, errors.join(' | ')); });
  await browser.close();
  console.log(`\n${passed}/${passed + failed} Google Drive import steps passed`);
  process.exit(failed ? 1 : 0);
})();
