import type { SavedDoc } from './model';

/**
 * The saved-document library: meetings, transcripts and reports, kept ON THIS DEVICE only.
 *
 * Every document is encrypted (AES-256-GCM) before it is written to the browser's database. The
 * key is created on the device, marked non-extractable and never leaves it. What that protects
 * against: someone copying the browser's storage, a backup of the phone, another website. What it
 * does not protect against: a person holding the unlocked phone with the app open — use the
 * phone's own screen lock for that.
 *
 * Nothing here talks to a server. Moving documents to another device is done with an encrypted
 * backup file protected by a passphrase the user chooses.
 */

/** Minimal storage the library needs; the browser version is IndexedDB. */
export interface Vault {
  getKey(): Promise<CryptoKey | null>;
  setKey(key: CryptoKey): Promise<void>;
  get(id: string): Promise<Sealed | null>;
  put(id: string, value: Sealed): Promise<void>;
  del(id: string): Promise<void>;
  all(): Promise<Sealed[]>;
}
export interface Sealed { id: string; iv: Uint8Array; data: ArrayBuffer }

const DB = 'khmerlive-docs';

export function indexedDbVault(): Vault {
  let dbp: Promise<IDBDatabase> | null = null;
  const db = () =>
    (dbp ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => { req.result.createObjectStore('docs', { keyPath: 'id' }); req.result.createObjectStore('meta'); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
  const run = async <T>(store: 'docs' | 'meta', mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const d = await db();
    return new Promise<T>((resolve, reject) => {
      const tx = d.transaction(store, mode);
      const r = fn(tx.objectStore(store));
      tx.oncomplete = () => resolve(r.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  };
  return {
    getKey: async () => (await run<CryptoKey | undefined>('meta', 'readonly', (s) => s.get('key'))) ?? null,
    setKey: async (key) => { await run('meta', 'readwrite', (s) => s.put(key, 'key')); },
    get: async (id) => (await run<Sealed | undefined>('docs', 'readonly', (s) => s.get(id))) ?? null,
    put: async (_id, value) => { await run('docs', 'readwrite', (s) => s.put(value)); },
    del: async (id) => { await run('docs', 'readwrite', (s) => s.delete(id)); },
    all: () => run<Sealed[]>('docs', 'readonly', (s) => s.getAll()),
  };
}

/** For tests and for platforms without IndexedDB: lives in memory only. */
export function memoryVault(): Vault {
  let key: CryptoKey | null = null;
  const m = new Map<string, Sealed>();
  return {
    getKey: async () => key, setKey: async (k) => { key = k; },
    get: async (id) => m.get(id) ?? null, put: async (id, v) => { m.set(id, v); }, del: async (id) => { m.delete(id); }, all: async () => [...m.values()],
  };
}

const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = (u: Uint8Array) => { let s = ''; for (const b of u) s += String.fromCharCode(b); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const BACKUP_ITERATIONS = 310_000;

export class Library {
  private cache: Map<string, SavedDoc> | null = null;
  private constructor(private vault: Vault, private key: CryptoKey) {}

  static async open(vault: Vault = indexedDbVault()): Promise<Library> {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) throw new Error('secure storage is not available (the app must be opened over https)');
    let key = await vault.getKey();
    if (!key) {
      key = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); // false = cannot be exported
      await vault.setKey(key);
    }
    return new Library(vault, key);
  }

  private async seal(doc: SavedDoc): Promise<Sealed> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, enc.encode(JSON.stringify(doc)));
    return { id: doc.id, iv, data };
  }
  private async unseal(s: Sealed): Promise<SavedDoc | null> {
    try { return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: s.iv as BufferSource }, this.key, s.data))) as SavedDoc; }
    catch { return null; } // written with another key (storage restored from elsewhere): unreadable by design
  }

  // Storage layout (one encrypted store):
  //   <uuid>        a SavedDoc
  //   rec:<key>     an encrypted record of any JSON shape (calendar items, dictionary, settings…)
  //   tomb:<id>     a permanently deleted document or record, remembered so sync can delete it elsewhere
  private records: Map<string, StoredRecord> | null = null;
  private tombs: Map<string, Tombstone> | null = null;

  private async load(): Promise<Map<string, SavedDoc>> {
    if (this.cache) return this.cache;
    const m = new Map<string, SavedDoc>();
    const r = new Map<string, StoredRecord>(), t = new Map<string, Tombstone>();
    for (const s of await this.vault.all()) {
      const d = (await this.unseal(s)) as unknown;
      if (!d) continue;
      if (s.id.startsWith('rec:')) r.set(s.id.slice(4), d as StoredRecord);
      else if (s.id.startsWith('tomb:')) t.set(s.id.slice(5), d as Tombstone);
      else m.set((d as SavedDoc).id, d as SavedDoc);
    }
    this.records = r; this.tombs = t;
    return (this.cache = m);
  }

  /** Documents not in the recycle bin, newest first. */
  async list(): Promise<SavedDoc[]> {
    return [...(await this.load()).values()].filter((d) => !d.deletedAt).sort((a, b) => b.startedAt - a.startedAt);
  }

  /** The recycle bin, most recently deleted first. */
  async bin(): Promise<SavedDoc[]> {
    return [...(await this.load()).values()].filter((d) => !!d.deletedAt).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0));
  }

  async get(id: string): Promise<SavedDoc | null> { return (await this.load()).get(id) ?? null; }

  /**
   * Save a document. Every save increases `rev`. When the words change (transcript, minutes, notes,
   * body or title), the previous state is kept in `versions` (newest first, at most 10), so an
   * edit never overwrites important meeting information for good.
   */
  async put(doc: SavedDoc): Promise<void> {
    const prev = (await this.load()).get(doc.id);
    let versions = doc.versions ?? prev?.versions ?? [];
    if (prev && changedText(prev, doc)) {
      versions = [{ at: prev.updatedAt, title: prev.title, lines: prev.lines, minutes: prev.minutes, notes: prev.notes, body: prev.body }, ...versions].slice(0, MAX_VERSIONS);
    }
    const saved: SavedDoc = { ...doc, versions, rev: Math.max(doc.rev ?? 0, prev?.rev ?? 0) + 1, updatedAt: Date.now() };
    await this.vault.put(doc.id, await this.seal(saved));
    (await this.load()).set(doc.id, saved);
  }

  /** Move to the recycle bin (can be restored). */
  async trash(id: string): Promise<void> {
    const d = await this.get(id);
    if (d) await this.put({ ...d, deletedAt: Date.now() });
  }

  async restore(id: string): Promise<void> {
    const d = await this.get(id);
    if (d) await this.put({ ...d, deletedAt: null });
  }

  /** Bring back an earlier version (the current one becomes a version itself). */
  async restoreVersion(id: string, at: number): Promise<void> {
    const d = await this.get(id);
    const v = d?.versions?.find((x) => x.at === at);
    if (!d || !v) return;
    await this.put({ ...d, title: v.title, lines: v.lines, minutes: v.minutes, notes: v.notes, body: v.body });
  }

  async duplicate(id: string, suffix = ' (2)'): Promise<SavedDoc | null> {
    const d = await this.get(id);
    if (!d) return null;
    const copy: SavedDoc = { ...d, id: newId(), title: d.title + suffix, versions: [], rev: 0, deletedAt: null, favourite: false };
    await this.put(copy);
    return copy;
  }

  /**
   * Deletes the document for good. (A browser cannot overwrite the physical storage; the encrypted
   * record is removed and its key never left the device.) A small tombstone is kept so that a
   * synchronised copy on another device is deleted too, instead of coming back.
   */
  async remove(id: string): Promise<void> {
    await this.vault.del(id);
    (await this.load()).delete(id);
    await this.tomb(id);
  }

  /** Empty the recycle bin of documents deleted more than `days` ago (0 = all). Returns how many. */
  async purgeBin(days = 0): Promise<number> {
    const limit = Date.now() - days * 86_400_000;
    const old = (await this.bin()).filter((d) => (d.deletedAt ?? 0) <= limit);
    for (const d of old) await this.remove(d.id);
    return old.length;
  }

  // ---- encrypted records (calendar, dictionary, briefing settings…) ----------------------------

  async getRecord<T>(key: string): Promise<T | null> {
    await this.load();
    return (this.records!.get(key)?.value as T | undefined) ?? null;
  }

  async putRecord<T>(key: string, value: T): Promise<void> {
    await this.load();
    const prev = this.records!.get(key);
    const rec: StoredRecord = { key, value, rev: (prev?.rev ?? 0) + 1, updatedAt: Date.now() };
    await this.vault.put('rec:' + key, await this.sealAny('rec:' + key, rec));
    this.records!.set(key, rec);
  }

  async removeRecord(key: string): Promise<void> {
    await this.load();
    await this.vault.del('rec:' + key);
    this.records!.delete(key);
    if (!isDeviceOnly(key)) await this.tomb('rec:' + key);
  }

  /** Records whose key starts with `prefix`, e.g. "cal:" for calendar items. */
  async listRecords<T>(prefix: string): Promise<{ key: string; value: T; updatedAt: number }[]> {
    await this.load();
    return [...this.records!.values()].filter((r) => r.key.startsWith(prefix)).map((r) => ({ key: r.key, value: r.value as T, updatedAt: r.updatedAt }));
  }

  // ---- for synchronisation (app/src/sync) --------------------------------------------------------

  /** Everything changed after `since` (unix ms): documents, records and deletions. */
  async changedSince(since: number): Promise<{ docs: SavedDoc[]; records: StoredRecord[]; tombs: Tombstone[] }> {
    const docs = [...(await this.load()).values()].filter((d) => d.updatedAt > since);
    return { docs, records: [...this.records!.values()].filter((r) => r.updatedAt > since && !isDeviceOnly(r.key)), tombs: [...this.tombs!.values()].filter((t) => t.deletedAt > since) };
  }

  /** Store a document received from another device exactly as it is (rev and updatedAt kept). */
  async applyRemoteDoc(doc: SavedDoc): Promise<void> {
    if (this.tombs?.has(doc.id)) return; // deleted here for good: do not resurrect
    await this.vault.put(doc.id, await this.seal(doc));
    (await this.load()).set(doc.id, doc);
  }

  async applyRemoteRecord(rec: StoredRecord): Promise<void> {
    if (isDeviceOnly(rec.key)) return; // never accepted from another device
    await this.load();
    await this.vault.put('rec:' + rec.key, await this.sealAny('rec:' + rec.key, rec));
    this.records!.set(rec.key, rec);
  }

  /** Apply a deletion that happened on another device. */
  async applyRemoteDelete(id: string): Promise<void> {
    await this.load();
    if (id.startsWith('rec:')) { await this.vault.del(id); this.records!.delete(id.slice(4)); }
    else { await this.vault.del(id); this.cache!.delete(id); }
    await this.tomb(id);
  }

  private async tomb(id: string): Promise<void> {
    await this.load();
    const t: Tombstone = { id, deletedAt: Date.now() };
    await this.vault.put('tomb:' + id, await this.sealAny('tomb:' + id, t));
    this.tombs!.set(id, t);
  }

  private async sealAny(storeId: string, value: unknown): Promise<Sealed> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, enc.encode(JSON.stringify(value)));
    return { id: storeId, iv, data };
  }

  /** A meeting that was still running when the app was closed (crash, battery, accidental close). */
  async unfinished(): Promise<SavedDoc | null> {
    return (await this.list()).find((d) => d.kind === 'meeting' && d.endedAt === null) ?? null;
  }

  /** All documents in one file, encrypted with a passphrase (PBKDF2 → AES-256-GCM). */
  async exportBackup(passphrase: string): Promise<string> {
    if (passphrase.length < 8) throw new Error('passphrase too short');
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await backupKey(passphrase, salt);
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(await this.list())));
    return JSON.stringify({ app: 'khmer-live', v: 1, iterations: BACKUP_ITERATIONS, salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(data)) });
  }

  /** Returns how many documents were restored. A wrong passphrase throws. Existing documents with the same id are kept if newer. */
  async importBackup(file: string, passphrase: string): Promise<number> {
    const j = JSON.parse(file) as { app?: string; v?: number; iterations?: number; salt: string; iv: string; data: string };
    if (j.app !== 'khmer-live' || j.v !== 1) throw new Error('not a Khmer Live backup');
    const key = await backupKey(passphrase, unb64(j.salt), j.iterations ?? BACKUP_ITERATIONS);
    let docs: SavedDoc[];
    try { docs = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(j.iv) as BufferSource }, key, unb64(j.data) as BufferSource))) as SavedDoc[]; }
    catch { throw new Error('wrong passphrase'); }
    let n = 0;
    for (const d of docs) {
      if (!d || typeof d.id !== 'string' || !Array.isArray(d.lines)) continue;
      const mine = await this.get(d.id);
      if (mine && mine.updatedAt >= d.updatedAt) continue;
      await this.vault.put(d.id, await this.seal(d));
      (await this.load()).set(d.id, d);
      n++;
    }
    return n;
  }
}

async function backupKey(passphrase: string, salt: Uint8Array, iterations = BACKUP_ITERATIONS): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/**
 * 4.0: records that stay on this device and are never synchronised (the offline translation memory:
 * a cache, not a document). They are encrypted like everything else.
 */
export const DEVICE_ONLY_PREFIXES = ['tm:'];
export const isDeviceOnly = (key: string) => DEVICE_ONLY_PREFIXES.some((p) => key.startsWith(p));

export interface StoredRecord { key: string; value: unknown; rev: number; updatedAt: number }
export interface Tombstone { id: string; deletedAt: number }

const MAX_VERSIONS = 10;

function changedText(a: SavedDoc, b: SavedDoc): boolean {
  return a.title !== b.title || a.notes !== b.notes || (a.body ?? '') !== (b.body ?? '')
    || JSON.stringify(a.minutes) !== JSON.stringify(b.minutes)
    // a meeting that is still being transcribed only grows: appending is not an edit worth a version
    || (a.lines.length > 0 && JSON.stringify(a.lines) !== JSON.stringify(b.lines.slice(0, a.lines.length)))
    || b.lines.length < a.lines.length;
}

function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function newDoc(kind: SavedDoc['kind'], title: string, confidential: boolean, now = Date.now()): SavedDoc {
  const id = newId();
  return { id, kind, title, startedAt: now, endedAt: null, location: '', participants: [], notes: '', confidential, favourite: false, lines: [], minutes: null, updatedAt: now, folder: '', tags: [], deletedAt: null, syncAllowed: !confidential };
}

/** Case-insensitive search over title, details, notes, transcript and minutes. */
export function matches(doc: SavedDoc, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = [doc.title, doc.location, doc.participants.join(' '), doc.notes, doc.body ?? '', doc.folder ?? '', ...(doc.tags ?? []), ...Object.values(doc.speakers ?? {}), doc.minutes?.summary ?? '', ...(doc.minutes ? [...doc.minutes.decisions, ...doc.minutes.keyPoints, ...doc.minutes.actions.map((a) => a.task)] : [])];
  if (hay.some((h) => h.toLowerCase().includes(q))) return true;
  return doc.lines.some((l) => l.text.toLowerCase().includes(q) || l.src.toLowerCase().includes(q) || l.speaker.toLowerCase().includes(q));
}
