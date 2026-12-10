/**
 * 3.6.1 continuity: a free service at its PER-MINUTE limit is "busy for a moment" (429 rate_limited + Retry-After),
 * never "free allowance used up" (402) — the 402 ended Live media after a few minutes on the phone. Only a real
 * daily limit (this server's own daily count, or the provider saying so) is still answered with 402.
 * Real PHP built-in server against a fake upstream. Skipped without php.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const hasPhp = spawnSync('php', ['-v']).status === 0;
const phpDir = fileURLToPath(new URL('../../server-php', import.meta.url));
let upstream: Server, upPort = 0;
/** what the fake services answer: per path prefix, a status and extra headers / body */
const answer: Record<string, { status: number; headers?: Record<string, string>; body?: string }> = {};
const hits: string[] = [];

async function startPhp(extra: string): Promise<{ proc: ChildProcess; url: string; token: string; data: string }> {
  const dir = mkdtempSync(join(tmpdir(), 'klcont-'));
  const up = `http://127.0.0.1:${upPort}`;
  const config = join(dir, 'config.php');
  writeFileSync(config, `<?php return ['access_codes' => ['123-456-789' => 'Papa'], ${extra.replaceAll('UP', up)} ];`);
  const port = 20000 + Math.floor(Math.random() * 20000);
  const proc = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', phpDir], { env: { ...process.env, KHMERLIVE_CONFIG: config, KHMERLIVE_DATA: join(dir, 'data') }, stdio: 'ignore' });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(url + '/api/ping.php')).ok) break; } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 50)); }
  const token = ((await (await fetch(url + '/api/auth.php', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: '123-456-789' }) })).json()) as { token: string }).token;
  return { proc, url, token, data: join(dir, 'data') };
}
/** as if the cool-down had passed: the next request asks the provider again (strikes are kept) */
function coolDownPassed(data: string): void {
  const f = join(data, 'router.json');
  const walk = (o: any): void => { if (o && typeof o === 'object') for (const k of Object.keys(o)) { if (k === 'cooldown') o[k] = 0; else walk(o[k]); } };
  const d = JSON.parse(readFileSync(f, 'utf8')); walk(d); writeFileSync(f, JSON.stringify(d));
}
const wav = () => { const b = Buffer.alloc(44 + 32000 * 2); b.write('RIFF', 0); b.write('WAVE', 8); for (let i = 44; i < b.length; i += 2) b.writeInt16LE(Math.round(8000 * Math.sin(i / 9)), i); return b; };
const transcribe = (s: { url: string; token: string }) => fetch(s.url + '/api/transcribe.php', { method: 'POST', body: wav(), headers: { 'X-KL-Token': s.token } });
const translate = (s: { url: string; token: string }) => fetch(s.url + '/api/translate.php', { method: 'POST', headers: { 'X-KL-Token': s.token, 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Bonjour' }) });
const dash = async (s: { url: string; token: string }) => (await (await fetch(s.url + '/api/dashboard.php', { headers: { 'X-KL-Token': s.token } })).json()) as any;

beforeAll(async () => {
  if (!hasPhp) return;
  upstream = createServer((req, res) => {
    req.on('data', () => undefined);
    req.on('end', () => {
      hits.push(req.url ?? '');
      const key = Object.keys(answer).find((k) => (req.url ?? '').startsWith(k));
      const a = key ? answer[key] : { status: 200 };
      res.statusCode = a.status;
      for (const [h, v] of Object.entries(a.headers ?? {})) res.setHeader(h, v);
      if (a.status !== 200) return void res.end(a.body ?? '{"error":"refused"}');
      if (req.url?.endsWith('/audio/transcriptions')) return void res.end(JSON.stringify({ text: 'bonjour', language: 'french' }));
      res.setHeader('content-type', 'text/event-stream');
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'សួស្តី។' } }] })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', () => r()));
  upPort = (upstream.address() as { port: number }).port;
});
afterAll(() => { upstream?.close(); });

const whisper = (name: string, path: string, limits = "['rpd' => 2000]") => `['name' => '${name}', 'tier' => 'free', 'base_url' => 'UP/${path}/v1', 'api_key' => 'k', 'model' => 'w', 'limits' => ${limits}]`;
const llm = (name: string, path: string, limits = "['rpd' => 1000]") => `['name' => '${name}', 'tier' => 'free', 'base_url' => 'UP/${path}/v1', 'api_key' => 'k', 'model' => 'm', 'limits' => ${limits}]`;

describe.skipIf(!hasPhp)('3.6.1 PHP: per-minute limits do not end Live media', () => {
  it('both recognisers at their per-minute limit (this server\'s own count): 429 rate_limited with Retry-After, not 402', async () => {
    const s = await startPhp(`'whisper' => [${whisper('a', 'wa', "['rpm' => 2, 'rpd' => 2000]")}, ${whisper('b', 'wb', "['rpm' => 1, 'rpd' => 2000]")}],`);
    try {
      for (let i = 0; i < 3; i++) expect((await transcribe(s)).status).toBe(200);
      const r = await transcribe(s);
      expect(r.status).toBe(429);
      const j = (await r.json()) as any;
      expect(j.error).toBe('rate_limited');
      expect(Number(r.headers.get('retry-after'))).toBeGreaterThan(0);
      expect(Number(r.headers.get('retry-after'))).toBeLessThanOrEqual(60);
      expect(j.resetAt).toBeLessThanOrEqual(Date.now() / 1000 + 61);
    } finally { s.proc.kill(); }
  });

  it('every recogniser refusing with a short provider 429 (the reported 5-minute stop): the phone is told to wait, never "used up"', async () => {
    answer['/wa/'] = { status: 429, headers: { 'retry-after': '20' } };
    answer['/wb/'] = { status: 429, headers: { 'retry-after': '7' } };
    const s = await startPhp(`'whisper' => [${whisper('a', 'wa')}, ${whisper('b', 'wb')}],`);
    try {
      const r = await transcribe(s);
      expect(r.status).toBe(429);
      expect(((await r.json()) as any).error).toBe('rate_limited');
      expect(Number(r.headers.get('retry-after'))).toBeLessThanOrEqual(8); // the sooner of the two
      // and again while they cool down: still "wait", the providers are not asked again meanwhile
      hits.length = 0;
      expect((await transcribe(s)).status).toBe(429);
      expect(hits.length).toBe(0);
    } finally { s.proc.kill(); delete answer['/wa/']; delete answer['/wb/']; }
  });

  it('repeated per-minute refusals WITHOUT a Retry-After never put a service out until tomorrow (was: after 4 refusals)', async () => {
    answer['/lx/'] = { status: 429 };
    const s = await startPhp(`'llm' => [${llm('only', 'lx')}],`);
    try {
      const waits: number[] = [];
      for (let i = 0; i < 7; i++) {
        hits.length = 0;
        await translate(s);
        expect(hits.length).toBe(1); // the provider really was asked (a real refusal each time)
        const d = await dash(s);
        const p = d.translation.providers.find((x: any) => x.name === 'only');
        waits.push(p.availableAt - d.now);
        coolDownPassed(s.data);
      }
      expect(Math.max(...waits)).toBeLessThanOrEqual(600); // at most 10 minutes, never "next day"
      expect(waits[4]).toBeGreaterThan(waits[0]); // but longer each time
    } finally { s.proc.kill(); delete answer['/lx/']; }
  });

  it('Google\'s own retryDelay in the body is honoured; a per-day quota in the body means tomorrow (402 then)', async () => {
    answer['/g1/'] = { status: 429, body: '{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","details":[{"@type":"type.googleapis.com/google.rpc.RetryInfo","retryDelay":"37s"}]}}' };
    const s = await startPhp(`'llm' => [${llm('gem', 'g1')}],`);
    try {
      await translate(s);
      let d = await dash(s);
      let p = d.translation.providers.find((x: any) => x.name === 'gem');
      expect(p.availableAt - d.now).toBeGreaterThanOrEqual(35);
      expect(p.availableAt - d.now).toBeLessThanOrEqual(40);
      const r = await translate(s);
      expect(r.status).toBe(429); // busy for a moment
    } finally { s.proc.kill(); delete answer['/g1/']; }
    answer['/g2/'] = { status: 429, body: '{"error":{"status":"RESOURCE_EXHAUSTED","details":[{"violations":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}]}}' };
    const t = await startPhp(`'llm' => [${llm('gem', 'g2')}],`);
    try {
      await translate(t);
      const r = await translate(t);
      expect(r.status).toBe(402);
      expect(((await r.json()) as any).error).toBe('free_exhausted');
    } finally { t.proc.kill(); delete answer['/g2/']; }
  });

  it('this server\'s own daily count reached: still 402 free_exhausted with the reset time (nothing paid)', async () => {
    const s = await startPhp(`'whisper' => [${whisper('a', 'wa', "['rpd' => 1]")}],`);
    try {
      expect((await transcribe(s)).status).toBe(200);
      const r = await transcribe(s);
      expect(r.status).toBe(402);
      const j = (await r.json()) as any;
      expect(j.error).toBe('free_exhausted');
      expect(j.resetAt).toBeGreaterThan(Date.now() / 1000 + 60);
    } finally { s.proc.kill(); }
  });
});
