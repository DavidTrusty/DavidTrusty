// v3.5 central library — REAL migration of a library made by an OLDER version (v3.4.1, the version live on
// chandyhack.com on 7 Dec 2026) with cloud sync OFF, then two independent browser profiles on the central library.
// SYNTHETIC documents only; local servers only.
//
//  1. v3.4.1 server (sync off): profile A builds 6 documents, a folder, a moved document, an annotation, a calendar
//     event, a task and a draft — exactly as an owner's computer would hold them before v3.5.
//  2. The SAME browser profile (same IndexedDB) is upgraded to v3.5 on the same address. During the first upload the
//     network drops and the tab is closed (interrupted migration); reopening resumes it. Nothing local is lost.
//  3. The migration report says every document is in the central library and was checked on the server.
//  4. A completely EMPTY profile B (iPhone 13 emulation) signs in: names and folders appear from the server first,
//     files download when opened, and each file's SHA-256 equals the original.
//  5. New document A → B (latency measured), folder B → A, rename and move both ways, simultaneous rename.
//  6. A third empty profile cannot delete anything; sign out / sign in restores the library; requests without a
//     session, or with a forged device token, are refused; private storage is not served.
// Pass = the documents themselves are present and byte-identical on the other profile — not a chip or HTTP 200.
// Usage: node tests/e2e-central-legacy.cjs   (OLD_CODE=<checkout of v3.4.1>/pdf-meeting-assistant to use your own)
const { chromium, devices } = require('playwright');
const { spawn, execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const NEW_CODE = path.join(__dirname, '..');
// the v3.4.1 release (commit 761bdfc, the version live on 7 Dec 2026), checked out next to this one if not given
let OLD_CODE = process.env.OLD_CODE;
if (!OLD_CODE) {
  const dir = path.join(os.tmpdir(), 'cd-v341');
  OLD_CODE = path.join(dir, 'pdf-meeting-assistant');
  if (!fs.existsSync(path.join(OLD_CODE, 'app/bootstrap.php'))) {
    // the test runner copies tests into a snapshot that is not a git checkout; its dist/archive is a link back into
    // the real checkout, so that link finds the repository
    const repos = [path.join(NEW_CODE, '..'), process.cwd()];
    try { repos.push(path.dirname(fs.realpathSync(path.join(NEW_CODE, 'dist/archive')))); } catch (_) { /* no link */ }
    const repo = repos.find((d) => { try { execFileSync('git', ['cat-file', '-e', '761bdfc^{commit}'], { cwd: d, stdio: 'ignore' }); return true; } catch (_) { return false; } });
    if (!repo) throw new Error('v3.4.1 code not found: set OLD_CODE to a checkout of commit 761bdfc');
    execFileSync('git', ['worktree', 'add', '-f', '--detach', dir, '761bdfc'], { cwd: repo, stdio: 'ignore' });
  }
  // same composer.lock; a link left by an earlier run may point into a test snapshot that no longer exists: re-link
  const ven = path.join(OLD_CODE, 'app/vendor');
  if (!fs.existsSync(ven)) { try { fs.unlinkSync(ven); } catch (_) { /* no link */ } fs.symlinkSync(path.join(NEW_CODE, 'app/vendor'), ven); }
}
const PORT = Number(process.env.PORT || 8396), MOCK = PORT + 1000;
const BASE = `http://127.0.0.1:${PORT}/`;
const STORE = process.env.STORE || '/tmp/mas-legacy';
const FIX = path.join(__dirname, 'fixtures');
const PW = 'meeting-pass-2026';
const FILES = ['khmer-textlayer.pdf', 'khmer-draft-subdecree.pdf', 'khmer-long.pdf', 'docs/khmer-meeting.docx', 'docs/photo-1.jpg', 'docs/khmer-meeting.txt'];
const FOLDER = 'SYNTHETIC-Ministry';
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function step(name, fn) { try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 4).join(' / ')}`); failed++; } }
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// ---------------------------------------------------------------- servers (old and new code on the SAME address)
let php = null, mock = null;
async function serve(code, extra = {}) {
  if (php) { php.kill('SIGTERM'); await new Promise((r) => php.once('exit', r)); php = null; }
  const cfg = { force_https: false, storage_dir: STORE, anthropic_api_key: 'sk-test-mock', setup_key: 'setupkey-123456', lock_after_minutes: 10, ...extra };
  const env = { ...process.env, APP_ENV: 'test', APP_TEST_ANTHROPIC_BASE_URL: `http://127.0.0.1:${MOCK}`, APP_TEST_CONFIG: JSON.stringify(cfg) };
  if (!fs.existsSync(path.join(STORE, '.pw-set'))) { execFileSync('php', ['-r', `require "app/bootstrap.php"; Auth::setPassword("${PW}");`], { cwd: code, env }); fs.writeFileSync(path.join(STORE, '.pw-set'), '1'); }
  php = spawn('php', ['-S', `127.0.0.1:${PORT}`, '-t', 'public', 'tests/router.php'], { cwd: code, env, stdio: ['ignore', 'ignore', fs.openSync(path.join(STORE, 'php.log'), 'a')] });
  for (let i = 0; i < 200; i++) { try { const r = await fetch(BASE + 'api/session.php'); if (r.ok) return (await r.json()).version; } catch (_) { /* starting */ } await sleep(50); }
  throw new Error('server did not start');
}

(async () => {
  assert(OLD_CODE && fs.existsSync(path.join(OLD_CODE, 'app/bootstrap.php')), 'OLD_CODE must point at a v3.4.1 checkout');
  fs.rmSync(STORE, { recursive: true, force: true }); fs.mkdirSync(STORE, { recursive: true });
  mock = spawn('node', [path.join(__dirname, 'mock-anthropic.mjs'), String(MOCK), path.join(STORE, 'mock.json')], { stdio: 'ignore' });
  const browser = await chromium.launch();
  const profA = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-profA-'));
  const errors = [];
  const init = () => { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); localStorage.setItem('mas.autoSync', 'true'); localStorage.setItem('mas.lang', JSON.stringify('en')); };
  let ctxA = await chromium.launchPersistentContext(profA, { ...devices['Desktop Chrome'] });
  await ctxA.addInitScript(init);
  let A = ctxA.pages()[0] || await ctxA.newPage(); A.on('pageerror', (e) => errors.push('A: ' + e.message));
  const newProfile = async (preset, name) => {
    const ctx = await browser.newContext({ ...devices[preset] }); await ctx.addInitScript(init);
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(name + ': ' + e.message)); p.ctx = ctx; return p;
  };
  const signIn = async (p) => {
    await p.goto(BASE);
    await p.waitForFunction(() => window.__mas && (!document.getElementById('lock-submit').disabled || document.getElementById('lock').hidden), null, { timeout: 30000 });
    if (await p.evaluate(() => !document.getElementById('lock').hidden)) { await p.fill('#lock-password', PW); await p.click('#lock-submit'); await p.waitForSelector('#lock', { state: 'hidden' }); return 'typed'; }
    return 'remembered';
  };
  const live = (p) => p.evaluate(() => (window.__mas.library.all || []).filter((d) => !d.binnedAt).map((d) => ({ id: d.id, title: d.title, folder: d.folder || '', remote: !!d.remote, createdAt: d.createdAt, origName: d.origName || '' })));
  const waitFor = async (p, fn, arg, ms = 60000, label = '') => { try { await p.waitForFunction(fn, arg, { timeout: ms, polling: 100 }); } catch (_) { throw new Error('timed out: ' + label); } };
  const fileHashes = (p, download) => p.evaluate(async (dl) => {
    const m = window.__mas, out = {};
    for (const d of m.library.all.filter((x) => !x.binnedAt)) {
      if (d.remote) { if (!dl) continue; await m.syncui.download(d.id); }
      const { files } = await m.library.vault.loadFiles(d.id);
      const f = files.find((x) => x.role === 'file') || files[0];
      const buf = await (f.blob || new Blob([f.data])).arrayBuffer();
      out[d.id] = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buf)), (b) => b.toString(16).padStart(2, '0')).join('');
    }
    return out;
  }, download);
  const importFile = async (p, file) => {
    const n0 = await p.evaluate(() => window.__mas.library.all.length);
    await p.setInputFiles('#file-input', path.join(FIX, file));
    await p.waitForFunction((n) => window.__mas.library.all.length > n, n0, { timeout: 60000 });
    await p.evaluate(() => { const b = document.getElementById('btn-new'); if (b && !b.hidden) b.click(); });
    await sleep(300);
  };
  const fixtureSha = Object.fromEntries(FILES.map((f) => [path.basename(f), sha(fs.readFileSync(path.join(FIX, f)))]));
  let before = [], hA0 = {}, stateA = null, annId = '';

  await step('1. v3.4.1 with cloud sync OFF: 6 documents, a folder (one document moved in), an annotation, a calendar event, a task and a draft', async () => {
    const v = await serve(OLD_CODE, { sync_enabled: false });
    assert(v === '3.4.1', 'old server version ' + v);
    await signIn(A);
    assert(await A.evaluate(() => window.__mas.library.enable()), 'library enable');
    for (const f of FILES) await importFile(A, f);
    before = await live(A);
    assert(before.length === 6, 'documents: ' + before.length);
    annId = before[2].id;
    await A.evaluate(async ([f, id, ann]) => {
      const m = window.__mas;
      await m.library.x._setRec(f, { color: 'blue' }, 'synced');
      await m.library.x.moveDocs([id], f);
      await m.library.vault.saveState(ann, { pageCount: 3, marks: 2, notePen: [{ page: 0, text: 'SYNTHETIC handwritten note', pts: [[10, 10], [40, 30]] }] }, { marks: 2 });
      m.calendar.upsert({ title: 'SYNTHETIC Weekly meeting', date: '2027-02-01', start: '09:00', category: 'meeting' });
      await m.work.load(); await m.work.saveTask({ title: 'SYNTHETIC Reply to letter', due: '2027-02-02' });
      await m.writer.load(); await m.writer.putDraft({ title: 'SYNTHETIC Report draft', kind: 'report', text: 'Draft body for the migration test.' });
      await m.library.flush();
    }, [FOLDER, before[0].id, annId]);
    hA0 = await fileHashes(A, false);
    stateA = await A.evaluate((id) => window.__mas.library.vault.loadState(id), annId);
    const sameAsOriginal = before.filter((d) => Object.values(fixtureSha).includes(hA0[d.id])).length;
    return `v${v}; 6 documents (PDF ×3, Word, photo, text) stored by v3.4.1; ${sameAsOriginal}/6 stored byte-identical to the original files`;
  });

  let migrateMs = 0;
  await step('2. Upgrade the same profile to v3.5 (IndexedDB kept); the first upload is interrupted (network drops, tab closed) and resumes on reopening', async () => {
    await A.close();
    const v = await serve(NEW_CODE);                        // central library is on by default
    // the new code's own version (was a fixed '3.5.0'; v3.5.1 keeps the same check against app/bootstrap.php)
    const want = (fs.readFileSync(path.join(NEW_CODE, 'app/bootstrap.php'), 'utf8').match(/APP_VERSION = '([^']+)'/) || [])[1];
    assert(v === want && v !== '3.4.1', 'new server version ' + v);
    A = await ctxA.newPage(); A.on('pageerror', (e) => errors.push('A: ' + e.message));
    // the "Update" button swaps the cached app for the new one; here: drop the old service worker + cache (NOT IndexedDB)
    await A.goto(BASE + 'api/ping.php');
    await A.evaluate(async () => { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); for (const k of await caches.keys()) await caches.delete(k); });
    let puts = 0, cut = false;
    await A.route('**/api/sync.php', (r) => {
      const a = (() => { try { return JSON.parse(r.request().postData() || '{}').a; } catch (_) { return ''; } })();
      if (a === 'piece-put' && ++puts > 3) cut = true;
      return cut ? r.abort('internetdisconnected') : r.continue();
    });
    const t0 = Date.now();
    const how = await signIn(A);
    if (how === 'remembered') { await A.waitForSelector('#dialog:not([hidden]) #dialog-input', { timeout: 20000 }); await A.fill('#dialog-input', PW); await A.click('#dialog-ok'); }
    await waitFor(A, () => window.__mas.syncui.engine && window.__mas.syncui.engine.enabled, null, 30000, 'connected');
    for (let i = 0; i < 300 && !cut; i++) await sleep(100);
    assert(cut, 'upload never started');
    await sleep(500);
    const mid = await A.evaluate(() => Object.keys(window.__mas.syncui.engine.idx).filter((k) => k.startsWith('doc:')).length);
    await A.close();                                       // tab closed mid-migration
    A = await ctxA.newPage(); A.on('pageerror', (e) => errors.push('A: ' + e.message));
    await signIn(A);
    await waitFor(A, () => window.__mas.library.active && window.__mas.syncui.engine && window.__mas.syncui.engine.enabled, null, 30000, 'reconnected after reopening');
    const verified = async () => A.evaluate(async () => { const m = await window.__mas.library.vault.kvGet('sync:migration'); return !!(m && m.verifiedAt); });
    for (let i = 0; i < 240 && !(await verified()); i++) await sleep(500);
    if (!(await verified())) throw new Error('migration not verified: ' + JSON.stringify(await A.evaluate(() => ({ st: window.__mas.syncui.engine.state, run: !!window.__mas.syncui.engine.running, err: window.__mas.syncui._lastErr, dlg: document.getElementById('dialog').hidden ? '' : document.getElementById('dialog-title').textContent + ' | ' + document.getElementById('dialog-body').textContent.slice(0, 200) }))));
    migrateMs = Date.now() - t0;
    const now = await live(A);
    assert(now.length === 6, 'documents on A after migration: ' + now.length);
    const h = await fileHashes(A, false);
    assert(before.every((d) => h[d.id] === hA0[d.id]), 'local files changed by the migration');
    return `${how} sign-in; cut after 3 pieces (${mid}/6 documents recorded before the cut); resumed and verified in ${(migrateMs / 1000).toFixed(1)} s; local copies unchanged`;
  });

  await step('3. Migration report and Sync details: 6 found, 6 in the central library, 0 waiting, checked on the server; nothing readable on the server', async () => {
    const d = await A.evaluate(() => window.__mas.syncui.diagnostics());
    const mg = d.migration;
    assert(d.connected && d.local === 6 && d.cloud === 6 && d.up === 0 && d.folders >= 1, JSON.stringify(d).slice(0, 300));
    assert(mg && mg.rows.length === 6 && mg.counts.uploaded === 6 && mg.counts.waiting === 0 && mg.m.verifiedAt && mg.m.verify.missing === 0, JSON.stringify(mg && mg.counts));
    await A.evaluate(() => { window.__mas.syncui.showDiagnostics(); });   // resolves when closed: do not wait for it
    await A.waitForSelector('#dialog:not([hidden]) #sync-mig', { timeout: 20000 });
    const shown = await A.textContent('#dialog-body');
    await A.click('#dialog-ok');
    assert(/Migration to the central library/.test(shown) && /Checked on the server/.test(shown), 'report not shown');
    const all = [];
    const walk = (dir) => { for (const f of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, f.name); f.isDirectory() ? walk(p) : all.push(fs.readFileSync(p)); } };
    walk(path.join(STORE, 'sync'));
    for (const w of [FOLDER, 'SYNTHETIC Weekly meeting', 'SYNTHETIC handwritten note', 'Draft body for the migration test', before[1].title]) assert(!all.some((b) => b.includes(Buffer.from(w))), 'readable on server: ' + w);
    return `report: ${mg.rows.length} found, ${mg.counts.uploaded} uploaded, ${mg.m.verify.records} records + ${mg.m.verify.pieces} pieces checked, 0 missing; ${all.length} server files hold ciphertext only`;
  });

  let B = null, metaMs = 0;
  await step('4. A completely EMPTY profile (iPhone 13) signs in: the 6 document names and the folder appear from the server, before any file is downloaded', async () => {
    B = await newProfile('iPhone 13', 'B');
    const t0 = Date.now();
    await signIn(B);
    await waitFor(B, (f) => window.__mas.library.active && window.__mas.library.all.filter((d) => !d.binnedAt).length === 6 && window.__mas.library.x.tree().has(f), FOLDER, 90000, '6 documents + folder on B');
    metaMs = Date.now() - t0;
    const got = await live(B);
    const titles = (l) => l.map((x) => x.title).sort().join('|');
    assert(titles(got) === titles(before), 'titles differ');
    const remote = got.filter((d) => d.remote).length;
    assert(got.find((d) => d.id === before[0].id).folder === FOLDER, 'folder of moved document');
    assert(got.every((d) => { const o = before.find((x) => x.id === d.id); return o && o.createdAt === d.createdAt && o.origName === d.origName; }), 'dates / original names not preserved');
    return `visible ${(metaMs / 1000).toFixed(1)} s after opening the sign-in page (includes typing); ${remote}/6 still "in the library, not downloaded" = metadata first; dates and original file names preserved`;
  });

  await step('5. Every document opens on B and its file is byte-identical (SHA-256) to the original on A', async () => {
    const t0 = Date.now();
    const hB = await fileHashes(B, true);
    const ms = Date.now() - t0;
    assert(before.every((d) => hB[d.id] && hB[d.id] === hA0[d.id]), JSON.stringify({ hA0, hB }).slice(0, 300));
    const vsOriginal = before.filter((d) => Object.values(fixtureSha).includes(hB[d.id])).length;
    return `6/6 identical to A (${vsOriginal}/6 also identical to the original fixture files); all 6 downloaded and decrypted in ${(ms / 1000).toFixed(1)} s`;
  });

  await step('6. Annotation, calendar event, task and draft are preserved on B', async () => {
    const stB = await B.evaluate((id) => window.__mas.library.vault.loadState(id), annId);
    assert(JSON.stringify(stB && stB.notePen) === JSON.stringify(stateA.notePen), 'annotation differs: ' + JSON.stringify(stB).slice(0, 120));
    await waitFor(B, () => window.__mas.calendar.events.some((e) => e.title === 'SYNTHETIC Weekly meeting'), null, 30000, 'event');
    await B.evaluate(async () => { await window.__mas.work.load(); await window.__mas.writer.load(); });
    const x = await B.evaluate(() => ({ task: window.__mas.work.tasks.some((t) => t.title === 'SYNTHETIC Reply to letter'), draft: window.__mas.writer.w.drafts.some((d) => d.text && d.text.includes('Draft body for the migration test')) }));
    assert(x.task && x.draft, JSON.stringify(x));
    return 'handwritten note, event, task and draft identical';
  });

  const lat = [];
  await step('7. New document uploaded on A appears on B by itself (latency measured)', async () => {
    for (let i = 0; i < 3; i++) {
      await importFile(A, ['khmer-textlayer-long.pdf', 'docs/photo-2.png', 'docs/khmer-meeting.rtf'][i]);   // new files (a re-import of the same file is refused as a duplicate)
      const n = (await live(A)).sort((a, b) => b.createdAt - a.createdAt)[0];
      const title = 'SYNTHETIC New ' + i;
      await A.evaluate(([id, t]) => window.__mas.library._patch(id, { title: t }), [n.id, title]);
      const t0 = Date.now();
      await waitFor(B, (t) => window.__mas.library.all.some((d) => d.title === t), title, 60000, 'new doc on B');
      lat.push(Date.now() - t0);
    }
    return `appeared on B after ${lat.map((x) => (x / 1000).toFixed(1) + ' s').join(', ')} (save → upload → B's revision check → download of the details)`;
  });

  await step('8. Folder created on B appears on A; folder renamed on A and a document renamed on B appear on the other side', async () => {
    let t0 = Date.now();
    await B.evaluate(() => window.__mas.library.x._setRec('SYNTHETIC-From-iPhone', {}, 'synced'));
    await waitFor(A, () => window.__mas.library.x.tree().has('SYNTHETIC-From-iPhone'), null, 60000, 'folder on A');
    const t1 = Date.now() - t0;
    t0 = Date.now();
    await A.evaluate((f) => window.__mas.library.x.moveFolder(f, 'SYNTHETIC-Ministry-2027'), FOLDER);
    await waitFor(B, (id) => window.__mas.library.x.tree().has('SYNTHETIC-Ministry-2027') && (window.__mas.library.all.find((d) => d.id === id) || {}).folder === 'SYNTHETIC-Ministry-2027', before[0].id, 60000, 'folder rename on B');
    const t2 = Date.now() - t0;
    t0 = Date.now();
    await B.evaluate((id) => window.__mas.library._patch(id, { title: 'SYNTHETIC Renamed on iPhone' }), before[3].id);
    await waitFor(A, (id) => (window.__mas.library.all.find((d) => d.id === id) || {}).title === 'SYNTHETIC Renamed on iPhone', before[3].id, 60000, 'doc rename on A');
    const t3 = Date.now() - t0;
    return `folder B→A ${(t1 / 1000).toFixed(1)} s; folder rename A→B (document followed) ${(t2 / 1000).toFixed(1)} s; document rename B→A ${(t3 / 1000).toFixed(1)} s`;
  });

  await step('9. Document moved on B into the new folder is moved on A; the same document renamed on both at once ends the same on both, nothing lost', async () => {
    const id = before[4].id;
    await B.evaluate((i) => window.__mas.library.x.moveDocs([i], 'SYNTHETIC-From-iPhone'), id);
    await waitFor(A, (i) => (window.__mas.library.all.find((d) => d.id === i) || {}).folder === 'SYNTHETIC-From-iPhone', id, 60000, 'move on A');
    await Promise.all([A.evaluate((i) => window.__mas.library._patch(i, { title: 'SYNTHETIC Both A' }), id), B.evaluate((i) => window.__mas.library._patch(i, { title: 'SYNTHETIC Both B' }), id)]);
    await waitFor(A, (i) => { const d = window.__mas.library.all.find((x) => x.id === i); return d && /SYNTHETIC Both/.test(d.title); }, id, 30000, 'A title');
    let a = '', b = '';
    for (let i = 0; i < 60; i++) {
      a = await A.evaluate((x) => window.__mas.library.all.find((d) => d.id === x).title, id);
      b = await B.evaluate((x) => window.__mas.library.all.find((d) => d.id === x).title, id);
      if (a === b && !(await A.evaluate(() => window.__mas.syncui.engine.running)) && !(await B.evaluate(() => window.__mas.syncui.engine.running))) break;
      await sleep(500);
    }
    assert(a === b, `titles differ: A "${a}", B "${b}"`);
    const nA = (await live(A)).length, nB = (await live(B)).length;
    assert(nA === 9 && nB === 9, `documents A ${nA}, B ${nB}`);
    const conf = await A.evaluate(async () => (await window.__mas.syncui.engine.conflicts()).length + (await window.__mas.library.vault.kvGet('sync:conflicts') || []).length);
    return `move arrived; simultaneous rename settled on "${a}" on both (the other title is kept in the conflict list: ${conf > 0 ? 'yes' : 'no'}); 9 documents on both`;
  });

  await step('10. A third EMPTY device signs in and changes nothing: the server library is not deleted or replaced', async () => {
    const info0 = await A.evaluate(() => window.__mas.syncui.engine.api('info', {}, window.__mas.syncui.engine.conf.token));
    const C = await newProfile('Pixel 7', 'C');
    await signIn(C);
    await waitFor(C, () => window.__mas.library.active && window.__mas.library.all.filter((d) => !d.binnedAt).length === 9, null, 90000, 'C sees 9');
    await sleep(3000);
    const info1 = await A.evaluate(() => window.__mas.syncui.engine.api('info', {}, window.__mas.syncui.engine.conf.token));
    assert(info1.objects >= info0.objects, `server records ${info0.objects} → ${info1.objects}`);
    assert((await live(A)).length === 9 && (await live(B)).length === 9, 'documents lost');
    await C.ctx.close();
    return `server records ${info0.objects} → ${info1.objects}; A and B keep 9 documents; C received all 9`;
  });

  await step('11. Sign out on B and sign in again: the same central library is back', async () => {
    await B.evaluate(() => fetch('api/logout.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': window.__mas.state.session.csrf }, body: '{}' }));
    await signIn(B);
    await waitFor(B, () => window.__mas.library.active && window.__mas.library.all.filter((d) => !d.binnedAt).length === 9, null, 60000, 'library after sign-in');
    return '9 documents after signing in again';
  });

  await step('12. Unauthorised access is refused: no session, a forged device token, and the private storage folder', async () => {
    const anon = await browser.newContext(); const r = anon.request;
    const call = (body, headers = {}) => r.post(BASE + 'api/sync.php', { data: body, headers: { 'Content-Type': 'application/json', ...headers } });
    const s1 = (await call({ a: 'head' })).status(), s2 = (await call({ a: 'changes', since: 0 })).status(), s3 = (await call({ a: 'piece-get', pid: 'a'.repeat(43) })).status();
    const forged = await B.evaluate(() => fetch('api/sync.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': window.__mas.state.session.csrf, 'X-Sync-Device': 'forged-token-0000000000000000000000000000' }, body: JSON.stringify({ a: 'changes', since: 0 }) }).then((x) => x.status));
    const st = (await r.get(BASE + 'storage/sync/index.sqlite')).status(), ap = (await r.get(BASE + 'app/config.sample.php')).status();
    await anon.close();
    assert([s1, s2, s3].every((x) => x === 401 || x === 403) && forged === 401 && st >= 400 && ap >= 400, JSON.stringify({ s1, s2, s3, forged, st, ap }));
    return `no session: ${s1}/${s2}/${s3}; signed in but forged device token: ${forged}; storage/: ${st}; app/: ${ap}`;
  });

  let polls = 0;
  await step('13. Request load: an open, idle device makes one tiny revision check every 2–15 s, not full downloads', async () => {
    let n = 0, heads = 0;
    B.on('request', (q) => { if (q.url().includes('api/sync.php')) { n++; try { if (JSON.parse(q.postData() || '{}').a === 'head') heads++; } catch (_) { /* ignore */ } } });
    await sleep(30000);
    polls = heads;
    assert(heads >= 2 && heads <= 16 && n - heads <= 2, `in 30 s: ${n} sync requests, ${heads} revision checks`);
    return `in 30 s with B open and idle: ${n} sync requests, ${heads} of them revision checks (≈ ${(30 / Math.max(heads, 1)).toFixed(1)} s apart)`;
  });

  if (errors.length) { console.log('page errors: ' + errors.slice(0, 3).join(' | ')); failed++; }
  console.log(`\nMEASURED: migration ${(migrateMs / 1000).toFixed(1)} s (incl. interruption); empty device library visible ${(metaMs / 1000).toFixed(1)} s; new document A→B ${lat.map((x) => (x / 1000).toFixed(1)).join(' / ')} s; idle checks ${polls}/30 s`);
  await ctxA.close(); await browser.close();
  if (php) php.kill(); if (mock) mock.kill();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); if (php) php.kill(); if (mock) mock.kill(); process.exit(1); });
