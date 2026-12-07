// v3.4.3 — REAL cross-device sync verification, reproducing the owner's report (7 Dec 2026): a computer with 6
// documents and 1 folder showing "Saved", an iPhone with an empty library. Two independent browser profiles (separate
// IndexedDB, cookies, service workers) on one local server; SYNTHETIC documents only.
//
// 1. The "computer" builds its library while sync is OFF on the server (as on the live site, which reported
//    sync off / v3.4.1), including a folder, a calendar event, a task, a draft and document notes.
// 2. Sync is switched on (config). The computer reopens WITHOUT typing the password (remembered device): it must not
//    claim "synced"; it offers to connect, the owner types the password once, every existing document is uploaded.
// 3. An empty "iPhone" profile signs in: all documents, the folder, calendar, task and draft appear by themselves;
//    a document opens with its real text; then new document →, folder ←, move ↔, sign out / sign in restores.
// Pass = the documents themselves are present and readable on the other profile — not a timestamp or HTTP 200.
// Usage: tests/run-local-port.sh L && BASE=http://127.0.0.1:83L0/ STORE=/tmp/mas-lane-L node tests/e2e-sync-real.cjs
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:8350/';
const STORE = process.env.STORE || '/tmp/mas-lane-5';
const FIX = path.join(__dirname, 'fixtures');
const PW = 'meeting-pass-2026';
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 4).join(' / ')}`); failed++; } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const syncOff = (off) => { const f = path.join(STORE, 'test-config.json'); if (off) fs.writeFileSync(f, JSON.stringify({ sync_enabled: false, central_library: false }))  /* v3.5: a pre-3.5 server with sync off */; else if (fs.existsSync(f)) fs.unlinkSync(f); };

const FILES = ['khmer-textlayer.pdf', 'khmer-draft-subdecree.pdf', 'khmer-long.pdf', 'docs/khmer-meeting.docx', 'docs/photo-1.jpg', 'docs/khmer-meeting.txt'];
const FOLDER = 'SYNTHETIC-Ministry';

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const newProfile = async (preset, name) => {
    const ctx = await browser.newContext({ ...devices[preset] });
    await ctx.addInitScript(() => { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); localStorage.setItem('mas.autoSync', 'true'); localStorage.setItem('mas.lang', JSON.stringify('en')); });
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(name + ': ' + e.message));
    p.ctx = ctx;
    return p;
  };
  const signIn = async (p) => {
    await p.goto(BASE);
    await p.waitForFunction(() => window.__mas && (!document.getElementById('lock-submit').disabled || document.getElementById('lock').hidden), null, { timeout: 30000 });
    if (await p.evaluate(() => !document.getElementById('lock').hidden)) {
      await p.fill('#lock-password', PW); await p.click('#lock-submit'); await p.waitForSelector('#lock', { state: 'hidden' });
    }
  };
  const docs = (p) => p.evaluate(() => (window.__mas.library.all || []).filter((d) => !d.binnedAt).map((d) => ({ id: d.id, title: d.title, folder: d.folder || '', remote: !!d.remote, cls: d.classification || 'normal' })));
  const chip = (p) => p.evaluate(() => { const c = document.getElementById('sync-chip'); return c.hidden ? '(hidden)' : c.dataset.state; });
  const importFile = async (p, file) => {
    const n0 = await p.evaluate(() => window.__mas.library.all.length);
    await p.setInputFiles('#file-input', path.join(FIX, file));
    // the very first save on a device without a library switches it on with the password typed at sign-in
    await p.waitForFunction((n) => window.__mas.library.all.length > n, n0, { timeout: 60000 });
    await p.evaluate(() => { const b = document.getElementById('btn-new'); if (b && !b.hidden) b.click(); });
    await sleep(300);
  };
  const syncNow = (p) => p.evaluate(async () => {
    const s = window.__mas.syncui, e = s.engine; if (!e || !e.enabled) return 'not-connected';
    const idle = async () => { while (e.running) { try { await e.running; } catch (_) {} await new Promise((r) => setTimeout(r, 50)); } };
    await window.__mas.library.flush(); await idle();
    try { await e.sync(); await idle(); return 'ok'; } catch (x) { return x.code || String(x); }
  });
  const waitFor = async (p, fn, arg, ms = 60000, label = '') => { try { await p.waitForFunction(fn, arg, { timeout: ms, polling: 500 }); } catch (_) { throw new Error('timed out: ' + label); } };
  let W, P, before = [];

  await step('1. Computer: 6 documents, 1 folder, calendar event, task, draft and notes built while sync is OFF on the server', async () => {
    syncOff(true);
    W = await newProfile('Desktop Chrome', 'computer');
    await signIn(W);
    // with sync off the on-device library is an explicit choice (as the owner's computer did at some point)
    assert(await W.evaluate(() => window.__mas.library.enable()), 'library enable');
    for (const f of FILES) await importFile(W, f);
    before = await docs(W);
    assert(before.length === 6, 'documents: ' + before.length);
    await W.evaluate(async ([f, id]) => {
      const m = window.__mas;
      await m.library.x._setRec(f, { color: 'blue' }, 'synced');
      await m.library.x.moveDocs([id], f);
      m.calendar.upsert({ title: 'SYNTHETIC Weekly meeting', date: '2027-02-01', start: '09:00', category: 'meeting' });
      await m.work.load(); await m.work.saveTask({ title: 'SYNTHETIC Reply to letter', due: '2027-02-02' });
      await m.writer.load(); await m.writer.putDraft({ title: 'SYNTHETIC Report draft', kind: 'report', text: 'Draft body for the sync test.' });
      await m.library.flush();
    }, [FOLDER, before[0].id]);
    const c = await chip(W);
    assert(c !== 'synced', 'chip claims synced while sync is off: ' + c);
    const s = await (await fetch(BASE + 'api/session.php')).json();
    assert(s.syncEnabled === false, 'session.php syncEnabled ' + s.syncEnabled);
    return `6 documents (PDF, Word, photo, text), folder ${FOLDER}; chip: ${c}; session.php reports syncEnabled=false`;
  });

  await step('2. Sync switched on; the computer reopens as a remembered device (no password typed): it says "Not syncing", offers to connect, and after one password every existing document is uploaded', async () => {
    syncOff(false);
    await W.reload();
    await W.waitForFunction(() => window.__mas && document.getElementById('lock').hidden && window.__mas.library.active, null, { timeout: 30000 });
    await waitFor(W, () => { const c = document.getElementById('sync-chip'); return !c.hidden && c.dataset.state === 'notConn'; }, null, 30000, 'chip notConn');
    await W.waitForSelector('#dialog:not([hidden]) #dialog-input', { timeout: 30000 });       // the offer to connect
    await W.fill('#dialog-input', PW); await W.click('#dialog-ok');
    await waitFor(W, () => window.__mas.syncui.engine && window.__mas.syncui.engine.enabled, null, 30000, 'connected');
    assert(await syncNow(W) === 'ok', 'sync');
    const d = await W.evaluate(() => window.__mas.syncui.diagnostics());
    assert(d.server === true && d.connected && d.local === 6 && d.cloud === 6 && d.up === 0, JSON.stringify(d));
    await waitFor(W, () => document.getElementById('sync-chip').dataset.state === 'synced', null, 20000, 'chip synced');
    return `diagnostics: local ${d.local}, cloud ${d.cloud}, waiting to upload ${d.up}, server records ${d.objects}; chip: synced`;
  });

  await step('3. The server holds only ciphertext: no document title, folder name, event or draft text readable', async () => {
    const all = [];
    const walk = (dir) => { for (const f of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, f.name); f.isDirectory() ? walk(p) : all.push(fs.readFileSync(p)); } };
    walk(path.join(STORE, 'sync'));
    for (const w of [FOLDER, 'SYNTHETIC Weekly meeting', 'SYNTHETIC Report draft', 'Draft body for the sync test', before[1].title]) assert(!all.some((b) => b.includes(Buffer.from(w))), 'readable on server: ' + w);
    return `${all.length} server files checked`;
  });

  await step('4. A separate, EMPTY "iPhone" profile signs in: all 6 documents, the folder, calendar, task and draft appear by themselves', async () => {
    P = await newProfile('iPhone 13', 'iphone');
    await signIn(P);
    await waitFor(P, () => window.__mas.library.active && (window.__mas.library.all || []).filter((d) => !d.binnedAt).length === 6, null, 90000, '6 documents on the iPhone profile');
    await waitFor(P, (f) => window.__mas.library.x.tree().has(f) && window.__mas.calendar.events.some((e) => e.title === 'SYNTHETIC Weekly meeting'), FOLDER, 60000, 'folder + calendar');
    const got = await docs(P);
    const titles = (l) => l.map((x) => x.title).sort().join('|');
    assert(titles(got) === titles(before), 'titles differ: ' + titles(got));
    assert(got.find((x) => x.id === before[0].id).folder === FOLDER, 'folder of doc');
    await P.evaluate(async () => { await window.__mas.work.load(); await window.__mas.writer.load(); });
    const extra = await P.evaluate(() => ({ task: window.__mas.work.tasks.some((t) => t.title === 'SYNTHETIC Reply to letter'), draft: window.__mas.writer.w.drafts.some((d) => d.title === 'SYNTHETIC Report draft' && d.text.includes('Draft body')) }));
    assert(extra.task && extra.draft, JSON.stringify(extra));
    return `same 6 titles, folder, event, task and draft — no code, no extra password, no button`;
  });

  await step('5. Every synced document opens on the iPhone profile with exactly the same file contents (SHA-256 of the decrypted file on both profiles)', async () => {
    const hashes = (p, dl) => p.evaluate(async (dl) => {
      const m = window.__mas, out = {};
      for (const d of m.library.all.filter((x) => !x.binnedAt)) {
        if (dl && d.remote) await m.syncui.download(d.id);
        const { files } = await m.library.vault.loadFiles(d.id);
        const f = files.find((x) => x.role === 'file') || files[0];
        const buf = f.blob ? await f.blob.arrayBuffer() : f.data instanceof ArrayBuffer ? f.data : await new Blob([f.data]).arrayBuffer();
        const h = await crypto.subtle.digest('SHA-256', buf);
        out[d.id] = Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, '0')).join('') + ':' + buf.byteLength;
      }
      return out;
    }, dl);
    const hw = await hashes(W, false), hp = await hashes(P, true);
    const ids = Object.keys(hw);
    assert(ids.length === 6 && ids.every((i) => hp[i] === hw[i]), JSON.stringify({ hw, hp }).slice(0, 400));
    const pdf = before.find((d) => /textlayer/i.test(d.title)) || before[0];
    const txt = await P.evaluate(async (i) => { const r = await window.__mas.library.ensureText(i); return r && r.t ? r.t.length : 0; }, pdf.id);
    return `6/6 files byte-identical after download and decryption; "${pdf.title}" gives ${txt} characters of text on the iPhone profile`;
  });

  await step('6–7. New document on the computer appears on the iPhone profile automatically', async () => {
    await importFile(W, 'khmer-textlayer-long.pdf');
    const n = (await docs(W)).find((d) => !before.some((b) => b.id === d.id));
    await W.evaluate((i) => window.__mas.library._patch(i, { title: 'SYNTHETIC New after sync' }), n.id);
    await waitFor(P, () => (window.__mas.library.all || []).some((d) => d.title === 'SYNTHETIC New after sync'), null, 120000, 'new doc on iPhone (automatic sync: save → upload; visible/3-minute check → download)');
    return 'arrived without pressing anything';
  });

  await step('8. Folder created on the iPhone profile appears on the computer', async () => {
    await P.evaluate(() => window.__mas.library.x._setRec('SYNTHETIC-From-iPhone', {}, 'synced'));
    await waitFor(W, () => window.__mas.library.x.tree().has('SYNTHETIC-From-iPhone'), null, 120000, 'folder on computer');
    return 'arrived';
  });

  await step('9. A document moved on the computer is moved on the iPhone profile too', async () => {
    const id = before[1].id;
    await W.evaluate((i) => window.__mas.library.x.moveDocs([i], 'SYNTHETIC-From-iPhone'), id);
    await waitFor(P, (i) => (window.__mas.library.all.find((d) => d.id === i) || {}).folder === 'SYNTHETIC-From-iPhone', id, 120000, 'move on iPhone');
    return 'same folder on both';
  });

  await step('10. Sign out and sign back in on the iPhone profile: the library is restored, nothing lost on either side', async () => {
    const n = (await docs(P)).length;
    await P.evaluate(() => fetch('api/logout.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': window.__mas.state.session.csrf }, body: '{}' }));
    await signIn(P);
    await waitFor(P, (k) => window.__mas.library.active && window.__mas.library.all.filter((d) => !d.binnedAt).length === k, n, 60000, 'library after sign-in');
    const w = (await docs(W)).length;
    assert(w === n && n === 7, `computer ${w}, iPhone ${n}`);
    const dP = await P.evaluate(() => window.__mas.syncui.diagnostics());
    return `7 documents on both; iPhone diagnostics: cloud ${dP.cloud}, waiting up ${dP.up}, down ${dP.down}`;
  });

  if (errors.length) { console.log('page errors: ' + errors.slice(0, 3).join(' | ')); failed++; }
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
