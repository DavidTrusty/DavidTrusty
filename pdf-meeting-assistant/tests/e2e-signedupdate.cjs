// v3.1 — signed updates, end to end with a real service worker. A temporary COPY of the app is served by its own
// local PHP server so that "new versions" are real changed files. A throw-away TEST key is made for this run only
// (never the owner's key; nothing is written to the repository). Checks:
//  - a correctly signed newer version is checked by the running version and takes over (on the lock screen);
//  - a version whose files differ from the signed manifest is refused, a message is shown, the old version keeps running;
//  - a version without a manifest is refused; a replayed older manifest / wrong key / altered manifest are refused;
//  - without a configured key (the shipped default) the check is off and nothing changes.
// Chromium only (service worker). Nothing here touches documents or IndexedDB.
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const PORT = 8390;
const BASE = `http://127.0.0.1:${PORT}/`;
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 3).join(' / ')}`); failed++; } }

(async () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'mas-signed-'));
  const S = path.join(T, 'store'); fs.mkdirSync(S);
  fs.cpSync(path.join(ROOT, 'app'), path.join(T, 'app'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'public'), path.join(T, 'public'), { recursive: true, filter: (p) => !p.includes(`${path.sep}vendor${path.sep}tesseract`) });
  fs.mkdirSync(path.join(T, 'tests')); fs.copyFileSync(path.join(ROOT, 'tests', 'router.php'), path.join(T, 'tests', 'router.php'));
  const env = { ...process.env, APP_ENV: 'test', APP_TEST_CONFIG: JSON.stringify({ force_https: false, storage_dir: S, anthropic_api_key: 'sk-test-mock', setup_key: 'setupkey-123456' }) };
  execFileSync('php', ['-r', 'require "app/bootstrap.php"; Auth::setPassword("meeting-pass-2026");'], { cwd: T, env });
  const php = spawn('php', ['-S', `127.0.0.1:${PORT}`, '-t', 'public', 'tests/router.php'], { cwd: T, env, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { try { await fetch(BASE + 'api/ping.php'); break; } catch (_) { await new Promise((r) => setTimeout(r, 50)); } }

  const tool = path.join(ROOT, 'tools', 'sign-release.mjs');
  const keys = path.join(T, 'keys');
  execFileSync('node', [tool, '--gen-key', keys]);
  const pub = JSON.parse(fs.readFileSync(path.join(keys, 'release-public.jwk'), 'utf8'));
  const swPath = path.join(T, 'public', 'sw.js');
  const swOrig = fs.readFileSync(swPath, 'utf8');
  const current = swOrig.match(/mas-v([\d.]+)/)[1];
  const setVersion = (v) => fs.writeFileSync(swPath, swOrig.replace(/const VERSION = 'mas-v[^']+'/, `const VERSION = 'mas-v${v}'`));
  const sign = () => execFileSync('node', [tool, '--key', path.join(keys, 'release-private.jwk'), '--public', path.join(T, 'public'), '--out', path.join(T, 'public')]).toString().trim();
  const rmManifest = () => { for (const f of ['release-manifest.json', 'release-manifest.sig']) fs.rmSync(path.join(T, 'public', f), { force: true }); };

  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext();
  await ctx.addInitScript((k) => { localStorage.setItem('mas.ack.v1', 'true'); window.__masReleaseKeyTest = k; }, pub);
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  const caches = () => p.evaluate(() => caches.keys());
  const update = () => p.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()).then(() => true, (e) => String(e)));

  await step('1. The app installs normally (version ' + current + '); with the test key the check is on', async () => {
    await p.goto(BASE);
    await p.waitForFunction(() => navigator.serviceWorker.controller && window.__masApp && window.__masApp.booted, null, { timeout: 30000 });
    assert(await p.evaluate(() => window.__masUpdate.keyConfigured()), 'key not configured');
    const k = await caches();
    assert(k.includes('mas-v' + current), k.join(','));
    return k.filter((x) => x.startsWith('mas-v')).join(', ');
  });

  await step('2. A correctly signed newer version (9.9.9) is checked and takes over on the lock screen', async () => {
    setVersion('9.9.9');
    const out = sign();
    const nav = p.waitForEvent('load', { timeout: 60000 });
    await update();
    await nav;
    await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 30000 });
    await p.waitForFunction(() => caches.keys().then((k) => k.includes('mas-v9.9.9')), null, { timeout: 30000 });
    const k = await caches();
    assert(k.includes('mas-v9.9.9') && !k.includes('mas-v' + current), k.join(','));
    return out.replace(/ →.*/, '') + '; old cache removed';
  });

  await step('3. A new version whose program file differs from the signed list is REFUSED; the message shows; 9.9.9 keeps running', async () => {
    await p.waitForFunction(() => window.__masApp && window.__masApp.booted, null, { timeout: 30000 });
    setVersion('9.9.10');
    sign();
    fs.appendFileSync(path.join(T, 'public', 'assets', 'js', 'viewer.js'), '\n// altered after signing\n');
    await update();
    await p.waitForSelector('#update-refused', { timeout: 60000 });
    const last = await p.evaluate(() => window.__masUpdate.last());
    assert(last && !last.ok && last.reason === 'file_mismatch', JSON.stringify(last));
    await p.waitForTimeout(1500);
    const st = await p.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => ({ waiting: !!r.waiting })));
    const k = await caches();
    assert(st.waiting && k.includes('mas-v9.9.9'), JSON.stringify(st) + ' ' + k.join(','));
    return 'reason ' + last.reason + '; waiting version not activated';
  });

  await step('4. A new version with NO manifest is refused (no_manifest)', async () => {
    await p.evaluate(() => document.getElementById('update-refused').remove());
    rmManifest();
    setVersion('9.9.11');
    await update();
    await p.waitForSelector('#update-refused', { timeout: 60000 });
    const last = await p.evaluate(() => window.__masUpdate.last());
    assert(last && last.reason === 'no_manifest', JSON.stringify(last));
    return last.reason;
  });

  await step('5. Direct checks: altered manifest text, wrong key and a replayed older version are all refused', async () => {
    setVersion('9.9.12');
    fs.writeFileSync(path.join(T, 'public', 'assets', 'js', 'viewer.js'), fs.readFileSync(path.join(ROOT, 'public', 'assets', 'js', 'viewer.js')));
    sign();
    const man = fs.readFileSync(path.join(T, 'public', 'release-manifest.json'), 'utf8');
    const sig = fs.readFileSync(path.join(T, 'public', 'release-manifest.sig'), 'utf8');
    const other = JSON.parse(execFileSync('node', ['-e', "crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign']).then(k=>crypto.subtle.exportKey('jwk',k.publicKey)).then(j=>console.log(JSON.stringify(j)))"]).toString());
    const r = await p.evaluate(async ([man, sig, pub, other]) => {
      const v = window.__masUpdate.verify;
      return {
        altered: (await v(man.replace('9.9.12', '9.9.13'), sig, pub, '9.9.9')).reason,
        wrongKey: (await v(man, sig, other, '9.9.9')).reason,
        replay: (await v(man, sig, pub, '9.9.12')).reason,
        noCache: (await v(man, sig, pub, '9.9.9')).reason,
      };
    }, [man, sig, pub, other]);
    assert(r.altered === 'bad_signature' && r.wrongKey === 'bad_signature' && r.replay === 'not_newer', JSON.stringify(r));
    assert(r.noCache === 'no_cache', JSON.stringify(r));      // signed, but this version was never downloaded here
    return JSON.stringify(r);
  });

  await step('6. Shipped default (no key): the check is off, updates behave exactly as before', async () => {
    const c2 = await browser.newContext();
    await c2.addInitScript(() => localStorage.setItem('mas.ack.v1', 'true'));
    const q = await c2.newPage();
    await q.goto(BASE);
    await q.waitForFunction(() => window.__masUpdate, null, { timeout: 30000 });
    assert(!(await q.evaluate(() => window.__masUpdate.keyConfigured())), 'key configured by default');
    const src = fs.readFileSync(path.join(ROOT, 'public', 'assets', 'js', 'update.js'), 'utf8');
    assert(/var RELEASE_KEY = null;/.test(src), 'repository update.js must ship without a key until the owner sets one');
    await c2.close();
    return 'RELEASE_KEY = null in the repository';
  });

  await step('7. No JavaScript errors', async () => { assert(!errors.length, errors.join(' | ')); });
  await browser.close();
  php.kill();
  fs.rmSync(T, { recursive: true, force: true });
  console.log(`\n${passed}/${passed + failed} signed update steps passed`);
  process.exit(failed ? 1 : 0);
})();
