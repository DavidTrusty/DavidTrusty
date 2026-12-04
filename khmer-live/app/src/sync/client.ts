import type { Library, StoredRecord, Tombstone } from '../docs/library';
import type { SavedDoc } from '../docs/model';
import type { Api } from '../engine/phpProviders';
import { MIN_ITERATIONS, PASSPHRASE_MIN, SYNC_ITERATIONS, checkVerifier, deriveKeys, makeVerifier, opaqueId, openItem, randomSalt, sealItem, type SyncKeys } from './crypto';
import { memorySyncStore, type SyncStore } from './store';

/**
 * End-to-end encrypted synchronisation of the document library between the devices of one person.
 *
 * - The server (api/sync.php) stores only ciphertext and opaque ids; the key comes from a SYNC
 *   PASSPHRASE the user chooses and never leaves the phone. Lose the passphrase → the synced copy is
 *   unreadable; the documents already on each phone stay.
 * - Documents with `syncAllowed === false` never leave the phone. A confidential document syncs
 *   only after the user explicitly approved it (`syncAllowed === true`).
 * - Conflicts never lose data: the server never overwrites a newer revision (it answers "conflict");
 *   this client then keeps both versions — the other device's version under the original id, this
 *   device's as a copy titled "… (ច្បាប់ចម្លងប្លែក / conflict copy)". Records: the newest wins and
 *   the other value is kept in a `conflict:` record.
 * - Offline / interrupted: what still has to be sent is derived from the library on every run (a
 *   persistent queue), and the pull cursor is saved only after a whole page has been applied.
 */

export const CONFLICT_SUFFIX = ' (ច្បាប់ចម្លងប្លែក / conflict copy)';
/** Records under these prefixes stay on this device. */
export const LOCAL_ONLY_PREFIXES = ['local:', 'device:'];

export type SyncPhase =
  | 'unknown' // not checked yet
  | 'unavailable' // the server has no database (or it is down / not installed)
  | 'disabled' // the owner turned sync off for this account
  | 'off' // no sync passphrase chosen yet for this account
  | 'locked' // a passphrase exists: this device must unlock with it
  | 'idle' | 'syncing'
  | 'offline' // no connection; will retry
  | 'error';

export interface SyncStatus {
  phase: SyncPhase;
  lastSyncAt: number | null;
  /** local changes not yet on the server */
  pending: number;
  /** last error code (see strings `err_*`), null when the last run succeeded */
  error: string | null;
  used: number;
  quota: number;
  /** conflicts resolved by keeping both, in the last run */
  conflicts: number;
  /** items too large to sync */
  tooLarge: number;
  /** items that could not be decrypted (written with another passphrase) */
  unreadable: number;
  deviceId: string | null;
}

export interface DeviceInfo { id: string; label: string; agent: string; createdAt: number; lastSeenAt: number; current: boolean }
export interface DeviceList { current: string | null; account: { name: string; syncEnabled: boolean }; devices: DeviceInfo[] }

export class SyncError extends Error {
  constructor(public code: string) { super(code); }
}

interface ServerStatus {
  enabled: boolean;
  key: { salt: string; iterations: number; verifier: string; setAt: number } | null;
  used: number; quota: number; maxItemBytes: number; account: string; device: string | null; seq: number;
}
interface RemoteItem { id: string; kind: 'doc' | 'rec' | 'tomb'; rev: number; seq: number; updatedAt: number; device: string; ciphertext: string }
interface PushResult { accepted: { id: string; rev: number; seq: number }[]; conflicts: { id: string; rev: number; seq: number }[]; rejected: { id: string | null; error: string }[]; used: number; quota: number }

/** What is inside an item's ciphertext. */
type Payload = { t: 'doc'; doc: SavedDoc } | { t: 'rec'; rec: StoredRecord } | { t: 'tomb'; id: string; deletedAt: number };

interface Known { id: string; rev: number; fp: string }
interface SyncState { account: string; salt: string; cursor: number; known: Record<string, Known>; byId: Record<string, string>; lastSyncAt: number | null }
interface StoredKeys extends SyncKeys { salt: string; account: string }

type Local = { kind: 'doc'; fp: string; doc: SavedDoc } | { kind: 'rec'; fp: string; rec: StoredRecord } | { kind: 'tomb'; fp: string; tomb: Tombstone };
interface Snapshot { docs: Map<string, SavedDoc>; recs: Map<string, StoredRecord>; tombs: Map<string, Tombstone> }

const docFp = (d: SavedDoc) => `d:${d.rev ?? 0}:${d.updatedAt}`;
const recFp = (r: StoredRecord) => `r:${r.rev}:${r.updatedAt}`;
const TOMB_FP = 't';
const STALE_FP = '!';

/** Documents that may leave this device. */
export function syncable(doc: SavedDoc): boolean {
  if (doc.syncAllowed === false) return false;
  if (doc.confidential) return doc.syncAllowed === true; // needs the explicit per-document approval
  return true;
}

const newId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const errCode = (e: unknown): string => {
  if (e instanceof SyncError) return e.code;
  const c = (e as { code?: unknown })?.code;
  if (typeof c === 'string' && c) return c;
  if (e instanceof TypeError) return 'offline'; // fetch failed: no connection
  return 'unknown';
};

export interface SyncClientOptions {
  api: Api;
  library: Library;
  store?: SyncStore;
  /** PBKDF2 rounds for a NEW passphrase (default 600,000) */
  iterations?: number;
  /** refuse server parameters below this (default 310,000; tests lower it) */
  minIterations?: number;
  /** called with a new device token when a pre-3.0 token is upgraded (wire to store.setToken) */
  saveToken?: (token: string) => Promise<void>;
  /** device label sent when registering (e.g. deviceLabel()) */
  deviceLabel?: () => string;
  now?: () => number;
}

export class SyncClient {
  private api: Api;
  private lib: Library;
  private store: SyncStore;
  private keys: StoredKeys | null = null;
  private state: SyncState | null = null;
  private server: ServerStatus | null = null;
  private running: Promise<SyncStatus> | null = null;
  private listeners = new Set<(s: SyncStatus) => void>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private failures = 0;
  private nextTry = 0;
  private snap: Snapshot | null = null;
  private st: SyncStatus = { phase: 'unknown', lastSyncAt: null, pending: 0, error: null, used: 0, quota: 0, conflicts: 0, tooLarge: 0, unreadable: 0, deviceId: null };

  constructor(private o: SyncClientOptions) {
    this.api = o.api; this.lib = o.library; this.store = o.store ?? memorySyncStore();
  }

  status(): SyncStatus { return this.st; }
  onStatus(fn: (s: SyncStatus) => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private set(p: Partial<SyncStatus>): void {
    this.st = { ...this.st, ...p };
    for (const l of this.listeners) l(this.st);
  }
  private now(): number { return this.o.now?.() ?? Date.now(); }

  /** Calls the server; upgrades a pre-3.0 token (no device) once, if the app gave us saveToken. */
  private async call<T>(path: string, body: Record<string, unknown>): Promise<T> {
    try { return await this.api.json<T>(path, 'POST', body); }
    catch (e) {
      if (errCode(e) !== 'device_required' || !this.o.saveToken) throw e;
      const r = await this.api.json<{ token: string }>('devices.php', 'POST', { op: 'register', device: this.o.deviceLabel?.() ?? '' });
      await this.o.saveToken(r.token);
      return this.api.json<T>(path, 'POST', body);
    }
  }

  // ---- setup ---------------------------------------------------------------------------------

  /** Asks the server where things stand and loads this device's keys. Never throws. */
  async init(): Promise<SyncStatus> {
    this.keys = await this.store.get<StoredKeys>('keys');
    this.state = await this.store.get<SyncState>('state');
    if (this.state) this.set({ lastSyncAt: this.state.lastSyncAt });
    try {
      const s = (this.server = await this.call<ServerStatus>('sync.php', { op: 'status' }));
      this.set({ used: s.used, quota: s.quota, deviceId: s.device, error: null });
      if (this.keys && (!s.key || s.key.salt !== this.keys.salt || s.account !== this.keys.account)) await this.forget(); // reset on the server or another account
      if (!s.enabled) this.set({ phase: 'disabled' });
      else if (!s.key) this.set({ phase: 'off' });
      else this.set({ phase: this.keys ? 'idle' : 'locked' });
    } catch (e) {
      const c = errCode(e);
      if (c === 'offline') this.set({ phase: this.keys ? 'offline' : 'unknown', error: c });
      else if (c.startsWith('database_') || c === 'http_404') this.set({ phase: 'unavailable', error: c });
      else this.set({ phase: 'error', error: c });
    }
    await this.refreshPending();
    return this.st;
  }

  /** First device: choose the sync passphrase. */
  async setup(passphrase: string): Promise<void> {
    if (passphrase.length < PASSPHRASE_MIN) throw new SyncError('passphrase_short');
    const s = this.server ?? (await this.call<ServerStatus>('sync.php', { op: 'status' }));
    if (s.key) throw new SyncError('key_exists');
    const salt = randomSalt(), iterations = this.o.iterations ?? SYNC_ITERATIONS;
    const keys = await deriveKeys(passphrase, salt, iterations);
    try { await this.call('sync.php', { op: 'setKey', salt, iterations, verifier: await makeVerifier(keys) }); }
    catch (e) { throw new SyncError(errCode(e)); }
    await this.adopt(keys, salt, s.account);
  }

  /** Another device: unlock with the same passphrase. A wrong passphrase throws `wrong_passphrase`. */
  async unlock(passphrase: string): Promise<void> {
    const s = (this.server = await this.call<ServerStatus>('sync.php', { op: 'status' }));
    if (!s.key) throw new SyncError('no_key');
    if (s.key.iterations < (this.o.minIterations ?? MIN_ITERATIONS)) throw new SyncError('weak_parameters');
    const keys = await deriveKeys(passphrase, s.key.salt, s.key.iterations);
    if (!(await checkVerifier(keys, s.key.verifier))) throw new SyncError('wrong_passphrase');
    await this.adopt(keys, s.key.salt, s.account);
  }

  private async adopt(keys: SyncKeys, salt: string, account: string): Promise<void> {
    this.keys = { ...keys, salt, account };
    this.state = { account, salt, cursor: 0, known: {}, byId: {}, lastSyncAt: null };
    await this.store.set('keys', this.keys);
    await this.store.set('state', this.state);
    this.server = null;
    this.set({ phase: 'idle', error: null });
  }

  /** Stop syncing on THIS device (forgets the key; documents and the server copy stay). */
  async forget(): Promise<void> {
    this.keys = null; this.state = null;
    await this.store.del('keys'); await this.store.del('state');
    this.set({ phase: this.server?.key ? 'locked' : 'off', lastSyncAt: null });
  }

  /** Forgotten passphrase: deletes this account's synced (unreadable) data on the server. Local documents stay. */
  async resetServer(): Promise<void> {
    await this.call('sync.php', { op: 'reset', confirm: true });
    this.server = null;
    await this.forget();
    this.set({ phase: 'off' });
  }

  // ---- devices -------------------------------------------------------------------------------

  devices(): Promise<DeviceList> { return this.call<DeviceList>('devices.php', { op: 'list' }); }
  async renameDevice(id: string, label: string): Promise<void> { await this.call('devices.php', { op: 'rename', id, label }); }
  async revokeDevice(id: string, confirmSelf = false): Promise<void> { await this.call('devices.php', { op: 'revoke', id, ...(confirmSelf ? { confirm: true } : {}) }); }
  async revokeOthers(): Promise<number> { return (await this.call<{ revoked: number }>('devices.php', { op: 'revokeOthers' })).revoked; }

  // ---- per-document permission -----------------------------------------------------------------

  /** Allow or forbid one document to sync. For a confidential document the UI must ask first. */
  async setDocSync(id: string, allowed: boolean): Promise<void> {
    const d = await this.lib.get(id);
    if (d) await this.lib.put({ ...d, syncAllowed: allowed });
    this.snap = null;
    await this.refreshPending();
  }

  // ---- running ---------------------------------------------------------------------------------

  /** Sync every `intervalMs` and when the connection comes back. Failures back off (30 s … 15 min). */
  start(intervalMs = 60_000): void {
    if (this.timer) return;
    const tick = () => { if (this.keys && this.now() >= this.nextTry) void this.syncNow(); };
    this.timer = setInterval(tick, intervalMs);
    (globalThis as { addEventListener?: (e: string, f: () => void) => void }).addEventListener?.('online', this.onOnline);
    tick();
  }
  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    (globalThis as { removeEventListener?: (e: string, f: () => void) => void }).removeEventListener?.('online', this.onOnline);
  }
  private onOnline = () => { this.nextTry = 0; if (this.keys) void this.syncNow(); };

  /** One full run: pull, push, and again if the server reported conflicts. */
  syncNow(): Promise<SyncStatus> {
    return (this.running ??= this.run().finally(() => { this.running = null; }));
  }

  private async run(): Promise<SyncStatus> {
    if (!this.keys || !this.state) return this.st;
    this.set({ phase: 'syncing', conflicts: 0, tooLarge: 0, unreadable: 0 });
    this.snap = null; // the app may have changed documents since the last run
    try {
      if (!this.server) {
        this.server = await this.call<ServerStatus>('sync.php', { op: 'status' });
        if (!this.server.enabled) { this.set({ phase: 'disabled' }); return this.st; }
        if (!this.server.key || this.server.key.salt !== this.keys.salt) { await this.forget(); return this.st; }
      }
      let quotaError: string | null = null;
      for (let round = 0; round < 4; round++) {
        await this.pull();
        const r = await this.push();
        quotaError = r.error;
        if (!r.conflicts) break;
      }
      this.state.lastSyncAt = this.now();
      await this.save();
      this.failures = 0; this.nextTry = 0;
      this.set({ phase: 'idle', lastSyncAt: this.state.lastSyncAt, error: quotaError });
    } catch (e) {
      const c = errCode(e);
      this.failures++;
      this.nextTry = this.now() + Math.min(15 * 60_000, 30_000 * 2 ** (this.failures - 1));
      if (c === 'unauthorized') { this.server = null; }
      this.set({ phase: c === 'offline' ? 'offline' : c.startsWith('database_') ? 'unavailable' : 'error', error: c });
    }
    await this.refreshPending();
    return this.st;
  }

  private async save(): Promise<void> { if (this.state) await this.store.set('state', this.state); }

  private async snapshot(): Promise<Snapshot> {
    if (this.snap) return this.snap;
    const c = await this.lib.changedSince(0);
    return (this.snap = { docs: new Map(c.docs.map((d) => [d.id, d])), recs: new Map(c.records.map((r) => ['rec:' + r.key, r])), tombs: new Map(c.tombs.map((t) => [t.id, t])) });
  }

  private async local(id: string): Promise<Local | null> {
    const s = await this.snapshot();
    const d = s.docs.get(id);
    if (d) return { kind: 'doc', fp: docFp(d), doc: d };
    const r = s.recs.get(id);
    if (r) return { kind: 'rec', fp: recFp(r), rec: r };
    const t = s.tombs.get(id);
    return t ? { kind: 'tomb', fp: TOMB_FP, tomb: t } : null;
  }

  private async oid(localId: string): Promise<string> {
    return (this.state!.byId[localId] ??= await opaqueId(this.keys!, localId));
  }

  // ---- pull --------------------------------------------------------------------------------------

  private async pull(): Promise<void> {
    for (;;) {
      const page = await this.call<{ items: RemoteItem[]; cursor: number; more: boolean }>('sync.php', { op: 'pull', since: this.state!.cursor, limit: 100 });
      for (const it of page.items) await this.applyRemote(it);
      this.state!.cursor = page.cursor; // only after the whole page is applied
      await this.save();
      if (!page.more) return;
    }
  }

  private async applyRemote(it: RemoteItem): Promise<void> {
    const st = this.state!;
    const k = st.known[it.id];
    if (k && k.rev >= it.rev) return; // already have it (usually our own push)
    let p: Payload;
    try { p = await openItem<Payload>(this.keys!, it.id, it.kind, it.ciphertext); }
    catch { this.set({ unreadable: this.st.unreadable + 1 }); return; }
    const localId = p.t === 'doc' ? p.doc?.id : p.t === 'rec' ? 'rec:' + p.rec?.key : p.id;
    if (typeof localId !== 'string' || p.t !== it.kind || (await this.oid(localId)) !== it.id) { this.set({ unreadable: this.st.unreadable + 1 }); return; }
    const remoteFp = p.t === 'doc' ? docFp(p.doc) : p.t === 'rec' ? recFp(p.rec) : TOMB_FP;
    const loc = await this.local(localId);
    // "the same" needs the same content: two devices can produce the same rev and millisecond
    const identical = !!loc && loc.fp === remoteFp && JSON.stringify(loc.kind === 'doc' ? loc.doc : loc.kind === 'rec' ? loc.rec : null) === JSON.stringify(p.t === 'doc' ? p.doc : p.t === 'rec' ? p.rec : null);
    const pendingHere = !!loc && !identical && (!k || loc.fp !== k.fp);
    if (!pendingHere || !loc) {
      await this.applyPayload(p, localId);
      st.known[it.id] = { id: localId, rev: it.rev, fp: (await this.local(localId))?.fp ?? remoteFp };
      return;
    }
    await this.resolve(loc, p, localId, it);
  }

  private async applyPayload(p: Payload, localId: string): Promise<void> {
    const s = await this.snapshot();
    if (p.t === 'doc') {
      await this.lib.applyRemoteDoc(p.doc);
      if (!s.tombs.has(localId)) s.docs.set(localId, p.doc); // the library refuses to resurrect a deleted document
    } else if (p.t === 'rec') {
      await this.lib.applyRemoteRecord(p.rec);
      s.recs.set(localId, p.rec);
    } else {
      await this.lib.applyRemoteDelete(localId);
      s.docs.delete(localId); s.recs.delete(localId);
      s.tombs.set(localId, { id: localId, deletedAt: this.now() });
    }
  }

  /** Both sides changed the same item. Nothing is lost. */
  private async resolve(loc: Local, p: Payload, localId: string, it: RemoteItem): Promise<void> {
    const st = this.state!;
    this.set({ conflicts: this.st.conflicts + 1 });
    if (loc.kind === 'doc') {
      // the other device's version (or deletion) takes the original id; ours becomes a copy
      await this.applyPayload(p, localId);
      await this.copyOf(loc.doc);
      st.known[it.id] = { id: localId, rev: it.rev, fp: (await this.local(localId))?.fp ?? TOMB_FP };
    } else if (loc.kind === 'rec') {
      const remoteTime = p.t === 'rec' ? p.rec.updatedAt : p.t === 'tomb' ? p.deletedAt : 0;
      const localWins = loc.rec.updatedAt > remoteTime;
      if (localWins) {
        if (p.t === 'rec') await this.keepLoser(p.rec.key, p.rec.value, p.rec.updatedAt, 'remote');
        st.known[it.id] = { id: localId, rev: it.rev, fp: STALE_FP }; // ours is pushed on top of the server's revision
      } else {
        await this.keepLoser(loc.rec.key, loc.rec.value, loc.rec.updatedAt, 'local');
        await this.applyPayload(p, localId);
        st.known[it.id] = { id: localId, rev: it.rev, fp: (await this.local(localId))?.fp ?? TOMB_FP };
      }
    } else {
      // deleted here, changed elsewhere
      if (p.t === 'rec' && p.rec.updatedAt > loc.tomb.deletedAt) {
        await this.applyPayload(p, localId); // the newer change wins: the record comes back
        st.known[it.id] = { id: localId, rev: it.rev, fp: recFp(p.rec) };
      } else if (p.t === 'rec') {
        await this.keepLoser(p.rec.key, p.rec.value, p.rec.updatedAt, 'remote');
        st.known[it.id] = { id: localId, rev: it.rev, fp: STALE_FP }; // our deletion is pushed
      } else {
        // a document deleted on this device stays deleted here; the edited version stays on the
        // server and the other devices (the library never resurrects a deleted document)
        st.known[it.id] = { id: localId, rev: it.rev, fp: TOMB_FP };
      }
    }
  }

  private async copyOf(doc: SavedDoc): Promise<void> {
    const copy: SavedDoc = { ...doc, id: newId(), title: doc.title + CONFLICT_SUFFIX, versions: [], rev: 0 };
    await this.lib.put(copy);
    const saved = await this.lib.get(copy.id);
    if (saved) (await this.snapshot()).docs.set(copy.id, saved);
  }

  private async keepLoser(key: string, value: unknown, updatedAt: number, side: 'local' | 'remote'): Promise<void> {
    const k = `conflict:${key}:${updatedAt}`;
    await this.lib.putRecord(k, { key, value, updatedAt, side });
    this.snap = null;
  }

  // ---- push --------------------------------------------------------------------------------------

  /** What this device has that the server does not have yet. */
  private async outgoing(withIds: boolean): Promise<{ localId: string; oid: string; fp: string; kind: 'doc' | 'rec' | 'tomb'; payload: () => Payload }[]> {
    const st = this.state!;
    const s = await this.snapshot();
    const out: { localId: string; oid: string; fp: string; kind: 'doc' | 'rec' | 'tomb'; payload: () => Payload }[] = [];
    const add = async (localId: string, fp: string, kind: 'doc' | 'rec' | 'tomb', payload: () => Payload) => {
      const oid = withIds ? await this.oid(localId) : st.byId[localId] ?? '';
      if (oid && st.known[oid]?.fp === fp) return;
      out.push({ localId, oid, fp, kind, payload });
    };
    for (const d of s.docs.values()) if (syncable(d)) await add(d.id, docFp(d), 'doc', () => ({ t: 'doc', doc: d }));
    for (const [id, r] of s.recs) if (!LOCAL_ONLY_PREFIXES.some((x) => r.key.startsWith(x))) await add(id, recFp(r), 'rec', () => ({ t: 'rec', rec: r }));
    for (const [id, t] of s.tombs) {
      if (s.docs.has(id) || s.recs.has(id)) continue;
      const oid = st.byId[id];
      if (!oid || !st.known[oid] || st.known[oid]!.fp === TOMB_FP) continue; // never on the server: nothing to delete there
      await add(id, TOMB_FP, 'tomb', () => ({ t: 'tomb', id, deletedAt: t.deletedAt }));
    }
    return out;
  }

  private async push(): Promise<{ conflicts: number; error: string | null }> {
    const st = this.state!;
    const max = this.server?.maxItemBytes ?? 2 * 1048576;
    const list = await this.outgoing(true);
    let conflicts = 0, error: string | null = null, tooLarge = 0;
    let batch: { localId: string; fp: string; item: Record<string, unknown> }[] = [], bytes = 0;
    const flush = async () => {
      if (!batch.length) return;
      const r = await this.call<PushResult>('sync.php', { op: 'push', items: batch.map((b) => b.item) });
      for (const a of r.accepted) {
        const b = batch.find((x) => x.item.id === a.id);
        if (b) st.known[a.id] = { id: b.localId, rev: a.rev, fp: b.fp };
      }
      conflicts += r.conflicts.length;
      for (const x of r.rejected) { if (x.error === 'too_large') tooLarge++; else error = x.error; }
      this.set({ used: r.used, quota: r.quota });
      await this.save();
      batch = []; bytes = 0;
    };
    for (const o of list) {
      const ciphertext = await sealItem(this.keys!, o.oid, o.kind, o.payload());
      if (ciphertext.length > max) { tooLarge++; continue; }
      const k = st.known[o.oid];
      const baseRev = k?.rev ?? 0;
      if (bytes + ciphertext.length > 3 * 1048576 || batch.length >= 50) await flush();
      const p = o.payload();
      const updatedAt = p.t === 'doc' ? p.doc.updatedAt : p.t === 'rec' ? p.rec.updatedAt : p.deletedAt;
      batch.push({ localId: o.localId, fp: o.fp, item: { id: o.oid, kind: o.kind, baseRev, rev: baseRev + 1, updatedAt: Math.max(0, Math.round(updatedAt || 0)), ciphertext } });
      bytes += ciphertext.length;
    }
    await flush();
    this.set({ tooLarge: this.st.tooLarge + tooLarge });
    return { conflicts, error };
  }

  /** Number of local changes waiting to be sent (works while locked or offline). */
  async refreshPending(): Promise<number> {
    let n = 0;
    if (this.state) { this.snap = null; n = (await this.outgoing(false)).length; }
    this.set({ pending: n });
    return n;
  }
}
