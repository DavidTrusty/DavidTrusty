// v1.9 QA — direct upgrade from each RELEASED package (v1.6.0, v1.7.0, v1.8.0, v1.8.2) on the same
// address, with real saved data; then roll back to that version. (v1.8.1 is not archived: not tested.) The server's files are switched underneath the browser (a symlink), exactly like
// swapping folders in cPanel. Two browsers: normal Chrome (service worker) and a Telegram-style
// in-app browser without service worker. EMULATED (Chromium), MOCK Claude API.
//   node tests/e2e-upgrade-matrix.cjs            FROM="1.6.0 1.8.2" to choose (default: all four)
//   (starts its own servers on 8096 / 9096)
const { chromium, devices } = require('playwright');
const { execSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = 8096, MOCK = 9096, BASE = `http://127.0.0.1:${PORT}/`;
const PW = 'meeting-pass-2026';
const results = []; let fails = 0;
async function step(name, fn) {
  try { const i = await fn(); results.push({ name, ok: true, info: i || '' }); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); }
  catch (e) { fails++; results.push({ name, ok: false, info: e.message.split('\n')[0] }); console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 4).join(' / ')}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
// the version under test, from app/bootstrap.php (2.0.0 at the time of writing)
const NEW = fs.readFileSync(path.join(ROOT, 'app', 'bootstrap.php'), 'utf8').match(/APP_VERSION = '([\d.]+)'/)[1];
const NEW_RE = NEW.replace(/\./g, '\\.');

const portBusy = (port) => new Promise((res) => { const c = require('net').connect(port, '127.0.0.1'); c.on('connect', () => { c.destroy(); res(true); }); c.on('error', () => res(false)); });

(async () => {
  // a server left over from an interrupted run would answer instead of ours and make every step fail
  for (const p of [PORT, MOCK]) if (await portBusy(p)) { console.log(`FAIL  port ${p} is already in use (a server left from an earlier run?) — stop it first`); process.exit(1); }
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'mas-upg-'));
  const FROM = (process.env.FROM || '1.6.0 1.7.0 1.8.0 1.8.2 1.9.0').split(/\s+/).filter(Boolean);
  const pkg = {};
  for (const v of FROM) {
    execSync(`unzip -q "${path.join(ROOT, `dist/archive/pdf-meeting-assistant-v${v}.zip`)}" -d "${work}/v${v}"`);
    pkg[v] = path.join(work, `v${v}`, 'pdf-meeting-assistant');
    fs.mkdirSync(path.join(pkg[v], 'tests'), { recursive: true });
    fs.copyFileSync(path.join(__dirname, 'router.php'), path.join(pkg[v], 'tests', 'router.php'));
  }
  const store = path.join(work, 'store'); fs.mkdirSync(store);
  const env = { ...process.env, APP_ENV: 'test', APP_TEST_ANTHROPIC_BASE_URL: `http://127.0.0.1:${MOCK}`, APP_TEST_CONFIG: JSON.stringify({ force_https: false, storage_dir: store, anthropic_api_key: 'sk-test-mock', setup_key: 'setupkey-123456', lock_after_minutes: 10 }) };
  execSync(`php -r 'require "app/bootstrap.php"; Auth::setPassword("${PW}");'`, { cwd: ROOT, env });
  const mock = spawn('node', [path.join(__dirname, 'mock-anthropic.mjs'), String(MOCK), path.join(store, 'mock.json')], { stdio: 'ignore' });
  // what the web server serves is switched like a cPanel folder swap (same address, same storage)
  let srv = null;
  const use = async (dir) => {
    if (srv) { srv.kill(); await new Promise((r) => setTimeout(r, 500)); }
    srv = spawn('php', ['-S', `127.0.0.1:${PORT}`, '-t', path.join(dir, 'public'), path.join(dir, 'tests', 'router.php')], { cwd: dir, env, stdio: 'ignore' });
    await new Promise((r) => setTimeout(r, 1000));
  };

  const browser = await chromium.launch();
  const errors = []; let phase = '';
  const telegramUA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Telegram-iOS/11.2';
  const mk = (inApp) => browser.newContext({ ...devices['Galaxy Tab S4 landscape'], ...(inApp ? { userAgent: telegramUA, serviceWorkers: 'block' } : {}) });
  const ai = [];
  const open = async (ctx) => {
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(`[${phase}] ${e.message}`));
    p.on('request', (r) => { if (/\/api\/(ask|compare|chat|handwriting)\.php/.test(r.url())) ai.push(r.url()); });
    await p.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b) b.click(); }).observe(document.documentElement, { childList: true, subtree: true, attributes: true }); }); } catch (_) {} });
    await p.goto(BASE);
    return p;
  };
  /** The app shows its sign-in screen and reports which version it really runs (after any automatic repair/reload). */
  const ready = async (p, version) => {
    await p.waitForFunction((v) => { const el = document.querySelector('.version'); const started = window.__masApp ? window.__masApp.booted : !!(window.__mas && window.__mas.library); return started && el && el.textContent.includes(v); }, version, { timeout: 45000 });
    // with a service worker: wait until the new version is installed and has taken over (the update keeper
    // applies it on the sign-in screen and reloads once) — as a person would just wait a moment
    await p.waitForFunction(async (v) => {
      if (!navigator.serviceWorker) return true;
      const r = await navigator.serviceWorker.getRegistration();
      if (!r) return true;
      const keys = await caches.keys();
      return !r.installing && !r.waiting && keys.includes('mas-v' + v) && navigator.serviceWorker.controller && r.active && navigator.serviceWorker.controller.scriptURL === r.active.scriptURL;
    }, version, { timeout: 60000, polling: 500 }).catch(() => {});
    await p.waitForTimeout(2500);                                   // a pending automatic reload happens here
    await p.waitForFunction((v) => { const el = document.querySelector('.version'); const started = window.__masApp ? window.__masApp.booted : !!(window.__mas && window.__mas.library); return started && el && el.textContent.includes(v); }, version, { timeout: 45000 });
  };
  const dismissInApp = async (p) => { const b = p.locator('#inapp-note button', { hasText: 'បន្តនៅទីនេះ' }); if (await b.count()) await b.first().click(); };
  // v1.9 QA: wait until the app has decided (v1.9 keeps the sign-in button disabled until then; older versions never disable it)
  const signIn = async (p) => { await dismissInApp(p); await p.waitForFunction(() => { const l = document.getElementById('lock'), b = document.getElementById('lock-submit'); return !l || l.hidden || !b || !b.disabled; }, null, { timeout: 30000 }).catch(() => {}); if (!(await p.isVisible('#lock-password'))) return; await p.fill('#lock-password', PW); await p.click('#lock-submit'); await p.waitForSelector('#lock', { state: 'hidden', timeout: 20000 }); };
  const saved = (p) => p.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.dirty && !l.saving && !l.notesDirty && !l.chatsDirty; }, null, { timeout: 25000 });
  const snapshot = (p) => p.evaluate(() => { const m = window.__mas; return { docs: m.library.docs.length, ann: JSON.stringify(m.annotations.serialize()), cards: [...m.panel.cards.values()].filter((c) => c.status === 'done').length, notes: document.getElementById('notes-editor').innerText.replace(/\s+/g, ' ').trim(), chats: (m.chat && m.chat.serializeGeneral ? m.chat.serializeGeneral() : []).map((c) => c.msgs.length).join(','), theme: document.documentElement.dataset.theme }; });
  const openDoc = async (p) => { await p.click('.lib-item .lib-open'); await p.waitForFunction(() => window.__mas.state.doc && window.__mas.viewer.pages.length && window.__mas.indexer.complete, null, { timeout: 40000 }); await p.waitForTimeout(800); };

  for (const V of FROM) for (const inApp of (process.env.ONLY ? [false] : [false, true])) {
    const OLD = pkg[V];
    const tag = `v${V} · ` + (inApp ? 'Telegram-style in-app browser (no service worker)' : 'Chrome with service worker');
    await use(OLD);
    phase = `on v${V}${inApp ? ' (in-app)' : ''}`;
    const ctx = await mk(inApp);
    let before;
    await step(`[${tag}] On v${V}: sign in, encrypted library, document with handwriting, an AI answer, notes and a conversation`, async () => {
      const p = await open(ctx);
      await ready(p, V);
      await signIn(p);
      await p.click('#lib-enable'); await p.waitForSelector('#lib:not([hidden])');
      await p.setInputFiles('#file-input', path.join(__dirname, 'fixtures', 'outline', 'guideline.pdf'));
      await p.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.libId && window.__mas.indexer.complete, null, { timeout: 40000 });
      await p.screenshot({ path: '/tmp/claude-0/shots19/upg-' + (inApp ? 'tg' : 'chrome') + '.png' });
      await p.click('#btn-note');
      const r = await p.evaluate(() => { const q = window.__mas.viewer.pages[0].el.getBoundingClientRect(); return { x: q.left, y: q.top, w: q.width, h: q.height }; });
      await p.evaluate((r) => { const el = document.getElementById('viewer'); const ev = (t, x, y, b) => el.dispatchEvent(new PointerEvent(t, { pointerType: 'pen', pointerId: 3, isPrimary: true, clientX: x, clientY: y, buttons: b, pressure: .6, bubbles: true, cancelable: true })); ev('pointerdown', r.x + r.w * .2, r.y + r.h * .1, 1); for (let i = 1; i <= 20; i++) ev('pointermove', r.x + r.w * (.2 + i * .02), r.y + r.h * .1, 1); ev('pointerup', r.x + r.w * .6, r.y + r.h * .1, 0); }, r);
      await p.click('#btn-pen'); await p.waitForTimeout(400);
      const ln = await p.evaluate(async () => { const v = window.__mas.viewer; const m = await v.getTextModel(0); const l = m.lines.filter((x) => x.text.length > 45)[1]; v.scrollToRect(0, { x0: 0, y0: l.y0 / m.hPts - .02, x1: 1, y1: l.y1 / m.hPts }, .45); await new Promise((q) => setTimeout(q, 300)); const b = v.pages[0].el.getBoundingClientRect(); return { x0: b.left + l.x0 / m.wPts * b.width, x1: b.left + l.x1 / m.wPts * b.width, y: b.top + l.y1 / m.hPts * b.height }; });
      await p.evaluate((ln) => { const el = document.getElementById('viewer'); const ev = (t, x, y, b) => el.dispatchEvent(new PointerEvent(t, { pointerType: 'pen', pointerId: 4, isPrimary: true, clientX: x, clientY: y, buttons: b, pressure: .5, bubbles: true, cancelable: true })); ev('pointerdown', ln.x0, ln.y + 2, 1); for (let i = 1; i <= 24; i++) ev('pointermove', ln.x0 + (ln.x1 - ln.x0) * i / 24, ln.y + 2, 1); ev('pointerup', ln.x1, ln.y + 2, 0); }, ln);
      await p.waitForFunction(() => [...window.__mas.panel.cards.values()].some((c) => c.status === 'done'), null, { timeout: 25000 });
      await p.click('#tab-notes'); await p.click('#notes-editor'); await p.keyboard.insertText('កំណត់ត្រាពី v' + V); await p.click('#tab-answers');
      if (await p.evaluate(() => !!window.__mas.chat)) {          // Ask AI exists from v1.8.0
        await p.evaluate(() => window.__mas.chat.show()); await p.evaluate(() => window.__mas.chat.setScope('general'));
        await p.fill('#chat-text', 'សំណួរពី v' + V); await p.click('#chat-send');
        await p.waitForFunction(() => { const c = window.__mas.chat; return !c.busy && c.conv && c.conv.msgs.length === 2 && c.conv.msgs[1].text; }, null, { timeout: 25000 });
        await p.click('#tab-answers');
      }
      await saved(p);
      before = await snapshot(p);
      assert(before.docs === 1 && before.cards === 1 && before.notes.includes('v' + V) && (before.chats === '2' || before.chats === ''), JSON.stringify({ ...before, ann: before.ann.length }));
      await p.close();
      return `1 document · handwriting ${JSON.parse(before.ann).length} stroke(s) · 1 answer · notes${before.chats ? ' · conversation of 2 messages' : ''}`;
    });

    await step(`[${tag}] The server is switched from v${V} to v${NEW}: the next start runs v${NEW} by itself, everything saved is there, no AI request`, async () => {
      await use(ROOT); phase = `v${V} → v${NEW}${inApp ? ' (in-app)' : ''}`;
      const n0 = ai.length;
      const t0 = Date.now();
      const p = await open(ctx);
      await ready(p, NEW);
      const tReady = ((Date.now() - t0) / 1000).toFixed(1);
      await signIn(p);
      await p.waitForSelector('.lib-item', { timeout: 20000 });
      await openDoc(p);
      const s = await snapshot(p);
      assert(s.docs === 1 && s.ann === before.ann && s.cards === 1 && s.notes === before.notes && s.chats === before.chats, JSON.stringify({ ...s, ann: s.ann === before.ann }));
      // v1.8.1 policy, kept: an unlocked app is never reloaded under the user. If the new version was still
      // waiting, it is applied at the next lock — then every program file is the new one.
      let applied = 'at once (sign-in screen)';
      if (process.env.TRACE) console.log('SW', JSON.stringify(await p.evaluate(async () => { if (!navigator.serviceWorker) return null; const r = await navigator.serviceWorker.getRegistration(); return { inst: r && r.installing && r.installing.state, wait: r && r.waiting && r.waiting.state, act: r && r.active && r.active.state, locked: window.__masApp.isLocked(), bar: !!document.getElementById('update-bar') }; })));
      if (!inApp && await p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return !!(r && r.waiting); })) {
        applied = 'at the next lock (the app was still signed in)';
        await p.evaluate(() => document.getElementById('btn-lock-now').click());
        if (process.env.TRACE) for (let i = 0; i < 10; i++) { await p.waitForTimeout(2000); console.log('T', JSON.stringify(await p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return { t: Math.round(performance.now()), wait: !!(r && r.waiting), locked: window.__masApp && window.__masApp.isLocked(), lock: !document.getElementById('lock').hidden, caches: (await caches.keys()).join(), rl: sessionStorage.getItem('mas.update.reloads') }; }).catch((e) => e.message.slice(0, 60)))); }
        // the keeper checks every 15 s; the page reloads itself once the new version has taken over
        let done = false;
        for (let i = 0; i < 60 && !done; i++) {
          await p.waitForTimeout(1000);
          done = await p.evaluate(async (nv) => { const r = await navigator.serviceWorker.getRegistration(); return !!(r && !r.waiting && (await caches.keys()).join() === 'mas-v' + nv && window.__masApp && window.__masApp.booted); }, NEW).catch(() => false);
        }
        assert(done, 'update applied after locking');
        await ready(p, NEW); await signIn(p);
      }
      await p.waitForSelector('#lib-list .lib-item', { timeout: 20000 }).catch(() => {});
      const look = await p.evaluate(async () => ({ v2: !!document.getElementById('appnav') && !!document.getElementById('calview'), grid: document.getElementById('lib-list').classList.contains('grid') || document.getElementById('lib-list').classList.contains('list'), caches: navigator.serviceWorker ? (await caches.keys()).join(',') : 'n/a' }));
      assert(look.grid && look.v2, `new library view, navigation and calendar present (all program files are v${NEW}): ` + JSON.stringify(look));
      assert(ai.length === n0, `AI requests during the upgrade: ${ai.length - n0}`);
      await p.close();
      return `version ${NEW} shown after ${tReady} s (incl. a 2.5 s settle wait), applied ${applied}; document, handwriting (identical), answer, notes, conversation intact; old app caches removed: ${look.caches}; 0 AI requests`;
    });

    await step(`[${tag}] Roll back to v${V}: the next start runs v${V} again with the same data`, async () => {
      await use(OLD); phase = `v${NEW} → v${V} (roll-back)${inApp ? ' (in-app)' : ''}`;
      const p = await open(ctx);
      await ready(p, V);
      await signIn(p);
      await p.waitForSelector('.lib-item', { timeout: 20000 });
      await openDoc(p);
      const s = await snapshot(p);
      assert(s.docs === 1 && s.ann === before.ann && s.cards === 1 && s.notes === before.notes && s.chats === before.chats, JSON.stringify({ ...s, ann: s.ann === before.ann }));
      await p.close();
      return `version ${V}; all data intact`;
    });
    await ctx.close();
    // a fresh storage for the next version
    fs.rmSync(store, { recursive: true, force: true }); fs.mkdirSync(store);
    execSync(`php -r 'require "app/bootstrap.php"; Auth::setPassword("${PW}");'`, { cwd: ROOT, env });
  }
  await step('No JavaScript errors, except the one documented mixed-version start that the update keeper repairs by itself', async () => {
    // Upgrading from v1.8.0 or older with a service worker, the first start can combine the new main script with an
    // old cached module (the v1.8.0 problem). The v1.8.1/1.8.2 update keeper detects that the app did not start,
    // refreshes the files and reloads once; the steps above prove the new version then runs with all data. That error is
    // allowed ONLY in an upgrade phase (never in a roll-back or a fresh start), at most once per upgrade; anything else
    // fails. v2.2 justification: until v2.1 no existing module gained a new export, so from v1.8.1+ the mix happened
    // silently; v2.2's app.js needs ai.js's new setAiGuard, so a v1.8.2 / v1.9 service worker's cached ai.js now makes the
    // mixed start fail visibly — and the update keeper repairs it (the per-version steps above still prove it).
    const repaired = errors.filter((e) => new RegExp('^\\[v[\\d.]+ → v' + NEW_RE + "\\] The requested module '\\./[a-z]+\\.js' does not provide an export named").test(e));
    const perPhase = {}; repaired.forEach((e) => { const k = e.split(']')[0]; perPhase[k] = (perPhase[k] || 0) + 1; });
    const other = errors.filter((e) => !repaired.includes(e));
    console.log('      errors: ' + JSON.stringify(errors));
    assert(other.length === 0 && Object.values(perPhase).every((n) => n <= 1), other.slice(0, 3).join(' | ') || JSON.stringify(perPhase));
    return repaired.length ? `${repaired.length} mixed-version start(s), each repaired automatically: ${Object.keys(perPhase).join(', ')}]` : 'none';
  });

  console.log(`\n${results.length - fails}/${results.length} passed`);
  await browser.close(); srv.kill(); mock.kill();
  fs.rmSync(work, { recursive: true, force: true });
  process.exit(fails ? 1 : 0);
})();
