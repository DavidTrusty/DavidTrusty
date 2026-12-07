// v2.1 sync engine: keeps this device's encrypted library and the server copy in step.
//
// What is synced (each one an encrypted record on the server, named by an opaque HMAC):
//   doc:<id>     document details (title, folder, favourite, reading position…) + the list of encrypted file pieces
//   state:<id>   the document's working state (pen marks, selections, answers, comparisons…)
//   kv:notes · kv:chats · kv:calendar · kv:work · kv:write   meeting notes, general AI conversations, calendar, projects and tasks, drafts and templates
// Device-only settings live under kv "sync:" keys (never synced, never in backup files).
//
// Safety rules carried out here:
//   • nothing is uploaded unencrypted; the server only sees opaque names, sizes and ciphertext
//   • a record is only stored on the base version this device last saw (server answers 409 otherwise → merge)
//   • an item changed on both devices is merged (syncmerge.js); edits are never dropped silently, conflicts are listed
//   • the document open on screen, notes being typed, a calendar form being edited are never changed under the user:
//     changes for them wait ("deferred") until they are free
//   • remote deletions only remove a local item that was not changed here; the server keeps deleted items 30 days
//   • the first sync (migration) only READS local data; nothing local is deleted by enabling sync
import { LibraryKeys, b64, unb64, b64u, unb64u, fingerprint } from './synccrypto.js';
import { merge3 } from './syncmerge.js';

const KV_SYNCED = ['notes', 'chats', 'calendar', 'work', 'write', 'kc:history', 'kc:prefs', 'news', 'folders'];   // 'folders' (v3.4.1): folder records — never 'folders:local' (device-only folders)   // 'work' (v2.4): projects and tasks; 'kc:*' (v3.3): Knowledge Centre; 'news' (v3.4): news bookmarks, notes, topics, preferences
// v3.3: removing this many documents in one go (here, or arriving from another device) is confirmed first
/** v3.3: sync uploads only documents classified normal / internal (or unclassified). */
// v3.4.2 (owner decision, 7 December 2026): every document syncs to the owner's devices, confidential and restricted
// included (still encrypted on the device; the server holds ciphertext only). The classification keeps deciding
// what may be sent to the AI. Meeting recordings stay on the recording device (they are not library documents).
export const uploadAllowed = (d) => !!d;
export const isMassDeletion = (n, total) => n >= 25 || (n > 5 && n >= total * 0.2);
// fields of a stored document that belong to this device only
const LOCAL_ONLY = new Set(['id', 'files', 'size', 'gen', 'openedAt', 'remote', 'damaged', 'syncFiles']);
const PART_MAX = 4 << 20;

export class SyncError extends Error { constructor(code, extra) { super(code); this.code = code; this.extra = extra || {}; } }

const pickMeta = (d) => { const o = {}; for (const k of Object.keys(d)) if (!LOCAL_ONLY.has(k)) o[k] = d[k]; return o; };
export const fgenOf = (d) => `${d.gen || 0}:${d.size || 0}:${(d.files || []).length}`;
const kindOf = (key) => key.slice(0, key.indexOf(':'));
const idOf = (key) => key.slice(key.indexOf(':') + 1);

export class SyncEngine {
  /**
   * @param {object} o
   *  vault  — the unlocked Vault
   *  api(a, body, token) → Promise<json>; throws {code, status, extra} on HTTP errors
   *  hooks  — busy(key):bool, applied(key, value), docsChanged(), status(s, detail), progress(p), beforeSync()
   */
  constructor({ vault, api, hooks = {} }) {
    this.vault = vault; this.api = api; this.h = hooks;
    this.conf = null; this.keys = null; this.idx = {}; this.info = null;
    this.running = null; this.again = false; this.state = 'off';
    this._lock = Promise.resolve();
    this.prefix = 'sync:';          // where this engine keeps its settings in the vault (a key change uses 'sync:new:')
  }
  /** Sync runs and downloads change the same records: never let them overlap. */
  _exclusive(fn) {
    const run = this._lock.then(fn, fn);
    this._lock = run.catch(() => {});
    return run;
  }

  // ------------------------------------------------------------------ device settings
  async load() {
    this.conf = await this.vault.kvGet(this.prefix + 'conf').catch(() => null);
    if (!this.conf || !this.conf.lk || !this.conf.token) { this.conf = null; this.keys = null; this._set('off'); return false; }
    this.keys = await LibraryKeys.from(unb64u(this.conf.lk));
    this.idx = (await this.vault.kvGet(this.prefix + 'idx')) || {};
    this._set('idle');
    return true;
  }
  get enabled() { return !!this.conf; }
  async _saveConf() { await this.vault.kvSet(this.prefix + 'conf', this.conf); }
  async _saveIdx() { await this.vault.kvSet(this.prefix + 'idx', this.idx); }
  _base(key) { return this.vault.kvGet(this.prefix + 'base:' + key); }
  _setBase(key, v) { return this.vault.kvSet(this.prefix + 'base:' + key, v); }
  _set(s, detail) { this.state = s; if (this.h.status) this.h.status(s, detail); }
  _call(a, body = {}) { return this.api(a, body, this.conf ? this.conf.token : ''); }

  /** First device: create the library on the server. Returns nothing; throws SyncError. */
  async create(lk, envelopes, label) {
    const keys = await LibraryKeys.from(lk);
    const r = await this.api('setup', { auth: keys.auth, envelopes, label }, '');
    await this._adopt(lk, r.device, label);
  }
  /** Another device that obtained the Library Key (recovery code or pairing). */
  async join(lk, label) {
    const keys = await LibraryKeys.from(lk);
    const r = await this.api('register', { auth: keys.auth, label }, '');
    await this._adopt(lk, r.device, label);
  }
  async _adopt(lk, device, label) {
    this.conf = { lk: b64u(lk), token: device.token, deviceId: device.id, label, cursor: 0, since: Date.now(), lastSync: 0, first: true };
    this.keys = await LibraryKeys.from(lk);
    this.idx = {};
    await this._saveConf(); await this._saveIdx();
    this._set('idle');
  }

  /** Stop syncing on this device. Local documents stay; the server copy stays. */
  async turnOff() {
    for (const k of await this.vault.kvKeys('sync:')) await this.vault.kvDel(k);
    this.conf = null; this.keys = null; this.idx = {};
    this._set('off');
  }

  // ------------------------------------------------------------------ changing the Library Key
  /**
   * Replace the Library Key (after removing a device, or if the recovery code may be known to someone else).
   * newLk: the new key; envelopes: the new key wrapped by the new recovery code ({recovery}).
   * Steps (onStep(name) reports them): sync → download everything that is only in the cloud → server 'rotate-begin'
   * (every other device is removed) → upload everything again under the new key → read it all back →
   * 'rotate-commit' (server switches key, then deletes the old copy) → this device switches.
   * Nothing on this device is deleted. If it stops before the commit, the old key and recovery code keep working
   * and the next attempt starts over.
   */
  rotate(newLk, envelopes, onStep = () => {}) {
    if (!this.conf) return Promise.reject(new SyncError('off'));
    return this._exclusive(async () => {
      onStep('sync');
      const r0 = await this._run();
      if (r0.deferred) throw new SyncError('busy');          // a change from another device still waits: close it first
      onStep('download');
      for (const d of await this.vault.listDocs()) {
        if (d.remote) await this._download(d.id, (done, total) => this.h.progress && this.h.progress({ phase: 'download', done, total }));
      }
      if ((await this.vault.listDocs()).some((d) => d.remote)) throw new SyncError('download_failed');
      const info = await this._call('info');
      if (info.quota && info.used * 2 > info.quota) throw new SyncError('quota');   // the two copies exist for a moment
      onStep('begin');
      const b = await this._call('rotate-begin', { auth: this.keys.auth });
      const tmp = new SyncEngine({ vault: this.vault, api: this.api, hooks: { busy: () => false, progress: this.h.progress } });
      tmp.prefix = 'sync:new:'; tmp.staging = true;
      for (const k of await this.vault.kvKeys('sync:new:')) await this.vault.kvDel(k);
      tmp.conf = { ...this.conf, lk: b64u(newLk), cursor: b.seq, first: true, lastSync: 0 };
      tmp.keys = await LibraryKeys.from(newLk);
      tmp.idx = {};
      await tmp._saveConf(); await tmp._saveIdx();
      onStep('upload');
      await tmp._run();
      onStep('verify');
      const v = await tmp.verify();
      if (!v.allGood) throw new SyncError('verify_failed', v);
      onStep('commit');
      tmp.conf.commit = { oldAuth: this.keys.auth, envelopes };     // kept so an interrupted switch can be finished
      await tmp._saveConf();
      await this._finishRotate(tmp.conf);
      onStep('done');
      return { removedDevices: b.removedDevices || 0, verify: v };
    });
  }

  /** Tell the server to switch keys (repeatable), then make the staged settings this device's settings. */
  async _finishRotate(staged) {
    const newKeys = await LibraryKeys.from(unb64u(staged.lk));
    try {
      await this.api('rotate-commit', { auth: staged.commit.oldAuth, newAuth: newKeys.auth, envelopes: staged.commit.envelopes }, staged.token);
    } catch (e) {
      // the server never started this change (or a newer attempt replaced it): the old key is still the key
      if (e.code === 'not_started' || e.code === 'bad_key') { for (const k of await this.vault.kvKeys('sync:new:')) await this.vault.kvDel(k); }
      throw e;
    }
    // switch locally: drop the old settings, move the new ones in, give each document its new file list
    for (const k of await this.vault.kvKeys('sync:')) if (!k.startsWith('sync:new:')) await this.vault.kvDel(k);
    const moved = await this.vault.kvKeys('sync:new:');
    for (const k of moved) { const v = await this.vault.kvGet(k); await this.vault.kvSet('sync:' + k.slice(9), v); }
    const conf = { ...staged }; delete conf.commit;
    await this.vault.kvSet('sync:conf', conf);
    for (const k of moved) await this.vault.kvDel(k);
    await this.load();
    for (const key of Object.keys(this.idx)) {
      if (kindOf(key) !== 'doc') continue;
      const base = await this._base(key);
      const d = await this.vault.getDoc(idOf(key)).catch(() => null);
      if (d && base && base.files) { await this.vault.mutateDoc(d.id, (cur) => cur && { ...cur, syncFiles: base.files }); this.idx[key].fgen = await this._fgen(d.id); }
    }
    await this._saveIdx();
  }

  // ------------------------------------------------------------------ running
  /** Sync now (or right after the running sync). Resolves with the result of the run. */
  sync() {
    if (!this.conf) return Promise.resolve(null);
    if (this.running) { this.again = true; return this.running; }
    this.running = (async () => {
      let res = null;
      try {
        do { this.again = false; res = await this._exclusive(() => this._run()); } while (this.again && this.conf);
      } finally { this.running = null; }
      return res;
    })();
    return this.running;
  }

  async _run() {
    this._set('syncing');
    const res = { pulled: 0, pushed: 0, deleted: 0, conflicts: 0, deferred: 0, uploaded: 0 };
    try {
      if (this.h.beforeSync) await this.h.beforeSync();
      // a key change that the server may already have made but this device did not finish switching to
      if (!this.staging) { const st = await this.vault.kvGet('sync:new:conf').catch(() => null); if (st && st.commit) await this._finishRotate(st); }
      this.info = await this._call('info');
      if (this.info.deviceRevoked) throw new SyncError('device_revoked');
      await this._pull(res);
      await this._push(res);
      this.conf.lastSync = Date.now();
      this.conf.first = false;
      await this._saveConf();
      this._set(res.deferred ? 'waiting' : 'synced', res);
      return res;
    } catch (e) {
      const code = e.code || 'net';
      if (code === 'device_revoked') { await this.turnOff(); this._set('revoked'); }
      else this._set(code === 'unauthorized' ? 'signin' : code === 'net' ? 'offline' : 'error', { code });
      throw e instanceof SyncError ? e : new SyncError(code, e.extra);
    } finally {
      if (this.conf) await this._saveIdx().catch(() => {});
    }
  }

  // ------------------------------------------------------------------ local view
  /** The synced value of a local item, or undefined if it does not exist here. Documents: files === null → changed here, needs upload. */
  async _local(key) {
    const kind = kindOf(key), id = idOf(key);
    if (kind === 'doc') {
      const d = await this.vault.getDoc(id).catch(() => null);
      if (!d || d.damaged) return undefined;
      const ent = this.idx[key];
      let files = null;
      if (ent && ent.fgen === fgenOf(d)) files = d.syncFiles || (await this._base(key) || {}).files || null;
      return { meta: pickMeta(d), files };
    }
    if (kind === 'state') { const s = await this.vault.loadState(id).catch(() => null); return s == null ? undefined : s; }
    if (kind === 'kv') { const v = await this.vault.kvGet(id).catch(() => null); return v == null ? undefined : v; }
    return undefined;
  }
  async _localKeys() {
    const keys = [];
    for (const d of await this.vault.listDocs()) {
      if (d.damaged) continue;
      // v3.4.2: every document is sent (uploadAllowed is always true; kept so older call sites stay valid)
      if (!uploadAllowed(d) && !this.idx['doc:' + d.id]) continue;
      keys.push('doc:' + d.id, 'state:' + d.id);
    }
    for (const k of KV_SYNCED) keys.push('kv:' + k);
    return keys;
  }

  // ------------------------------------------------------------------ pull
  async _pull(res) {
    const byOid = new Map(Object.entries(this.idx).map(([k, e]) => [e.oid, k]));
    // records that had to wait last time (open document, notes being typed…) are looked at again first
    const deferred = new Set((await this.vault.kvGet(this.prefix + 'deferred')) || []);
    let cursor = this.conf.cursor || 0;
    const todo = new Map();          // oid → change
    for (;;) {
      const r = await this._call('changes', { since: cursor, limit: 500 });
      for (const c of r.changes) todo.set(c.oid, c);
      cursor = r.cursor;
      if (!r.more) break;
    }
    for (const oid of deferred) if (!todo.has(oid)) todo.set(oid, { oid, deferred: true });
    // v3.3: many documents deleted on another device at once → ask before removing them here (if not, they are kept
    // and stored again, so nothing is lost on any device). The server's flag is only used for counting.
    this._keepDel = null;
    const delDocs = [...todo.values()].filter((c) => c.deleted && byOid.has(c.oid) && kindOf(byOid.get(c.oid)) === 'doc').map((c) => c.oid);
    if (delDocs.length) {
      const total = Object.keys(this.idx).filter((k) => kindOf(k) === 'doc').length;
      if (isMassDeletion(delDocs.length, total) && !(this.h.confirmMass && await this.h.confirmMass({ where: 'there', n: delDocs.length, total }))) this._keepDel = new Set(delDocs);
    }
    const stillDeferred = new Set();
    const fetchList = [];
    for (const c of todo.values()) {
      const key = byOid.get(c.oid);
      if (key && this.idx[key].ver === c.ver && !c.deleted && !c.deferred) continue;      // our own write coming back
      fetchList.push(c);
    }
    let done = 0;
    for (let i = 0; i < fetchList.length; i += 20) {
      const batch = fetchList.slice(i, i + 20);
      const got = await this._call('get', { oids: batch.map((c) => c.oid) });
      for (const rec of got.records) {
        const r = await this._applyRemote(rec, byOid, res);
        if (r === 'deferred') stillDeferred.add(rec.oid);
      }
      done += batch.length;
      if (this.h.progress) this.h.progress({ phase: 'pull', done, total: fetchList.length });
    }
    res.deferred = stillDeferred.size;
    await this.vault.kvSet(this.prefix + 'deferred', [...stillDeferred]);
    this.conf.cursor = cursor;
    await this._saveConf();
  }

  /** Bring one server record into the local library. Returns 'applied' | 'merged' | 'deferred' | 'same'. */
  async _applyRemote(rec, byOid, res) {
    let opened;
    try { opened = await this.keys.open(rec.oid, unb64(rec.data)); }
    catch (_) { throw new SyncError('decrypt'); }      // never applied: a record that does not open is not ours or was tampered with
    const key = opened.key;
    if (typeof key !== 'string' || !/^(doc|state|kv):/.test(key)) throw new SyncError('decrypt');
    if (kindOf(key) === 'kv' && !KV_SYNCED.includes(idOf(key))) return 'same';   // an item kind from a newer version: left for that version
    if (await this._oid(key) !== rec.oid) throw new SyncError('decrypt');   // a record moved to another name
    if (opened.n !== rec.ver) throw new SyncError('stale');                  // an older record passed off as a newer version
    // only an encrypted deletion record counts; the server's own "deleted" flag alone is ignored
    const isDel = opened.del;
    if (rec.deleted && !isDel) return 'same';
    if (this.h.busy && this.h.busy(key)) return 'deferred';
    const ent = this.idx[key];
    const L = await this._local(key);
    const fpL = L === undefined ? null : await this._fp(key, L);

    if (isDel) {
      if (!ent) return 'same';                                             // never had it
      // a document and its working state are one unit: pen marks added here keep the document too
      let editedHere = L !== undefined && fpL !== ent.fp;
      if (!editedHere && L !== undefined && kindOf(key) === 'doc') {
        const sk = 'state:' + idOf(key), se = this.idx[sk], sl = await this._local(sk);
        editedHere = sl !== undefined && (!se || await this._fp(sk, sl) !== se.fp);
      }
      if (!editedHere && this._keepDel && this._keepDel.has(rec.oid)) editedHere = true;   // v3.3: mass deletion not confirmed → keep
      if (editedHere) {                                                    // changed here after it was deleted there → keep
        this._conflict(key, '', 'kept-edited');
        res.conflicts++;
        this.idx[key] = { ...ent, ver: rec.current, fp: 'kept-' + ent.fp };   // push stores it again on top of the deletion
        return 'merged';
      }
      if (L !== undefined) await this._removeLocal(key);
      delete this.idx[key]; byOid.delete(rec.oid);
      await this.vault.kvDel(this.prefix + 'base:' + key).catch(() => {});
      res.deleted++;
      return 'applied';
    }

    const R = opened.value;
    const fpR = await this._fp(key, R);
    let value = R, merged = false;
    if (L !== undefined && fpL !== fpR && !(ent && fpL === ent.fp)) {
      // changed on both devices (or never synced on either): merge
      const B = ent ? await this._base(key) : undefined;
      if (kindOf(key) === 'doc' && L.files === null) {
        // the file itself was replaced here: keep this device's file (uploaded by push); the other version stays in the server history
        const m = merge3(B && B.meta, L.meta, R.meta);
        if (B && JSON.stringify(R.files) !== JSON.stringify(B.files)) { this._conflict(key, '/files', 'kept-local-file'); res.conflicts++; }
        value = { meta: m.value, files: null };
        for (const c of m.conflicts) { this._conflict(key, '/meta' + c.path, c.kind || 'both-changed', c.local, c.remote); res.conflicts++; }
      } else {
        const m = merge3(B, L, R);
        value = m.value;
        for (const c of m.conflicts) { this._conflict(key, c.path, c.kind || 'both-changed', c.local, c.remote); res.conflicts++; }
      }
      merged = true;
    }
    if ((L === undefined || fpL !== fpR) && await this._writeLocal(key, value, R, kindOf(key) === 'doc' ? (L === undefined ? null : L.meta) : undefined) === 'changed') return 'deferred';
    // what both sides agreed on last is the server version; a merged value differs from it and is pushed next
    this.idx[key] = { oid: rec.oid, ver: rec.current, fp: fpR, fgen: kindOf(key) === 'doc' ? await this._fgen(idOf(key)) : undefined };
    byOid.set(rec.oid, key);
    await this._setBase(key, R);
    if (merged && kindOf(key) === 'doc' && value.files === null) this.idx[key].fgen = 'changed-here';
    res.pulled++;
    if (this.h.applied) this.h.applied(key, kindOf(key) === 'doc' ? null : value);
    return merged ? 'merged' : 'applied';
  }

  async _fgen(id) { const d = await this.vault.getDoc(id).catch(() => null); return d ? fgenOf(d) : undefined; }

  async _writeLocal(key, value, remote, expect) {
    const kind = kindOf(key), id = idOf(key);
    if (kind === 'doc') {
      const files = value.files || (remote && remote.files) || [];
      // v3.5: written inside the vault's one-at-a-time lock; if the document changed on this device since it was
      // read for the merge (a rename a moment ago), nothing is written now and the record is looked at again next run
      let changed = false;
      await this.vault.mutateDoc(id, (d) => {
        if (expect !== undefined && JSON.stringify(d ? pickMeta(d) : null) !== JSON.stringify(expect)) { changed = true; return null; }
        const sameFiles = d && d.syncFiles && JSON.stringify(d.syncFiles) === JSON.stringify(files);
        // arrived from another device: details now, the file itself is downloaded when opened
        if (!d) return { ...value.meta, files: files.map((f) => ({ name: f.name, type: f.type, role: f.role, info: f.info, size: f.size, chunks: 0 })), size: files.reduce((a, f) => a + (f.size || 0), 0), remote: true, syncFiles: files, openedAt: 0 };
        // the file was replaced on the other device (e.g. pages added to a scan): download the new one on open
        if (value.files && !sameFiles && !d.remote) return { ...d, ...value.meta, remote: true, syncFiles: files };
        return { ...d, ...value.meta, ...(value.files ? { syncFiles: value.files } : {}), ...(d.remote && value.files ? { files: value.files.map((f) => ({ name: f.name, type: f.type, role: f.role, info: f.info, size: f.size, chunks: 0 })) } : {}) };
      });
      if (changed) return 'changed';
      if (this.h.docsChanged) this.h.docsChanged();
    } else if (kind === 'state') await this.vault.putState(id, value);
    else if (kind === 'kv') await this.vault.kvSet(id, value);
  }

  async _removeLocal(key) {
    const kind = kindOf(key), id = idOf(key);
    if (kind === 'doc') { await this.vault.deleteDoc(id); if (this.h.docsChanged) this.h.docsChanged(); }
    // state goes with its document; kv items are never removed by another device
  }

  _conflict(key, path, kind, local, remote) {
    (this._conflicts || (this._conflicts = [])).push({ key, path, kind, local, remote, at: Date.now() });
  }
  /** Conflicts found by the last runs (newest first, at most 50), kept on this device. */
  async conflicts() {
    const old = (await this.vault.kvGet(this.prefix + 'conflicts')) || [];
    if (this._conflicts && this._conflicts.length) {
      const all = [...this._conflicts.reverse(), ...old].slice(0, 50);
      this._conflicts = [];
      await this.vault.kvSet(this.prefix + 'conflicts', all);
      return all;
    }
    return old;
  }
  async clearConflicts() { this._conflicts = []; await this.vault.kvDel(this.prefix + 'conflicts'); }

  async _oid(key) { return this.keys.oid(key); }
  async _fp(key, v) {
    if (kindOf(key) === 'doc') return fingerprint({ meta: v.meta, files: v.files === null ? 'changed-here' : v.files });
    return fingerprint(v);
  }

  // ------------------------------------------------------------------ push
  async _push(res) {
    const deferred = new Set((await this.vault.kvGet(this.prefix + 'deferred')) || []);
    const keys = await this._localKeys();
    const present = new Set(keys);
    const work = [];
    for (const key of keys) {
      const ent = this.idx[key];
      if (ent && deferred.has(ent.oid)) continue;            // the other device's version is waiting to be merged first
      const L = await this._local(key);
      if (L === undefined) continue;
      if (ent && ent.fgen === 'changed-here' && kindOf(key) === 'doc') L.files = null;
      const fp = await this._fp(key, L);
      if (ent && ent.fp === fp) continue;
      work.push([key, L]);
    }
    let done = 0;
    for (const [key, L] of work) {
      await this._pushOne(key, L, res, 0);
      done++;
      if (this.h.progress) this.h.progress({ phase: 'push', done, total: work.length });
    }
    // v3.3: many documents gone from this device at once (not a normal delete: deleting moves to the bin first) →
    // ask before deleting them everywhere; if not confirmed they are downloaded again from the server copy.
    const gone = Object.entries(this.idx).filter(([key, ent]) => !present.has(key) && !deferred.has(ent.oid) && kindOf(key) === 'doc').map(([key]) => key);
    if (gone.length) {
      const total = Object.keys(this.idx).filter((k) => kindOf(k) === 'doc').length;
      if (isMassDeletion(gone.length, total) && !(this.h.confirmMass && await this.h.confirmMass({ where: 'here', n: gone.length, total }))) {
        for (const key of gone) { delete this.idx[key]; delete this.idx['state:' + idOf(key)]; await this.vault.kvDel(this.prefix + 'base:' + key).catch(() => {}); }
        this.conf.cursor = 0;                 // read the whole change list again: the removed documents come back
        this.again = true;
        res.restored = gone.length;
        return;
      }
    }
    // removed on this device → move to the server bin (restorable for 30 days)
    for (const [key, ent] of Object.entries(this.idx)) {
      if (present.has(key) || deferred.has(ent.oid)) continue;
      if (kindOf(key) === 'kv') continue;
      try {
        // an encrypted deletion record first (what other devices act on), then the server bin entry
        const tomb = await this.keys.seal(ent.oid, key, null, ent.ver + 1, true);
        const r = await this._call('put', { oid: ent.oid, base: ent.ver, data: b64(tomb), refs: [] });
        await this._call('delete', { oid: ent.oid, base: r.ver }).catch(() => {});   // bin bookkeeping only
        delete this.idx[key];
        await this.vault.kvDel(this.prefix + 'base:' + key).catch(() => {});
        res.deleted++;
      } catch (e) {
        if (e.code === 'missing') { delete this.idx[key]; continue; }
        if (e.code === 'conflict') { this.again = true; continue; }   // changed on the other device meanwhile: pull decides (edit wins)
        throw e;
      }
    }
  }

  async _pushOne(key, L, res, attempt) {
    const ent = this.idx[key];
    const oid = ent ? ent.oid : await this._oid(key);
    let value = L, refs = [];
    if (kindOf(key) === 'doc') {
      if (L.files === null) { value = { meta: L.meta, files: await this._uploadFiles(idOf(key), res) }; }
      refs = [...new Set(value.files.flatMap((f) => f.p.map((x) => x[0])))];
    }
    const sealed = await this.keys.seal(oid, key, value, (ent ? ent.ver : 0) + 1);
    try {
      const r = await this._call('put', { oid, base: ent ? ent.ver : 0, data: b64(sealed), refs });
      const fgen = kindOf(key) === 'doc' ? await this._fgen(idOf(key)) : undefined;
      this.idx[key] = { oid, ver: r.ver, fp: await this._fp(key, value), fgen };
      await this._setBase(key, value);
      if (kindOf(key) === 'doc' && !this.staging) {       // a key change in progress keeps document records as they are
        await this.vault.mutateDoc(idOf(key), (d) => d && { ...d, syncFiles: value.files });
        this.idx[key].fgen = await this._fgen(idOf(key));
      }
      res.pushed++;
    } catch (e) {
      if (e.code !== 'conflict' || attempt >= 3) throw e;
      // stored by the other device first: merge its version in, then try again on top of it
      const cur = e.extra && e.extra.current;
      if (!cur) throw e;
      const byOid = new Map(Object.entries(this.idx).map(([k, x]) => [x.oid, k]));
      const r = await this._applyRemote(cur, byOid, res);
      if (r === 'deferred') { res.deferred++; return; }
      const L2 = await this._local(key);
      if (L2 === undefined) return;
      if (this.idx[key] && this.idx[key].fgen === 'changed-here') L2.files = null;
      if (this.idx[key] && this.idx[key].fp === await this._fp(key, L2)) return;
      await this._pushOne(key, L2, res, attempt + 1);
    }
  }

  /** Encrypt and upload a document's files in pieces; returns the file list kept inside the encrypted record. */
  async _uploadFiles(id, res) {
    const { files } = await this.vault.loadFiles(id);
    const partMax = Math.max(64 << 10, Math.min(PART_MAX, (this.info && this.info.pieceMax ? this.info.pieceMax : 1 << 20) - 1024));
    const out = [];
    for (const f of files) {
      const p = [];
      for (let at = 0; at < f.blob.size || (at === 0 && f.blob.size === 0); at += partMax) {
        const part = new Uint8Array(await f.blob.slice(at, at + partMax).arrayBuffer());
        const pc = await this.keys.sealPiece(part);
        const have = await this._call('has', { pids: [pc.pid] });
        if (!have.have.includes(pc.pid)) { await this._call('piece-put', { pid: pc.pid, data: b64(pc.data), sha: pc.sha }); res.uploaded += pc.data.byteLength; }
        p.push([pc.pid, pc.plainSha, part.byteLength]);
        if (f.blob.size === 0) break;
      }
      out.push({ name: f.name, type: f.type, role: f.role, info: f.info, size: f.blob.size, p });
    }
    return out;
  }

  // ------------------------------------------------------------------ files that are only in the cloud
  /** Download, check and store the files of a document that arrived from another device. */
  download(id, onProgress) { return this._exclusive(() => this._download(id, onProgress)); }
  async _download(id, onProgress) {
    const d = await this.vault.getDoc(id);
    if (d && !d.remote) return d;                    // already downloaded (e.g. by an earlier tap)
    const list = d && d.syncFiles;
    if (!list) throw new SyncError('missing');
    const total = list.reduce((a, f) => a + f.p.length, 0);
    let done = 0;
    const files = [];
    for (const f of list) {
      const parts = [];
      for (const [pid, sha] of f.p) {
        const r = await this._call('piece-get', { pid });
        parts.push(await this.keys.openPiece(pid, unb64(r.data), sha));     // checked against the hash in the encrypted list
        done++;
        if (onProgress) onProgress(done, total);
      }
      files.push({ name: f.name, type: f.type, role: f.role, info: f.info, data: new Blob(parts, { type: f.type }) });
    }
    const nd = await this.vault.replaceFiles(id, files, { remote: false, updatedAt: false, syncFiles: list });
    const key = 'doc:' + id;
    if (this.idx[key]) { this.idx[key].fgen = fgenOf(nd); await this._saveIdx(); }
    return nd;
  }

  /**
   * v2.2 «Free up space»: remove THIS device's copy of a document's files. Only when the files here are exactly the
   * ones last synced, every encrypted piece is confirmed present on the server, and the first and last piece of
   * each file download and pass their integrity check. The details, notes and stored text stay; the file is
   * downloaded again when the document is opened or kept.
   */
  release(id) { return this._exclusive(() => this._release(id)); }
  async _release(id) {
    const d = await this.vault.getDoc(id);
    if (!d || d.remote) return d;
    const key = 'doc:' + id, ent = this.idx[key];
    const list = d.syncFiles || ((await this._base(key)) || {}).files;
    if (!ent || ent.fgen !== fgenOf(d) || !list || !list.length || list.some((f) => !f.p || !f.p.length)) throw new SyncError('not_synced');
    const pids = [...new Set(list.flatMap((f) => f.p.map((x) => x[0])))];
    for (let j = 0; j < pids.length; j += 500) {
      const part = pids.slice(j, j + 500);
      const h = await this._call('has', { pids: part });
      if (!h || !h.have || part.some((p) => !h.have.includes(p))) throw new SyncError('not_on_server');
    }
    for (const f of list) for (const [pid, sha] of new Set([f.p[0], f.p[f.p.length - 1]])) {
      const r = await this._call('piece-get', { pid });
      await this.keys.openPiece(pid, unb64(r.data), sha);          // throws if the piece does not decrypt or match
    }
    const nd = await this.vault.replaceFiles(id, [], { remote: true, updatedAt: false, syncFiles: list });
    await this.vault.mutateDoc(id, (cur) => cur && { ...cur, files: list.map((f) => ({ name: f.name, type: f.type, role: f.role, info: f.info, size: f.size, chunks: 0 })), size: list.reduce((a, f) => a + (f.size || 0), 0) });
    ent.fgen = fgenOf(await this.vault.getDoc(id)); await this._saveIdx();
    if (this.h.docsChanged) this.h.docsChanged();
    return this.vault.getDoc(id);
  }

  // ------------------------------------------------------------------ after the first upload
  /** Read everything back from the server and check it opens and matches this device. */
  async verify() {
    const res = { records: 0, ok: 0, pieces: 0, missingPieces: 0, mismatched: [] };
    const want = Object.entries(this.idx);
    for (let i = 0; i < want.length; i += 20) {
      const batch = want.slice(i, i + 20);
      const got = await this._call('get', { oids: batch.map(([, e]) => e.oid) });
      const byOid = new Map(got.records.map((r) => [r.oid, r]));
      for (const [key, e] of batch) {
        res.records++;
        const rec = byOid.get(e.oid);
        if (!rec || rec.deleted) { res.mismatched.push(key); continue; }
        try {
          const o = await this.keys.open(e.oid, unb64(rec.data));
          if (o.key === key && await this._fp(key, o.value) === e.fp) res.ok++; else res.mismatched.push(key);
          if (kindOf(key) === 'doc') {
            const pids = [...new Set(o.value.files.flatMap((f) => f.p.map((x) => x[0])))];
            for (let j = 0; j < pids.length; j += 500) {
              const h = await this._call('has', { pids: pids.slice(j, j + 500) });
              res.pieces += pids.slice(j, j + 500).length; res.missingPieces += pids.slice(j, j + 500).length - h.have.length;
            }
          }
        } catch (_) { res.mismatched.push(key); }
      }
    }
    res.allGood = res.records === res.ok && res.missingPieces === 0;
    return res;
  }
}
