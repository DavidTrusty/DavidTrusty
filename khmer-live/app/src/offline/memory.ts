import type { Register } from '../core/protocol';
import { PHRASES, phraseKey } from '../travel/phrases';

/**
 * 4.0 offline layer. When there is no internet the text translator can still answer from what is
 * already on this device, and always says where the answer came from:
 *
 *   online  — translated now by the online AI (the normal, best-quality path)
 *   saved   — a phrase the user saved (Library) or a travel phrase translated earlier
 *   cache   — the offline translation memory: an earlier online answer for exactly the same text
 *   model   — an on-device translation model (only for packs measured as reliable; see
 *             docs/OFFLINE_FEASIBILITY_4.0.md — none is offered for Khmer in 4.0)
 *
 * Privacy: the memory is written only when the user has turned on translation history, never for a
 * confidential text and never for simulated output; it is encrypted in the Library, stays on this
 * device (never synchronised: `tm:` is device-only) and can be cleared in Offline languages.
 */
export type Via = 'online' | 'saved' | 'cache' | 'model';

export interface OfflineAnswer { translation: string; srcLang: string; via: Exclude<Via, 'online'>; at: number }

/** The part of the Library this module needs (a fake in tests). */
export interface RecordStore {
  getRecord<T>(key: string): Promise<T | null>;
  putRecord<T>(key: string, value: T): Promise<void>;
  removeRecord(key: string): Promise<void>;
  listRecords<T>(prefix: string): Promise<{ key: string; value: T; updatedAt: number }[]>;
  list?(): Promise<{ kind: string; deletedAt?: number | null; lines: { src: string; text: string; srcLang?: string; tgtLang?: string }[] }[]>;
}

export interface MemoryEntry { src: string; srcLang: string; tgtLang: string; register: Register; translation: string; at: number }

/** Entries kept at most; the oldest are removed first. */
export const MEMORY_MAX = 500;
/** Longer texts are not remembered (a cache for phrases and short passages, not a document store). */
export const MEMORY_TEXT_MAX = 600;

/** Comparison form: Unicode NFC, trimmed, inner spaces collapsed, Latin letters lower-cased, final punctuation ignored. */
export function normalise(text: string): string {
  return text.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase().replace(/[\s.!?。！？។៕]+$/u, '');
}

/** Small stable hash (FNV-1a, 32 bit, hex) so keys do not carry the text itself. */
export function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/** The source language is part of the key only when the user chose it; auto-detected texts share one key. */
export const memoryKey = (text: string, tgtLang: string, register: Register) => `tm:${tgtLang}:${register}:${hash(normalise(text))}`;

export interface MemoryPolicy { historyEnabled: boolean; confidential: boolean; simulated: boolean }

/** Whether an answer may be remembered (rule 5: history is opt-in; confidential and simulated never). */
export function mayRemember(p: MemoryPolicy, text: string, translation: string): boolean {
  return p.historyEnabled && !p.confidential && !p.simulated && !!translation.trim() && text.trim().length > 0 && text.length <= MEMORY_TEXT_MAX;
}

export class TranslationMemory {
  constructor(private store: RecordStore, private max = MEMORY_MAX) {}

  async remember(e: MemoryEntry, policy: MemoryPolicy): Promise<boolean> {
    if (!mayRemember(policy, e.src, e.translation)) return false;
    await this.store.putRecord(memoryKey(e.src, e.tgtLang, e.register), e);
    const all = await this.store.listRecords<MemoryEntry>('tm:');
    if (all.length > this.max) {
      const old = all.sort((a, b) => a.updatedAt - b.updatedAt).slice(0, all.length - this.max);
      for (const o of old) await this.store.removeRecord(o.key);
    }
    return true;
  }

  /** Exact match for the text in the same target and style; another style is used only if there is no exact one. */
  async find(text: string, tgtLang: string, register: Register): Promise<MemoryEntry | null> {
    const hit = await this.store.getRecord<MemoryEntry>(memoryKey(text, tgtLang, register));
    if (hit && normalise(hit.src) === normalise(text)) return hit;
    const others = await this.store.listRecords<MemoryEntry>(`tm:${tgtLang}:`);
    const n = normalise(text);
    const any = others.map((o) => o.value).filter((v) => normalise(v.src) === n).sort((a, b) => b.at - a.at)[0];
    return any ?? null;
  }

  async stats(): Promise<{ entries: number; bytes: number }> {
    const all = await this.store.listRecords<MemoryEntry>('tm:');
    const bytes = all.reduce((sum, r) => sum + new TextEncoder().encode(JSON.stringify(r.value)).length, 0);
    return { entries: all.length, bytes };
  }

  async clear(): Promise<number> {
    const all = await this.store.listRecords<MemoryEntry>('tm:');
    for (const r of all) await this.store.removeRecord(r.key);
    return all.length;
  }
}

/** A travel phrase (Khmer source) whose translation into `tgtLang` is already on the device. */
export async function findTravelPhrase(store: RecordStore, text: string, tgtLang: string): Promise<{ translation: string; at: number } | null> {
  const n = normalise(text);
  for (const list of Object.values(PHRASES)) {
    for (const p of list) {
      if (normalise(p.km) !== n) continue;
      const r = await store.getRecord<{ text: string; at: number; simulated?: boolean }>(phraseKey(p.km, tgtLang));
      if (r && r.text && !r.simulated) return { translation: r.text, at: r.at };
    }
  }
  return null;
}

/** A translation the user saved in the Library (text translator "Save") for the same text and target. */
export async function findSavedLine(store: RecordStore, text: string, tgtLang: string): Promise<{ translation: string; srcLang: string; at: number } | null> {
  if (!store.list) return null;
  const n = normalise(text);
  for (const d of await store.list()) {
    if (d.deletedAt || d.kind !== 'text') continue;
    for (const l of d.lines) {
      if ((l.tgtLang ?? 'km') === tgtLang && normalise(l.src) === n && l.text.trim()) return { translation: l.text, srcLang: l.srcLang ?? 'und', at: 0 };
    }
  }
  return null;
}

/**
 * The offline answer for a text, best first: something the user saved, then the translation memory.
 * Returns null when nothing on the device matches (the caller then says so; nothing is invented).
 */
export async function offlineLookup(store: RecordStore, text: string, srcLang: string, tgtLang: string, register: Register): Promise<OfflineAnswer | null> {
  if (!text.trim()) return null;
  const saved = await findSavedLine(store, text, tgtLang);
  if (saved) return { translation: saved.translation, srcLang: saved.srcLang, via: 'saved', at: saved.at };
  const travel = await findTravelPhrase(store, text, tgtLang);
  if (travel) return { translation: travel.translation, srcLang: 'km', via: 'saved', at: travel.at };
  const mem = await new TranslationMemory(store).find(text, tgtLang, register);
  if (mem) return { translation: mem.translation, srcLang: mem.srcLang || srcLang, via: 'cache', at: mem.at };
  return null;
}

/** A fetch that could not reach the server (offline, DNS, captive portal) — not a refusal by the server. */
export function isNetworkFailure(e: unknown): boolean {
  return e instanceof TypeError || (e as { code?: string })?.code === 'network';
}
