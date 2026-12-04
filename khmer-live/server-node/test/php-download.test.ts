/**
 * download/index.php (3.1): the public APK page, with the real PHP built-in server. It must show a
 * download link only when updates/android.json names an APK that exists AND has the SHA-256 the
 * manifest states; it must never print configuration values. Skipped when php is missing.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const hasPhp = spawnSync('php', ['-v']).status === 0;
const phpDir = fileURLToPath(new URL('../../server-php', import.meta.url));
const procs: ChildProcess[] = [];
afterAll(() => { for (const p of procs) p.kill(); });

async function start(manifest: object | null, apk?: Buffer): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'kl-dl-'));
  const updates = join(dir, 'updates'); mkdirSync(updates);
  if (manifest) writeFileSync(join(updates, 'android.json'), JSON.stringify(manifest));
  if (apk) writeFileSync(join(updates, 'khmer-live-3.1.0.apk'), apk);
  const config = join(dir, 'config.php');
  writeFileSync(config, `<?php return ['access_codes' => ['SECRET-CODE-123' => 'Papa'], 'azure' => ['key' => 'AZURE-SECRET-KEY']];`);
  const port = 20000 + Math.floor(Math.random() * 20000);
  const proc = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', phpDir], { env: { ...process.env, KHMERLIVE_CONFIG: config, KHMERLIVE_DATA: join(dir, 'data'), KHMERLIVE_UPDATES: updates }, stdio: 'ignore' });
  procs.push(proc);
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(url + '/api/ping.php')).ok) return url; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 50)); }
  throw new Error('php did not start');
}

const apk = Buffer.from('PK fake apk bytes for the test');
const sha = createHash('sha256').update(apk).digest('hex');
const manifest = (over: object = {}) => ({ platform: 'android', versionCode: 30100, versionName: '3.1.0', apkUrl: 'khmer-live-3.1.0.apk', sha256: sha, size: apk.length, certSha256: 'ab'.repeat(32), published: '2026-12-04', notesKm: 'ថ្មី', notesEn: 'New', ...over });

describe.skipIf(!hasPhp)('download/index.php (real PHP)', () => {
  it('passes the PHP syntax check', () => {
    expect(spawnSync('php', ['-l', join(phpDir, 'download', 'index.php')]).status).toBe(0);
  });

  it('nothing published: no link, a clear message, noindex', async () => {
    const url = await start(null);
    const r = await fetch(url + '/download/index.php');
    expect(r.status).toBe(200);
    const html = await r.text();
    expect(html).toContain('not published the APK yet');
    expect(html).not.toContain('href="../updates/');
    expect(r.headers.get('x-robots-tag')).toContain('noindex');
  });

  it('published and verified: download link, version, SHA-256 checked on the server; no secrets', async () => {
    const url = await start(manifest(), apk);
    const html = await (await fetch(url + '/download/index.php')).text();
    expect(html).toContain('href="../updates/khmer-live-3.1.0.apk"');
    expect(html).toContain('3.1.0 (30100)');
    expect(html).toContain(sha);
    expect(html).toContain('checked on the server: the file matches the manifest');
    expect(html).not.toMatch(/SECRET-CODE|AZURE-SECRET/);
  });

  it('SHA-256 mismatch: no link and a do-not-install warning', async () => {
    const url = await start(manifest({ sha256: '0'.repeat(64) }), apk);
    const html = await (await fetch(url + '/download/index.php')).text();
    expect(html).not.toContain('href="../updates/');
    expect(html).toContain('do not install it');
  });

  it('a manifest pointing outside updates/ is refused', async () => {
    const url = await start(manifest({ apkUrl: '../config.php' }), apk);
    const html = await (await fetch(url + '/download/index.php')).text();
    expect(html).toContain('The manifest is not valid');
    expect(html).not.toContain('href="../updates/');
  });
});
