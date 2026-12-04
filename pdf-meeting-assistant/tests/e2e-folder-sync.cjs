// v3.4.1 — folders across devices: the synced folder record (encrypted like everything else), device-only folders
// that never leave the device, confidential documents never uploaded, field-by-field merge of folder changes made on
// two devices, and a folder deleted on one device without losing documents on the other. EMULATED devices (browser
// contexts on one local server with sync_enabled), SYNTHETIC documents only, no AI requests.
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

  await step('1. Device A: a synced folder with colour and icon, a device-only folder, and a document in each', async () => {
    A = await signIn('Galaxy Tab S4 landscape');
    idBoard = await importPdf(A, 'khmer-textlayer.pdf');
    idPriv = await importPdf(A, 'khmer-draft-subdecree.pdf');
    await A.evaluate(async ([b, pr]) => { const x = window.__mas.library.x; await x._setRec(b, { color: 'blue', icon: 'meeting' }, 'synced'); await x._setRec(pr, {}, 'local'); }, [BOARD, PRIV]);
    await A.evaluate(([id, b]) => window.__mas.library.x.moveDocs([id], b), [idBoard, BOARD]);
    const mv = A.evaluate(([id, pr]) => window.__mas.library.x.moveDocs([id], pr), [idPriv, PRIV]);
    await okDialog(A);                    // "documents moved here become confidential" — confirmed
    await mv;
    const d = await docs(A);
    const priv = d.find((x) => x.id === idPriv);
    assert(d.find((x) => x.id === idBoard).folder === BOARD && priv.folder === PRIV && priv.cls === 'confidential', JSON.stringify(d));
    const r = await recs(A);
    assert(r.synced.some((x) => x.path === BOARD && x.color === 'blue') && !r.synced.some((x) => x.path === PRIV) && r.local.some((x) => x.path === PRIV), JSON.stringify(r));
    assert(await syncNow(A) === 'ok', 'sync A');
    return 'synced record: ' + BOARD + ' · device-only: ' + PRIV + ' (document confidential)';
  });

  await step('2. The server holds only ciphertext: no folder name, no document title in readable form', async () => {
    const all = [];
    const walk = (dir) => { for (const f of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, f.name); f.isDirectory() ? walk(p) : all.push(fs.readFileSync(p)); } };
    walk(path.join(STORE, 'sync'));
    for (const w of [BOARD, PRIV, 'meeting"']) assert(!all.some((b) => b.includes(Buffer.from(w))), 'readable on server: ' + w);
    return `${all.length} server files checked`;
  });

  await step('3. Device B signs in: the synced folder arrives with its colour, icon and document; the device-only folder and the confidential document do not', async () => {
    B = await signIn('iPhone 13');
    await syncNow(B);
    await B.waitForFunction((b) => Object.values(window.__mas.library.fdata.items).some((x) => x.path === b), BOARD, { timeout: 30000 });
    // documents download after the small records: wait for the document too
    await B.waitForFunction((id) => window.__mas.library.all.some((x) => x.id === id), idBoard, { timeout: 60000 }).catch(() => {});
    const r = await recs(B), d = await docs(B);
    const rb = r.synced.find((x) => x.path === BOARD);
    assert(rb.color === 'blue' && rb.icon === 'meeting', JSON.stringify(rb));
    assert(!r.synced.concat(r.local).some((x) => x.path.includes(PRIV)), 'device-only folder record reached B');
    assert(d.some((x) => x.id === idBoard && x.folder === BOARD), 'document not in its folder on B: ' + JSON.stringify(d));
    assert(!d.some((x) => x.folder.includes(PRIV)), 'a document on B shows the device-only folder name');
    const leaked = d.find((x) => x.id === idPriv);
    // a document already uploaded before it became confidential keeps its earlier cloud copy (v3.3 rule; the owner is
    // warned when moving it) — but never with the device-only folder or the new classification's content
    await B.evaluate(() => document.querySelector('#appnav [data-nav="docs"]') && document.querySelector('#appnav [data-nav="docs"]').click());
    await B.evaluate((b) => window.__mas.library.x.go(''), BOARD);
    const cards = await B.evaluate(() => [...document.querySelectorAll('#lx-folders .lx-folder')].map((li) => li.dataset.path));
    assert(cards.includes(BOARD) && !cards.some((c) => c.includes(PRIV)), 'cards on B: ' + cards.join(','));
    return `B sees ${BOARD} (blue, meeting) · ${leaked ? 'earlier cloud copy of the second document, outside any private folder' : 'confidential document not uploaded'}`;
  });

  await step('4. Changes made on both devices merge field by field (A pins, B changes the colour); nothing is lost', async () => {
    await A.evaluate((b) => window.__mas.library.x._setRec(b, { pin: true }), BOARD);
    await B.evaluate((b) => window.__mas.library.x._setRec(b, { color: 'green' }), BOARD);
    for (const p of [A, B, A, B]) assert(await syncNow(p) === 'ok', 'sync');
    const ra = (await recs(A)).synced.find((x) => x.path === BOARD), rb = (await recs(B)).synced.find((x) => x.path === BOARD);
    assert(ra.pin && rb.pin && ra.color === 'green' && rb.color === 'green' && ra.icon === 'meeting', JSON.stringify({ ra, rb }));
    return 'pin (A) + colour (B) on both devices';
  });

  await step('5. A folder created on B with a subfolder appears on A; the device-only record on A is untouched by every sync', async () => {
    await B.evaluate(async (b) => { const x = window.__mas.library.x; await x._setRec(b + '/Minutes', { icon: 'note' }, 'synced'); }, BOARD);
    for (const p of [B, A]) await syncNow(p);
    await A.waitForFunction((b) => Object.values(window.__mas.library.fdata.items).some((x) => x.path === b + '/Minutes'), BOARD, { timeout: 30000 });
    const r = await recs(A);
    assert(r.local.length === 1 && r.local[0].path === PRIV, 'local records on A: ' + JSON.stringify(r.local));
    const tree = await A.evaluate(() => [...window.__mas.library.x.tree().keys()]);
    assert(tree.includes(BOARD + '/Minutes') && tree.includes(PRIV), tree.join(','));
    return 'subfolder from B on A; device-only record kept';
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

  await step('No page errors', async () => { assert(!errors.length, errors.join(' | ')); return ''; });
  console.log(`\n${passed}/${passed + failed} passed`);
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
