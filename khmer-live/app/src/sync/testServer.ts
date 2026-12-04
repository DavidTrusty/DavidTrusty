/**
 * Test double of api/sync.php + api/devices.php: same request/response shapes and the same rules
 * (optimistic concurrency, cursor paging, per-account isolation). The real PHP endpoints are
 * tested against MariaDB in server-node/test/php-accounts.test.ts. Test-only: not imported by the app.
 */
import { Api } from '../engine/phpProviders';

interface Item { id: string; kind: string; rev: number; seq: number; updatedAt: number; device: string; ciphertext: string }
interface Account { seq: number; key: { salt: string; iterations: number; verifier: string; setAt: number } | null; items: Map<string, Item>; enabled: boolean }

export class FakeSyncServer {
  accounts = new Map<string, Account>();
  /** every request body the server received, verbatim */
  bodies: string[] = [];
  /** throw a network error on the n-th next request (1 = the next one) */
  failOn = 0;
  quota = 50 * 1048576;
  maxItemBytes = 2 * 1048576;
  private calls = 0;

  private acc(name: string): Account {
    let a = this.accounts.get(name);
    if (!a) this.accounts.set(name, (a = { seq: 0, key: null, items: new Map(), enabled: true }));
    return a;
  }

  /** An Api whose requests come from `device` of `account`. */
  api(account: string, device: string): Api {
    const api = new Api(() => 'https://example.test/khmerlive', async () => `${account}|${device}`);
    const self = this;
    api.json = (async (path: string, _method: string, body?: unknown) => {
      if (self.failOn > 0 && ++self.calls >= self.failOn) { self.failOn = 0; self.calls = 0; throw new TypeError('Failed to fetch'); }
      const raw = JSON.stringify(body ?? {});
      self.bodies.push(raw);
      return self.handle(path, account, device, JSON.parse(raw));
    }) as Api['json'];
    return api;
  }

  private fail(status: number, error: string): never { throw Object.assign(new Error(error), { status, code: error }); }

  handle(path: string, account: string, device: string, req: Record<string, any>): unknown {
    const a = this.acc(account);
    if (path === 'devices.php') return { current: device, account: { name: account, syncEnabled: a.enabled }, devices: [{ id: device, label: 'test', agent: '', createdAt: 0, lastSeenAt: 0, current: true }] };
    const used = () => [...a.items.values()].reduce((n, i) => n + i.ciphertext.length, 0);
    switch (req.op) {
      case 'status': return { enabled: a.enabled, key: a.key, used: used(), quota: this.quota, maxItemBytes: this.maxItemBytes, account: 'tag-' + account, device, seq: a.seq };
      case 'setKey':
        if (a.key) this.fail(409, 'key_exists');
        a.key = { salt: req.salt, iterations: req.iterations, verifier: req.verifier, setAt: 1 };
        return { ok: true };
      case 'reset': a.items.clear(); a.key = null; return { ok: true };
      case 'pull': {
        const limit = Math.min(200, req.limit ?? 100);
        const all = [...a.items.values()].filter((i) => i.seq > req.since).sort((x, y) => x.seq - y.seq);
        const items = all.slice(0, limit);
        return { items: items.map((i) => ({ ...i })), cursor: items.length ? items[items.length - 1]!.seq : req.since, more: all.length > limit };
      }
      case 'push': {
        const accepted: unknown[] = [], conflicts: unknown[] = [], rejected: unknown[] = [];
        let u = used();
        for (const it of req.items) {
          if (it.ciphertext.length > this.maxItemBytes) { rejected.push({ id: it.id, error: 'too_large' }); continue; }
          const cur = a.items.get(it.id);
          if (cur && cur.rev > it.baseRev) { conflicts.push({ id: it.id, rev: cur.rev, seq: cur.seq }); continue; }
          const old = cur?.ciphertext.length ?? 0;
          if (it.kind !== 'tomb' && u - old + it.ciphertext.length > this.quota) { rejected.push({ id: it.id, error: 'quota_exceeded' }); continue; }
          const rev = Math.max(it.rev, cur ? cur.rev + 1 : 1);
          a.items.set(it.id, { id: it.id, kind: it.kind, rev, seq: ++a.seq, updatedAt: it.updatedAt, device, ciphertext: it.ciphertext });
          u += it.ciphertext.length - old;
          accepted.push({ id: it.id, rev, seq: a.seq });
        }
        return { accepted, conflicts, rejected, used: u, quota: this.quota };
      }
    }
    this.fail(400, 'bad_request');
  }
}
