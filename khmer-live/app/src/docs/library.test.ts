import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { Library, indexedDbVault, matches, memoryVault, newDoc } from './library';
import type { SavedDoc } from './model';

const sample = (title = 'កិច្ចប្រជុំ'): SavedDoc => ({
  ...newDoc('meeting', title, true, 1_800_000_000_000),
  location: 'Phnom Penh', participants: ['លោក ក', 'Ms. B'],
  lines: [{ at: 1_800_000_001_000, speaker: '', src: 'Le budget est approuvé.', srcLang: 'fr', text: 'ថវិកាត្រូវបានអនុម័ត។', tgtLang: 'km' }],
});

describe('Library (encrypted, on this device)', () => {
  it('stores documents encrypted: the stored record contains none of the text', async () => {
    const vault = memoryVault();
    const lib = await Library.open(vault);
    await lib.put(sample());
    const raw = (await vault.all())[0]!;
    const bytes = new TextDecoder('latin1').decode(new Uint8Array(raw.data));
    expect(bytes).not.toContain('budget');
    expect(new TextDecoder().decode(new Uint8Array(raw.data))).not.toContain('ថវិកា');
    expect(raw.iv.length).toBe(12);
    const key = (await vault.getKey())!;
    expect(key.extractable).toBe(false); // the key cannot be exported from the device
    expect((await lib.list())[0]!.lines[0]!.text).toBe('ថវិកាត្រូវបានអនុម័ត។');
  });

  it('survives closing and reopening the app (IndexedDB), newest first', async () => {
    const a = await Library.open(indexedDbVault());
    await a.put({ ...sample('first'), id: 'a', startedAt: 1000 });
    await a.put({ ...sample('second'), id: 'b', startedAt: 2000 });
    const b = await Library.open(indexedDbVault()); // a fresh instance, same database and key
    expect((await b.list()).map((d) => d.title)).toEqual(['second', 'first']);
    await b.remove('a');
    expect((await (await Library.open(indexedDbVault())).list()).map((d) => d.id)).toEqual(['b']);
  });

  it('documents written with another device key cannot be read', async () => {
    const vault = memoryVault();
    await (await Library.open(vault)).put(sample());
    const other = memoryVault();
    for (const s of await vault.all()) await other.put(s.id, s); // storage copied elsewhere, without the key
    expect(await (await Library.open(other)).list()).toEqual([]);
  });

  it('finds a meeting that never ended, for recovery after an accidental close', async () => {
    const lib = await Library.open(memoryVault());
    await lib.put({ ...sample('done'), id: 'x', endedAt: 5 });
    expect(await lib.unfinished()).toBeNull();
    await lib.put({ ...sample('running'), id: 'y' });
    expect((await lib.unfinished())?.title).toBe('running');
  });

  it('backup: passphrase-protected, restorable on another device, wrong passphrase refused', async () => {
    const lib = await Library.open(memoryVault());
    await lib.put(sample());
    await expect(lib.exportBackup('short')).rejects.toThrow();
    const file = await lib.exportBackup('correct horse battery');
    expect(file).not.toContain('budget');
    expect(file).not.toContain('ថវិកា');
    const other = await Library.open(memoryVault());
    await expect(other.importBackup(file, 'wrong passphrase')).rejects.toThrow('wrong passphrase');
    expect(await other.importBackup(file, 'correct horse battery')).toBe(1);
    expect((await other.list())[0]!.title).toBe('កិច្ចប្រជុំ');
    expect(await other.importBackup(file, 'correct horse battery')).toBe(0); // nothing newer to restore
    await expect(other.importBackup('{"app":"other"}', 'x')).rejects.toThrow();
  }, 30_000);

  it('search covers title, details, transcript and minutes', () => {
    const d = sample();
    expect(matches(d, '')).toBe(true);
    expect(matches(d, 'BUDGET')).toBe(true);
    expect(matches(d, 'ថវិកា')).toBe(true);
    expect(matches(d, 'phnom')).toBe(true);
    expect(matches(d, 'ms. b')).toBe(true);
    expect(matches(d, 'nothing-like-this')).toBe(false);
    expect(matches({ ...d, minutes: { summary: '', objectives: [], keyPoints: [], statements: [], decisions: ['Approve the road project'], agreements: [], actions: [], unresolved: [], followUps: [], recommendations: [], generatedAt: 0, provider: 'x' } }, 'road')).toBe(true);
  });
});
