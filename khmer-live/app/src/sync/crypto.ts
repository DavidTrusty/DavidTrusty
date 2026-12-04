/**
 * End-to-end encryption for sync. Everything here runs on the phone; the server only ever sees the
 * output of `sealItem` and `makeVerifier`.
 *
 *   passphrase --PBKDF2-SHA-256 (600,000 rounds, random 16-byte salt)--> 256-bit master secret
 *   master --HKDF-SHA-256 "khmer-live sync enc v1"--> AES-256-GCM key  (encrypts items)
 *   master --HKDF-SHA-256 "khmer-live sync id v1"---> HMAC-SHA-256 key (opaque item ids)
 *
 * Both keys are non-extractable CryptoKeys. The passphrase and the master secret are never stored
 * and never sent. Each item is bound to its opaque id and kind with AES-GCM additional data, so the
 * server cannot swap the contents of two items without detection.
 */

export const SYNC_ITERATIONS = 600_000;
/** The phone refuses a server-provided parameter set weaker than this (OWASP minimum for PBKDF2-SHA-256 is 600k; 310k was the 2021 figure). */
export const MIN_ITERATIONS = 310_000;
export const PASSPHRASE_MIN = 8;

export interface SyncKeys { enc: CryptoKey; ids: CryptoKey }

const te = new TextEncoder(), td = new TextDecoder();
const subtle = () => {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('secure storage is not available (the app must be opened over https)');
  return s;
};

export function b64url(u: Uint8Array): string {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unb64url(s: string): Uint8Array {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(t + '='.repeat((4 - (t.length % 4)) % 4)), (c) => c.charCodeAt(0));
}

export function randomSalt(): string { return b64url(crypto.getRandomValues(new Uint8Array(16))); }

export async function deriveKeys(passphrase: string, salt: string, iterations: number): Promise<SyncKeys> {
  const s = subtle();
  const base = await s.importKey('raw', te.encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  const master = await s.deriveBits({ name: 'PBKDF2', salt: unb64url(salt) as BufferSource, iterations, hash: 'SHA-256' }, base, 256);
  const hk = await s.importKey('raw', master, 'HKDF', false, ['deriveKey']);
  const info = (x: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: te.encode(x) });
  const enc = await s.deriveKey(info('khmer-live sync enc v1'), hk, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const ids = await s.deriveKey(info('khmer-live sync id v1'), hk, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']);
  return { enc, ids };
}

async function seal(key: CryptoKey, plain: Uint8Array, aad: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(aad) }, key, plain as BufferSource));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv); out.set(ct, 12);
  return '1.' + b64url(out);
}

async function open(key: CryptoKey, sealed: string, aad: string): Promise<Uint8Array> {
  if (!sealed.startsWith('1.')) throw new Error('unknown format');
  const raw = unb64url(sealed.slice(2));
  return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: raw.subarray(0, 12) as BufferSource, additionalData: te.encode(aad) }, key, raw.subarray(12) as BufferSource));
}

const VERIFIER = '{"app":"khmer-live-sync","v":1}';
/** A small encrypted record that lets another device check the passphrase before using it. */
export const makeVerifier = (k: SyncKeys) => seal(k.enc, te.encode(VERIFIER), 'verifier');
export async function checkVerifier(k: SyncKeys, verifier: string): Promise<boolean> {
  try { return td.decode(await open(k.enc, verifier, 'verifier')) === VERIFIER; } catch { return false; }
}

/** Opaque item id: the server cannot see document ids or record names. */
export async function opaqueId(k: SyncKeys, localId: string): Promise<string> {
  const mac = new Uint8Array(await subtle().sign('HMAC', k.ids, te.encode('id:' + localId)));
  return b64url(mac).slice(0, 32);
}

/** Encrypts a JSON value. Padded to a multiple of 1 KB so exact sizes are not visible. */
export async function sealItem(k: SyncKeys, id: string, kind: string, value: unknown): Promise<string> {
  const json = JSON.stringify(value);
  const bytes = te.encode(json);
  const padded = new Uint8Array(Math.ceil((bytes.length + 1) / 1024) * 1024).fill(0x20);
  padded.set(bytes);
  return seal(k.enc, padded, `${id}|${kind}`);
}

export async function openItem<T>(k: SyncKeys, id: string, kind: string, sealed: string): Promise<T> {
  return JSON.parse(td.decode(await open(k.enc, sealed, `${id}|${kind}`))) as T;
}
