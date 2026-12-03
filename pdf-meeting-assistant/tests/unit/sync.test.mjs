import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../../public/assets/js/synccrypto.js';
import { merge3 } from '../../public/assets/js/syncmerge.js';

test('records: sealed with a per-record key, bound to their name, padded; wrong key or swapped name refused', async () => {
  const k = await S.LibraryKeys.from(S.LibraryKeys.generate());
  const oid = await k.oid('doc:abc');
  assert.equal(oid, await k.oid('doc:abc'), 'same name on every device');
  assert.notEqual(oid, await k.oid('doc:abd'));
  const value = { title: 'លិខិតសាកល្បង', n: 3 };
  const sealed = await k.seal(oid, 'doc:abc', value);
  assert.ok(!new TextDecoder().decode(sealed).includes('លិខិត'), 'no plaintext in the ciphertext');
  assert.deepEqual(await k.open(oid, sealed), { key: 'doc:abc', value, n: undefined, del: false });
  const v5 = await k.open(oid, await k.seal(oid, 'doc:abc', value, 5));
  assert.equal(v5.n, 5, 'the written version travels inside the encryption');
  const tomb = await k.open(oid, await k.seal(oid, 'doc:abc', null, 6, true));
  assert.equal(tomb.del, true, 'a deletion is an encrypted record');
  const a = await k.seal(oid, 'doc:abc', { t: 'x' }), b = await k.seal(oid, 'doc:abc', { t: 'x'.repeat(300) });
  assert.equal(a.length, b.length, 'small size differences are hidden by padding');
  await assert.rejects(k.open(await k.oid('doc:other'), sealed), { code: 'decrypt' }, 'a record moved to another name is refused');
  const k2 = await S.LibraryKeys.from(S.LibraryKeys.generate());
  await assert.rejects(k2.open(oid, sealed), { code: 'decrypt' }, 'another library cannot read it');
  const bad = new TextDecoder().decode(sealed).replace(/"ct":"(.)/, (m0, c) => `"ct":"${c === 'A' ? 'B' : 'A'}`);
  await assert.rejects(k.open(oid, new TextEncoder().encode(bad)), { code: 'decrypt' }, 'tampering is detected');
});

test('pieces: identical parts get the same name (dedupe), changes are detected', async () => {
  const k = await S.LibraryKeys.from(S.LibraryKeys.generate());
  const part = new TextEncoder().encode('%PDF-1.7 synthetic part');
  const p1 = await k.sealPiece(part), p2 = await k.sealPiece(part);
  assert.equal(p1.pid, p2.pid);
  assert.equal(p1.sha, await S.sha256hex(p1.data));
  assert.deepEqual([...await k.openPiece(p1.pid, p1.data, p1.plainSha)], [...part]);
  const t = new Uint8Array(p1.data); t[20] ^= 1;
  await assert.rejects(k.openPiece(p1.pid, t, p1.plainSha), { code: 'decrypt' });
  await assert.rejects(k.openPiece(p1.pid, p1.data, '0'.repeat(64)), (e) => ['decrypt', 'integrity'].includes(e.code), 'wrong expected hash');
});

test('library keys keep working after the caller wipes its copy of the key', async () => {
  const lk = S.LibraryKeys.generate();
  const k = await S.LibraryKeys.from(lk);
  const part = new TextEncoder().encode('synthetic');
  const pc = await k.sealPiece(part);
  lk.fill(0);
  assert.deepEqual([...await k.openPiece(pc.pid, pc.data, pc.plainSha)], [...part]);
});

test('recovery code: 26 characters with check characters; typing variations accepted; wraps the library key', async () => {
  const code = S.newRecoveryCode();
  assert.match(code, /^([A-HJ-NP-Z2-9]{4}-){6}[A-HJ-NP-Z2-9]{2}$/);
  assert.ok(S.parseRecoveryCode(code.toLowerCase().replace(/-/g, ' ')), 'lower case with spaces');
  const wrong = code.slice(0, 5) + (code[5] === 'A' ? 'B' : 'A') + code.slice(6);
  assert.equal(S.parseRecoveryCode(wrong), null, 'one wrong character is caught by the check characters');
  const lk = S.LibraryKeys.generate();
  const env = await S.wrapWithCode(lk, code, 'recovery');
  assert.deepEqual([...await S.unwrapWithCode(env, code, 'recovery')], [...lk]);
  await assert.rejects(S.unwrapWithCode(env, S.newRecoveryCode(), 'recovery'), { code: 'decrypt' });
  await assert.rejects(S.unwrapWithCode(env, code, 'family'), { code: 'decrypt' }, 'a recovery envelope is not a family envelope');
});

test('pairing: both devices compute the same comparison number; a swapped key changes it; only the new device can open', async () => {
  const n = await S.pairKeys(), o = await S.pairKeys(), evil = await S.pairKeys();
  assert.equal(await S.pairCompare(n.pub, o.pub), await S.pairCompare(n.pub, o.pub));
  assert.notEqual(await S.pairCompare(n.pub, o.pub), await S.pairCompare(evil.pub, o.pub));
  const lk = S.LibraryKeys.generate();
  const box = await S.pairSeal(o.kp, n.pub, o.pub, lk);
  assert.deepEqual([...await S.pairOpen(n.kp, n.pub, o.pub, box)], [...lk]);
  await assert.rejects(S.pairOpen(evil.kp, evil.pub, o.pub, box), { code: 'decrypt' });
});

test('auth value: derived one-way from the library key, same on every device', async () => {
  const lk = S.LibraryKeys.generate();
  const a = await S.LibraryKeys.from(lk), b = await S.LibraryKeys.from(new Uint8Array(lk));
  assert.equal(a.auth, b.auth);
  assert.ok(!a.auth.includes(S.b64u(lk)));
  assert.equal(S.b64(new Uint8Array([251, 255])), '+/8=', 'standard base64 for the server');
});

test('merge: one-sided changes, field-by-field, time stamps, real conflicts reported', () => {
  const base = { title: 'A', folder: '', fav: false, updatedAt: 1 };
  let r = merge3(base, { ...base, title: 'B', updatedAt: 5 }, { ...base, fav: true, updatedAt: 7 });
  assert.deepEqual(r.value, { title: 'B', folder: '', fav: true, updatedAt: 7 });
  assert.equal(r.conflicts.length, 0);
  r = merge3(base, { ...base, title: 'mine' }, { ...base, title: 'theirs' });
  assert.equal(r.value.title, 'theirs');
  assert.deepEqual(r.conflicts, [{ path: '/title', local: 'mine', remote: 'theirs' }], 'both values are kept for the user');
  r = merge3(undefined, { a: 1 }, { a: 1 });
  assert.deepEqual(r.value, { a: 1 });
});

test('merge: calendar-like lists by id — additions on both sides, edit beats delete, untouched delete applies', () => {
  const ev = (id, t) => ({ id, title: t });
  const base = { events: [ev('1', 'a'), ev('2', 'b'), ev('3', 'c')] };
  const local = { events: [ev('1', 'a*'), ev('3', 'c'), ev('4', 'new here')] };          // edited 1, deleted 2, added 4
  const remote = { events: [ev('1', 'a'), ev('2', 'b'), ev('5', 'new there')] };         // deleted 3, added 5
  const r = merge3(base, local, remote);
  assert.deepEqual(r.value.events.map((e) => e.id + ':' + e.title).sort(), ['1:a*', '4:new here', '5:new there']);
  const r2 = merge3(base, { events: [ev('1', 'a'), ev('3', 'c')] }, { events: [ev('1', 'a'), ev('2', 'b edited'), ev('3', 'c')] });
  assert.ok(r2.value.events.some((e) => e.id === '2' && e.title === 'b edited'), 'deleted here but edited there → kept');
  assert.equal(r2.conflicts[0].kind, 'kept-edited');
});

test('merge: pen strokes without ids merge as sets (both devices\' new strokes kept; erased stroke stays erased)', () => {
  const s = (n) => ({ page: 1, pts: [{ nx: n, ny: n }] });
  const base = { annotations: [s(0.1), s(0.2)] };
  const r = merge3(base, { annotations: [s(0.1), s(0.3)] }, { annotations: [s(0.1), s(0.2), s(0.4)] });
  assert.deepEqual(r.value.annotations.map((a) => a.pts[0].nx).sort(), [0.1, 0.3, 0.4]);
  const t = merge3({ tags: [] }, { tags: ['x'] }, { tags: ['x'] });
  assert.deepEqual(t.value.tags, ['x'], 'the same addition on both sides counts once');
});
