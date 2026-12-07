// TEST-ONLY: the v2.1 sync API end to end against a local lane (synthetic data only).
// Usage: tests/run-local-port.sh 7 && node tests/sync-api.mjs http://127.0.0.1:8370
// Plays two devices with real client encryption: the server must only ever see ciphertext.
import * as S from '../public/assets/js/synccrypto.js';
import fs from 'node:fs';

const BASE = (process.argv[2] || process.env.BASE || 'http://127.0.0.1:8370').replace(/\/$/, '');
const STORE = process.argv[3] || process.env.STORE || '';
const PW = process.env.PW || 'meeting-pass-2026';
let pass = 0, fail = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('  ok  ' + name); } else { fail++; console.log('  FAIL ' + name + ' ' + extra); } };

function client() {
  const jar = new Map(); let csrf = '';
  const cookie = () => [...jar].map(([k, v]) => k + '=' + v).join('; ');
  const keep = (r) => { for (const c of r.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); } };
  const c = {
    device: '',
    async start() { const r = await fetch(BASE + '/api/session.php', { headers: { cookie: cookie() } }); keep(r); csrf = (await r.json()).csrf; },
    async login() { const r = await c.raw('/api/login.php', { password: PW }); csrf = r.body.csrf || csrf; return r; },
    async raw(path, body, extra = {}) {
      const r = await fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, cookie: cookie(), ...(c.device ? { 'x-sync-device': c.device } : {}), ...extra }, body: JSON.stringify(body) });
      keep(r); let j = {}; try { j = await r.json(); } catch (_) {}
      return { status: r.status, body: j };
    },
    sync(a, body = {}, extra) { return c.raw('/api/sync.php', { a, ...body }, extra); },
  };
  return c;
}

const A = client(), B = client(), X = client();
await A.start(); await B.start(); await X.start();

console.log('1 access control');
ok((await X.sync('info')).status === 401, 'not signed in → 401');
ok((await A.raw('/api/sync.php', { a: 'info' }, { 'x-csrf-token': 'wrong' })).status === 403, 'bad CSRF token → 403');
ok((await A.raw('/api/sync.php', { a: 'info' }, { origin: 'https://evil.example' })).status === 403, 'other origin → 403');
await A.login(); await B.login();
let r = await A.sync('info');
ok(r.status === 200 && r.body.library === false && r.body.pieceMax > 100000, 'signed in: no library yet', JSON.stringify(r.body));

console.log('2 library setup (device A)');
const lk = S.LibraryKeys.generate(); const keys = await S.LibraryKeys.from(lk);
const code = S.newRecoveryCode();
r = await A.sync('setup', { auth: keys.auth, label: 'iPad (test)', envelopes: { recovery: await S.wrapWithCode(lk, code, 'recovery') } });
ok(r.status === 200 && r.body.device?.token, 'setup creates the library and device A');
A.device = r.body.device.token; const devA = r.body.device.id;
ok((await A.sync('setup', { auth: keys.auth, envelopes: {} })).status === 409, 'second setup refused (no overwrite)');
ok((await A.sync('changes')).status === 200, 'device token accepted');
ok((await B.sync('changes')).status === 401, 'no device token → 401');

console.log('3 device B joins with the recovery code');
r = await B.sync('envelopes');
const lkB = await S.unwrapWithCode(r.body.envelopes.recovery.data, code, 'recovery');
const keysB = await S.LibraryKeys.from(lkB);
ok((await B.sync('register', { auth: (await S.LibraryKeys.from(S.LibraryKeys.generate())).auth })).status === 403, 'wrong library key → refused');
r = await B.sync('register', { auth: keysB.auth, label: 'phone (test)' });
ok(r.status === 200, 'right key → device B registered'); B.device = r.body.device.token; const devB = r.body.device.id;

console.log('4 records: put, conflict, get, history');
const oid = await keys.oid('doc:synthetic-1');
const v1 = await keys.seal(oid, 'doc:synthetic-1', { title: 'លិខិតសាកល្បង SYNTHETIC', folder: '' });
r = await A.sync('put', { oid, base: 0, data: S.b64(v1) });
ok(r.status === 200 && r.body.ver === 1, 'A stores version 1');
// v3.5 revision check: tiny answer, needs a valid device, follows every write
{ const h = await B.sync('head'); const i = await A.sync('info'); ok(h.status === 200 && h.body.head === i.body.head && h.body.head >= 1 && Object.keys(h.body).length === 2, 'v3.5 head: revision number only, equal to info.head', JSON.stringify(h.body)); }
ok((await X.sync('head')).status === 401, 'v3.5 head: not signed in → 401');
ok((await A.raw('/api/sync.php', { a: 'head' }, { 'x-sync-device': 'forged-token-000000000000000000000000' })).status === 401, 'v3.5 head: forged device token → 401');
r = await B.sync('put', { oid, base: 0, data: S.b64(await keysB.seal(oid, 'doc:synthetic-1', { title: 'B' })) });
ok(r.status === 409 && r.body.current?.ver === 1, 'B with an old base → 409 conflict + current version (no silent overwrite)');
r = await B.sync('changes', { since: 0 });
ok(r.body.changes.length === 1 && r.body.changes[0].oid === oid, 'B sees the change');
r = await B.sync('get', { oids: [oid] });
const opened = await keysB.open(oid, S.unb64(r.body.records[0].data));
ok(opened.value.title.startsWith('លិខិត'), 'B decrypts what A wrote');
r = await B.sync('put', { oid, base: 1, data: S.b64(await keysB.seal(oid, 'doc:synthetic-1', { title: 'v2' })) });
ok(r.body.ver === 2, 'B stores version 2 on the right base');
ok((await A.sync('history', { oid })).body.versions.length === 2, 'history keeps both versions');
r = await A.sync('get', { oids: [oid], ver: 1 });
ok((await keys.open(oid, S.unb64(r.body.records[0].data))).value.title.includes('SYNTHETIC'), 'an older version can be read back');
ok((await A.sync('put', { oid: '../../etc', base: 0, data: 'AA==' })).status === 400, 'path-like name refused');
ok((await A.sync('put', { oid, base: 2, data: '!!notbase64' })).status === 400, 'bad base64 refused');

console.log('5 pieces');
const part = new TextEncoder().encode('%PDF-1.4 synthetic test part '.repeat(1000));
const pc = await keys.sealPiece(part);
ok((await A.sync('piece-put', { pid: pc.pid, data: S.b64(pc.data), sha: '0'.repeat(64) })).body.error === 'integrity', 'wrong checksum → nothing stored');
ok((await A.sync('put', { oid, base: 2, data: S.b64(v1), refs: [pc.pid] })).body.error === 'missing_piece', 'record cannot refer to a piece that is not there');
ok((await A.sync('piece-put', { pid: pc.pid, data: S.b64(pc.data), sha: pc.sha })).body.ok, 'piece stored');
ok((await A.sync('piece-put', { pid: pc.pid, data: S.b64(pc.data), sha: pc.sha })).body.existed, 'same piece again → already there (dedupe)');
ok((await B.sync('has', { pids: [pc.pid, 'x'.repeat(32)] })).body.have.length === 1, 'has() lists only stored pieces');
r = await B.sync('piece-get', { pid: pc.pid });
ok((await keysB.openPiece(pc.pid, S.unb64(r.body.data), pc.plainSha)).length === part.length, 'B downloads and verifies the piece');
ok((await A.sync('put', { oid, base: 2, data: S.b64(v1), refs: [pc.pid] })).body.ver === 3, 'record with a piece stored');

console.log('6 delete, bin, restore');
ok((await A.sync('delete', { oid, base: 2 })).status === 409, 'delete on an old base refused');
ok((await A.sync('delete', { oid, base: 3 })).body.ok, 'moved to the bin');
ok((await B.sync('bin')).body.items.some((i) => i.oid === oid), 'listed in the bin');
r = await B.sync('changes', { since: 0 });
ok(r.body.changes.find((c) => c.oid === oid).deleted === true, 'B learns it was deleted');
ok((await B.sync('restore', { oid })).body.ok, 'restored');
ok((await B.sync('get', { oids: [oid] })).body.records[0].deleted === false, 'back in the library');

console.log('7 pairing a third device (server only relays)');
const C = client(); await C.start(); await C.login();
const n = await S.pairKeys();
r = await C.sync('pair-start', { pub: n.pub }); const pcode = r.body.code;
ok(/^\d{8}$/.test(pcode), 'new device gets a pairing code');
const o = await S.pairKeys();
r = await A.sync('pair-lookup', { code: pcode });
ok(r.body.pub === n.pub, 'existing device finds the new device\'s public key');
ok((await A.sync('pair-answer', { code: pcode, pub: o.pub })).body.ok, 'existing device answers');
r = await C.sync('pair-poll', { code: pcode, pub: n.pub });
ok(r.body.pubOld === o.pub && r.body.box === null, 'new device sees the answer, no key yet');
ok(await S.pairCompare(n.pub, r.body.pubOld) === await S.pairCompare(n.pub, o.pub), 'both screens show the same comparison number');
ok((await A.sync('pair-send', { code: pcode, box: await S.pairSeal(o.kp, n.pub, o.pub, lk) })).body.ok, 'sealed key sent');
ok((await C.sync('pair-poll', { code: pcode, pub: 'A'.repeat(87) })).status === 404, 'poll with another public key refused');
r = await C.sync('pair-poll', { code: pcode, pub: n.pub });
const lkC = await S.pairOpen(n.kp, n.pub, o.pub, r.body.box);
ok(S.b64u(lkC) === S.b64u(lk), 'new device receives the library key');
ok((await C.sync('pair-poll', { code: pcode, pub: n.pub })).status === 404, 'pairing record removed after delivery');
let limited = false;
for (let i = 0; i < 12; i++) { const q = await A.sync('pair-lookup', { code: String(10000000 + i) }); if (q.status === 429) { limited = true; break; } }
ok(limited, 'guessing pairing codes is stopped after 10 wrong codes');

console.log('8 devices and revocation');
r = await A.sync('devices');
ok(r.body.devices.length === 2 && r.body.me === devA, 'device list');
ok((await A.sync('revoke', { id: devB })).body.ok, 'A removes B');
ok((await B.sync('changes')).status === 401, 'B is refused at once');
r = await B.sync('info');
ok(r.body.deviceRevoked === true, 'B is told it was removed');

console.log('8b key change: refusals (the full change is tested in sync-engine.mjs)');
ok((await A.sync('rotate-begin', { auth: S.b64u(new Uint8Array(32)) })).body.error === 'bad_key', 'rotate-begin with a wrong key is refused');
ok((await A.sync('rotate-commit', { auth: keys.auth, newAuth: S.b64u(new Uint8Array(32).fill(1)) })).body.error === 'not_started', 'rotate-commit without rotate-begin is refused');
ok((await B.sync('rotate-begin', { auth: keys.auth })).status === 401, 'a removed device cannot start a key change');

console.log('9 the server holds no plaintext');
if (STORE && fs.existsSync(STORE + '/sync')) {
  const all = [];
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = d + '/' + f.name; if (f.isDirectory()) walk(p); else all.push(fs.readFileSync(p)); } };
  walk(STORE + '/sync');
  const needles = ['SYNTHETIC', 'លិខិត', 'synthetic test part', 'doc:synthetic-1', S.b64u(lk), code.replace(/-/g, '')];
  ok(all.length > 3 && !all.some((b) => needles.some((x) => b.includes(Buffer.from(x)))), `no titles, file contents, item names, library key or recovery code in ${all.length} server files`);
} else ok(false, 'store path not given');

console.log(`\nsync-api: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
