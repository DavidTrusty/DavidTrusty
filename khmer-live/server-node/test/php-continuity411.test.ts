/**
 * 4.1.1 continuity: starting (or restarting) a session while the free services are only failing for a moment
 * (a 5xx or a timeout → 30 s cool-down) or refuse our key (401/403) is "not answering right now" (503
 * provider_unavailable + Retry-After), never "free allowance used up" (402 free_exhausted), which ended Live media.
 * A genuine daily exhaustion is still 402; a per-minute limit is still 429 rate_limited (cause rate_limit).
 * Also: session.php renews a device token that expires within 30 days.
 * Real PHP built-in server against a fake upstream. Skipped without php.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const hasPhp = spawnSync('php', ['-v']).status === 0;
const phpDir = fileURLToPath(new URL('../../server-php', import.meta.url));
let upstream: Server, upPort = 0;
const answer: Record<string, { status: number; headers?: Record<string, string>; body?: string }> = {};

type Php = { proc: ChildProcess; url: string; token: string; config: string };
async function startPhp(extra: string): Promise<Php> {
  const dir = mkdtempSync(join(tmpdir(), 'kl411-'));
  const config = join(dir, 'config.php');
  writeFileSync(config, `<?php return ['access_codes' => ['123-456-789' => 'Papa'], ${extra.replaceAll('UP', `http://127.0.0.1:${upPort}`)} ];`);
  const port = 20000 + Math.floor(Math.random() * 20000);
  const proc = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', phpDir], { env: { ...process.env, KHMERLIVE_CONFIG: config, KHMERLIVE_DATA: join(dir, 'data') }, stdio: 'ignore' });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(url + '/api/ping.php')).ok) break; } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 50)); }
  const token = ((await (await fetch(url + '/api/auth.php', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: '123-456-789' }) })).json()) as { token: string }).token;
  return { proc, url, token, config };
}
const wav = () => { const b = Buffer.alloc(44 + 32000 * 2); b.write('RIFF', 0); b.write('WAVE', 8); for (let i = 44; i < b.length; i += 2) b.writeInt16LE(Math.round(8000 * Math.sin(i / 9)), i); return b; };
const transcribe = (s: Php) => fetch(s.url + '/api/transcribe.php', { method: 'POST', body: wav(), headers: { 'X-KL-Token': s.token } });
const session = (s: Php, token = s.token) => fetch(s.url + '/api/session.php?kind=tv', { headers: { 'X-KL-Token': token } });
const payload = (token: string) => JSON.parse(Buffer.from(token.split('.')[0] ?? '', 'base64url').toString('utf8')) as { exp: number; c: string };

beforeAll(async () => {
  if (!hasPhp) return;
  upstream = createServer((req, res) => {
    req.on('data', () => undefined);
    req.on('end', () => {
      const key = Object.keys(answer).find((k) => (req.url ?? '').startsWith(k));
      const a = (key ? answer[key] : undefined) ?? { status: 200 };
      res.statusCode = a.status;
      for (const [h, v] of Object.entries(a.headers ?? {})) res.setHeader(h, v);
      if (a.status !== 200) return void res.end(a.body ?? '{"error":{"message":"upstream secret detail sk-test-123"}}');
      res.end(JSON.stringify({ text: 'bonjour', language: 'french' }));
    });
  });
  await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', () => r()));
  upPort = (upstream.address() as { port: number }).port;
});
afterAll(() => { upstream?.close(); });

const whisper = (name: string, path: string, limits = "['rpd' => 2000]") => `['name' => '${name}', 'tier' => 'free', 'base_url' => 'UP/${path}/v1', 'api_key' => 'k', 'model' => 'w', 'limits' => ${limits}]`;

describe.skipIf(!hasPhp)('4.1.1 PHP: a provider hiccup is never "free allowance used up"', () => {
  it('session.php during the 30 s cool-down after a provider 5xx answers 503 provider_unavailable with Retry-After, not 402', async () => {
    answer['/e5/'] = { status: 500 };
    const s = await startPhp(`'whisper' => [${whisper('a', 'e5')}],`);
    try {
      const t = await transcribe(s); // the provider fails: cool-down "error"
      expect(t.status).toBe(503);
      const tj = (await t.json()) as any;
      expect(tj.error).toBe('provider_unavailable');
      expect(tj.cause).toBe('provider_error');
      expect(JSON.stringify(tj)).not.toContain('sk-test-123'); // never echo the provider's body
      const r = await session(s);
      expect(r.status).toBe(503);
      const j = (await r.json()) as any;
      expect(j.error).toBe('provider_unavailable');
      expect(j.cause).toBe('provider_error');
      const after = Number(r.headers.get('retry-after'));
      expect(after).toBeGreaterThan(0);
      expect(after).toBeLessThanOrEqual(30);
      expect(j.retryAfter).toBe(after);
      expect(j.resetAt).toBeGreaterThan(Date.now() / 1000);
    } finally { s.proc.kill(); delete answer['/e5/']; }
  });

  it('a refused key (401: one-hour bad_key cool-down) answers 503 with a capped Retry-After, not 402', async () => {
    answer['/k1/'] = { status: 401 };
    const s = await startPhp(`'whisper' => [${whisper('a', 'k1')}],`);
    try {
      await transcribe(s);
      const r = await session(s);
      expect(r.status).toBe(503);
      expect(((await r.json()) as any).error).toBe('provider_unavailable');
      expect(Number(r.headers.get('retry-after'))).toBeLessThanOrEqual(900);
    } finally { s.proc.kill(); delete answer['/k1/']; }
  });

  it('one service failing and the other at its daily count: still "not answering right now" (503), not 402', async () => {
    answer['/m5/'] = { status: 503 };
    const s = await startPhp(`'whisper' => [${whisper('a', 'mq', "['rpd' => 1]")}, ${whisper('b', 'm5')}],`);
    try {
      expect((await transcribe(s)).status).toBe(200); // a serves and reaches its daily count
      await transcribe(s); // b fails
      const r = await session(s);
      expect(r.status).toBe(503);
    } finally { s.proc.kill(); delete answer['/m5/']; }
  });

  it('a genuine daily exhaustion still answers 402 free_exhausted at session start', async () => {
    const s = await startPhp(`'whisper' => [${whisper('a', 'dq', "['rpd' => 1]")}],`);
    try {
      expect((await transcribe(s)).status).toBe(200);
      const r = await session(s);
      expect(r.status).toBe(402);
      const j = (await r.json()) as any;
      expect(j.error).toBe('free_exhausted');
      expect(j.resetAt).toBeGreaterThan(Date.now() / 1000 + 60);
    } finally { s.proc.kill(); }
  });

  it('a brief per-minute limit still answers 429 rate_limited with cause rate_limit at session start', async () => {
    const s = await startPhp(`'whisper' => [${whisper('a', 'rl', "['rpm' => 1, 'rpd' => 2000]")}],`);
    try {
      expect((await transcribe(s)).status).toBe(200);
      const r = await session(s);
      expect(r.status).toBe(429);
      const j = (await r.json()) as any;
      expect(j.error).toBe('rate_limited');
      expect(j.cause).toBe('rate_limit');
      expect(Number(r.headers.get('retry-after'))).toBeLessThanOrEqual(60);
    } finally { s.proc.kill(); }
  });

  it('transcribe.php final failure carries cause provider_error and Retry-After 5 (502)', async () => {
    answer['/f1/'] = { status: 500 }; answer['/f2/'] = { status: 500 }; answer['/f3/'] = { status: 500 };
    // four services: three are tried and fail, the fourth is still available → the request ends with 502 stt_failed
    const s = await startPhp(`'whisper' => [${whisper('a', 'f1')}, ${whisper('b', 'f2')}, ${whisper('c', 'f3')}, ${whisper('d', 'f4')}],`);
    try {
      const r = await transcribe(s);
      expect(r.status).toBe(502);
      expect(r.headers.get('retry-after')).toBe('5');
      const j = (await r.json()) as any;
      expect(j.error).toBe('stt_failed');
      expect(j.cause).toBe('provider_error');
      expect(JSON.stringify(j)).not.toContain('sk-test-123');
    } finally { s.proc.kill(); for (const k of ['/f1/', '/f2/', '/f3/']) delete answer[k]; }
  });
});

describe.skipIf(!hasPhp)('4.1.1 PHP: device token renewal at Start', () => {
  it('no renewToken for a token far from expiry', async () => {
    const s = await startPhp(`'whisper' => [${whisper('a', 'ok')}],`);
    try {
      const j = (await (await session(s)).json()) as any;
      expect(j.renewToken).toBeUndefined();
    } finally { s.proc.kill(); }
  });

  it('a token within 30 days of expiry gets a renewToken that is valid and lasts token_days', async () => {
    const s = await startPhp(`'token_days' => 20, 'whisper' => [${whisper('a', 'ok')}],`);
    try {
      const old = payload(s.token);
      const j = (await (await session(s)).json()) as any;
      expect(typeof j.renewToken).toBe('string');
      const fresh = payload(j.renewToken);
      expect(fresh.c).toBe(old.c);
      expect(fresh.exp).toBeGreaterThanOrEqual(old.exp);
      expect(fresh.exp).toBeLessThanOrEqual(Date.now() / 1000 + 20 * 86400 + 5);
      expect((await session(s, j.renewToken)).status).toBe(200); // the server accepts it
      // a code removed from config.php: neither the old nor the renewed token works, nothing is renewed
      writeFileSync(s.config, `<?php return ['access_codes' => ['999-999-999' => 'Other'], 'token_days' => 20];`);
      const r = await session(s, j.renewToken);
      expect(r.status).toBe(401);
      expect(((await r.json()) as any).renewToken).toBeUndefined();
    } finally { s.proc.kill(); }
  });
});
