// v1.5 encrypted vault tests — run inside real browser engines (Chromium, and WebKit with
// ENGINE=webkit) against the real IndexedDB + WebCrypto. Requires tests/run-local.sh
// (only to serve the module from a secure-context origin).
const { chromium, webkit, devices } = require('playwright');
const ENGINE = process.env.ENGINE || 'chromium';
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
let fails = 0, n = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };

(async () => {
  const browser = await (ENGINE === 'webkit' ? webkit : chromium).launch();
  const ctx = await browser.newContext(ENGINE === 'webkit' ? { ...devices['iPad Pro 11'] } : { ...devices['Galaxy Tab S4'] });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE);
  const run = async (name, fn, arg) => {
    n++;
    try { const r = await page.evaluate(fn, arg); console.log(`PASS  [${ENGINE}] ${name}${r ? '  — ' + r : ''}`); }
    catch (e) { fails++; console.log(`FAIL  [${ENGINE}] ${name}  — ${e.message.split('\n')[0]}`); }
  };
  await page.evaluate(async () => {
    const m = await import('./assets/js/vault.js');
    window.V = m;
    window.sha = async (buf) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
    window.bytes = (n, seed = 7) => { const a = new Uint8Array(n); let s = seed; for (let i = 0; i < n; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; a[i] = s >> 16; } return a; };
    window.ok = (c, msg) => { if (!c) throw new Error(msg); };
  });

  await run('create vault, wrong password rejected, right password unlocks', async () => {
    const v = await V.Vault.open();
    ok(!v.exists, 'fresh');
    const t0 = performance.now();
    await v.create(await V.Vault.prepare('Correct-Horse-2026'));
    const ms = Math.round(performance.now() - t0);
    v.lock();
    ok(!(await v.unlock('wrong-password')), 'wrong pw');
    ok(!v.unlocked, 'still locked');
    let threw = false; try { await v.listDocs(); } catch (e) { threw = e.code === 'locked'; }
    ok(threw, 'locked vault refuses reads');
    ok(await v.unlock('Correct-Horse-2026'), 'right pw');
    window.vault = v;
    return `PBKDF2 600k + create: ${ms} ms`;
  });
  await run('document with a 9.5 MB file (3 chunks) round-trips bit-exact; metadata and state restored', async () => {
    const data = bytes(9_500_000);
    const h0 = await sha(data.buffer);
    const d = await vault.addDoc({ name: 'ច្បាប់ស្តីពីការសាកល្បង.pdf', title: 'ច្បាប់ស្តីពីការសាកល្បង', kind: 'pdf', pageCount: 101 }, [{ name: 'a.pdf', type: 'application/pdf', data: data.buffer.slice(0) }]);
    await vault.saveState(d.id, { pos: { page: 87, scale: 1.4 }, annotations: [{ page: 2, pts: [{ nx: 0.1, ny: 0.2 }] }], cards: [{ brief: '### សេចក្តីសង្ខេប' }] }, { lastPage: 87 });
    const { doc, files } = await vault.loadFiles(d.id);
    const h1 = await sha(await files[0].blob.arrayBuffer());
    const st = await vault.loadState(d.id);
    ok(h0 === h1, 'hash mismatch');
    ok(doc.title === 'ច្បាប់ស្តីពីការសាកល្បង' && doc.lastPage === 87 && doc.files[0].chunks === 3, JSON.stringify(doc.files));
    ok(st.pos.page === 87 && st.cards[0].brief.includes('សេចក្តី'), 'state');
    window.docId = d.id; window.h0 = h0;
    return `sha256 ${h0.slice(0, 12)}… identical after decrypt`;
  });
  await run('stored data is ciphertext: no document name, text or PDF bytes readable in IndexedDB', async () => {
    const db = vault.db;
    const all = async (s) => new Promise((res) => { const r = db.transaction(s).objectStore(s).getAll(); r.onsuccess = () => res(r.result); });
    const dump = [];
    for (const s of ['docs', 'state', 'kv', 'blobs']) for (const v of await all(s)) dump.push(new Uint8Array(v.enc || v));
    const needle1 = new TextEncoder().encode('ច្បាប់ស្តីពី'), needle2 = new TextEncoder().encode('សេចក្តីសង្ខេប'), plain = bytes(64);
    const has = (hay, nd) => { outer: for (let i = 0; i + nd.length <= Math.min(hay.length, 200000); i++) { for (let j = 0; j < nd.length; j++) if (hay[i + j] !== nd[j]) continue outer; return true; } return false; };
    for (const d of dump) ok(!has(d, needle1) && !has(d, needle2) && !has(d, plain), 'plaintext found');
    return `${dump.length} records checked`;
  });
  await run('tampered record is detected (AES-GCM authentication), not silently accepted', async () => {
    const db = vault.db;
    const k = `${docId}/0/1`;
    const buf = await new Promise((res) => { const r = db.transaction('blobs').objectStore('blobs').get(k); r.onsuccess = () => res(r.result); });
    const bad = new Uint8Array(buf.slice(0)); bad[100] ^= 0xff;
    await new Promise((res) => { const tx = db.transaction('blobs', 'readwrite'); tx.objectStore('blobs').put(bad.buffer, k); tx.oncomplete = res; });
    let code = ''; try { await vault.loadFiles(docId); } catch (e) { code = e.code; }
    await new Promise((res) => { const tx = db.transaction('blobs', 'readwrite'); tx.objectStore('blobs').put(buf, k); tx.oncomplete = res; });
    ok(code === 'decrypt', 'code ' + code);
    return 'decrypt error raised';
  });
  await run('interrupted save (transaction aborted mid-way) leaves NO partial document', async () => {
    const before = await vault.count();
    const orig = IDBObjectStore.prototype.put; let calls = 0;
    IDBObjectStore.prototype.put = function (...a) { if (this.name === 'blobs' && ++calls === 2) { this.transaction.abort(); throw new DOMException('aborted', 'AbortError'); } return orig.apply(this, a); };
    let failed = false;
    try { await vault.addDoc({ name: 'interrupted.pdf', kind: 'pdf' }, [{ name: 'x', type: '', data: bytes(9_000_000).buffer }]); } catch (e) { failed = true; }
    IDBObjectStore.prototype.put = orig;
    const after = await vault.count();
    const stray = await new Promise((res) => { const r = vault.db.transaction('blobs').objectStore('blobs').getAllKeys(); r.onsuccess = () => res(r.result.filter((k) => !k.startsWith(docId + '/')).length); });
    ok(failed && after === before && stray === 0, JSON.stringify({ failed, before, after, stray }));
    return 'save rejected; 0 stray chunks; document count unchanged';
  });
  await run('storage-full error is reported as code "quota" (never a false success)', async () => {
    const orig = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function () { throw new DOMException('full', 'QuotaExceededError'); };
    let code = '', code2 = '';
    try { await vault.addDoc({ name: 'big.pdf', kind: 'pdf' }, [{ name: 'x', type: '', data: bytes(1000).buffer }]); } catch (e) { code = e.code; }
    try { await vault.saveState(docId, { pos: { page: 1 } }); } catch (e) { code2 = e.code; }
    IDBObjectStore.prototype.put = orig;
    const st = await vault.loadState(docId);
    ok(code === 'quota' && code2 === 'quota' && st.pos.page === 87, JSON.stringify({ code, code2, page: st.pos.page }));
    return 'quota on addDoc and saveState; previous state intact';
  });
  await run('notes (kv) + rename/favourite/folder metadata + replaceFiles (scan pages) + delete', async () => {
    await vault.kvSet('notes', { html: '<p>កំណត់ត្រាកិច្ចប្រជុំ</p>', at: 1 });
    ok((await vault.kvGet('notes')).html.includes('កំណត់ត្រា'), 'kv');
    await vault.updateDoc(docId, { title: 'ឈ្មោះថ្មី', fav: true, folder: 'កិច្ចប្រជុំ' });
    const s = await vault.addDoc({ name: 'scan', kind: 'image', scan: true }, [{ name: 'p1.jpg', type: 'image/jpeg', role: 'out', data: bytes(50_000, 1).buffer }]);
    const r = await vault.replaceFiles(s.id, [{ name: 'p1.jpg', type: 'image/jpeg', role: 'out', data: bytes(50_000, 1).buffer }, { name: 'p2.jpg', type: 'image/jpeg', role: 'out', data: bytes(60_000, 2).buffer }], { pageCount: 2 });
    const lf = await vault.loadFiles(s.id);
    ok(lf.files.length === 2 && lf.files[1].blob.size === 60_000 && r.pageCount === 2, 'replace');
    const keys = await new Promise((res) => { const q = vault.db.transaction('blobs').objectStore('blobs').getAllKeys(); q.onsuccess = () => res(q.result.filter((k) => k.startsWith(s.id + '/'))); });
    ok(keys.length === 2, 'old chunks removed: ' + keys.join(','));
    await vault.deleteDoc(s.id);
    const docs = await vault.listDocs();
    ok(docs.length === 1 && docs[0].title === 'ឈ្មោះថ្មី' && docs[0].fav && docs[0].folder === 'កិច្ចប្រជុំ', JSON.stringify(docs.map((d) => d.title)));
    return 'ok';
  });
  await run('password change re-wraps the key: old password stops working, data intact', async () => {
    ok(!(await vault.rewrap('bad-old', 'New-Password-2027')), 'wrong old pw refused');
    ok(await vault.rewrap('Correct-Horse-2026', 'New-Password-2027'), 'rewrap');
    vault.lock();
    ok(!(await vault.unlock('Correct-Horse-2026')), 'old pw fails');
    ok(await vault.unlock('New-Password-2027'), 'new pw');
    const { files } = await vault.loadFiles(docId);
    ok(await sha(await files[0].blob.arrayBuffer()) === h0, 'data intact');
    return 'ok';
  });
  await run('cached key: restores within the allowed age, refused when too old, cleared on demand', async () => {
    await vault.cacheKey();
    const v2 = await V.Vault.open();
    ok(await v2.restoreCached(60_000), 'restore');
    ok((await v2.listDocs()).length === 1, 'usable');
    const exportable = await crypto.subtle.exportKey('raw', v2.key).then(() => true, () => false);
    ok(!exportable, 'key must not be extractable');
    const v3 = await V.Vault.open();
    await new Promise((r) => setTimeout(r, 30));
    ok(!(await v3.restoreCached(10)), 'too old → refused');
    ok(!(await (await V.Vault.open()).restoreCached(60_000)), 'cache was cleared after expiry');
    return 'non-extractable key; expiry enforced';
  });
  await run('backup → wipe device → restore into a NEW vault with a different password', async () => {
    const backup = await vault.exportBackup();
    await vault.destroy();
    const v = await V.Vault.open();
    ok(!v.exists && (await v.count()) === 0, 'wiped');
    await v.create(await V.Vault.prepare('Other-Device-Password'));
    let code = ''; try { await v.importBackup(backup, 'wrong'); } catch (e) { code = e.code; }
    ok(code === 'bad_password', 'wrong backup pw: ' + code);
    let bad = ''; try { await v.importBackup(new Blob(['not a backup file at all........']), 'x'); } catch (e) { bad = e.code; }
    ok(bad === 'bad_backup', bad);
    const res = await v.importBackup(backup, 'New-Password-2027');
    const docs = await v.listDocs();
    const { files } = await v.loadFiles(docs[0].id);
    ok(res.added === 1 && docs[0].title === 'ឈ្មោះថ្មី' && await sha(await files[0].blob.arrayBuffer()) === h0, JSON.stringify(res));
    ok((await v.loadState(docs[0].id)).pos.page === 87 && (await v.kvGet('notes')).html.includes('កំណត់ត្រា'), 'state+notes');
    const again = await v.importBackup(backup, 'New-Password-2027');
    ok(again.skipped === 1 && again.added === 0, 'second import skips: ' + JSON.stringify(again));
    window.vault = v;
    return `backup ${(backup.size / 1048576).toFixed(1)} MB; restored 1 document + state + notes; re-import skipped`;
  });
  await run('many documents: 40 × 1 MB saved and listed; storage estimate reported', async () => {
    const t0 = performance.now();
    for (let i = 0; i < 40; i++) await vault.addDoc({ name: `doc-${i}.pdf`, title: `ឯកសារ ${i}`, kind: 'pdf' }, [{ name: 'f', type: '', data: bytes(1_000_000, i + 1).buffer }]);
    const ms = Math.round(performance.now() - t0);
    const t1 = performance.now();
    const docs = await vault.listDocs();
    const listMs = Math.round(performance.now() - t1);
    const e = await vault.estimate();
    ok(docs.length === 41, 'count ' + docs.length);
    return `40 saves in ${ms} ms, list of 41 in ${listMs} ms, usage ${(e.usage / 1048576).toFixed(0)} MB of ${(e.quota / 1073741824).toFixed(1)} GB quota`;
  });
  await page.evaluate(() => vault.destroy());
  console.log('Page errors:', errors.length ? errors : 'none');
  console.log(`${n - fails}/${n} passed`);
  await browser.close();
  process.exit(fails || errors.length ? 1 : 0);
})();
