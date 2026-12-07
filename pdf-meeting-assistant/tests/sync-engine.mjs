// TEST-ONLY: the v2.1 sync engine with two simulated devices against the real PHP sync API (local lane).
// Usage: tests/run-local-port.sh 7 && node tests/sync-engine.mjs http://127.0.0.1:8370 /tmp/mas-lane-7
// Each device has an in-memory stand-in for the encrypted vault with the same methods. Synthetic data only.
import { SyncEngine } from '../public/assets/js/sync.js';
import * as S from '../public/assets/js/synccrypto.js';
import fs from 'node:fs';
import path from 'node:path';

const BASE = (process.argv[2] || process.env.BASE || 'http://127.0.0.1:8370').replace(/\/$/, '');
const STORE = process.argv[3] || process.env.STORE || '/tmp/mas-lane-7';
let pass = 0, fail = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('  ok  ' + name); } else { fail++; console.log('  FAIL ' + name + ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra))); } };
const clone = (v) => (v == null ? v : structuredClone(v));

class MemVault {
  constructor() { this.docs = new Map(); this.files = new Map(); this.state = new Map(); this.kv = new Map(); this.n = 0; }
  async listDocs() { return [...this.docs.entries()].map(([id, d]) => ({ ...clone(d), id })); }
  async getDoc(id) { const d = this.docs.get(id); return d ? { ...clone(d), id } : null; }
  async addDoc(meta, files) {
    const id = 'doc' + (++this.n) + Math.random().toString(36).slice(2, 8);
    const now = Date.now();
    const full = { folder: '', fav: false, lastPage: 0, ...meta, files: files.map((f) => ({ name: f.name, type: f.type, role: f.role || 'file', info: null, size: f.data.size, chunks: 1 })), size: files.reduce((a, f) => a + f.data.size, 0), createdAt: now, updatedAt: now, openedAt: now };
    this.docs.set(id, full); this.files.set(id, files.map((f) => ({ name: f.name, type: f.type, role: f.role || 'file', info: null, blob: f.data })));
    return { ...clone(full), id };
  }
  async updateDoc(id, patch) { const d = this.docs.get(id); const full = { ...d, ...patch, updatedAt: patch.updatedAt === false ? d.updatedAt : Date.now() }; this.docs.set(id, full); return { ...clone(full), id }; }
  async replaceFiles(id, files, patch = {}) {
    const d = this.docs.get(id); const gen = (d.gen || 0) + 1;
    const full = { ...d, ...patch, files: files.map((f) => ({ name: f.name, type: f.type, role: f.role, info: f.info, size: f.data.size, chunks: 1, slot: 'g' + gen })), size: files.reduce((a, f) => a + f.data.size, 0), gen, updatedAt: patch.updatedAt === false ? d.updatedAt : Date.now() };
    this.docs.set(id, full); this.files.set(id, files.map((f) => ({ name: f.name, type: f.type, role: f.role, info: f.info, blob: f.data })));
    return { ...clone(full), id };
  }
  async loadFiles(id) { const d = await this.getDoc(id); const f = this.files.get(id); if (!d || !f) { const e = new Error('missing'); e.code = 'missing'; throw e; } return { doc: d, files: f }; }
  async saveState(id, st) { this.state.set(id, clone(st)); this.docs.get(id).updatedAt = Date.now(); }
  async loadState(id) { return clone(this.state.get(id)) ?? null; }
  async putState(id, st) { this.state.set(id, clone(st)); }
  // v3.5: the real vault's atomic read-modify-write of a document's details (same contract, in memory)
  async mutateDoc(id, fn) { const cur = await this.getDoc(id).catch(() => null); const next = await fn(cur || null); return next ? this.putDocMeta(id, next) : cur; }
  async putDocMeta(id, meta) { const full = { ...clone(meta) }; delete full.id; if (!full.updatedAt) full.updatedAt = Date.now(); this.docs.set(id, full); return { ...full, id }; }
  async deleteDoc(id) { this.docs.delete(id); this.files.delete(id); this.state.delete(id); }
  async kvSet(k, v) { this.kv.set(k, clone(v)); }
  async kvGet(k) { return clone(this.kv.get(k)) ?? null; }
  async kvDel(k) { this.kv.delete(k); }
  async kvKeys(p = '') { return [...this.kv.keys()].filter((k) => k.startsWith(p)); }
}

function transport() {
  const jar = new Map(); let csrf = '';
  const cookie = () => [...jar].map(([k, v]) => k + '=' + v).join('; ');
  const keep = (r) => { for (const c of r.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); } };
  const post = async (p, body, token) => {
    const r = await fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, cookie: cookie(), ...(token ? { 'x-sync-device': token } : {}) }, body: JSON.stringify(body) });
    keep(r); let j = {}; try { j = await r.json(); } catch (_) {}
    if (!r.ok) { const e = new Error(j.error || 'http_' + r.status); e.code = j.error || 'http_' + r.status; e.status = r.status; e.extra = j; throw e; }
    return j;
  };
  return {
    async login() { const r = await fetch(BASE + '/api/session.php'); keep(r); csrf = (await r.json()).csrf; csrf = (await post('/api/login.php', { password: 'meeting-pass-2026' })).csrf; },
    api: (a, body, token) => post('/api/sync.php', { a, ...body }, token),
  };
}

function device(name) {
  const vault = new MemVault(), t = transport();
  const busy = new Set(); const applied = [];
  const eng = new SyncEngine({ vault, api: t.api, hooks: { busy: (k) => busy.has(k), applied: (k, v) => applied.push(k) } });
  return { name, vault, t, eng, busy, applied };
}
const bytes = (n, seed) => { const u = new Uint8Array(n); let x = seed; for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; u[i] = x & 255; } return new Blob([u], { type: 'application/pdf' }); };
const same = async (a, b) => Buffer.compare(Buffer.from(await a.arrayBuffer()), Buffer.from(await b.arrayBuffer())) === 0;
const snapshot = async (v) => JSON.stringify({ docs: [...v.docs].map(([k, d]) => [k, { ...d, syncFiles: undefined }]), state: [...v.state], kv: [...v.kv].filter(([k]) => !k.startsWith('sync:')) });

const A = device('A'), B = device('B');
await A.t.login(); await B.t.login();

console.log('1 device A: a library with synthetic documents is turned into a synced library');
const big = bytes(9.5 * 1048576, 7);            // several pieces
const d1 = await A.vault.addDoc({ name: 'synthetic-letter.pdf', title: 'លិខិតអញ្ជើញ (SYNTHETIC)', kind: 'pdf', pageCount: 3 }, [{ name: 'synthetic-letter.pdf', type: 'application/pdf', data: bytes(200000, 1) }]);
const d2 = await A.vault.addDoc({ name: 'synthetic-report.pdf', title: 'Report SYNTHETIC', kind: 'pdf', pageCount: 40 }, [{ name: 'synthetic-report.pdf', type: 'application/pdf', data: big }]);
await A.vault.saveState(d1.id, { page: 1, annotations: [{ page: 1, pts: [{ nx: 0.1, ny: 0.1 }] }], selections: [{ id: 's1', text: 'SYNTHETIC selection' }] });
await A.vault.kvSet('notes', { html: '<p>កំណត់ត្រា SYNTHETIC</p>', at: 1 });
await A.vault.kvSet('calendar', { v: 1, events: [{ id: 'e1', title: 'Meeting SYNTHETIC', date: '2026-12-10' }], fired: {}, prefs: {}, at: 1 });
const before = await snapshot(A.vault);
const lk = S.LibraryKeys.generate(), code = S.newRecoveryCode();
await A.eng.create(lk, { recovery: await S.wrapWithCode(lk, code, 'recovery') }, 'A (test)');
let r = await A.eng.sync();
ok(r.pushed === 5 && r.uploaded > big.size, 'first sync uploads 2 documents, 1 state (the report has none), notes, calendar and the file pieces', r);
ok(await snapshot(A.vault) === before, 'nothing on device A was changed or removed by the first sync');
let v = await A.eng.verify();
ok(v.allGood && v.records === 5 && v.pieces >= 4, 'everything read back from the server opens and matches', v);
r = await A.eng.sync();
ok(r.pushed === 0 && r.pulled === 0, 'a second sync has nothing to do', r);

console.log('2 device B joins with the recovery code');
const env = (await B.t.api('envelopes', {}, '')).envelopes.recovery.data;
await B.eng.join(await S.unwrapWithCode(env, code, 'recovery'), 'B (test)');
r = await B.eng.sync();
ok(r.pulled === 5, 'B receives all 5 records', r);
let bd = await B.vault.getDoc(d2.id);
ok(bd && bd.title === 'Report SYNTHETIC' && bd.remote === true, 'documents arrive as "in the cloud" until opened');
await B.eng.download(d2.id);
ok(await same((await B.vault.loadFiles(d2.id)).files[0].blob, big), 'download: the 9.5 MB file is identical, every piece checked');
bd = await B.vault.getDoc(d2.id);
ok(!bd.remote, 'document is now on B');
ok((await B.vault.loadState(d1.id)).selections[0].text === 'SYNTHETIC selection', 'pen marks / selections arrived');
ok((await B.vault.kvGet('notes')).html.includes('កំណត់ត្រា'), 'notes arrived');
r = await B.eng.sync();
ok(r.pushed === 0, 'downloading does not cause uploads', r);

console.log('3 edits on both devices');
await A.vault.updateDoc(d1.id, { title: 'Renamed on A', updatedAt: false });
await B.vault.updateDoc(d1.id, { fav: true, updatedAt: false });
await A.vault.kvSet('calendar', { v: 1, events: [{ id: 'e1', title: 'Meeting SYNTHETIC', date: '2026-12-10' }, { id: 'e2', title: 'Added on A', date: '2026-12-11' }], fired: {}, prefs: {}, at: 2 });
await B.vault.kvSet('calendar', { v: 1, events: [{ id: 'e1', title: 'Meeting SYNTHETIC', date: '2026-12-10' }, { id: 'e3', title: 'Added on B', date: '2026-12-12' }], fired: {}, prefs: {}, at: 3 });
const stB = await B.vault.loadState(d1.id); stB.annotations.push({ page: 2, pts: [{ nx: 0.5, ny: 0.5 }] }); await B.vault.putState(d1.id, stB);
const stA = await A.vault.loadState(d1.id); stA.annotations.push({ page: 3, pts: [{ nx: 0.7, ny: 0.7 }] }); await A.vault.putState(d1.id, stA);
await A.eng.sync(); await B.eng.sync(); await A.eng.sync();
const a1 = await A.vault.getDoc(d1.id), b1 = await B.vault.getDoc(d1.id);
ok(a1.title === 'Renamed on A' && a1.fav === true && b1.title === 'Renamed on A' && b1.fav === true, 'rename on A + favourite on B → both kept on both devices');
const calA = await A.vault.kvGet('calendar'), calB = await B.vault.kvGet('calendar');
ok(calA.events.map((e) => e.id).sort().join() === 'e1,e2,e3' && calB.events.map((e) => e.id).sort().join() === 'e1,e2,e3', 'meetings added on each device are all kept (no event overwritten)');
const sa = await A.vault.loadState(d1.id), sb = await B.vault.loadState(d1.id);
ok(sa.annotations.length === 3 && sb.annotations.length === 3, 'pen strokes made on both devices are all kept', [sa.annotations.length, sb.annotations.length]);

console.log('4 a real conflict is listed, nothing lost');
await A.vault.kvSet('notes', { html: '<p>A wrote this</p>', at: 10 });
await B.vault.kvSet('notes', { html: '<p>B wrote this</p>', at: 11 });
await A.eng.sync(); await B.eng.sync(); await A.eng.sync();
const cB = await B.eng.conflicts();
ok(cB.some((c) => c.key === 'kv:notes' && c.local === '<p>B wrote this</p>' && c.remote === '<p>A wrote this</p>'), 'B lists the notes conflict with both texts', cB.map((c) => c.key + c.path));
ok((await A.vault.kvGet('notes')).html === (await B.vault.kvGet('notes')).html, 'both devices end with the same notes');

console.log('5 the open document is not changed under the reader');
B.busy.add('state:' + d1.id);
const s5 = await A.vault.loadState(d1.id); s5.page = 9; await A.vault.putState(d1.id, s5);
await A.eng.sync(); r = await B.eng.sync();
ok(r.deferred === 1 && (await B.vault.loadState(d1.id)).page !== 9, 'change waits while the document is open on B', r);
B.busy.delete('state:' + d1.id);
r = await B.eng.sync();
ok((await B.vault.loadState(d1.id)).page === 9 && r.deferred === 0, 'applied once it is closed');

console.log('6 deletion, bin, edit-beats-delete');
await A.vault.deleteDoc(d2.id);
r = await A.eng.sync();
ok(r.deleted === 1, 'deleting on A moves the document to the server bin', r);
r = await B.eng.sync();
ok(!(await B.vault.getDoc(d2.id)), 'B removes it (it was unchanged there)');
const bin = (await A.t.api('bin', {}, A.eng.conf.token)).items;
ok(bin.length === 1, 'kept in the server bin for 30 days', bin.length);
await A.vault.deleteDoc(d1.id);
const s6 = await B.vault.loadState(d1.id); s6.annotations.push({ page: 4, pts: [{ nx: 0.9, ny: 0.9 }] }); await B.vault.putState(d1.id, s6);
await A.eng.sync(); await B.eng.sync(); await A.eng.sync();
ok(await B.vault.getDoc(d1.id) && (await B.vault.loadState(d1.id)).annotations.length === 4, 'deleted on A while B added a pen mark → B keeps it');
ok(await A.vault.getDoc(d1.id) && (await A.vault.loadState(d1.id))?.annotations.length === 4, 'and it comes back on A with the new mark');

console.log('7 a tampered server record is refused');
const recDir = path.join(STORE, 'sync', 'r');
const files = []; const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); f.isDirectory() ? walk(p) : files.push(p); } }; walk(recDir);
const notesOid = A.eng.idx['kv:notes'].oid;
await A.vault.kvSet('notes', { html: '<p>new SYNTHETIC</p>', at: 20 }); await A.eng.sync();
const target = files.concat((() => { const x = []; const w = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); f.isDirectory() ? w(p) : x.push(p); } }; w(recDir); return x; })()).filter((p) => path.basename(p).startsWith(notesOid)).sort().pop();
const raw = JSON.parse(fs.readFileSync(target, 'utf8')); raw.ct = raw.ct.slice(0, 40) + (raw.ct[40] === 'A' ? 'B' : 'A') + raw.ct.slice(41); fs.writeFileSync(target, JSON.stringify(raw));
const notesBefore = (await B.vault.kvGet('notes')).html;
let err = null; try { await B.eng.sync(); } catch (e) { err = e; }
ok(err && err.code === 'decrypt' && (await B.vault.kvGet('notes')).html === notesBefore, 'B stops with an error and keeps its own notes', err && err.code);
await A.vault.kvSet('notes', { html: '<p>repaired SYNTHETIC</p>', at: 21 }); A.eng.idx['kv:notes'].fp = 'x'; await A.eng.sync();
r = await B.eng.sync();
ok((await B.vault.kvGet('notes')).html.includes('repaired'), 'sync continues once a good version is stored');

console.log('7b a server that misbehaves cannot delete or roll back');
const calOid = A.eng.idx['kv:calendar'].oid, calVer = A.eng.idx['kv:calendar'].ver;
const docKey = 'doc:' + d1.id, docOid = A.eng.idx[docKey].oid;
await A.t.api('delete', { oid: docOid, base: A.eng.idx[docKey].ver }, A.eng.conf.token);   // bin entry without an encrypted deletion record
r = await B.eng.sync();
ok(await B.vault.getDoc(d1.id), 'a "deleted" flag set by the server alone does not delete the document on B');
await A.t.api('restore', { oid: docOid }, A.eng.conf.token);
await A.vault.kvSet('calendar', { ...(await A.vault.kvGet('calendar')), at: 99 }); await A.eng.sync();
const recFiles = []; const w2 = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); f.isDirectory() ? w2(p) : recFiles.push(p); } }; w2(recDir);
const oldF = recFiles.find((p) => path.basename(p) === `${calOid}.${calVer}`), newF = recFiles.find((p) => path.basename(p) === `${calOid}.${A.eng.idx['kv:calendar'].ver}`);
fs.copyFileSync(oldF, newF);                                                        // old ciphertext served as the newest version
const calBefore = JSON.stringify(await B.vault.kvGet('calendar'));
err = null; try { await B.eng.sync(); } catch (e) { err = e; }
ok(err && err.code === 'stale' && JSON.stringify(await B.vault.kvGet('calendar')) === calBefore, 'an old record passed off as the newest version is refused', err && err.code);
await A.vault.kvSet('calendar', { ...(await A.vault.kvGet('calendar')), at: 100 }); await A.eng.sync();
r = await B.eng.sync();
ok((await B.vault.kvGet('calendar')).at === 100, 'sync continues with the next good version');

console.log('8 removing device B');
const devs = (await A.t.api('devices', {}, A.eng.conf.token)).devices;
const bId = B.eng.conf.deviceId;
await A.t.api('revoke', { id: bId }, A.eng.conf.token);
const docsOnB = (await B.vault.listDocs()).length;
err = null; try { await B.eng.sync(); } catch (e) { err = e; }
ok(err && err.code === 'device_revoked' && B.eng.state === 'revoked' && !B.eng.enabled, 'B learns it was removed and stops syncing', devs.length);
ok((await B.vault.listDocs()).length === docsOnB && !(await B.vault.kvKeys('sync:')).length, 'B keeps its documents; its sync keys are removed');

console.log('8b changing the Library Key: other devices removed, everything re-encrypted, old key useless');
{
  const C = device('C'); await C.t.login();
  const oldLk = S.unb64u(A.eng.conf.lk);
  await C.eng.join(oldLk, 'C'); await C.eng.sync();
  const dc = await C.vault.addDoc({ name: 'synthetic-from-c.pdf', title: 'From C SYNTHETIC', kind: 'pdf', pageCount: 2 }, [{ name: 'synthetic-from-c.pdf', type: 'application/pdf', data: bytes(300000, 11) }]);
  await C.eng.sync(); await A.eng.sync();
  ok((await A.vault.getDoc(dc.id))?.remote === true, 'before: A has a document that is only in the cloud');
  const oldOids = Object.values(A.eng.idx).map((e) => e.oid);
  const newLk = S.LibraryKeys.generate();
  const code = S.newRecoveryCode();
  const env = { recovery: await S.wrapWithCode(newLk, code, 'recovery') };
  // interruption 1: the server switches, but the answer never reaches the device
  const realApi = A.eng.api; let cut = true;
  A.eng.api = async (a, b, tok) => { const r = await realApi(a, b, tok); if (a === 'rotate-commit' && cut) { cut = false; const e = new Error('net'); e.code = 'net'; throw e; } return r; };
  const steps = []; let err = null;
  try { await A.eng.rotate(newLk, env, (s) => steps.push(s)); } catch (e) { err = e; }
  ok(err && err.code === 'net' && steps.join() === 'sync,download,begin,upload,verify,commit', 'all steps ran up to the switch', steps.join());
  ok((await A.vault.getDoc(dc.id))?.remote === false, 'the cloud-only document was downloaded first');
  ok(S.b64u(newLk) !== A.eng.conf.lk, 'device not yet switched (answer lost)');
  await A.eng.sync();
  ok(A.eng.conf.lk === S.b64u(newLk) && !(await A.vault.kvKeys('sync:new:')).length, 'next sync finishes the switch on the device');
  A.eng.api = realApi;
  err = null; try { await C.eng.sync(); } catch (e) { err = e; }
  ok(err && err.code === 'device_revoked' && (await C.vault.listDocs()).length >= 1, 'the other device was removed and keeps its documents');
  const X = device('X'); await X.t.login();
  err = null; try { await X.eng.join(oldLk, 'X'); } catch (e) { err = e; }
  ok(err && err.code === 'bad_key', 'the OLD key can no longer add a device', err && err.code);
  const gone = await A.t.api('get', { oids: oldOids.slice(0, 50) }, A.eng.conf.token);
  ok(gone.records.length === 0, 'records under the old key are deleted from the server', gone.records.length);
  const envs = (await X.t.api('envelopes', {}, '')).envelopes;
  ok(S.b64u(await S.unwrapWithCode(envs.recovery.data, code, 'recovery')) === S.b64u(newLk), 'the NEW recovery code opens the new key');
  const D = device('D'); await D.t.login();
  await D.eng.join(newLk, 'D'); await D.eng.sync();
  const want = (await A.vault.listDocs()).length;
  ok((await D.vault.listDocs()).length === want, 'a device joining with the new key gets every document', `${(await D.vault.listDocs()).length}/${want}`);
  const got = await D.eng.download(dc.id);
  ok(got && !got.remote && await same((await D.vault.loadFiles(dc.id)).files[0].blob, (await A.vault.loadFiles(dc.id)).files[0].blob), 'its files open and match exactly');
  ok(JSON.stringify(await D.vault.kvGet('calendar')) === JSON.stringify(await A.vault.kvGet('calendar')), 'meetings match');
  // interruption 2: the switch request never reaches the server → the old (current) key stays; the next sync completes it
  const lk3 = S.LibraryKeys.generate();
  cut = true;
  A.eng.api = async (a, b, tok) => { if (a === 'rotate-commit' && cut) { cut = false; const e = new Error('net'); e.code = 'net'; throw e; } return realApi(a, b, tok); };
  err = null; try { await A.eng.rotate(lk3, { recovery: await S.wrapWithCode(lk3, code, 'recovery') }); } catch (e) { err = e; }
  const Y = device('Y'); await Y.t.login();
  let regOld = null; try { await Y.eng.join(newLk, 'Y'); regOld = 'ok'; } catch (e) { regOld = e.code; }
  ok(err && err.code === 'net' && regOld === 'ok', 'interrupted before the server switched: the current key still works', regOld);
  await A.eng.sync();
  A.eng.api = realApi;
  ok(A.eng.conf.lk === S.b64u(lk3), 'the next sync completes the change');
  err = null; try { await Y.eng.sync(); } catch (e) { err = e; }
  ok(err && err.code === 'device_revoked', 'a device added with the old key during the change is removed by the switch', err && err.code);
  const r3 = await A.eng.verify();
  ok(r3.allGood, 'everything on the server opens with the newest key', r3);
}

console.log('9 turning sync off keeps local data');
const n = (await A.vault.listDocs()).length;
await A.eng.turnOff();
ok((await A.vault.listDocs()).length === n && !A.eng.enabled, 'documents stay on A');

console.log(`\nsync-engine: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
