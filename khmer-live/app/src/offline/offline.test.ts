import { describe, expect, it } from 'vitest';
import { Library, isDeviceOnly, memoryVault, newDoc } from '../docs/library';
import { phraseKey } from '../travel/phrases';
import { hash, isNetworkFailure, MEMORY_TEXT_MAX, mayRemember, memoryKey, normalise, offlineLookup, TranslationMemory, type RecordStore } from './memory';
import { formatBytes, install, isInstalled, remove, readFile, type CacheLike, type Pack, type PackEnv } from './packs';

class FakeStore implements RecordStore {
  m = new Map<string, { key: string; value: unknown; updatedAt: number }>();
  t = 0;
  async getRecord<T>(k: string) { return (this.m.get(k)?.value as T) ?? null; }
  async putRecord<T>(k: string, v: T) { this.m.set(k, { key: k, value: v, updatedAt: ++this.t }); }
  async removeRecord(k: string) { this.m.delete(k); }
  async listRecords<T>(p: string) { return [...this.m.values()].filter((r) => r.key.startsWith(p)) as { key: string; value: T; updatedAt: number }[]; }
}
const ON = { historyEnabled: true, confidential: false, simulated: false };

describe('4.0 offline translation memory', () => {
  it('normalises spacing, case and final punctuation; keys never carry the text', () => {
    expect(normalise('  Hello   World! ')).toBe('hello world');
    expect(normalise('សួស្តី។')).toBe('សួស្តី');
    expect(memoryKey('Hello world', 'km', 'everyday')).toBe(`tm:km:everyday:${hash('hello world')}`);
    expect(memoryKey('Hello world', 'km', 'everyday')).not.toContain('ello');
  });

  it('remembers only with history on, never confidential, simulated, empty or very long texts', () => {
    expect(mayRemember(ON, 'hi', 'សួស្តី')).toBe(true);
    expect(mayRemember({ ...ON, historyEnabled: false }, 'hi', 'សួស្តី')).toBe(false);
    expect(mayRemember({ ...ON, confidential: true }, 'hi', 'សួស្តី')).toBe(false);
    expect(mayRemember({ ...ON, simulated: true }, 'hi', 'សួស្តី')).toBe(false);
    expect(mayRemember(ON, 'hi', ' ')).toBe(false);
    expect(mayRemember(ON, 'x'.repeat(MEMORY_TEXT_MAX + 1), 'y')).toBe(false);
  });

  it('finds the same text again (exact style first, then any style), keeps at most `max`, clears', async () => {
    const st = new FakeStore();
    const tm = new TranslationMemory(st, 3);
    expect(await tm.remember({ src: 'Good morning', srcLang: 'en', tgtLang: 'km', register: 'everyday', translation: 'អរុណសួស្តី', at: 1 }, ON)).toBe(true);
    expect((await tm.find('good morning.', 'km', 'everyday'))?.translation).toBe('អរុណសួស្តី');
    expect((await tm.find('good morning', 'km', 'formal'))?.translation).toBe('អរុណសួស្តី');
    expect(await tm.find('good morning', 'fr', 'everyday')).toBeNull();
    expect(await tm.remember({ src: 'secret', srcLang: 'en', tgtLang: 'km', register: 'everyday', translation: 'x', at: 2 }, { ...ON, confidential: true })).toBe(false);
    for (const w of ['a1', 'a2', 'a3']) await tm.remember({ src: w, srcLang: 'en', tgtLang: 'km', register: 'everyday', translation: w + '!', at: 3 }, ON);
    expect((await tm.stats()).entries).toBe(3);
    expect(await tm.find('good morning', 'km', 'everyday')).toBeNull(); // oldest removed
    expect(await tm.clear()).toBe(3);
    expect((await tm.stats()).entries).toBe(0);
  });

  it('offline lookup: saved Library line first, then a travel phrase, then the memory; null when nothing matches', async () => {
    const lib = await Library.open(memoryVault());
    const doc = newDoc('text', 'x', false, 5);
    doc.lines = [{ at: 5, speaker: '', src: 'Where is the bank?', srcLang: 'en', text: 'ធនាគារនៅឯណា?', tgtLang: 'km' }];
    await lib.put(doc);
    expect(await offlineLookup(lib, 'where is the bank', 'auto', 'km', 'everyday')).toMatchObject({ via: 'saved', translation: 'ធនាគារនៅឯណា?' });
    await lib.putRecord(phraseKey('សួស្តី', 'en'), { text: 'Hello', at: 9, provider: 'x' });
    expect(await offlineLookup(lib, 'សួស្តី', 'km', 'en', 'everyday')).toMatchObject({ via: 'saved', translation: 'Hello', srcLang: 'km' });
    await lib.putRecord(phraseKey('អរគុណច្រើន', 'en'), { text: '[en] x', at: 9, provider: 'demo', simulated: true });
    expect(await offlineLookup(lib, 'អរគុណច្រើន', 'km', 'en', 'everyday')).toBeNull(); // simulated is never an answer
    await new TranslationMemory(lib).remember({ src: 'See you tomorrow', srcLang: 'en', tgtLang: 'km', register: 'everyday', translation: 'ជួបគ្នាថ្ងៃស្អែក', at: 7 }, ON);
    expect(await offlineLookup(lib, 'See you tomorrow', 'auto', 'km', 'everyday')).toMatchObject({ via: 'cache', translation: 'ជួបគ្នាថ្ងៃស្អែក', srcLang: 'en' });
    expect(await offlineLookup(lib, 'Something new', 'auto', 'km', 'everyday')).toBeNull();
  });

  it('the memory stays on this device: never offered to sync, never accepted from sync, no tombstone', async () => {
    const lib = await Library.open(memoryVault());
    await new TranslationMemory(lib).remember({ src: 'a', srcLang: 'en', tgtLang: 'km', register: 'everyday', translation: 'b', at: 1 }, ON);
    await lib.putRecord('dict:x', { a: 1 });
    const ch = await lib.changedSince(0);
    expect(ch.records.map((r) => r.key)).toEqual(['dict:x']);
    expect(isDeviceOnly(memoryKey('a', 'km', 'everyday'))).toBe(true);
    await lib.applyRemoteRecord({ key: 'tm:km:everyday:00000000', value: { src: 'evil' }, rev: 1, updatedAt: 1 });
    expect(await lib.getRecord('tm:km:everyday:00000000')).toBeNull();
    await new TranslationMemory(lib).clear();
    expect((await lib.changedSince(0)).tombs).toEqual([]);
  });

  it('network failure is a fetch TypeError, not a server refusal', () => {
    expect(isNetworkFailure(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkFailure(Object.assign(new Error('x'), { code: 'free_exhausted' }))).toBe(false);
  });
});

describe('4.0 offline packs', () => {
  const fakeEnv = (files: Record<string, Uint8Array>, fail?: string) => {
    const cache = new Map<string, ArrayBuffer>();
    const c: CacheLike = {
      match: async (u) => (cache.has(u) ? { arrayBuffer: async () => cache.get(u)! } : undefined),
      put: async (u, r) => { cache.set(u, await r.arrayBuffer()); },
      delete: async (u) => cache.delete(u),
    };
    let fetches = 0;
    const env: PackEnv & { fetches: () => number; cache: Map<string, ArrayBuffer> } = {
      base: 'https://x/',
      open: async () => c,
      fetch: async (u) => { fetches++; const p = u.replace('https://x/', ''); return p === fail || !files[p] ? new Response('no', { status: 404 }) : new Response(files[p] as BodyInit); },
      fetches: () => fetches, cache,
    };
    return env;
  };
  const pack: Pack = { id: 'ocr-km', kind: 'ocr', lang: 'km', quality: 'fair', files: [{ path: 'packs/a.bin', bytes: 4 }, { path: 'packs/b.bin', bytes: 2 }] };

  it('installs with progress, reads files back, never downloads twice, deletes', async () => {
    const env = fakeEnv({ 'packs/a.bin': new Uint8Array([1, 2, 3, 4]), 'packs/b.bin': new Uint8Array([5, 6]) });
    const prog: number[] = [];
    expect(await isInstalled(env, pack)).toBe(false);
    await install(env, pack, (f) => prog.push(f));
    expect(prog.at(-1)).toBe(1);
    expect(prog.every((v, i) => i === 0 || v >= prog[i - 1]!)).toBe(true);
    expect(await isInstalled(env, pack)).toBe(true);
    expect(new Uint8Array((await readFile(env, 'packs/b.bin'))!)).toEqual(new Uint8Array([5, 6]));
    await install(env, pack, () => undefined);
    expect(env.fetches()).toBe(2);
    await remove(env, pack);
    expect(await isInstalled(env, pack)).toBe(false);
  });

  it('a failed or short download installs nothing half-way', async () => {
    const env = fakeEnv({ 'packs/a.bin': new Uint8Array([1, 2, 3]), 'packs/b.bin': new Uint8Array([5, 6]) });
    await expect(install(env, pack, () => undefined)).rejects.toThrow('pack_incomplete');
    expect(env.cache.size).toBe(0);
    const env2 = fakeEnv({ 'packs/a.bin': new Uint8Array([1, 2, 3, 4]) }, 'packs/b.bin');
    await expect(install(env2, pack, () => undefined)).rejects.toThrow('pack_http_404');
    expect(await isInstalled(env2, pack)).toBe(false);
  });

  it('formats sizes', () => {
    expect(formatBytes(1536)).toBe('2 KB');
    expect(formatBytes(1.5 * 1024 * 1024)).toBe('1.5 MB');
  });
});
