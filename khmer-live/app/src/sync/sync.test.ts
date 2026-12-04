import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { Library, memoryVault, newDoc } from '../docs/library';
import type { SavedDoc } from '../docs/model';
import { CONFLICT_SUFFIX, SyncClient } from './client';
import { indexedDbSyncStore, memorySyncStore, type SyncStore } from './store';
import { FakeSyncServer } from './testServer';

// fewer PBKDF2 rounds keep the tests fast; the production default (600,000) is tested once below
const ITER = 1000;
const PASS = 'ទឹកដោះគោ-correct-horse';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function device(server: FakeSyncServer, account = 'papa', name = 'dev' + Math.random(), store: SyncStore = memorySyncStore(), lib?: Library) {
  const library = lib ?? (await Library.open(memoryVault()));
  const client = new SyncClient({ api: server.api(account, name), library, store, iterations: ITER, minIterations: ITER });
  await client.init();
  return { lib: library, client };
}

const doc = (title: string, extra: Partial<SavedDoc> = {}): SavedDoc => ({
  ...newDoc('note', title, false), body: 'ថវិកាឆ្នាំ 2027 ត្រូវបានអនុម័ត — budget approved', ...extra,
});
const titles = async (lib: Library) => (await lib.list()).map((d) => d.title).sort();

describe('SyncClient (end-to-end encrypted)', () => {
  it('the server receives no plaintext: no titles, text, record names, document ids or passphrase', async () => {
    const server = new FakeSyncServer();
    const { lib, client } = await device(server);
    expect(client.status().phase).toBe('off');
    const d = doc('Budget meeting');
    await lib.put(d);
    await lib.putRecord('cal:2026-12-04', { what: 'Dentist appointment' });
    await client.setup(PASS);
    const st = await client.syncNow();
    expect(st).toMatchObject({ phase: 'idle', pending: 0, error: null });
    const all = server.bodies.join('\n');
    for (const secret of ['Budget', 'ថវិកា', 'budget', 'Dentist', 'cal:', d.id, PASS, 'correct-horse']) expect(all, secret).not.toContain(secret);
    const items = [...server.accounts.get('papa')!.items.values()];
    expect(items).toHaveLength(2);
    for (const i of items) {
      expect(i.id).toMatch(/^[A-Za-z0-9_-]{32}$/);
      expect(i.ciphertext.startsWith('1.')).toBe(true);
    }
  });

  it('passphrase: wrong one refused on the second device, right one unlocks; a second setup is refused', async () => {
    const server = new FakeSyncServer();
    const a = await device(server);
    await a.client.setup(PASS);
    const b = await device(server);
    expect(b.client.status().phase).toBe('locked');
    await expect(b.client.unlock('wrong passphrase')).rejects.toMatchObject({ code: 'wrong_passphrase' });
    await expect(b.client.setup('another passphrase')).rejects.toMatchObject({ code: 'key_exists' });
    await expect(a.client.setup('x')).rejects.toMatchObject({ code: 'passphrase_short' });
    await b.client.unlock(PASS);
    expect(b.client.status().phase).toBe('idle');
  });

  it('production parameters: 600,000 PBKDF2 rounds by default; weaker server parameters are refused', async () => {
    const server = new FakeSyncServer();
    const lib = await Library.open(memoryVault());
    const c = new SyncClient({ api: server.api('p', 'd1'), library: lib });
    await c.init();
    await c.setup(PASS);
    expect(server.accounts.get('p')!.key!.iterations).toBe(600_000);
    const weak = new FakeSyncServer();
    await (await device(weak, 'w')).client.setup(PASS); // 1000 rounds
    const strict = new SyncClient({ api: weak.api('w', 'd2'), library: await Library.open(memoryVault()) });
    await strict.init();
    await expect(strict.unlock(PASS)).rejects.toMatchObject({ code: 'weak_parameters' });
  }, 30_000);

  it('two devices converge: documents, records and deletions', async () => {
    const server = new FakeSyncServer();
    const a = await device(server), b = await device(server);
    const da = doc('A'), db = doc('B');
    await a.lib.put(da); await a.lib.put(db);
    await a.lib.putRecord('dict:hello', { km: 'សួស្តី' });
    await a.client.setup(PASS);
    await a.client.syncNow();
    await b.lib.put(doc('C'));
    await b.client.unlock(PASS);
    await b.client.syncNow();
    await a.client.syncNow();
    expect(await titles(a.lib)).toEqual(['A', 'B', 'C']);
    expect(await titles(b.lib)).toEqual(['A', 'B', 'C']);
    expect(await b.lib.getRecord('dict:hello')).toEqual({ km: 'សួស្តី' });
    // edit, delete and remove a record on A
    await a.lib.put({ ...(await a.lib.get(db.id))!, title: 'B edited' });
    await a.lib.remove(da.id);
    await a.lib.removeRecord('dict:hello');
    await a.client.syncNow();
    await b.client.syncNow();
    expect(await titles(b.lib)).toEqual(['B edited', 'C']);
    expect(await b.lib.getRecord('dict:hello')).toBeNull();
    expect(b.client.status().pending).toBe(0);
    // nothing echoes back and forth
    const n = server.accounts.get('papa')!.seq;
    await a.client.syncNow(); await b.client.syncNow();
    expect(server.accounts.get('papa')!.seq).toBe(n);
  });

  it('conflict: both versions are kept — the other device\'s under the original id, ours as a conflict copy', async () => {
    const server = new FakeSyncServer();
    const a = await device(server), b = await device(server);
    const x = doc('Minutes');
    await a.lib.put(x);
    await a.client.setup(PASS); await a.client.syncNow();
    await b.client.unlock(PASS); await b.client.syncNow();
    // both edit offline
    await a.lib.put({ ...(await a.lib.get(x.id))!, title: 'Minutes (A)' });
    await b.lib.put({ ...(await b.lib.get(x.id))!, title: 'Minutes (B)' });
    await a.client.syncNow();
    const serverCopy = server.accounts.get('papa')!.items;
    const before = new Map([...serverCopy].map(([k, v]) => [k, v.ciphertext]));
    const st = await b.client.syncNow();
    expect(st.conflicts).toBe(1);
    // the server's newer version was never overwritten: it only gained the copy
    for (const [k, ct] of before) expect(serverCopy.get(k)!.ciphertext).toBe(ct);
    expect((await b.lib.get(x.id))!.title).toBe('Minutes (A)');
    expect(await titles(b.lib)).toEqual(['Minutes (A)', 'Minutes (B)' + CONFLICT_SUFFIX]);
    await a.client.syncNow();
    expect(await titles(a.lib)).toEqual(await titles(b.lib));
  });

  it('records: the newest change wins, the other value is kept in a conflict: record', async () => {
    const server = new FakeSyncServer();
    const a = await device(server), b = await device(server);
    await a.client.setup(PASS);
    await b.client.unlock(PASS);
    await a.lib.putRecord('brief:settings', { lang: 'fr' });
    await sleep(5);
    await b.lib.putRecord('brief:settings', { lang: 'en' }); // later
    await a.client.syncNow();
    await b.client.syncNow();
    expect(await b.lib.getRecord('brief:settings')).toEqual({ lang: 'en' });
    const lost = await b.lib.listRecords<{ key: string; value: unknown; side: string }>('conflict:brief:settings');
    expect(lost.map((r) => r.value.value)).toEqual([{ lang: 'fr' }]);
    await a.client.syncNow();
    expect(await a.lib.getRecord('brief:settings')).toEqual({ lang: 'en' });
    expect((await a.lib.listRecords('conflict:')).length).toBe(1);
  });

  it('confidential documents are not synced without explicit approval; syncAllowed=false never', async () => {
    const server = new FakeSyncServer();
    const a = await device(server), b = await device(server);
    const secret = newDoc('meeting', 'Secret meeting', true);
    const privateNote = doc('Private', { syncAllowed: false });
    await a.lib.put(secret); await a.lib.put(privateNote); await a.lib.put(doc('Public'));
    await a.client.setup(PASS); await a.client.syncNow();
    expect(server.accounts.get('papa')!.items.size).toBe(1);
    await b.client.unlock(PASS); await b.client.syncNow();
    expect(await titles(b.lib)).toEqual(['Public']);
    // a confidential document that was never synced leaves no tombstone on the server either
    await a.lib.remove(privateNote.id);
    await a.client.syncNow();
    expect(server.accounts.get('papa')!.items.size).toBe(1);
    // explicit approval
    await a.client.setDocSync(secret.id, true);
    expect(a.client.status().pending).toBe(1);
    await a.client.syncNow(); await b.client.syncNow();
    expect(await titles(b.lib)).toEqual(['Public', 'Secret meeting']);
  });

  it('resumes after an interruption: the cursor is saved only after a whole page, nothing is duplicated', async () => {
    const server = new FakeSyncServer();
    const a = await device(server);
    for (let i = 0; i < 210; i++) await a.lib.put(doc('Doc ' + String(i).padStart(3, '0')));
    await a.client.setup(PASS); await a.client.syncNow();
    const b = await device(server);
    await b.client.unlock(PASS);
    server.failOn = 3; // status, page 1, then the connection drops on page 2
    const st = await b.client.syncNow();
    expect(st.phase).toBe('offline');
    expect((await b.lib.list()).length).toBe(100);
    server.bodies = [];
    const ok = await b.client.syncNow();
    expect(ok.phase).toBe('idle');
    expect(JSON.parse(server.bodies.find((x) => x.includes('"pull"'))!).since).toBe(100);
    const list = await b.lib.list();
    expect(list.length).toBe(210);
    expect(new Set(list.map((d) => d.id)).size).toBe(210);
  }, 60_000);

  it('offline: changes wait in the queue and are sent when the connection is back', async () => {
    const server = new FakeSyncServer();
    const a = await device(server);
    await a.client.setup(PASS); await a.client.syncNow();
    await a.lib.put(doc('Written offline'));
    server.failOn = 1;
    const off = await a.client.syncNow();
    expect(off.phase).toBe('offline');
    expect(off.error).toBe('offline');
    expect(off.pending).toBe(1);
    const on = await a.client.syncNow();
    expect(on).toMatchObject({ phase: 'idle', pending: 0, error: null });
  });

  it('keys and progress survive an app restart (IndexedDB store, non-extractable keys)', async () => {
    const server = new FakeSyncServer();
    const vault = memoryVault();
    const store = indexedDbSyncStore('kl-sync-test-' + Math.random());
    const a = await device(server, 'papa', 'd1', store, await Library.open(vault));
    await a.lib.put(doc('Before restart'));
    await a.client.setup(PASS); await a.client.syncNow();
    const keys = await store.get<{ enc: CryptoKey }>('keys');
    expect(keys!.enc.extractable).toBe(false);
    const again = await device(server, 'papa', 'd1', store, await Library.open(vault));
    expect(again.client.status().phase).toBe('idle');
    expect(again.client.status().pending).toBe(0);
    await again.lib.put(doc('After restart'));
    expect((await again.client.syncNow()).pending).toBe(0);
    expect(server.accounts.get('papa')!.items.size).toBe(2);
  });

  it('a reset on the server (forgotten passphrase) locks the other devices; local documents stay', async () => {
    const server = new FakeSyncServer();
    const a = await device(server), b = await device(server);
    await a.lib.put(doc('Kept locally'));
    await a.client.setup(PASS); await a.client.syncNow();
    await b.client.unlock(PASS); await b.client.syncNow();
    await a.client.resetServer();
    expect(a.client.status().phase).toBe('off');
    expect(server.accounts.get('papa')!.items.size).toBe(0);
    await b.client.init();
    expect(b.client.status().phase).toBe('off');
    expect(await titles(b.lib)).toEqual(['Kept locally']);
  });

  it('account isolation in the client: another account never sees this account\'s items', async () => {
    const server = new FakeSyncServer();
    const papa = await device(server, 'papa');
    await papa.lib.put(doc('Papa only'));
    await papa.client.setup(PASS); await papa.client.syncNow();
    const mama = await device(server, 'mama');
    expect(mama.client.status().phase).toBe('off');
    await mama.client.setup(PASS); // even the same passphrase: a different salt, a different key
    await mama.client.syncNow();
    expect(await titles(mama.lib)).toEqual([]);
  });
});
