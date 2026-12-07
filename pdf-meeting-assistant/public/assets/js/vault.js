// Private document library storage (v1.5): everything the user chooses to keep on this
// device — documents, scans, annotations, AI answers, notes — is stored in IndexedDB,
// encrypted with AES-GCM-256. The data key is random and is itself encrypted ("wrapped")
// with a key derived from the app password (PBKDF2-SHA-256). Nothing is uploaded.
//
// Guarantees this module is written for:
//  • a save promise resolves ONLY after the IndexedDB transaction has committed;
//  • a document (metadata + all file chunks) is written in ONE transaction, so an
//    interrupted save never leaves a half-saved document;
//  • quota / storage errors are reported as {code:'quota'|'storage'} — never swallowed.

const DB_NAME = 'mas-vault';
const DB_VERSION = 1;
const PBKDF2_ITERATIONS = 600_000;
const CHUNK = 4 * 1024 * 1024;
const MAGIC = 'MASBACKUP1\n';
const te = new TextEncoder(), td = new TextDecoder();
const HI = String.fromCharCode(0xffff);   // upper bound for key-range deletes

export class VaultError extends Error {
  constructor(code, message) { super(message || code); this.code = code; }
}

function idbError(e) {
  const name = e && e.name;
  if (name === 'QuotaExceededError') return new VaultError('quota', 'storage full');
  if (e instanceof VaultError) return e;
  return new VaultError('storage', (e && e.message) || 'storage error');
}
const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(idbError(r.error)); });
const txDone = (tx) => new Promise((res, rej) => {
  tx.oncomplete = () => res();
  tx.onerror = () => rej(idbError(tx.error));
  tx.onabort = () => rej(idbError(tx.error || new Error('aborted')));
});

function concat(a, b) { const o = new Uint8Array(a.byteLength + b.byteLength); o.set(new Uint8Array(a), 0); o.set(new Uint8Array(b), a.byteLength); return o; }
const b64 = (u8) => { let s = ''; const a = new Uint8Array(u8); for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function deriveKek(password, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', te.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function enc(key, data, aad) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(aad) }, key, data);
  return concat(iv, ct).buffer;
}
async function dec(key, buf, aad) {
  const u = new Uint8Array(buf);
  try { return await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12), additionalData: te.encode(aad) }, key, u.subarray(12)); }
  catch (_) { throw new VaultError('decrypt', 'could not decrypt'); }
}
const encJson = (key, obj, aad) => enc(key, te.encode(JSON.stringify(obj)), aad);
const decJson = async (key, buf, aad) => JSON.parse(td.decode(await dec(key, buf, aad)));

export function isSupported() {
  return typeof indexedDB !== 'undefined' && !!(globalThis.crypto && crypto.subtle);
}

export class Vault {
  constructor(db) { this.db = db; this.key = null; this.meta = null; }

  static async open() {
    if (!isSupported()) throw new VaultError('unsupported');
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open(DB_NAME, DB_VERSION);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta');
        if (!d.objectStoreNames.contains('docs')) d.createObjectStore('docs', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs');
        if (!d.objectStoreNames.contains('state')) d.createObjectStore('state');
        if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(idbError(r.error));
      r.onblocked = () => rej(new VaultError('storage', 'blocked'));
    });
    db.onversionchange = () => db.close();
    const v = new Vault(db);
    v.meta = await v._get('meta', 'vault');
    return v;
  }

  _get(store, key) { return reqP(this.db.transaction(store).objectStore(store).get(key)); }
  /** Run `fn(tx)` in one readwrite transaction; resolves only after commit, rejects with a VaultError. */
  async _write(stores, fn) {
    let tx;
    try { tx = this.db.transaction(stores, 'readwrite'); } catch (e) { throw idbError(e); }
    const done = txDone(tx);
    try { fn(tx); } catch (e) { done.catch(() => {}); try { tx.abort(); } catch (_) { /* already inactive */ } throw idbError(e); }
    return done;
  }
  get exists() { return !!this.meta; }
  get unlocked() { return !!this.key; }
  _need() { if (!this.key) throw new VaultError('locked'); return this.key; }

  // ------------------------------------------------------------------ keys
  /** Derive the password key before the vault exists (so the password itself is not kept). */
  static async prepare(password) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    return { salt, iterations: PBKDF2_ITERATIONS, kek: await deriveKek(password, salt, PBKDF2_ITERATIONS) };
  }

  /** Create the vault with a fresh random data key, wrapped by the prepared password key. */
  async create(prepared) {
    if (this.meta) throw new VaultError('exists');
    const raw = crypto.getRandomValues(new Uint8Array(32));
    const wrapped = await enc(prepared.kek, raw, 'dek');
    const meta = { v: 1, salt: prepared.salt, iterations: prepared.iterations, wrapped, createdAt: Date.now(), id: b64(crypto.getRandomValues(new Uint8Array(9))) };
    await this._write('meta', (tx) => {
      tx.objectStore('meta').put(meta, 'vault');
    });
    this.meta = meta;
    this.key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
    raw.fill(0);
  }

  async _rawDek(password, meta = this.meta) {
    const kek = await deriveKek(password, meta.salt, meta.iterations);
    try { return new Uint8Array(await dec(kek, meta.wrapped, 'dek')); } catch (_) { return null; }
  }

  /** True if the password opens the vault (also the offline password check). */
  async unlock(password) {
    if (!this.meta) throw new VaultError('missing');
    const raw = await this._rawDek(password);
    if (!raw) return false;
    this.key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
    raw.fill(0);
    return true;
  }

  lock() { this.key = null; }

  /** Does this password open the vault? (no change to the unlocked state) */
  async check(password) {
    if (!this.meta) return false;
    const raw = await this._rawDek(password);
    if (raw) raw.fill(0);
    return !!raw;
  }

  /** Password change: re-wrap the same data key with the new password. Data is untouched. */
  async rewrap(oldPassword, newPassword) {
    const raw = await this._rawDek(oldPassword);
    if (!raw) return false;
    const p = await Vault.prepare(newPassword);
    const meta = { ...this.meta, salt: p.salt, iterations: p.iterations, wrapped: await enc(p.kek, raw, 'dek') };
    raw.fill(0);
    await this._write('meta', (tx) => {
      tx.objectStore('meta').put(meta, 'vault');
    });
    this.meta = meta;
    return true;
  }

  /** Keep the unlocked (non-extractable) key for quick reopening while the session is valid. */
  async cacheKey() {
    if (!this.key) return;
    await this._write('meta', (tx) => {
      tx.objectStore('meta').put({ key: this.key, at: Date.now() }, 'cache');
    });
  }
  async touchCache() { if (this.key) await this.cacheKey().catch(() => {}); }
  async restoreCached(maxAgeMs) {
    const c = await this._get('meta', 'cache').catch(() => null);
    if (!c || !c.key || Date.now() - c.at > maxAgeMs) { if (c) await this.clearCache(); return false; }
    this.key = c.key;
    return true;
  }
  async clearCache() {
    await this._write('meta', (tx) => {
      tx.objectStore('meta').delete('cache');
    }).catch(() => {});
  }

  // ------------------------------------------------------------------ documents
  async listDocs() {
    const key = this._need();
    const rows = await reqP(this.db.transaction('docs').objectStore('docs').getAll());
    const out = [];
    for (const r of rows) {
      try { out.push({ ...(await decJson(key, r.enc, 'doc:' + r.id)), id: r.id }); }
      catch (_) { out.push({ id: r.id, name: '?', damaged: true, updatedAt: r.updatedAt || 0 }); }
    }
    return out;
  }

  async getDoc(id) {
    const r = await this._get('docs', id);
    return r ? { ...(await decJson(this._need(), r.enc, 'doc:' + id)), id } : null;
  }

  /**
   * Save a new document: metadata + original file(s), atomically.
   * @param {object} meta   {name, title, kind, pageCount, ...}
   * @param {Array<{name:string,type:string,role?:string,info?:object,data:Blob|ArrayBuffer}>} files
   * @returns {Promise<object>} the stored metadata (with id)
   */
  async addDoc(meta, files) {
    const key = this._need();
    const id = b64(crypto.getRandomValues(new Uint8Array(12))).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' }[c]));
    const fileMeta = [], puts = [];
    let total = 0;
    for (let f = 0; f < files.length; f++) {
      const buf = files[f].data instanceof ArrayBuffer ? files[f].data : await files[f].data.arrayBuffer();
      const n = Math.max(1, Math.ceil(buf.byteLength / CHUNK));
      for (let c = 0; c < n; c++) {
        const k = `${id}/${f}/${c}`;
        puts.push([k, await enc(key, buf.slice(c * CHUNK, Math.min(buf.byteLength, (c + 1) * CHUNK)), 'blob:' + k)]);
      }
      total += buf.byteLength;
      fileMeta.push({ name: files[f].name, type: files[f].type || '', role: files[f].role || 'file', info: files[f].info || null, size: buf.byteLength, chunks: n });
    }
    const now = Date.now();
    const full = { folder: '', fav: false, lastPage: 0, ...meta, files: fileMeta, size: total, createdAt: now, updatedAt: now, openedAt: meta.openedAt === 0 ? 0 : now };
    const row = { id, enc: await encJson(key, full, 'doc:' + id), updatedAt: now };
    await this._write(['docs', 'blobs'], (tx) => {
      const bs = tx.objectStore('blobs');
      for (const [k, v] of puts) bs.put(v, k);
      tx.objectStore('docs').put(row);
    });
    return { ...full, id };
  }

  // v3.5: a document's details are read, changed and written ONE change at a time. Without this, a rename made while
  // sync (now running within a second of every save) wrote the same record could be overwritten by the older copy.
  _docLock(fn) { const run = (this._dl || Promise.resolve()).then(fn, fn); this._dl = run.catch(() => {}); return run; }
  /** Atomic read-modify-write of a document's details: fn(current or null) → new details, or null to leave it. */
  mutateDoc(id, fn) {
    return this._docLock(async () => { const cur = await this.getDoc(id); const next = await fn(cur); return next ? this._putDocMetaRaw(id, next) : cur; });
  }

  /** Replace the files of an existing document (e.g. pages added to a scan), atomically. */
  replaceFiles(id, files, patch = {}) { return this._docLock(() => this._replaceFiles(id, files, patch)); }
  async _replaceFiles(id, files, patch = {}) {
    const key = this._need();
    const cur = await this.getDoc(id);
    if (!cur) throw new VaultError('missing');
    const gen = (cur.gen || 0) + 1;                       // new chunk namespace, old one deleted in the same tx
    const fileMeta = [], puts = [];
    let total = 0;
    for (let f = 0; f < files.length; f++) {
      const buf = files[f].data instanceof ArrayBuffer ? files[f].data : await files[f].data.arrayBuffer();
      const n = Math.max(1, Math.ceil(buf.byteLength / CHUNK));
      for (let c = 0; c < n; c++) {
        const k = `${id}/g${gen}-${f}/${c}`;
        puts.push([k, await enc(key, buf.slice(c * CHUNK, Math.min(buf.byteLength, (c + 1) * CHUNK)), 'blob:' + k)]);
      }
      total += buf.byteLength;
      fileMeta.push({ name: files[f].name, type: files[f].type || '', role: files[f].role || 'file', info: files[f].info || null, size: buf.byteLength, chunks: n, slot: `g${gen}-${f}` });
    }
    const now = Date.now();
    const full = { ...cur, ...patch, files: fileMeta, size: total, gen, updatedAt: patch.updatedAt === false ? cur.updatedAt : now };
    delete full.id;
    const row = { id, enc: await encJson(key, full, 'doc:' + id), updatedAt: full.updatedAt };
    await this._write(['docs', 'blobs'], (tx) => {
      const bs = tx.objectStore('blobs');
      bs.delete(IDBKeyRange.bound(id + '/', id + '/' + HI));
      for (const [k, v] of puts) bs.put(v, k);
      tx.objectStore('docs').put(row);
    });
    return { ...full, id };
  }

  updateDoc(id, patch) { return this._docLock(() => this._updateDoc(id, patch)); }
  async _updateDoc(id, patch) {
    const key = this._need();
    const cur = await this.getDoc(id);
    if (!cur) throw new VaultError('missing');
    const now = Date.now();
    const full = { ...cur, ...patch, updatedAt: patch.updatedAt === false ? cur.updatedAt : now };
    delete full.id;
    const encDoc = await encJson(key, full, 'doc:' + id);
    await this._write('docs', (tx) => {
      tx.objectStore('docs').put({ id, enc: encDoc, updatedAt: full.updatedAt });
    });
    return { ...full, id };
  }

  /** Decrypted files of a document as Blobs. */
  async loadFiles(id) {
    const key = this._need();
    const doc = await this.getDoc(id);
    if (!doc) throw new VaultError('missing');
    const out = [];
    for (let f = 0; f < doc.files.length; f++) {
      const m = doc.files[f], parts = [];
      for (let c = 0; c < m.chunks; c++) {
        const k = `${id}/${m.slot || f}/${c}`;
        const buf = await this._get('blobs', k);
        if (!buf) throw new VaultError('missing', 'file data missing');
        parts.push(await dec(key, buf, 'blob:' + k));
      }
      out.push({ name: m.name, type: m.type, role: m.role, info: m.info, blob: new Blob(parts, { type: m.type }) });
    }
    return { doc, files: out };
  }

  /** Save the working state of a document (annotations, answers, position…) + metadata patch, atomically. */
  saveState(id, state, patch = {}) { return this._docLock(() => this._saveState(id, state, patch)); }
  async _saveState(id, state, patch = {}) {
    const key = this._need();
    const cur = await this.getDoc(id);
    if (!cur) throw new VaultError('missing');
    const now = Date.now();
    const full = { ...cur, ...patch, updatedAt: now };
    delete full.id;
    const encState = await encJson(key, state, 'state:' + id);
    const encDoc = await encJson(key, full, 'doc:' + id);
    await this._write(['docs', 'state'], (tx) => {
      tx.objectStore('state').put(encState, id);
      tx.objectStore('docs').put({ id, enc: encDoc, updatedAt: now });
    });
  }

  async loadState(id) {
    const buf = await this._get('state', id);
    return buf ? decJson(this._need(), buf, 'state:' + id) : null;
  }

  async deleteDoc(id) {
    await this._write(['docs', 'blobs', 'state'], (tx) => {
      tx.objectStore('docs').delete(id);
      tx.objectStore('state').delete(id);
      tx.objectStore('blobs').delete(IDBKeyRange.bound(id + '/', id + '/' + HI));
    });
  }

  // ------------------------------------------------------------------ small values (notes, folders)
  async kvSet(k, value) {
    const e = await encJson(this._need(), value, 'kv:' + k);
    await this._write('kv', (tx) => {
      tx.objectStore('kv').put(e, k);
    });
  }
  async kvGet(k) {
    const buf = await this._get('kv', k);
    return buf ? decJson(this._need(), buf, 'kv:' + k) : null;
  }

  async kvDel(k) {
    await this._write('kv', (tx) => {
      tx.objectStore('kv').delete(k);
    });
  }
  /** Names of the small values (optionally only those starting with `prefix`). */
  async kvKeys(prefix = '') {
    const keys = await reqP(this.db.transaction('kv').objectStore('kv').getAllKeys());
    return keys.map(String).filter((k) => k.startsWith(prefix));
  }

  /**
   * v2.1 sync: write a document's metadata under a given id (a document that arrived from another device).
   * Existing files and state are left as they are.
   */
  putDocMeta(id, meta) { return this._docLock(() => this._putDocMetaRaw(id, meta)); }
  async _putDocMetaRaw(id, meta) {
    const key = this._need();
    const full = { ...meta };
    delete full.id;
    if (!full.updatedAt) full.updatedAt = Date.now();
    const encDoc = await encJson(key, full, 'doc:' + id);
    await this._write('docs', (tx) => {
      tx.objectStore('docs').put({ id, enc: encDoc, updatedAt: full.updatedAt });
    });
    return { ...full, id };
  }
  /** v2.1 sync: write a document's working state without touching its metadata. */
  async putState(id, state) {
    const e = await encJson(this._need(), state, 'state:' + id);
    await this._write('state', (tx) => {
      tx.objectStore('state').put(e, id);
    });
  }

  // ------------------------------------------------------------------ storage health
  async estimate() {
    try { const e = await navigator.storage.estimate(); return { usage: e.usage || 0, quota: e.quota || 0 }; } catch (_) { return { usage: 0, quota: 0 }; }
  }
  /** Ask the browser not to evict this site's data. Returns true if granted. */
  async persist() {
    // v1.9 QA: Firefox answers with a permission prompt and the promise waits for the user; never let an
    // unanswered prompt hold up the library (it keeps working, the prompt can still be answered later).
    try {
      if (!(navigator.storage && navigator.storage.persist)) return false;
      return !!(await Promise.race([navigator.storage.persist(), new Promise((r) => setTimeout(() => r(false), 4000))]));
    } catch (_) { return false; }
  }
  async persisted() {
    try { return !!(navigator.storage && navigator.storage.persisted && await navigator.storage.persisted()); } catch (_) { return false; }
  }
  async count() { return reqP(this.db.transaction('docs').objectStore('docs').count()); }

  /** Remove everything stored on this device (documents, notes, keys). */
  async destroy() {
    await this._write(['meta', 'docs', 'blobs', 'state', 'kv'], (tx) => {
      for (const s of ['meta', 'docs', 'blobs', 'state', 'kv']) tx.objectStore(s).clear();
    });
    this.meta = null; this.key = null;
  }

  // ------------------------------------------------------------------ backup / restore
  /**
   * One encrypted backup file with every document, state and note. It stays encrypted
   * with the vault's data key; opening it needs the app password used at backup time.
   */
  async exportBackup() {
    this._need();
    const header = { v: 1, createdAt: Date.now(), vault: { salt: b64(this.meta.salt), iterations: this.meta.iterations, wrapped: b64(this.meta.wrapped), id: this.meta.id }, records: [] };
    const parts = [];
    for (const store of ['docs', 'state', 'kv', 'blobs']) {
      const os = this.db.transaction(store).objectStore(store);
      const keys = await reqP(os.getAllKeys());
      for (const k of keys) {
        // v2.1: sync settings (device token, library key) belong to this device and are never put in a backup file
        if (store === 'kv' && String(k).startsWith('sync:')) continue;
        const v = await this._get(store, k);
        const buf = store === 'docs' ? v.enc : v;
        header.records.push({ s: store, k: String(k), n: buf.byteLength, ...(store === 'docs' ? { u: v.updatedAt } : {}) });
        parts.push(buf);
      }
    }
    const h = te.encode(JSON.stringify(header));
    const len = new Uint8Array(4); new DataView(len.buffer).setUint32(0, h.length);
    return new Blob([MAGIC, len, h, ...parts], { type: 'application/octet-stream' });
  }

  /** Read a backup file's header (throws VaultError('bad_backup')). */
  static async readBackup(blob) {
    const head = new Uint8Array(await blob.slice(0, MAGIC.length + 4).arrayBuffer());
    if (td.decode(head.subarray(0, MAGIC.length)) !== MAGIC) throw new VaultError('bad_backup');
    const hl = new DataView(head.buffer, MAGIC.length, 4).getUint32(0);
    let header;
    try { header = JSON.parse(td.decode(await blob.slice(MAGIC.length + 4, MAGIC.length + 4 + hl).arrayBuffer())); } catch (_) { throw new VaultError('bad_backup'); }
    if (!header || header.v !== 1 || !Array.isArray(header.records)) throw new VaultError('bad_backup');
    return { header, offset: MAGIC.length + 4 + hl };
  }

  /**
   * v3.1 backup verification: decrypt and authenticate EVERY record of a backup file without writing anything.
   * password = the app password at the time of the backup; null = use this vault's own key (right after making
   * the backup on this device). Returns {docs, items, bytes, createdAt, bad}; bad > 0 means records that failed
   * their integrity check (damaged or altered file). Throws VaultError('bad_backup' | 'bad_password').
   */
  async verifyBackup(blob, password = null) {
    let key;
    const { header, offset } = await Vault.readBackup(blob);
    if (password === null) {
      key = this._need();
      if (header.vault.id !== this.meta.id) throw new VaultError('bad_password');
    } else {
      const bmeta = { salt: unb64(header.vault.salt), iterations: header.vault.iterations, wrapped: unb64(header.vault.wrapped).buffer };
      const raw = await this._rawDek(password, bmeta);
      if (!raw) throw new VaultError('bad_password');
      key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
      raw.fill(0);
    }
    let pos = offset, bad = 0, docs = 0, items = 0;
    const aadOf = (r) => ({ docs: 'doc:', state: 'state:', kv: 'kv:', blobs: 'blob:' }[r.s] + r.k);
    for (const r of header.records) {
      const at = pos; pos += r.n;
      if (pos > blob.size) { bad++; continue; }
      try {
        const plain = await dec(key, await blob.slice(at, at + r.n).arrayBuffer(), aadOf(r));
        if (r.s === 'docs') { JSON.parse(td.decode(plain)); docs++; }
        items++;
      } catch (_) { bad++; }
    }
    return { docs, items, bytes: blob.size, createdAt: header.createdAt, bad };
  }

  /**
   * Restore a backup into this (unlocked) vault. `password` = the app password at the time
   * the backup was made. Documents already present and newer are kept. Every record is
   * decrypted and re-encrypted with this device's key, then written in one transaction
   * per document. Returns {added, updated, skipped}.
   */
  async importBackup(blob, password) {
    const key = this._need();
    const { header, offset } = await Vault.readBackup(blob);
    const bmeta = { salt: unb64(header.vault.salt), iterations: header.vault.iterations, wrapped: unb64(header.vault.wrapped).buffer };
    const raw = await this._rawDek(password, bmeta);
    if (!raw) throw new VaultError('bad_password');
    const bkey = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    raw.fill(0);
    let pos = offset;
    const recs = header.records.map((r) => { const o = { ...r, at: pos }; pos += r.n; return o; });
    if (pos > blob.size) throw new VaultError('bad_backup');
    const read = (r) => blob.slice(r.at, r.at + r.n).arrayBuffer();
    const aad = (r) => ({ docs: 'doc:', state: 'state:', kv: 'kv:', blobs: 'blob:' }[r.s] + r.k);
    const recrypt = async (r) => enc(key, await dec(bkey, await read(r), aad(r)), aad(r));
    const local = new Map((await reqP(this.db.transaction('docs').objectStore('docs').getAll())).map((d) => [d.id, d.updatedAt || 0]));
    const res = { added: 0, updated: 0, skipped: 0 };
    for (const d of recs.filter((r) => r.s === 'docs')) {
      if (local.has(d.k) && local.get(d.k) >= (d.u || 0)) { res.skipped++; continue; }
      const blobs = recs.filter((r) => r.s === 'blobs' && r.k.startsWith(d.k + '/'));
      const st = recs.find((r) => r.s === 'state' && r.k === d.k);
      const puts = [];
      for (const b of blobs) puts.push([b.k, await recrypt(b)]);
      const docEnc = await recrypt(d);
      const stEnc = st ? await recrypt(st) : null;
      await this._write(['docs', 'blobs', 'state'], (tx) => {
        tx.objectStore('blobs').delete(IDBKeyRange.bound(d.k + '/', d.k + '/' + HI));
        for (const [k, v] of puts) tx.objectStore('blobs').put(v, k);
        tx.objectStore('docs').put({ id: d.k, enc: docEnc, updatedAt: d.u || Date.now() });
        if (stEnc) tx.objectStore('state').put(stEnc, d.k);
      });
      local.has(d.k) ? res.updated++ : res.added++;
    }
    // notes and other small values: restored only where this device has none
    for (const r of recs.filter((x) => x.s === 'kv' && !x.k.startsWith('sync:'))) {
      if (await this._get('kv', r.k)) continue;
      const v = await recrypt(r);
      await this._write('kv', (tx) => {
        tx.objectStore('kv').put(v, r.k);
      });
      res.kv = (res.kv || 0) + 1;
    }
    return res;
  }
}
