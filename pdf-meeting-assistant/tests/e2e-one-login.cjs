// v3.5.1 one website, one login, one password entry. The server runs with the DEFAULT configuration (no
// 'stay_signed_in' line, exactly like the live config.php written by an older version). Two independent browser
// profiles. Every time a password is asked (the sign-in screen shown, or a dialog with a password field) is counted
// in the page, so "exactly one password entry" is measured, not assumed.
// Usage: tests/run-local-port.sh L && BASE=http://127.0.0.1:83L0/ node tests/e2e-one-login.cjs
const { chromium, devices } = require('playwright');
const path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:8370/';
const FIX = path.join(__dirname, 'fixtures');
const PW = 'meeting-pass-2026';
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function step(name, fn) { try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 4).join(' / ')}`); failed++; } }

// counts, in the page, every moment a password is asked for: the sign-in screen appears, or a dialog with a password field
const COUNTER = () => {
  localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); localStorage.setItem('mas.autoSync', 'true'); localStorage.setItem('mas.lang', JSON.stringify('en'));
  window.__pw = { lock: 0, dialog: 0 };
  const seen = { lock: false, dialog: false };
  const check = () => {
    const l = document.getElementById('lock'), d = document.getElementById('dialog'), i = document.getElementById('dialog-input');
    const lockUp = !!(l && !l.hidden && !l.classList.contains('restoring') && !(document.getElementById('lock-password') || {}).disabled);   // the logo-only reopening screen asks nothing
    const pwDlg = !!(d && !d.hidden && i && !i.hidden && i.type === 'password');
    if (lockUp && !seen.lock) window.__pw.lock++;
    if (pwDlg && !seen.dialog) window.__pw.dialog++;
    seen.lock = lockUp; seen.dialog = pwDlg;
  };
  new MutationObserver(check).observe(document, { subtree: true, attributes: true, attributeFilter: ['hidden', 'disabled', 'type'], childList: true });
  document.addEventListener('DOMContentLoaded', check);
};

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const profile = async (preset, name) => {
    const ctx = await browser.newContext({ ...devices[preset] });
    await ctx.addInitScript(COUNTER);
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(name + ': ' + e.message));
    return { ctx, p };
  };
  const pw = (p) => p.evaluate(() => ({ ...window.__pw }));
  const ready = (p) => p.waitForFunction(() => window.__mas && (!document.getElementById('lock-submit').disabled || document.getElementById('lock').hidden), null, { timeout: 30000 });
  const typePassword = async (p) => { await p.fill('#lock-password', PW); await p.click('#lock-submit'); await p.waitForSelector('#lock', { state: 'hidden', timeout: 30000 }); };
  const waitFor = async (p, fn, arg, ms, label) => { try { await p.waitForFunction(fn, arg, { timeout: ms, polling: 200 }); } catch (_) { throw new Error('timed out: ' + label); } };
  const docs = (p) => p.evaluate(() => window.__mas.library.all.filter((d) => !d.binnedAt).map((d) => ({ id: d.id, title: d.title || d.name, folder: d.folder || '', remote: !!d.remote })));
  const synced = (p) => waitFor(p, () => { const e = window.__mas.syncui.engine; return e && e.enabled && !e.running && e.state === 'synced' && !window.__mas.library.dirty; }, null, 60000, 'synced');
  const importFile = async (p, file) => {
    const n0 = await p.evaluate(() => window.__mas.library.all.length);
    await p.setInputFiles('#file-input', path.join(FIX, file));
    await p.waitForFunction((n) => window.__mas.library.all.length > n, n0, { timeout: 60000 });
    await p.evaluate(() => { const b = document.getElementById('btn-new'); if (b && !b.hidden) b.click(); });
    await sleep(300);
  };
  let A, B;

  await step('1. Computer: open the site, type the password ONCE — library, encryption key and central library all open; nothing else asks', async () => {
    A = await profile('Desktop Chrome', 'A');
    await A.p.goto(BASE); await ready(A.p);
    const s = await A.p.evaluate(() => fetch('api/session.php').then((r) => r.json()));
    assert(s.staySignedIn === true && s.lockAfterMinutes === 0, 'default config keeps the device signed in: ' + JSON.stringify({ stay: s.staySignedIn, lock: s.lockAfterMinutes }));
    await typePassword(A.p);
    await waitFor(A.p, () => window.__mas.library.active && window.__mas.syncui.engine && window.__mas.syncui.engine.enabled, null, 30000, 'library open and connected');
    await importFile(A.p, 'khmer-textlayer.pdf');
    await importFile(A.p, 'docs/khmer-meeting.txt');
    await A.p.evaluate(() => window.__mas.library.x._setRec('SYNTHETIC-Folder', {}, 'synced'));
    const id = (await docs(A.p))[0].id;
    await A.p.evaluate((i) => window.__mas.library.x.moveDocs ? window.__mas.library.x.moveDocs([i], 'SYNTHETIC-Folder') : window.__mas.library._patch(i, { folder: 'SYNTHETIC-Folder' }), id);
    await synced(A.p);
    await sleep(2500);                                    // the moment a second prompt used to appear (1.2 s after unlock)
    const c = await pw(A.p);
    assert(c.lock === 1 && c.dialog === 0, 'password asked: ' + JSON.stringify(c));
    return `password entries: ${c.lock} (sign-in screen), password dialogs: ${c.dialog}; 2 documents and a folder saved to the account`;
  });

  await step('2. iPhone (new, empty profile): ONE password entry, then every document and the folder appear by themselves', async () => {
    B = await profile('iPhone 13', 'B');
    const t0 = Date.now();
    await B.p.goto(BASE); await ready(B.p);
    await typePassword(B.p);
    await waitFor(B.p, () => window.__mas.library.all.filter((d) => !d.binnedAt).length === 2 && window.__mas.library.x.tree().has('SYNTHETIC-Folder'), null, 60000, '2 documents + folder');
    const ms = Date.now() - t0;
    const got = await docs(B.p);
    assert(got.some((d) => d.folder === 'SYNTHETIC-Folder'), 'document inside the folder: ' + JSON.stringify(got));
    await sleep(2500);
    const c = await pw(B.p);
    assert(c.lock === 1 && c.dialog === 0, 'password asked: ' + JSON.stringify(c));
    return `${got.length} documents and the folder visible ${(ms / 1000).toFixed(1)} s after opening the site (incl. typing); password entries ${c.lock}, password dialogs ${c.dialog}`;
  });

  await step('3. The library looks like one ordinary library: no cloud marks or "cloud only" filter; the status says only Saving…/Saved/Offline/Connection problem', async () => {
    const r = await B.p.evaluate(() => ({ list: document.getElementById('lib-list').textContent, chips: document.getElementById('lib-chips').textContent, chip: document.getElementById('sync-chip-text').textContent, remote: window.__mas.library.all.filter((d) => d.remote).length }));
    assert(r.remote > 0, 'documents not downloaded yet exist (so the check is meaningful)');
    assert(!r.list.includes('☁') && !/cloud/i.test(r.list + r.chips), 'cloud wording in the library: ' + (r.list + r.chips).slice(0, 200));
    assert(['Saving…', 'Updating…', 'Saved', 'Offline', 'Connection problem'].includes(r.chip), 'chip: ' + r.chip);
    return `${r.remote} documents not downloaded yet look like the others; chip "${r.chip}"`;
  });

  await step('4. A document opens on the iPhone with no password asked (downloaded on demand)', async () => {
    const id = (await docs(B.p))[0].id;
    await B.p.evaluate((i) => window.__mas.library.open(i), id);
    await waitFor(B.p, (i) => window.__mas.state.doc && window.__mas.state.docId === i || (window.__mas.state.doc && !window.__mas.library.all.find((d) => d.id === i).remote), id, 60000, 'document open');
    const c = await pw(B.p);
    assert(c.lock === 1 && c.dialog === 0, 'password asked: ' + JSON.stringify(c));
    return 'opened; no password asked';
  });

  await step('5. Refresh, close and reopen, and an ended server session: still signed in, library open, no password', async () => {
    await B.p.reload(); await ready(B.p);
    await waitFor(B.p, () => document.getElementById('lock').hidden && window.__mas.library.active, null, 30000, 'open after refresh');
    assert((await pw(B.p)).lock === 0, 'sign-in screen after refresh');
    await B.p.close();
    B.p = await B.ctx.newPage(); B.p.on('pageerror', (e) => errors.push('B: ' + e.message));
    await B.p.goto(BASE); await ready(B.p);
    await waitFor(B.p, () => document.getElementById('lock').hidden && window.__mas.library.active, null, 30000, 'open after reopening');
    assert((await pw(B.p)).lock === 0, 'sign-in screen after reopening');
    // the browser closed for a long time: the server session (PHP session cookie) is gone; the remembered device resumes
    const kept = (await B.ctx.cookies()).filter((k) => k.name !== 'PHPSESSID');
    await B.ctx.clearCookies(); await B.ctx.addCookies(kept);
    await B.p.reload(); await ready(B.p);
    await waitFor(B.p, () => document.getElementById('lock').hidden && window.__mas.library.active && window.__mas.library.all.filter((d) => !d.binnedAt).length === 2, null, 30000, 'open after the session ended');
    const s = await B.p.evaluate(() => window.__mas.state.session);
    const c = await pw(B.p);
    assert(s.authenticated && c.lock === 0 && c.dialog === 0, JSON.stringify({ auth: s.authenticated, c }));
    return 'refresh, reopen and an ended server session: signed in each time, 0 passwords';
  });

  await step('6. Losing the internet for a moment does not sign out', async () => {
    await B.ctx.setOffline(true);
    await sleep(4000);
    const r = await B.p.evaluate(() => ({ locked: !document.getElementById('lock').hidden, chip: document.getElementById('sync-chip-text').textContent }));
    await B.ctx.setOffline(false);
    await waitFor(B.p, () => document.getElementById('sync-chip-text').textContent === 'Saved', null, 30000, 'Saved again');
    assert(!r.locked && (await pw(B.p)).lock === 0, JSON.stringify(r));
    return `offline: still open, chip "${r.chip}"; back online: "Saved"`;
  });

  await step('7. A document added on the computer appears on the iPhone by itself', async () => {
    const t0 = Date.now();
    await importFile(A.p, 'docs/photo-1.jpg');
    await waitFor(B.p, () => window.__mas.library.all.filter((d) => !d.binnedAt).length === 3, null, 60000, 'third document on B');
    return `appeared on the iPhone ${((Date.now() - t0) / 1000).toFixed(1)} s after it was added`;
  });

  await step('8. Sign out locks the app: key removed from the device, refresh asks for the password, the library API refuses', async () => {
    await B.p.evaluate(() => document.getElementById('btn-logout').click());
    await waitFor(B.p, () => !document.getElementById('lock').hidden && !window.__mas.library.active, null, 30000, 'locked after sign-out');
    const cache = await B.p.evaluate(() => new Promise((res) => { const q = indexedDB.open('mas-vault'); q.onsuccess = () => { try { const g = q.result.transaction('meta').objectStore('meta').get('cache'); g.onsuccess = () => res(!!g.result); g.onerror = () => res('err'); } catch (e) { res('n/a:' + e.message); } }; q.onerror = () => res('err'); }));
    await B.p.reload(); await ready(B.p);
    const locked = await B.p.evaluate(() => !document.getElementById('lock').hidden && !window.__mas.library.active);
    const api = await B.p.evaluate(() => fetch('api/sync.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': window.__mas.state.session.csrf }, body: JSON.stringify({ a: 'head' }) }).then((x) => x.status));
    assert(cache === false && locked && (api === 401 || api === 403), JSON.stringify({ cache, locked, api }));
    return `saved key on the device: none; after refresh: sign-in screen; library API: ${api}`;
  });

  await step('9. Signing in again (one password) brings the whole library back', async () => {
    await typePassword(B.p);
    await waitFor(B.p, () => window.__mas.library.active && window.__mas.library.all.filter((d) => !d.binnedAt).length === 3, null, 60000, 'library after signing in again');
    await sleep(2500);
    const c = await pw(B.p);
    assert(c.lock === 1 && c.dialog === 0, JSON.stringify(c));
    return `3 documents back; password entries ${c.lock}, dialogs ${c.dialog}`;
  });

  await step('10. Without signing in, nothing is reachable: no session, private files', async () => {
    const anon = await browser.newContext(); const r = anon.request;
    const s1 = (await r.post(BASE + 'api/sync.php', { data: { a: 'head' }, headers: { 'Content-Type': 'application/json' } })).status();
    const s2 = (await r.get(BASE + 'storage/sync/index.sqlite')).status(), s3 = (await r.get(BASE + 'app/config.sample.php')).status();
    await anon.close();
    assert((s1 === 401 || s1 === 403) && s2 >= 400 && s3 >= 400, JSON.stringify({ s1, s2, s3 }));
    return `library API ${s1}; storage/ ${s2}; app/ ${s3}`;
  });

  if (errors.length) { console.log('page errors: ' + errors.slice(0, 3).join(' | ')); failed++; }
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
