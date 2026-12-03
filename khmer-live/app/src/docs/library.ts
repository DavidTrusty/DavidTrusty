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

  private async load(): Promise<Map<string, SavedDoc>> {
    if (this.cache) return this.cache;
    const m = new Map<string, SavedDoc>();
    for (const s of await this.vault.all()) { const d = await this.unseal(s); if (d) m.set(d.id, d); }
    return (this.cache = m);
  }

  /** Newest first. */
  async list(): Promise<SavedDoc[]> {
    return [...(await this.load()).values()].sort((a, b) => b.startedAt - a.startedAt);
  }

  async get(id: string): Promise<SavedDoc | null> { return (await this.load()).get(id) ?? null; }

  async put(doc: SavedDoc): Promise<void> {
    const saved = { ...doc, updatedAt: Date.now() };
    await this.vault.put(doc.id, await this.seal(saved));
    (await this.load()).set(doc.id, saved);
  }

  /**
   * Deletes the document from the device's database. (A browser cannot overwrite the physical
   * storage; the encrypted record is removed and its key never left the device.)
   */
  async remove(id: string): Promise<void> {
    await this.vault.del(id);
    (await this.load()).delete(id);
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

export function newDoc(kind: SavedDoc['kind'], title: string, confidential: boolean, now = Date.now()): SavedDoc {
  const id = globalThis.crypto?.randomUUID?.() ?? `${now}-${Math.random().toString(36).slice(2)}`;
  return { id, kind, title, startedAt: now, endedAt: null, location: '', participants: [], notes: '', confidential, favourite: false, lines: [], minutes: null, updatedAt: now };
}

/** Case-insensitive search over title, details, notes, transcript and minutes. */
export function matches(doc: SavedDoc, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = [doc.title, doc.location, doc.participants.join(' '), doc.notes, doc.minutes?.summary ?? '', ...(doc.minutes ? [...doc.minutes.decisions, ...doc.minutes.keyPoints, ...doc.minutes.actions.map((a) => a.task)] : [])];
  if (hay.some((h) => h.toLowerCase().includes(q))) return true;
  return doc.lines.some((l) => l.text.toLowerCase().includes(q) || l.src.toLowerCase().includes(q) || l.speaker.toLowerCase().includes(q));
}
