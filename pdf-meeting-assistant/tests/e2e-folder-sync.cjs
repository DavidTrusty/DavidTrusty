// v3.4.1/v3.4.2 — folders across devices and "stay signed in". v3.4.2 owner decision (7 December 2026): every
// document and folder syncs (confidential included, still encrypted; folders a v3.4.1 device kept locally join the
// synced records), and each device stays signed in after the first sign-in. Also: field-by-field merge of folder
// changes, a folder deleted on one device without losing documents, the server holding ciphertext only, and signing
// out / "sign out everywhere" still ending a remembered device. EMULATED devices (browser contexts on one local server
// with sync_enabled), SYNTHETIC documents only, no AI requests.
// Usage: tests/run-local-port.sh L && BASE=http://127.0.0.1:83L0/ STORE=/tmp/mas-lane-L node tests/e2e-folder-sync.cjs
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:8370/';
const STORE = process.env.STORE || '/tmp/mas-lane-7';
const FIX = path.join(__dirname, 'fixtures');
const PW = 'meeting-pass-2026';
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 4).join(' / ')}`); failed++; } }

const BOARD = 'SYNTHETIC-Board';
const PRIV = 'SYNTHETIC-PrivateHR';

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const signIn = async (preset) => {
    const ctx = await browser.newContext({ ...devices[preset] });
    await ctx.addInitScript(() => { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); localStorage.setItem('mas.autoSync', 'true'); localStorage.setItem('mas.lang', JSON.stringify('en')); });
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(preset + ': ' + e.message));
    await p.goto(BASE);
    await p.waitForFunction(() => window.__mas && !document.getElementById('lock-submit').disabled, null, { timeout: 30000 });
    await p.fill('#lock-password', PW); await p.click('#lock-submit'); await p.waitForSelector('#lock', { state: 'hidden' });
    await p.waitForFunction(() => window.__mas.state.lastAutoSync, null, { timeout: 30000 });
    return p;
  };
  const syncNow = (p) => p.evaluate(async () => {
    const e = window.__mas.syncui.engine; const idle = async () => { while (e.running) { try { await e.running; } catch (_) {} await new Promise((r) => setTimeout(r, 50)); } };
    await window.__mas.library.flush(); await idle();
    try { await e.sync(); await idle(); return 'ok'; } catch (x) { return x.code || String(x); }
  });
  const recs = (p) => p.evaluate(() => ({ synced: Object.values(window.__mas.library.fdata.items), local: Object.values(window.__mas.library.flocal.items) }));
  const docs = (p) => p.evaluate(() => window.__mas.library.all.map((d) => ({ id: d.id, title: d.title, folder: d.folder || '', cls: d.classification || 'normal', binned: !!d.binnedAt })));
  const importPdf = async (p, file) => {
    const n0 = await p.evaluate(() => window.__mas.library.all.length);
    await p.setInputFiles('#file-input', path.join(FIX, file));
    await p.waitForFunction((n) => window.__mas.library.all.length > n && window.__mas.state.doc && window.__mas.state.doc.libId, n0, { timeout: 60000 });
    const id = await p.evaluate(() => window.__mas.state.doc.libId);
    await p.evaluate(() => document.getElementById('btn-new').click());
    return id;
  };
  const okDialog = async (p) => { await p.waitForSelector('#dialog:not([hidden])'); await p.click('#dialog-ok'); await p.waitForSelector('#dialog', { state: 'hidden' }); };
  let A, B, idBoard, idPriv;

  await step('1. Device A: a folder with colour and icon, a folder left "on this device only" by v3.4.1 (joins the synced folders), and a confidential document in it', async () => {
    A = await signIn('Galaxy Tab S4 landscape');
    idBoard = await importPdf(A, 'khmer-textlayer.pdf');
    idPriv = await importPdf(A, 'khmer-draft-subdecree.pdf');
    await A.evaluate(async ([b, pr]) => {
      const L = window.__mas.library, x = L.x;
      await x._setRec(b, { color: 'blue', icon: 'meeting' }, 'synced');
      await L.vault.kvSet('folders:local', { v: 1, items: { f9a1b2c3: { path: pr, color: 'red', icon: 'lock' } } });   // as v3.4.1 left it
      await L.loadFolders();
    }, [BOARD, PRIV]);
    await A.evaluate(([id, b]) => window.__mas.library.x.moveDocs([id], b), [idBoard, BOARD]);
    await A.evaluate(([id, pr]) => window.__mas.library.x.moveDocs([id], pr), [idPriv, PRIV]);   // no confidentiality question any more
    await A.evaluate((id) => window.__mas.library._patch(id, { classification: 'confidential' }), idPriv);
    const d = await docs(A);
    const priv = d.find((x) => x.id === idPriv);
    assert(d.find((x) => x.id === idBoard).folder === BOARD && priv.folder === PRIV && priv.cls === 'confidential', JSON.stringify(d));
    const r = await recs(A);
    assert(r.synced.some((x) => x.path === BOARD && x.color === 'blue') && r.synced.some((x) => x.path === PRIV && x.color === 'red') && !r.local.length, JSON.stringify(r));
    assert(await syncNow(A) === 'ok', 'sync A');
    return 'synced records: ' + BOARD + ', ' + PRIV + ' (migrated) · confidential document filed in ' + PRIV;
  });

  await step('2. The server holds only ciphertext: no folder name, no document title in readable form', async () => {
    const all = [];
    const walk = (dir) => { for (const f of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, f.name); f.isDirectory() ? walk(p) : all.push(fs.readFileSync(p)); } };
    walk(path.join(STORE, 'sync'));
    for (const w of [BOARD, PRIV, 'meeting"']) assert(!all.some((b) => b.includes(Buffer.from(w))), 'readable on server: ' + w);
    return `${all.length} server files checked`;
  });

  await step('3. Device B signs in: both folders arrive with colour and icon, and both documents — the confidential one too, still labelled confidential', async () => {
    B = await signIn('iPhone 13');
    await syncNow(B);
    await B.waitForFunction((b) => Object.values(window.__mas.library.fdata.items).some((x) => x.path === b), BOARD, { timeout: 30000 });
    // documents download after the small records: wait for both
    await B.waitForFunction((ids) => ids.every((id) => window.__mas.library.all.some((x) => x.id === id)), [idBoard, idPriv], { timeout: 60000 }).catch(() => {});
    const r = await recs(B), d = await docs(B);
    const rb = r.synced.find((x) => x.path === BOARD), rp = r.synced.find((x) => x.path === PRIV);
    assert(rb && rb.color === 'blue' && rb.icon === 'meeting', JSON.stringify(rb));
    assert(rp && rp.color === 'red' && rp.icon === 'lock', 'migrated folder on B: ' + JSON.stringify(rp));
    assert(d.some((x) => x.id === idBoard && x.folder === BOARD), 'document not in its folder on B: ' + JSON.stringify(d));
    const pv = d.find((x) => x.id === idPriv);
    assert(pv && pv.folder === PRIV && pv.cls === 'confidential', 'confidential document on B: ' + JSON.stringify(pv));
    await B.evaluate(() => document.querySelector('#appnav [data-nav="docs"]') && document.querySelector('#appnav [data-nav="docs"]').click());
    await B.evaluate(() => window.__mas.library.x.go(''));
    const cards = await B.evaluate(() => [...document.querySelectorAll('#lx-folders .lx-folder')].map((li) => li.dataset.path));
    assert(cards.includes(BOARD) && cards.includes(PRIV), 'cards on B: ' + cards.join(','));
    return `B sees ${BOARD} and ${PRIV}; confidential document arrived (label kept)`;
  });

  await step('4. Changes made on both devices merge field by field (A pins, B changes the colour); nothing is lost', async () => {
    await A.evaluate((b) => window.__mas.library.x._setRec(b, { pin: true }), BOARD);
    await B.evaluate((b) => window.__mas.library.x._setRec(b, { color: 'green' }), BOARD);
    for (const p of [A, B, A, B]) assert(await syncNow(p) === 'ok', 'sync');
    const ra = (await recs(A)).synced.find((x) => x.path === BOARD), rb = (await recs(B)).synced.find((x) => x.path === BOARD);
    assert(ra.pin && rb.pin && ra.color === 'green' && rb.color === 'green' && ra.icon === 'meeting', JSON.stringify({ ra, rb }));
    return 'pin (A) + colour (B) on both devices';
  });

  await step('5. A folder created on B with a subfolder appears on A; every folder record is synced (none left on one device)', async () => {
    await B.evaluate(async (b) => { const x = window.__mas.library.x; await x._setRec(b + '/Minutes', { icon: 'note' }, 'synced'); }, BOARD);
    for (const p of [B, A]) await syncNow(p);
    await A.waitForFunction((b) => Object.values(window.__mas.library.fdata.items).some((x) => x.path === b + '/Minutes'), BOARD, { timeout: 30000 });
    const r = await recs(A);
    assert(!r.local.length, 'local records on A: ' + JSON.stringify(r.local));
    const tree = await A.evaluate(() => [...window.__mas.library.x.tree().keys()]);
    assert(tree.includes(BOARD + '/Minutes') && tree.includes(PRIV), tree.join(','));
    return 'subfolder from B on A; no device-only records';
  });

  await step('6. Deleting a folder on A moves its documents to the bin there and on B; restoring brings them back', async () => {
    const del = A.evaluate((b) => window.__mas.library.x.deleteFolder(b), BOARD);
    await okDialog(A);
    await del;
    let d = await docs(A);
    assert(d.find((x) => x.id === idBoard).binned, 'not binned on A');
    for (const p of [A, B]) await syncNow(p);
    await B.waitForFunction((id) => { const x = window.__mas.library.all.find((y) => y.id === id); return x && x.binnedAt; }, idBoard, { timeout: 30000 });
    // restore on B (the bin keeps the folder); it syncs back to A
    await B.evaluate((id) => window.__mas.library._patch(id, { binnedAt: 0 }), idBoard);   // the bin's own Restore action
    for (const p of [B, A]) await syncNow(p);
    await A.waitForFunction((id) => { const x = window.__mas.library.all.find((y) => y.id === id); return x && !x.binnedAt; }, idBoard, { timeout: 30000 });
    d = await docs(A);
    return 'binned on both, restored into ' + (d.find((x) => x.id === idBoard).folder || 'top level');
  });

  // ------------------------------------------------------------------ v3.4.2 stay signed in
  const devFiles = () => fs.readdirSync(STORE).filter((f) => /^devices_[0-9a-f]{64}\.json$/.test(f));
  const isUnlocked = (p) => p.evaluate(() => document.getElementById('lock').hidden && !!window.__mas.library.active);
  const reopen = async (p) => {      // the app opened again: no password typed
    await p.reload();
    await p.waitForFunction(() => window.__mas && (document.getElementById('lock').hidden || !document.getElementById('lock-submit').disabled), null, { timeout: 30000 });
    await p.waitForTimeout(800);
    return isUnlocked(p);
  };

  await step('7. Browser closed and reopened on A (session cookie gone): the app opens signed in and unlocked, with no password', async () => {
    const ctx = A.context();
    const all = await ctx.cookies();
    assert(all.some((c) => c.name === 'masdev' && c.httpOnly && c.sameSite === 'Strict' && c.expires > Date.now() / 1000 + 300 * 86400), 'device cookie: ' + JSON.stringify(all.map((c) => [c.name, c.httpOnly, c.sameSite, Math.round(c.expires)])));
    assert(devFiles().length === 2, 'device records on the server: ' + devFiles().length);
    const tok = all.find((c) => c.name === 'masdev').value;
    const onServer = fs.readFileSync(path.join(STORE, devFiles()[0]), 'utf8') + fs.readFileSync(path.join(STORE, devFiles()[1]), 'utf8');
    assert(!onServer.includes(tok), 'the server stores the device token itself');
    await ctx.clearCookies();
    await ctx.addCookies(all.filter((c) => c.name === 'masdev'));
    assert(await reopen(A), 'A asked for the password');
    assert(await syncNow(A) === 'ok', 'sync after reopening');
    return 'unlocked without password; server keeps only a hash of the token';
  });

  await step('8. The server session ends while the app is open (idle limit): the next sync starts a new session by itself', async () => {
    const sess = path.join(STORE, 'sessions');
    for (const f of fs.readdirSync(sess)) fs.unlinkSync(path.join(sess, f));
    await A.evaluate((b) => window.__mas.library.x._setRec(b, { fav: true }), BOARD);
    assert(await syncNow(A) === 'ok', 'sync after the session ended');
    await syncNow(B);
    await B.waitForFunction((b) => { const x = Object.values(window.__mas.library.fdata.items).find((y) => y.path === b); return x && x.fav; }, BOARD, { timeout: 30000 });
    assert(await isUnlocked(A) && await isUnlocked(B), 'a device locked');
    return 'both devices kept working; change reached B';
  });

  await step('9. Signing out on B forgets that device (password asked again there); A stays signed in', async () => {
    await B.evaluate(() => document.getElementById('btn-logout').click());
    await B.waitForSelector('#lock:not([hidden])', { timeout: 20000 });
    assert(!(await B.context().cookies()).some((c) => c.name === 'masdev'), 'device cookie kept on B');
    assert(devFiles().length === 1, 'device records: ' + devFiles().length);
    assert(!(await reopen(B)), 'B opened without a password after signing out');
    assert(await reopen(A), 'A was signed out');
    return 'B locked; A unlocked';
  });

  await step('10. "Sign out everywhere" on A ends B (signed in again) but not A', async () => {
    await B.fill('#lock-password', PW); await B.click('#lock-submit'); await B.waitForSelector('#lock', { state: 'hidden' });
    assert(devFiles().length === 2, 'B not remembered after signing in: ' + devFiles().length);
    const r = await A.evaluate(async (pw) => {
      const s = await (await fetch('api/session.php', { credentials: 'same-origin' })).json();
      const res = await fetch('api/security.php', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf }, body: JSON.stringify({ a: 'revoke-others', password: pw }) });
      return res.status;
    }, PW);
    assert(r === 200, 'revoke-others status ' + r);
    assert(!(await reopen(B)), 'B still signed in after "sign out everywhere"');
    assert(await reopen(A), 'A was signed out by its own "sign out everywhere"');
    return 'B asked for the password; A unlocked';
  });

  await step('No page errors', async () => { assert(!errors.length, errors.join(' | ')); return ''; });
  console.log(`\n${passed}/${passed + failed} passed`);
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
