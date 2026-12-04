// v2.1 sync — cryptography. Only standard WebCrypto primitives: AES-GCM-256, HKDF-SHA-256, HMAC-SHA-256,
// SHA-256, ECDH P-256. Nothing here is a home-made algorithm; this module only combines them.
//
//   Library Key (LK, 32 random bytes) ──HKDF──► wrap key (AES-GCM)  : encrypts each record's own random item key
//                                      ├──────► name key (HMAC)    : opaque server names for items and pieces
//                                      └──────► auth value          : proves to the server that a device holds LK
//   record  = AES-GCM(item key, JSON)  — item key wrapped by the wrap key; both bound to the record name
//   piece   = AES-GCM(piece key, file part) — piece key = HKDF(LK, salt = SHA-256(part)), so identical parts get
//             the same name (dedupe inside this library only) and any change to a stored piece is detected
//   recovery code: 24 random characters (120 bits) + 2 check characters; it wraps LK for a new device
//   pairing: ECDH P-256 between two devices; both show the same 6-digit comparison number before LK is sent

const te = new TextEncoder(), td = new TextDecoder();
const subtle = () => globalThis.crypto.subtle;
const rnd = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

export const b64u = (u8) => { let s = ''; const a = new Uint8Array(u8); for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
export const unb64u = (s) => { const t = String(s).replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(t + '==='.slice((t.length + 3) % 4)), (c) => c.charCodeAt(0)); };
/** Standard base64 (what PHP's base64_decode(…, true) expects). */
export const b64 = (u8) => { const u = b64u(u8); return u.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (u.length % 4)) % 4); };
export const unb64 = (s) => unb64u(s);
const hex = (u8) => [...new Uint8Array(u8)].map((x) => x.toString(16).padStart(2, '0')).join('');
const cat = (...parts) => { const n = parts.reduce((a, p) => a + p.byteLength, 0); const o = new Uint8Array(n); let i = 0; for (const p of parts) { o.set(new Uint8Array(p), i); i += p.byteLength; } return o; };

export class SyncCryptoError extends Error { constructor(code) { super(code); this.code = code; } }

export async function sha256(data) { return new Uint8Array(await subtle().digest('SHA-256', data)); }
export async function sha256hex(data) { return hex(await sha256(data)); }

async function hkdfBits(ikm, info, salt = new Uint8Array(32), bits = 256) {
  const base = await subtle().importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await subtle().deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: te.encode(info) }, base, bits));
}
const aesKey = (raw, uses = ['encrypt', 'decrypt']) => subtle().importKey('raw', raw, { name: 'AES-GCM' }, false, uses);
async function gcmEnc(key, data, aad) { const iv = rnd(12); return cat(iv, await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(aad) }, key, data)); }
async function gcmDec(key, buf, aad) {
  const u = new Uint8Array(buf);
  try { return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12), additionalData: te.encode(aad) }, key, u.subarray(12))); }
  catch (_) { throw new SyncCryptoError('decrypt'); }
}

/** Everything derived from one Library Key. Keep the instance only while the app is unlocked. */
export class LibraryKeys {
  static generate() { return rnd(32); }
  static async from(lk) {
    if (!(lk instanceof Uint8Array) || lk.length !== 32) throw new SyncCryptoError('bad_key');
    const k = new LibraryKeys();
    k.lk = new Uint8Array(lk);        // own copy: callers may wipe theirs
    k.wrap = await aesKey(await hkdfBits(lk, 'chandydocument sync v1 wrap'));
    k.name = await subtle().importKey('raw', await hkdfBits(lk, 'chandydocument sync v1 name'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    k.auth = b64u(await hkdfBits(lk, 'chandydocument sync v1 auth'));
    return k;
  }

  /** Opaque server name of a local item ("doc:abc", "kv:calendar" …): same on every device, reveals nothing. */
  async oid(localKey) { return b64u(new Uint8Array(await subtle().sign('HMAC', this.name, te.encode('item:' + localKey)))).slice(0, 32); }

  /**
   * Encrypt a record. The payload carries its own local key (so the receiving device knows what it is), the
   * version number it is written as (so a server cannot pass an old record off as a newer one) and, for a
   * deletion, d = true (so only a device holding the key can delete — the server's own "deleted" flag is not trusted).
   */
  async seal(oid, key, value, n, del = false) {
    const itemKeyRaw = rnd(32);
    const plain = te.encode(JSON.stringify({ k: key, v: value, ...(n !== undefined ? { n } : {}), ...(del ? { d: true } : {}) }));
    // pad to 512-byte steps so sizes reveal less
    const padded = cat(new Uint32Array([plain.byteLength]).buffer, plain, new Uint8Array((512 - ((plain.byteLength + 4) % 512)) % 512));
    const wk = await gcmEnc(this.wrap, itemKeyRaw, 'wk:' + oid);
    const ct = await gcmEnc(await aesKey(itemKeyRaw), padded, 'rec:' + oid);
    return te.encode(JSON.stringify({ v: 1, wk: b64u(wk), ct: b64u(ct) }));
  }

  async open(oid, bytes) {
    let o;
    try { o = JSON.parse(td.decode(bytes)); } catch (_) { throw new SyncCryptoError('decrypt'); }
    if (!o || o.v !== 1) throw new SyncCryptoError('decrypt');
    const itemKeyRaw = await gcmDec(this.wrap, unb64u(o.wk), 'wk:' + oid);
    const padded = await gcmDec(await aesKey(itemKeyRaw), unb64u(o.ct), 'rec:' + oid);
    const n = new DataView(padded.buffer, padded.byteOffset, 4).getUint32(0, true);
    if (n > padded.byteLength - 4) throw new SyncCryptoError('decrypt');
    const r = JSON.parse(td.decode(padded.subarray(4, 4 + n)));
    return { key: r.k, value: r.v, n: r.n, del: r.d === true };
  }

  /** Encrypt one part of a file. Returns {pid, data, sha} — sha is of the encrypted bytes (checked by the server). */
  async sealPiece(part) {
    const h = await sha256(part);
    const pid = b64u(new Uint8Array(await subtle().sign('HMAC', this.name, cat(te.encode('piece:'), h)))).slice(0, 32);
    const key = await aesKey(await hkdfBits(this.lk, 'chandydocument sync v1 piece', h));
    const data = await gcmEnc(key, part, 'piece:' + pid);
    return { pid, data, sha: await sha256hex(data), plainSha: hex(h) };
  }

  /** Decrypt a piece and check it is exactly the part that was stored (plainSha from the encrypted file list). */
  async openPiece(pid, data, plainSha) {
    const h = Uint8Array.from(plainSha.match(/../g).map((x) => parseInt(x, 16)));
    const key = await aesKey(await hkdfBits(this.lk, 'chandydocument sync v1 piece', h));
    const part = await gcmDec(key, data, 'piece:' + pid);
    if (hex(await sha256(part)) !== plainSha) throw new SyncCryptoError('integrity');
    return part;
  }
}

// ------------------------------------------------------------------ recovery code
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';          // 32 symbols, no I O 0 1
function checkChars(body) {
  let a = 0, b = 0;
  for (let i = 0; i < body.length; i++) { const v = ALPHA.indexOf(body[i]); a = (a + v * (i + 1)) % 32; b = (b * 7 + v + 3) % 32; }
  return ALPHA[a] + ALPHA[b];
}
export function newRecoveryCode() {
  const r = rnd(24);
  const body = [...r].map((x) => ALPHA[x & 31]).join('');      // 24 × 5 bits = 120 bits
  return formatCode(body + checkChars(body));
}
export const formatCode = (raw) => raw.match(/.{1,4}/g).join('-');
/** Normalise what was typed (lower case, spaces, dashes); null if a character or the check characters are wrong. */
export function parseRecoveryCode(typed) {
  const s = String(typed || '').toUpperCase().replace(/[\s-]/g, '');
  if (s.length !== 26 || [...s].some((c) => !ALPHA.includes(c))) return null;
  const body = s.slice(0, 24);
  return checkChars(body) === s.slice(24) ? body : null;
}
async function recoveryKey(body, kind) { return aesKey(await hkdfBits(te.encode(body), 'chandydocument recovery v1 ' + kind)); }
/** Library Key wrapped by a recovery code (what the server keeps for "recovery" / "family"). */
export async function wrapWithCode(lk, code, kind) {
  const body = parseRecoveryCode(code);
  if (!body) throw new SyncCryptoError('bad_code');
  return b64u(await gcmEnc(await recoveryKey(body, kind), lk, 'lk:' + kind));
}
export async function unwrapWithCode(envelope, code, kind) {
  const body = parseRecoveryCode(code);
  if (!body) throw new SyncCryptoError('bad_code');
  return gcmDec(await recoveryKey(body, kind), unb64u(envelope), 'lk:' + kind);
}

// ------------------------------------------------------------------ v3.3 account envelope (sign in → sync)
// The Library Key wrapped by a key derived ON THE DEVICE from the account password (PBKDF2-SHA-256, 600,000
// iterations, its own random salt — not the local vault's salt), AES-GCM with the purpose bound in. The server stores
// only this envelope. Owner-approved trade-off (4 Dec 2026): whoever learns the password (e.g. by controlling the
// server during a sign-in) can open the library; stolen server files alone need the password to be guessed.
export const ACCOUNT_ITERATIONS = 600_000;
async function accountKey(password, salt, iterations) {
  const base = await subtle().importKey('raw', te.encode(String(password)), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await subtle().deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, 256));
  return aesKey(await hkdfBits(bits, 'chandydocument account v1'));
}
/** "p1.<salt>.<iterations>.<sealed key>" (base64url parts; the server's envelope field allows these characters). */
export async function wrapWithPassword(lk, password, iterations = ACCOUNT_ITERATIONS) {
  if (!password) throw new SyncCryptoError('bad_password');
  const salt = rnd(16);
  const ct = await gcmEnc(await accountKey(password, salt, iterations), lk, 'lk:account');
  return `p1.${b64u(salt)}.${iterations}.${b64u(ct)}`;
}
/** The Library Key, or throws SyncCryptoError('decrypt') for a wrong password / damaged envelope. */
export async function unwrapWithPassword(envelope, password) {
  const m = /^p1\.([A-Za-z0-9_-]+)\.(\d{5,7})\.([A-Za-z0-9_-]+)$/.exec(String(envelope || ''));
  if (!m) throw new SyncCryptoError('decrypt');
  const it = Number(m[2]);
  if (it < 100_000 || it > 5_000_000) throw new SyncCryptoError('decrypt');
  return gcmDec(await accountKey(password, unb64u(m[1]), it), unb64u(m[3]), 'lk:account');
}

// ------------------------------------------------------------------ pairing a new device
export async function pairKeys() {
  const kp = await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const pub = b64u(new Uint8Array(await subtle().exportKey('raw', kp.publicKey)));
  return { kp, pub };
}
async function pairSecret(kp, otherPub, pubNew, pubOld) {
  const other = await subtle().importKey('raw', unb64u(otherPub), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await subtle().deriveBits({ name: 'ECDH', public: other }, kp.privateKey, 256));
  return aesKey(await hkdfBits(shared, 'chandydocument pair v1', await sha256(te.encode(pubNew + '|' + pubOld))));
}
/** The comparison number both screens show: 6 digits from the two public keys. A server that swapped a key changes it. */
export async function pairCompare(pubNew, pubOld) {
  const h = await sha256(te.encode('compare|' + pubNew + '|' + pubOld));
  return String(((h[0] << 16) | (h[1] << 8) | h[2]) % 1000000).padStart(6, '0');
}
export async function pairSeal(kpOld, pubNew, pubOld, lk) { return b64u(await gcmEnc(await pairSecret(kpOld, pubNew, pubNew, pubOld), lk, 'pair-lk')); }
export async function pairOpen(kpNew, pubNew, pubOld, box) { return gcmDec(await pairSecret(kpNew, pubOld, pubNew, pubOld), unb64u(box), 'pair-lk'); }

/** Stable JSON (sorted keys) — used to see whether an item changed since it was last synced. */
export function stableJson(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
  if (Array.isArray(v)) return '[' + v.map(stableJson).join(',') + ']';
  return '{' + Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + stableJson(v[k])).join(',') + '}';
}
export async function fingerprint(v) { return (await sha256hex(te.encode(stableJson(v)))).slice(0, 32); }
