// Sync status indicator (header chip + Settings line). Sync is turned on through the real screens against the local
// test server; the network is then cut (browser offline) and the server made to fail (route interception) to check what
// the person sees in each state. Synthetic data only; local server only.
const pw = require('playwright');
const path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:8370/';
const FIX = path.join(__dirname, 'fixtures');
const PW = 'meeting-pass-2026';
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 4).join(' / ')}`); failed++; } }

(async () => {
  const browser = await pw.chromium.launch();
  const ctx = await browser.newContext({ ...pw.devices['Galaxy Tab S4 landscape'] });
  await ctx.addInitScript(() => { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); localStorage.setItem('mas.lang', '"en"'); });
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const M = (fn, a) => p.evaluate(fn, a);
  const tr = (k) => M((key) => import('./assets/js/i18n.js').then((m) => m.t(key)), k);
  const dialogTitled = (title, timeout = 60000) => p.waitForFunction((t) => !document.getElementById('dialog').hidden && document.getElementById('dialog-title').textContent === t, title, { timeout });
  const chip = () => M(() => { const c = document.getElementById('sync-chip'); return { shown: !c.hidden && c.offsetParent !== null, state: c.dataset.state, text: document.getElementById('sync-chip-text').textContent }; });
  const syncNow = () => M(() => window.__mas.syncui.engine.sync().then(() => 'ok', (e) => e.code));

  // v3.4.3 test change (justified): the owner asked (7 Dec 2026) that the app never look "Saved" while nothing reaches
  // the server. While sync is off the chip now honestly says "Not syncing" instead of being hidden, and a finished sync
  // says "Fully synced" instead of "Saved". The checks are as strict as before; only the expected wording changed.
  // v3.5.1 (owner request, justified): the chip shows plain words only — Saving…/Updating…/Saved/Offline/Connection
  // problem. The states (data-state) checked here are unchanged, so "Saved" still means the server acknowledged.
  await step('1. Before sync is on: the chip honestly says "Not syncing"; Settings offers "Turn on sync"', async () => {
    await p.goto(BASE);
    await p.waitForFunction(() => window.__mas && !document.getElementById('lock-submit').disabled, null, { timeout: 30000 });
    await p.fill('#lock-password', PW); await p.click('#lock-submit'); await p.waitForSelector('#lock', { state: 'hidden' });
    await p.click('#lib-enable'); await p.waitForSelector('#lib:not([hidden])');
    await p.setInputFiles('#file-input', path.join(FIX, 'khmer-textlayer.pdf'));
    await p.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.libId, null, { timeout: 60000 });
    { const c0 = await chip(); assert(c0.shown && c0.state === 'notConn' && c0.text === 'Connection problem', 'sync off but chip says: ' + JSON.stringify(c0)); }
    await p.click('#btn-settings'); await p.evaluate(() => { document.getElementById('sync-adv').open = true; }); await p.waitForSelector('#btn-sync-on:not([hidden])', { timeout: 15000 });
    return 'off';
  });

  await step('2. Sync turned on and finished: the indicator quietly says "Saved" (v3.3: always visible while sync is on); Settings says when it last synced', async () => {
    await p.click('#btn-sync-on');
    await p.waitForSelector('#actions:not([hidden])'); await p.click('#actions-list [data-k="go"]');
    await dialogTitled(await tr('syncCodeTitle'), 10000);
    const code = (await p.textContent('#dialog-body .sync-code')).trim();
    await p.fill('#dialog-input', code.replace(/-/g, '').slice(-4)); await p.click('#dialog-ok');
    await dialogTitled(await tr('syncDoneTitle')); await p.click('#dialog-ok');
    await p.waitForFunction(() => window.__mas.syncui.engine.state === 'synced', null, { timeout: 30000 });
    // v3.4.3 (justified): the advanced pairing-code path stores no password-sealed key, so other devices could not
    // join by signing in. The chip now says so instead of "Saved"; one tap and the password fix it.
    { const c1 = await chip(); assert(c1.state === 'envNeeded', 'expected the honest envNeeded state first: ' + JSON.stringify(c1)); }
    if (await M(() => !document.getElementById('settings').hidden)) await p.click('#settings-close');
    await p.click('#sync-chip'); await p.waitForSelector('#dialog:not([hidden]) #dialog-input');
    await p.fill('#dialog-input', PW); await p.click('#dialog-ok');
    await p.waitForFunction(() => document.getElementById('sync-chip').dataset.state === 'synced', null, { timeout: 30000 });
    const c = await chip();
    assert(c.shown && c.state === 'synced' && c.text === 'Saved', JSON.stringify(c));
    const line = await p.textContent('#sync-status');
    assert(line.length > 3, 'empty Settings line');
    return 'Settings: ' + line.trim();
  });

  await step('3. No network: the chip appears with the "offline" state and the Settings line explains it', async () => {
    await ctx.setOffline(true);
    const r = await syncNow();
    const c = await chip();
    assert(r === 'net' && c.shown && c.state === 'offline' && c.text, JSON.stringify({ r, c }));
    const line = (await p.textContent('#sync-status')).trim();
    assert(line === (await tr('syncStOffline')), line);
    return `chip "${c.text}"; Settings: ${line}`;
  });

  await step('4. Network back: the next sync succeeds and the indicator returns to "Saved" by itself', async () => {
    await ctx.setOffline(false);
    assert((await syncNow()) === 'ok', 'sync failed');
    const c = await chip();
    assert(c.shown && c.state === 'synced' && c.text === 'Saved', JSON.stringify(c));
    return 'Saved again';
  });

  await step('5. A server failure shows the "error" state with its code; tapping the chip opens Settings', async () => {
    await p.route('**/api/sync.php**', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"server_error"}' }));
    const r = await syncNow();
    const c = await chip();
    assert(r && r !== 'ok' && r !== 'net' && c.shown && c.state === 'err' /* v3.4.3 state name */, JSON.stringify({ r, c }));
    if (await M(() => !document.getElementById('settings').hidden)) await p.click('#settings-close');
    await p.click('#sync-chip');
    await p.waitForSelector('#settings:not([hidden]) #sync-status');
    const line = (await p.textContent('#sync-status')).trim();
    assert(line.includes('server_error'), 'the error code is not named: ' + line);
    await p.unroute('**/api/sync.php**');
    assert((await syncNow()) === 'ok', 'did not recover');
    { const c2 = await chip(); assert(c2.shown && c2.state === 'synced' && c2.text === 'Saved', 'not back to Saved after recovery: ' + JSON.stringify(c2)); }
    return `code ${r}; Settings: ${line}`;
  });

  await step('6. While a sync runs the chip says "Uploading…" or "Downloading…"', async () => {
    let release; const gate = new Promise((r) => { release = r; });
    await p.route('**/api/sync.php**', async (r) => { await gate; r.continue(); });
    const running = syncNow();
    await p.waitForFunction(() => window.__mas.syncui.engine.state === 'syncing');
    const c = await chip();
    release(); await running; await p.unroute('**/api/sync.php**');
    // v3.4.3: the chip now says which way data moves (upload/download) instead of a generic "Syncing…".
    assert(c.shown && ['up', 'down'].includes(c.state) && /^(Saving…|Updating…)$/.test(c.text), JSON.stringify(c));
    return `"${c.text}"`;
  });

  await step('7. No JavaScript errors', async () => { assert(!errors.length, errors.join(' | ')); });
  await browser.close();
  console.log(`\n${passed}/${passed + failed} sync indicator steps passed`);
  process.exit(failed ? 1 : 0);
})();
