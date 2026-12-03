// v1.9 QA — update reliability in awkward moments. EMULATED Chromium (Galaxy Tab S4), MOCK Claude API.
// The newest released package (OLDV, v1.9.0 since v2.0) is the "old" version; the version in this tree is the new one; the server files are swapped like a cPanel folder swap.
//   node tests/e2e-update-scenarios.cjs          (starts its own servers on 8095 / 9095)
const { chromium, devices } = require('playwright');
const { execSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OLDV = process.env.OLDV || '1.9.0';
const NEWV = fs.readFileSync(path.join(ROOT, 'app', 'bootstrap.php'), 'utf8').match(/APP_VERSION = '([\d.]+)'/)[1];
const PORT = 8095, MOCK = 9095, BASE = `http://127.0.0.1:${PORT}/`;
const PW = 'meeting-pass-2026';
const results = []; let fails = 0;
async function step(name, fn) {
  try { const i = await fn(); results.push({ name, ok: true, info: i || '' }); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); }
  catch (e) { fails++; results.push({ name, ok: false, info: e.message.split('\n')[0] }); console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 4).join(' / ')}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };

(async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'mas-upd-'));
  execSync(`unzip -q "${path.join(ROOT, `dist/archive/pdf-meeting-assistant-v${OLDV}.zip`)}" -d "${work}/old"`);
  const OLD = path.join(work, 'old', 'pdf-meeting-assistant');
  fs.mkdirSync(path.join(OLD, 'tests'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'router.php'), path.join(OLD, 'tests', 'router.php'));
  const store = path.join(work, 'store'); fs.mkdirSync(store);
  const env = { ...process.env, APP_ENV: 'test', APP_TEST_ANTHROPIC_BASE_URL: `http://127.0.0.1:${MOCK}`, APP_TEST_CONFIG: JSON.stringify({ force_https: false, storage_dir: store, anthropic_api_key: 'sk-test-mock', setup_key: 'setupkey-123456', lock_after_minutes: 10 }) };
  execSync(`php -r 'require "app/bootstrap.php"; Auth::setPassword("${PW}");'`, { cwd: ROOT, env });
  const mock = spawn('node', [path.join(__dirname, 'mock-anthropic.mjs'), String(MOCK), path.join(store, 'mock.json')], { stdio: 'ignore' });
  let srv = null;
  const use = async (dir) => { if (srv) { srv.kill(); await new Promise((r) => setTimeout(r, 500)); } srv = spawn('php', ['-S', `127.0.0.1:${PORT}`, '-t', path.join(dir, 'public'), path.join(dir, 'tests', 'router.php')], { cwd: dir, env, stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 1000)); };
  const errors = [];
  const init = () => { try { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b) b.click(); }).observe(document.documentElement, { childList: true, subtree: true, attributes: true }); }); } catch (_) {} };
  const versionOf = (p) => p.evaluate(() => (document.querySelector('.version') || {}).textContent || '').catch(() => '');
  const booted = (p, v) => p.waitForFunction((v) => window.__masApp && window.__masApp.booted && (document.querySelector('.version') || {}).textContent.includes(v), v, { timeout: 45000 });
  // v1.9 QA: wait until the app has decided (sign-in button enabled, or a remembered session opened directly)
  const signIn = async (p) => { await p.waitForFunction(() => { const l = document.getElementById('lock'), b = document.getElementById('lock-submit'); return !l || l.hidden || !b || !b.disabled; }, null, { timeout: 30000 }).catch(() => {}); if (await p.isVisible('#lock-password')) { await p.fill('#lock-password', PW); await p.click('#lock-submit'); } await p.waitForSelector('#lock', { state: 'hidden', timeout: 20000 }); };
  const saved = (p) => p.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.dirty && !l.saving && !l.notesDirty; }, null, { timeout: 25000 });
  const stroke = (p, k) => p.evaluate((k) => { const el = document.getElementById('viewer'); const r = window.__mas.viewer.pages[0].el.getBoundingClientRect(); const ev = (t, x, y, b) => el.dispatchEvent(new PointerEvent(t, { pointerType: 'pen', pointerId: 20 + k, isPrimary: true, clientX: x, clientY: y, buttons: b, pressure: .6, bubbles: true, cancelable: true })); const y = r.top + 60 + k * 30; ev('pointerdown', r.left + 60, y, 1); for (let i = 1; i <= 15; i++) ev('pointermove', r.left + 60 + i * 8, y, 1); ev('pointerup', r.left + 180, y, 0); }, k);
  const browser = await chromium.launch();

  // ------------------------------------------------------------------ 1. update arrives during a meeting
  await step('An update arriving during a meeting never reloads the open document; it is applied at the next lock with all work kept', async () => {
    await use(OLD);
    const ctx = await browser.newContext({ ...devices['Galaxy Tab S4 landscape'] }); await ctx.addInitScript(init);
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push('[meeting] ' + e.message));
    let navigations = 0; p.on('framenavigated', (f) => { if (f === p.mainFrame()) navigations++; });
    await p.goto(BASE); await booted(p, OLDV); await signIn(p);
    await p.click('#lib-enable'); await p.waitForSelector('#lib:not([hidden])');
    await p.setInputFiles('#file-input', path.join(__dirname, 'fixtures', 'outline', 'guideline.pdf'));
    await p.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.libId && window.__mas.indexer.complete, null, { timeout: 40000 });
    await p.click('#btn-note'); await stroke(p, 0); await saved(p);
    const nav0 = navigations;
    await use(ROOT);                                                    // the new version is deployed mid-meeting
    // the app checks when it comes back to the screen (and every 30 minutes)
    await p.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); });
    await p.waitForFunction(async () => { const r = await navigator.serviceWorker.getRegistration(); return !!(r && r.waiting); }, null, { timeout: 40000, polling: 500 });
    await p.waitForTimeout(16000);                                      // longer than the keeper's 15 s check: still no reload while in use
    await stroke(p, 1);                                                // work continues during the meeting
    await p.click('#tab-notes'); await p.click('#notes-editor'); await p.keyboard.insertText('ក្នុងអំឡុងពេលប្រជុំ'); await p.click('#tab-answers');
    await saved(p);
    const mid = { nav: navigations - nav0, v: await versionOf(p), ann: await p.evaluate(() => window.__mas.annotations.count), bar: await p.evaluate(() => !!document.getElementById('update-bar')) };
    assert(mid.nav === 0 && mid.v.includes(OLDV), 'no reload during the meeting: ' + JSON.stringify(mid));
    await p.evaluate(() => document.getElementById('btn-lock-now').click());       // end of the meeting: lock
    let ok = false;
    for (let i = 0; i < 40 && !ok; i++) { await p.waitForTimeout(1000); ok = (await versionOf(p)).includes(NEWV) && await p.evaluate(() => !!(window.__masApp && window.__masApp.booted)).catch(() => false); }
    assert(ok, `v${NEWV} after locking`);
    await signIn(p);
    await p.click('.lib-item .lib-open'); await p.waitForFunction(() => window.__mas.state.doc && window.__mas.viewer.pages.length, null, { timeout: 30000 });
    const after = await p.evaluate(() => ({ ann: window.__mas.annotations.count, notes: document.getElementById('notes-editor').innerText }));
    assert(after.ann === 2 && /ក្នុងអំឡុងពេលប្រជុំ/.test(after.notes), JSON.stringify(after));
    await ctx.close();
    return `no reload while in use (update bar shown: ${mid.bar}); applied when locked; 2 strokes and the meeting note kept`;
  });

  // ------------------------------------------------------------------ 2. interrupted update
  await step('An interrupted update (a file fails to download): the app keeps working or says plainly what happened; “Try again” completes it once the connection is back', async () => {
    fs.rmSync(store, { recursive: true, force: true }); fs.mkdirSync(store); execSync(`php -r 'require "app/bootstrap.php"; Auth::setPassword("${PW}");'`, { cwd: ROOT, env });
    await use(OLD);
    const ctx = await browser.newContext({ ...devices['Galaxy Tab S4 landscape'] }); await ctx.addInitScript(init);
    let p = await ctx.newPage(); p.on('pageerror', (e) => errors.push('[interrupted] ' + e.message));
    await p.goto(BASE); await booted(p, OLDV);
    await p.waitForFunction(async (v) => (await caches.keys()).includes('mas-v' + v), OLDV, { timeout: 30000 });
    await p.close();
    await use(ROOT);
    await ctx.route('**/assets/js/chat.js*', (r) => r.abort('connectionreset'));      // the connection drops during the download
    p = await ctx.newPage(); p.on('pageerror', (e) => errors.push('[interrupted] ' + e.message));
    await p.goto(BASE);
    // either the app starts, or the update keeper says plainly what is wrong and offers "Try again" — never a blank screen
    let mid = null;
    for (let i = 0; i < 40 && !mid; i++) { await p.waitForTimeout(1000); mid = await p.evaluate(() => { const st = document.getElementById('update-stuck'); const ok = !!(window.__masApp && window.__masApp.booted); return ok || st ? { started: ok, message: st ? st.textContent.slice(0, 60) : '' } : null; }).catch(() => null); }
    assert(mid, 'the app started or showed the update message');
    await ctx.unroute('**/assets/js/chat.js*');                                         // the connection is back
    if (!mid.started) await p.click('#update-stuck button');                             // the person taps "Try again"
    else { await p.close(); p = await ctx.newPage(); p.on('pageerror', (e) => errors.push('[interrupted] ' + e.message)); await p.goto(BASE); }
    let ok = false;
    for (let i = 0; i < 40 && !ok; i++) { await p.waitForTimeout(1000); ok = (await versionOf(p)).includes(NEWV) && await p.evaluate(() => !!(window.__masApp && window.__masApp.booted)).catch(() => false); }
    assert(ok, 'completed after the connection came back');
    await signIn(p);
    await ctx.close();
    return mid.started ? 'the old version kept working; the next start completed the update' : `clear message shown (“${mid.message}…”); “Try again” completed the update to v${NEWV}; signed in`;
  });

  // ------------------------------------------------------------------ 3. old cached HTML, no service worker
  await step('Old cached page (the previous version HTML) with the new scripts, in a browser without service worker: the app still starts and signs in (the next start loads the new page)', async () => {
    fs.rmSync(store, { recursive: true, force: true }); fs.mkdirSync(store); execSync(`php -r 'require "app/bootstrap.php"; Auth::setPassword("${PW}");'`, { cwd: ROOT, env });
    await use(OLD);
    const oldHtml = await (await fetch(BASE)).text();
    await use(ROOT);
    const ctx = await browser.newContext({ ...devices['Galaxy Tab S4 landscape'], serviceWorkers: 'block' }); await ctx.addInitScript(init);
    let served = 0;
    await ctx.route(BASE, (r) => { if (served++ === 0) r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: oldHtml }); else r.continue(); });
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push('[old html] ' + e.message));
    await p.goto(BASE);
    let ok = false;
    for (let i = 0; i < 30 && !ok; i++) { await p.waitForTimeout(1000); ok = await p.evaluate(() => !!(window.__masApp && window.__masApp.booted && document.getElementById('lock-submit') && !document.getElementById('lock-submit').disabled)).catch(() => false); }
    const v = await versionOf(p);
    assert(ok, 'the app can sign in (version shown: ' + v + ', pages served: ' + served + ')');
    await signIn(p);
    const s = await p.evaluate(() => ({ lib: !!document.getElementById('lib-view'), v: (document.querySelector('.version') || {}).textContent }));
    await ctx.close();
    return `started (${s.v.trim()}${served > 1 ? ', after reloading a fresh page' : ', on the old page'}); signed in`;
  });

  // ------------------------------------------------------------------ 4. browser restart, then offline restart
  await step('Browser restart: documents and settings survive; a restart without internet opens the saved document from the device', async () => {
    fs.rmSync(store, { recursive: true, force: true }); fs.mkdirSync(store); execSync(`php -r 'require "app/bootstrap.php"; Auth::setPassword("${PW}");'`, { cwd: ROOT, env });
    await use(ROOT);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mas-profile-'));
    let ctx = await chromium.launchPersistentContext(dir, { ...devices['Galaxy Tab S4 landscape'] }); await ctx.addInitScript(init);
    let p = ctx.pages()[0] || await ctx.newPage(); p.on('pageerror', (e) => errors.push('[restart] ' + e.message));
    await p.goto(BASE); await booted(p, NEWV); await signIn(p);
    await p.click('#lib-enable'); await p.waitForSelector('#lib:not([hidden])');
    await p.setInputFiles('#file-input', path.join(__dirname, 'fixtures', 'outline', 'guideline.pdf'));
    await p.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.libId && window.__mas.indexer.complete, null, { timeout: 40000 });
    await p.click('#btn-note'); await stroke(p, 0);
    await p.evaluate(() => { document.getElementById('btn-settings').click(); document.querySelector('#set-theme [data-v="dark"]').click(); document.querySelector('#lib-view') && 0; document.getElementById('settings-close').click(); });
    await saved(p);
    await p.waitForFunction(async (v) => (await caches.keys()).includes('mas-v' + v), NEWV, { timeout: 30000 });
    await ctx.close();                                                     // the browser is closed completely
    ctx = await chromium.launchPersistentContext(dir, { ...devices['Galaxy Tab S4 landscape'] }); await ctx.addInitScript(init);
    p = ctx.pages()[0] || await ctx.newPage(); p.on('pageerror', (e) => errors.push('[restart] ' + e.message));
    await p.goto(BASE); await booted(p, NEWV); await signIn(p);
    await p.waitForSelector('.lib-item', { timeout: 20000 });
    const a = await p.evaluate(() => ({ docs: window.__mas.library.docs.length, theme: document.documentElement.dataset.theme }));
    await ctx.close();
    ctx = await chromium.launchPersistentContext(dir, { ...devices['Galaxy Tab S4 landscape'], offline: true }); await ctx.addInitScript(init);
    p = ctx.pages()[0] || await ctx.newPage(); p.on('pageerror', (e) => errors.push('[restart offline] ' + e.message));
    await p.goto(BASE); await booted(p, NEWV);
    await p.fill('#lock-password', PW); await p.click('#lock-submit'); await p.waitForSelector('#lock', { state: 'hidden', timeout: 20000 });
    await p.click('.lib-item .lib-open'); await p.waitForFunction(() => window.__mas.state.doc && window.__mas.viewer.pages.length, null, { timeout: 30000 });
    const b = await p.evaluate(() => ({ ann: window.__mas.annotations.count, offline: !document.getElementById('offline-bar').hidden }));
    await ctx.close();
    assert(a.docs === 1 && a.theme === 'dark' && b.ann === 1 && b.offline, JSON.stringify({ a, b }));
    return 'restart: 1 document, dark theme kept · offline restart: app opened from the device, handwriting there, offline notice shown';
  });

  await step('No JavaScript errors', async () => { assert(errors.length === 0, errors.slice(0, 3).join(' | ')); });
  console.log(`\n${results.length - fails}/${results.length} passed`);
  await browser.close(); srv.kill(); mock.kill();
  fs.rmSync(work, { recursive: true, force: true });
  process.exit(fails ? 1 : 0);
})();
