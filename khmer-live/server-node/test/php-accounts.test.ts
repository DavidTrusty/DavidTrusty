/**
 * Accounts, devices, encrypted sync and update distribution — the REAL PHP backend (php -S) against a
 * private, throwaway MariaDB started by this test (its own data directory, port and socket; nothing
 * else on the machine is touched). Skipped with a message when php or MariaDB is not available.
 *
 * KL_TEST_TMP: directory for the throwaway database (default: the system temp directory).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const phpDir = fileURLToPath(new URL('../../server-php', import.meta.url));
const hasPhp = spawnSync('php', ['-v']).status === 0;
const hasPdoMysql = hasPhp && /pdo_mysql/.test(spawnSync('php', ['-m']).stdout?.toString() ?? '');
const which = (names: string[]) => names.find((n) => (n.startsWith('/') ? existsSync(n) : spawnSync('sh', ['-c', `command -v ${n}`]).status === 0));
const mariadbd = which(['/usr/sbin/mariadbd', 'mariadbd', '/usr/sbin/mysqld', 'mysqld']);
const installDb = which(['mariadb-install-db', 'mysql_install_db']);
const client = which(['mariadb', 'mysql']);

const procs: ChildProcess[] = [];
let maria: { port: number; sock: string } | null = null;
let skipReason = '';
const root = mkdtempSync(join(process.env.KL_TEST_TMP ?? tmpdir(), 'klacc-'));

async function waitFor(fn: () => Promise<boolean> | boolean, ms = 20000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if (await fn()) return true; } catch { /* not yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}

function sql(statements: string): { ok: boolean; out: string } {
  const r = spawnSync(client!, ['--no-defaults', '-S', maria!.sock, '-uroot', '-N', '-B', '-e', statements]);
  return { ok: r.status === 0, out: (r.stdout?.toString() ?? '') + (r.stderr?.toString() ?? '') };
}

async function startMaria(): Promise<boolean> {
  if (!hasPhp) { skipReason = 'php is not installed'; return false; }
  if (!hasPdoMysql) { skipReason = 'the PHP extension pdo_mysql is not installed'; return false; }
  if (!mariadbd || !installDb || !client) { skipReason = 'MariaDB (mariadbd, mariadb-install-db, mariadb client) is not installed'; return false; }
  const data = join(root, 'mdb'), sock = join(root, 'mdb.sock');
  const asRoot = process.getuid?.() === 0 ? ['--user=root'] : [];
  const init = spawnSync(installDb, ['--no-defaults', `--datadir=${data}`, '--auth-root-authentication-method=normal', '--skip-test-db', ...asRoot], { cwd: root });
  if (init.status !== 0) { skipReason = 'mariadb-install-db failed: ' + init.stderr?.toString().slice(0, 300); return false; }
  const port = 30000 + Math.floor(Math.random() * 20000);
  const proc = spawn(mariadbd, ['--no-defaults', `--datadir=${data}`, `--socket=${sock}`, `--port=${port}`, '--bind-address=127.0.0.1', '--skip-name-resolve', `--pid-file=${join(root, 'mdb.pid')}`, ...asRoot], { stdio: 'ignore' });
  procs.push(proc);
  maria = { port, sock };
  if (!(await waitFor(() => existsSync(sock) && sql('SELECT 1').ok))) { skipReason = 'MariaDB did not start'; maria = null; return false; }
  const setup = sql(`
    CREATE DATABASE kl_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
    CREATE USER 'klapp'@'127.0.0.1' IDENTIFIED BY 'app-pass-123';
    GRANT ALL PRIVILEGES ON kl_test.* TO 'klapp'@'127.0.0.1';
    CREATE DATABASE other_app; CREATE TABLE other_app.secrets (v VARCHAR(20)); INSERT INTO other_app.secrets VALUES ('untouched');
    CREATE TABLE kl_test.wp_posts (id INT PRIMARY KEY, title VARCHAR(20)); INSERT INTO kl_test.wp_posts VALUES (1, 'keep me');`);
  if (!setup.ok) { skipReason = 'could not prepare the test database: ' + setup.out.slice(0, 300); return false; }
  return true;
}

const dsn = () => `mysql:host=127.0.0.1;port=${maria!.port};dbname=kl_test`;
const CODES = `'access_codes' => ['111-111-111' => 'Papa', '222-222-222' => 'Mama', '333-333-333' => 'Quota'],`;
const SHARED = `'token_secret' => str_repeat('t', 40),`;
function writeConfig(name: string, body: string): string {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'config.php');
  writeFileSync(file, `<?php return [ ${CODES} ${SHARED} ${body} ];`);
  return file;
}
const dbSection = (extra = '') => `'database' => ['dsn' => '${dsn()}', 'user' => 'klapp', 'password' => 'app-pass-123', 'prefix' => 'kl_', 'pepper' => str_repeat('p', 40)], 'install_key' => 'install-key-0123456789', ${extra}`;

async function startPhp(config: string, name: string, env: Record<string, string> = {}, host = '127.0.0.1'): Promise<string> {
  const port = 20000 + Math.floor(Math.random() * 10000);
  const data = join(root, name, 'data');
  const proc = spawn('php', ['-S', `${host}:${port}`, '-t', phpDir], { env: { ...process.env, KHMERLIVE_CONFIG: config, KHMERLIVE_DATA: data, PHP_CLI_SERVER_WORKERS: '4', ...env }, stdio: 'ignore' });
  procs.push(proc);
  const url = `http://127.0.0.1:${port}`;
  if (!(await waitFor(async () => (await fetch(url + '/api/ping.php')).ok, 10000))) throw new Error('php did not start');
  return url;
}

let noDb = '', srv = '', rateSrv = '', publicSrv = '';
const updatesDir = join(root, 'updates');
const versionFile = join(root, 'version.json');

beforeAll(async () => {
  if (!(await startMaria())) { console.warn(`[php-accounts] database tests SKIPPED: ${skipReason}`); }
  if (!hasPhp) return;
  mkdirSync(updatesDir, { recursive: true });
  noDb = await startPhp(writeConfig('nodb', `'sync' => ['quota_mb' => 200]`), 'nodb', { KHMERLIVE_UPDATES: updatesDir, KHMERLIVE_VERSION_FILE: versionFile });
  if (!maria) return;
  srv = await startPhp(writeConfig('main', dbSection(`'sync' => ['quota_mb' => 1, 'max_item_kb' => 400, 'rate_per_minute' => 10000]`)), 'main');
  rateSrv = await startPhp(writeConfig('rate', dbSection(`'sync' => ['rate_per_minute' => 6]`)), 'rate');
  // bound to 0.0.0.0: PHP then reports SERVER_NAME 0.0.0.0, i.e. "not localhost" — the HTTPS rule applies
  publicSrv = await startPhp(writeConfig('public', dbSection(`'require_https' => false,`)), 'public', {}, '0.0.0.0');
}, 60000);
afterAll(async () => {
  await Promise.all(procs.map((p) => new Promise<void>((resolve) => {
    if (p.exitCode !== null || p.signalCode !== null) return resolve();
    const t = setTimeout(() => { p.kill('SIGKILL'); resolve(); }, 10000);
    p.once('exit', () => { clearTimeout(t); resolve(); });
    p.kill();
  })));
  rmSync(root, { recursive: true, force: true });
}, 20000);

const call = (base: string, path: string, body?: unknown, token = '', method = body === undefined ? 'GET' : 'POST', headers: Record<string, string> = {}) =>
  fetch(base + '/api/' + path, { method, headers: { ...(token ? { 'X-KL-Token': token } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
const json = async (r: Response | Promise<Response>) => (await r).json() as Promise<any>;
const login = async (base: string, code: string, device = '') => json(call(base, 'auth.php', { code, device }, '', 'POST', { 'user-agent': 'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36' }));
const payload = (token: string) => JSON.parse(Buffer.from(token.split('.')[0]!.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString());
const installPost = (base: string, key: string, action: string) =>
  fetch(base + '/install.php', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ key, action }).toString() });
const ct = (n: number, c = 'A') => c.repeat(n);
const item = (id: string, baseRev: number, ciphertext = 'Y2lwaGVy', kind = 'doc', rev = baseRev + 1) => ({ id, kind, baseRev, rev, updatedAt: 1_800_000_000_000, ciphertext });

describe.skipIf(!hasPhp)('PHP backend WITHOUT a database: works exactly as before', () => {
  it('new PHP files pass the syntax check', () => {
    for (const f of ['api/_db.php', 'api/devices.php', 'api/sync.php', 'api/update.php', 'api/_lib.php', 'api/auth.php', 'api/health.php', 'api/check.php', 'install.php', 'config.sample.php']) {
      expect(spawnSync('php', ['-l', join(phpDir, f)]).status, f).toBe(0);
    }
  });

  it('login gives a token without a device id; engine endpoints work; sync says "no database"', async () => {
    const r = await login(noDb, '111-111-111', 'Samsung S24');
    expect(r.token).toBeTruthy();
    expect(r.device).toBeNull();
    expect(payload(r.token).d).toBeUndefined();
    expect((await call(noDb, 'session.php', undefined, r.token)).status).toBe(200);
    const s = await call(noDb, 'sync.php', { op: 'status' }, r.token);
    expect(s.status).toBe(503);
    expect((await s.json()).error).toBe('database_not_configured');
    expect((await json(call(noDb, 'devices.php', { op: 'list' }, r.token))).error).toBe('database_not_configured');
    expect((await json(call(noDb, 'health.php'))).database).toBe('not_configured');
  });

  it('install.php refuses without an install key and without a database', async () => {
    const page = await (await fetch(noDb + '/install.php')).text();
    expect(page).toContain('install_key');
    expect(page).not.toContain('name="key"');
  });

  it('update.php: 404 without a manifest; relative apkUrl resolved against this server; web version', async () => {
    let r = await call(noDb, 'update.php?platform=android');
    expect(r.status).toBe(404);
    expect((await r.json()).error).toBe('no_update');
    expect((await call(noDb, 'update.php?platform=ios')).status).toBe(400);
    expect((await call(noDb, 'update.php?platform=web')).status).toBe(404);
    const sha = 'ab'.repeat(32);
    writeFileSync(join(updatesDir, 'android.json'), JSON.stringify({ platform: 'android', versionCode: 30001, versionName: '3.0.1', apkUrl: 'khmer-live-3.0.1.apk', sha256: sha.toUpperCase(), size: 123, certSha256: 'AB:'.repeat(31) + 'AB', minSdk: 29, notesKm: 'កែលម្អ', notesEn: 'Fixes', published: '2026-12-04', secretField: 'x' }));
    r = await call(noDb, 'update.php?platform=android');
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toContain('max-age=300');
    const m = await r.json();
    expect(m).toEqual({ platform: 'android', versionCode: 30001, versionName: '3.0.1', apkUrl: noDb + '/updates/khmer-live-3.0.1.apk', sha256: sha, size: 123, certSha256: sha, minSdk: 29, notesKm: 'កែលម្អ', notesEn: 'Fixes', published: '2026-12-04' });
    writeFileSync(join(updatesDir, 'android.json'), JSON.stringify({ versionCode: 2, apkUrl: 'https://downloads.example.com/a.apk', sha256: sha }));
    expect((await json(call(noDb, 'update.php?platform=android'))).apkUrl).toBe('https://downloads.example.com/a.apk');
    for (const bad of ['http://evil.example.com/a.apk', 'javascript:alert(1)', '../config.php', '//evil.example.com/a.apk']) {
      writeFileSync(join(updatesDir, 'android.json'), JSON.stringify({ versionCode: 2, apkUrl: bad, sha256: sha }));
      expect((await call(noDb, 'update.php?platform=android')).status, bad).toBe(500);
    }
    writeFileSync(versionFile, JSON.stringify({ version: 'abc123def456', versionName: '3.0.0', builtAt: '2026-12-04T00:00:00Z' }));
    expect(await json(call(noDb, 'update.php?platform=web'))).toEqual({ platform: 'web', version: 'abc123def456', versionName: '3.0.0', builtAt: '2026-12-04T00:00:00Z' });
  });
});

describe.skipIf(!hasPhp)('PHP backend WITH a private MariaDB', () => {
  const need = () => { if (!maria) { console.warn(`[php-accounts] skipped: ${skipReason}`); return false; } return true; };

  it('before installation: login still works (no device), health says needs_install, sync says not installed', async () => {
    if (!need()) return;
    expect((await json(call(srv, 'health.php'))).database).toBe('needs_install');
    const r = await login(srv, '111-111-111');
    expect(r.token).toBeTruthy();
    expect(payload(r.token).d).toBeUndefined();
    expect((await json(call(srv, 'sync.php', { op: 'status' }, r.token))).error).toBe('database_not_installed');
  });

  it('install.php: refuses plain HTTP off localhost, refuses a wrong key, installs, and is idempotent', async () => {
    if (!need()) return;
    const remote = await (await fetch(publicSrv + '/install.php')).text();
    expect(remote).toContain('HTTPS');
    expect(remote).not.toContain('name="key"');
    expect((await installPost(publicSrv, 'install-key-0123456789', 'install')).status).toBe(200);
    expect(sql('SHOW TABLES FROM kl_test').out).not.toContain('kl_accounts'); // nothing happened over HTTP
    const wrong = await installPost(srv, 'nope', 'install');
    expect(wrong.status).toBe(403);
    const test = await (await installPost(srv, 'install-key-0123456789', 'test')).text();
    expect(test).toContain('Connected to the database');
    expect(test).not.toContain('app-pass-123');
    expect(test).not.toContain('klapp');
    const first = await (await installPost(srv, 'install-key-0123456789', 'install')).text();
    expect(first).toContain('schema 0 → 2 (applied 1, 2)');
    const again = await (await installPost(srv, 'install-key-0123456789', 'install')).text();
    expect(again).toContain('schema 2 → 2 (already up to date)');
    expect(sql('SHOW TABLES FROM kl_test').out.split('\n').filter(Boolean).sort()).toEqual(['kl_accounts', 'kl_devices', 'kl_meta', 'kl_sync_items', 'wp_posts']);
    expect(sql('SELECT title FROM kl_test.wp_posts').out.trim()).toBe('keep me');
    expect(sql('SELECT v FROM other_app.secrets').out.trim()).toBe('untouched');
    expect(sql("SELECT ENGINE, TABLE_COLLATION FROM information_schema.tables WHERE table_schema='kl_test' AND table_name='kl_sync_items'").out.trim()).toBe('InnoDB\tutf8mb4_unicode_ci');
    // an upgrade from an older recorded version re-runs the (idempotent) migrations without error
    sql("UPDATE kl_test.kl_meta SET v='0' WHERE k='schema_version'");
    expect(await (await installPost(srv, 'install-key-0123456789', 'install')).text()).toContain('schema 0 → 2');
    expect((await json(call(srv, 'health.php'))).database).toBe('ok');
  });

  it('login registers a device; the access code is never stored; list / rename work', async () => {
    if (!need()) return;
    const a1 = await login(srv, '111-111-111', 'Samsung S24');
    expect(a1.device).toMatch(/^[a-f0-9]{32}$/);
    expect(payload(a1.token).d).toBe(a1.device);
    const a2 = await login(srv, '111-111-111', 'Tablet\u0000\u0007 of Papa');
    const list = await json(call(srv, 'devices.php', { op: 'list' }, a1.token));
    expect(list.current).toBe(a1.device);
    expect(list.account).toEqual({ name: 'Papa', syncEnabled: true });
    const mine = list.devices.find((d: any) => d.id === a1.device);
    expect(mine).toMatchObject({ label: 'Samsung S24', agent: 'Android 14 · Chrome', current: true });
    expect(list.devices.find((d: any) => d.id === a2.device).label).toBe('Tablet of Papa');
    expect(sql('SELECT code_hash, name FROM kl_test.kl_accounts').out).not.toContain('111-111-111');
    expect((await json(call(srv, 'devices.php', { op: 'rename', id: a2.device, label: 'ថេប្លេតរបស់ប៉ា' }, a1.token))).ok).toBe(true);
    expect((await json(call(srv, 'devices.php', { op: 'list' }, a2.token))).devices.find((d: any) => d.current).label).toBe('ថេប្លេតរបស់ប៉ា');
  });

  it('revocation: a revoked device is refused everywhere at once; self-revoke needs confirmation; revoke all others', async () => {
    if (!need()) return;
    const d1 = await login(srv, '111-111-111', 'phone');
    const d2 = await login(srv, '111-111-111', 'old phone');
    const d3 = await login(srv, '111-111-111', 'lost phone');
    expect((await call(srv, 'session.php', undefined, d2.token)).status).toBe(200);
    expect((await json(call(srv, 'devices.php', { op: 'revoke', id: d2.device }, d1.token))).ok).toBe(true);
    expect((await call(srv, 'session.php', undefined, d2.token)).status).toBe(401);
    expect((await call(srv, 'sync.php', { op: 'status' }, d2.token)).status).toBe(401);
    const self = await call(srv, 'devices.php', { op: 'revoke', id: d1.device }, d1.token);
    expect(self.status).toBe(400);
    expect((await self.json()).error).toBe('confirm_required');
    const others = await json(call(srv, 'devices.php', { op: 'revokeOthers' }, d1.token));
    expect(others.ok).toBe(true);
    expect(others.revoked).toBeGreaterThanOrEqual(1);
    expect((await call(srv, 'session.php', undefined, d3.token)).status).toBe(401);
    expect((await call(srv, 'session.php', undefined, d1.token)).status).toBe(200);
    expect((await json(call(srv, 'devices.php', { op: 'revoke', id: d1.device, confirm: true }, d1.token))).ok).toBe(true);
    expect((await call(srv, 'session.php', undefined, d1.token)).status).toBe(401);
  });

  it('a pre-3.0 token (no device) can register a device and gets a new token', async () => {
    if (!need()) return;
    // a token signed exactly like before 3.0 (same secret): issued by the no-database server
    const old = (await login(noDb, '222-222-222')).token;
    expect((await call(srv, 'session.php', undefined, old)).status).toBe(200); // still valid
    expect((await json(call(srv, 'sync.php', { op: 'status' }, old))).error).toBe('device_required');
    const r = await json(call(srv, 'devices.php', { op: 'register', device: 'Old browser' }, old));
    expect(payload(r.token).d).toBe(r.device);
    expect((await call(srv, 'sync.php', { op: 'status' }, r.token)).status).toBe(200);
  });

  it('push / pull with a cursor and paging; conflicts never overwrite newer data; tombstones', async () => {
    if (!need()) return;
    const p1 = (await login(srv, '111-111-111', 'p1')).token, p2 = (await login(srv, '111-111-111', 'p2')).token;
    const st = await json(call(srv, 'sync.php', { op: 'status' }, p1));
    expect(st).toMatchObject({ enabled: true, key: null, quota: 1048576, maxItemBytes: 409600 });
    // the encrypted passphrase verifier is stored once
    expect((await json(call(srv, 'sync.php', { op: 'setKey', salt: 'c2FsdHNhbHRzYWx0c2FsdA==', iterations: 600000, verifier: 'dmVyaWZpZXItY2lwaGVydGV4dA' }, p1))).ok).toBe(true);
    expect((await call(srv, 'sync.php', { op: 'setKey', salt: 'b3RoZXJvdGhlcm90aGVyb3Ro', iterations: 600000, verifier: 'dmVyaWZpZXItY2lwaGVydGV4dA' }, p2)).status).toBe(409);
    expect((await json(call(srv, 'sync.php', { op: 'status' }, p2))).key).toMatchObject({ salt: 'c2FsdHNhbHRzYWx0c2FsdA==', iterations: 600000 });

    const push = await json(call(srv, 'sync.php', { op: 'push', items: [item('item-aaaaaaaaaaaaaaaa', 0, 'djE'), item('item-bbbbbbbbbbbbbbbb', 0, 'djE', 'rec'), item('item-cccccccccccccccc', 0)] }, p1));
    expect(push.accepted.map((a: any) => a.id)).toEqual(['item-aaaaaaaaaaaaaaaa', 'item-bbbbbbbbbbbbbbbb', 'item-cccccccccccccccc']);
    expect(push.conflicts).toEqual([]);
    const seqs = push.accepted.map((a: any) => a.seq);
    expect(seqs[1]).toBe(seqs[0] + 1);
    // paging
    const page1 = await json(call(srv, 'sync.php', { op: 'pull', since: 0, limit: 2 }, p2));
    expect(page1.items).toHaveLength(2);
    expect(page1.more).toBe(true);
    const page2 = await json(call(srv, 'sync.php', { op: 'pull', since: page1.cursor, limit: 2 }, p2));
    expect(page2.items.map((i: any) => i.id)).toEqual(['item-cccccccccccccccc']);
    expect(page2.more).toBe(false);
    expect(page1.items[0]).toMatchObject({ id: 'item-aaaaaaaaaaaaaaaa', kind: 'doc', rev: 1, ciphertext: 'djE', updatedAt: 1_800_000_000_000 });
    // device 2 edits item a (based on rev 1) -> rev 2
    const e2 = await json(call(srv, 'sync.php', { op: 'push', items: [item('item-aaaaaaaaaaaaaaaa', 1, 'djI')] }, p2));
    expect(e2.accepted[0].rev).toBe(2);
    // device 1 still thinks rev 1: conflict, and the server keeps device 2's version
    const e1 = await json(call(srv, 'sync.php', { op: 'push', items: [item('item-aaaaaaaaaaaaaaaa', 1, 'bG9jYWw')] }, p1));
    expect(e1.accepted).toEqual([]);
    expect(e1.conflicts).toEqual([{ id: 'item-aaaaaaaaaaaaaaaa', rev: 2, seq: e2.accepted[0].seq }]);
    const after = await json(call(srv, 'sync.php', { op: 'pull', since: page2.cursor }, p1));
    expect(after.items).toHaveLength(1);
    expect(after.items[0]).toMatchObject({ id: 'item-aaaaaaaaaaaaaaaa', rev: 2, ciphertext: 'djI' });
    // a deletion (tombstone) is a new revision of the same item
    const del = await json(call(srv, 'sync.php', { op: 'push', items: [item('item-aaaaaaaaaaaaaaaa', 2, 'dG9tYg', 'tomb')] }, p1));
    expect(del.accepted[0].rev).toBe(3);
    const t = await json(call(srv, 'sync.php', { op: 'pull', since: after.cursor }, p2));
    expect(t.items[0]).toMatchObject({ id: 'item-aaaaaaaaaaaaaaaa', kind: 'tomb', rev: 3 });
    // malformed items are rejected one by one
    const bad = await json(call(srv, 'sync.php', { op: 'push', items: [{ id: 'short', kind: 'doc', baseRev: 0, rev: 1, ciphertext: 'x' }, item('item-dddddddddddddddd', 0, '<script>'), { ...item('item-eeeeeeeeeeeeeeee', 0), kind: 'evil' }] }, p1));
    expect(bad.rejected.map((r: any) => r.error)).toEqual(['bad_item', 'bad_item', 'bad_item']);
  });

  it('account isolation: another person can neither read nor overwrite, rename or revoke', async () => {
    if (!need()) return;
    const a = await login(srv, '111-111-111', 'papa phone');
    const b = await login(srv, '222-222-222', 'mama phone');
    const bStatus = await json(call(srv, 'sync.php', { op: 'status' }, b.token));
    expect(bStatus.key).toBeNull(); // A's passphrase verifier is not visible to B
    expect(bStatus.account).not.toBe((await json(call(srv, 'sync.php', { op: 'status' }, a.token))).account);
    const pulled = await json(call(srv, 'sync.php', { op: 'pull', since: 0 }, b.token));
    expect(pulled.items).toEqual([]);
    // B pushes with the SAME item id as A's item: it becomes B's own item; A's is unchanged
    const bp = await json(call(srv, 'sync.php', { op: 'push', items: [item('item-cccccccccccccccc', 0, 'bWFtYQ')] }, b.token));
    expect(bp.accepted).toHaveLength(1);
    const aItems = (await json(call(srv, 'sync.php', { op: 'pull', since: 0 }, a.token))).items;
    expect(aItems.find((i: any) => i.id === 'item-cccccccccccccccc').ciphertext).toBe('Y2lwaGVy');
    expect(aItems.some((i: any) => i.ciphertext === 'bWFtYQ')).toBe(false);
    expect((await json(call(srv, 'devices.php', { op: 'list' }, b.token))).devices.map((d: any) => d.id)).not.toContain(a.device);
    expect((await call(srv, 'devices.php', { op: 'rename', id: a.device, label: 'hacked' }, b.token)).status).toBe(404);
    expect((await call(srv, 'devices.php', { op: 'revoke', id: a.device }, b.token)).status).toBe(404);
    expect((await call(srv, 'session.php', undefined, a.token)).status).toBe(200);
    // B's reset deletes only B's items
    expect((await json(call(srv, 'sync.php', { op: 'reset', confirm: true }, b.token))).deleted).toBe(1);
    expect((await json(call(srv, 'sync.php', { op: 'pull', since: 0 }, a.token))).items.length).toBe(aItems.length);
  });

  it('per-item size limit and per-account quota (tombstones still allowed when full)', async () => {
    if (!need()) return;
    const q = (await login(srv, '333-333-333', 'quota')).token;
    const big = await json(call(srv, 'sync.php', { op: 'push', items: [item('quota-big-000000000', 0, ct(410_000))] }, q));
    expect(big.rejected).toEqual([{ id: 'quota-big-000000000', error: 'too_large' }]);
    const r = await json(call(srv, 'sync.php', { op: 'push', items: [item('quota-0000000000001', 0, ct(350_000)), item('quota-0000000000002', 0, ct(350_000)), item('quota-0000000000003', 0, ct(350_000))] }, q));
    expect(r.accepted).toHaveLength(2);
    expect(r.rejected).toEqual([{ id: 'quota-0000000000003', error: 'quota_exceeded' }]);
    expect(r.quota).toBe(1048576);
    const tomb = await json(call(srv, 'sync.php', { op: 'push', items: [item('quota-0000000000001', 1, 'dG9tYg', 'tomb')] }, q));
    expect(tomb.accepted).toHaveLength(1);
    // the tombstone freed the space: the third item now fits
    expect((await json(call(srv, 'sync.php', { op: 'push', items: [item('quota-0000000000003', 0, ct(350_000))] }, q))).accepted).toHaveLength(1);
  });

  it('rate limit per account', async () => {
    if (!need()) return;
    const t = (await login(rateSrv, '222-222-222', 'rate')).token;
    const codes: number[] = [];
    for (let i = 0; i < 8; i++) codes.push((await call(rateSrv, 'sync.php', { op: 'status' }, t)).status);
    expect(codes.slice(0, 6)).toEqual([200, 200, 200, 200, 200, 200]);
    expect(codes[7]).toBe(429);
  });

  it('a sync turned off by the owner for one account refuses push/pull but still reports status', async () => {
    if (!need()) return;
    const t = (await login(srv, '222-222-222', 'x')).token;
    sql("UPDATE kl_test.kl_accounts SET sync_enabled = 0 WHERE name = 'Mama'");
    expect((await json(call(srv, 'sync.php', { op: 'status' }, t))).enabled).toBe(false);
    expect((await json(call(srv, 'sync.php', { op: 'pull', since: 0 }, t))).error).toBe('sync_disabled');
    sql("UPDATE kl_test.kl_accounts SET sync_enabled = 1 WHERE name = 'Mama'");
  });

  it('if the database goes away, translation keeps working for known devices', async () => {
    if (!need()) return;
    const t = (await login(srv, '111-111-111', 'outage')).token;
    expect((await call(srv, 'session.php', undefined, t)).status).toBe(200);
    sql("RENAME USER 'klapp'@'127.0.0.1' TO 'klapp_off'@'127.0.0.1'; FLUSH PRIVILEGES;");
    try {
      // the device check is cached for 60 s; when the cache is stale the database error must also allow it
      expect((await call(srv, 'session.php', undefined, t)).status).toBe(200);
      expect((await json(call(srv, 'health.php'))).database).toBe('error');
      expect((await json(call(srv, 'sync.php', { op: 'status' }, t))).error).toBe('database_unavailable');
      const fresh = await login(srv, '111-111-111', 'during outage');
      expect(fresh.token).toBeTruthy(); // login still works, without a device
      expect(fresh.device).toBeNull();
    } finally {
      sql("RENAME USER 'klapp_off'@'127.0.0.1' TO 'klapp'@'127.0.0.1'; FLUSH PRIVILEGES;");
    }
  });
});
