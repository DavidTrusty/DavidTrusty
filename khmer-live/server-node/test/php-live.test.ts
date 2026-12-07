/**
 * 3.5 Gemini Live on the real PHP backend (server-php/api/live_token.php, _live.php) with PHP's built-in web
 * server against a FAKE token service. Google is never contacted: this proves this server's own rules only
 * (off by default, free-only, public media only, the key never leaves). Skipped when no `php` binary exists.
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
const seen: { path: string; key: string; body: string }[] = [];
let answer: { status: number; body: string } | null = null;
const procs: ChildProcess[] = [];

async function server(live: string): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'kllive-'));
  const up = `http://127.0.0.1:${upPort}`;
  writeFileSync(join(dir, 'config.php'), `<?php return [
    'access_codes' => ['123-456-789' => 'Papa'],
    'llm' => [['name' => 'free-llm', 'tier' => 'free', 'base_url' => '${up}/v1', 'api_key' => 'k', 'model' => 'm']],
    'whisper' => [['name' => 'w-free', 'tier' => 'free', 'base_url' => '${up}/v1', 'api_key' => 'k', 'model' => 'w']],
    ${live}
  ];`);
  const port = 20000 + Math.floor(Math.random() * 20000);
  procs.push(spawn('php', ['-S', `127.0.0.1:${port}`, '-t', phpDir], { env: { ...process.env, KHMERLIVE_CONFIG: join(dir, 'config.php'), KHMERLIVE_DATA: join(dir, 'data'), PHP_CLI_SERVER_WORKERS: '4' }, stdio: 'ignore' }));
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(url + '/api/ping.php')).ok) return url; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('php did not start');
}
const liveCfg = (over = '') => `'gemini_live' => ['enabled' => true, 'api_key' => 'GEMINI-PERMANENT-KEY', 'billing_disabled' => true, 'token_url' => 'http://127.0.0.1:${upPort}/v1beta/auth_tokens', 'voices' => ['Puck', 'bad voice!<>'], ${over}],`;
const login = async (base: string) => ((await (await fetch(base + '/api/auth.php', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: '123-456-789' }) })).json()) as { token: string }).token;
const post = (base: string, path: string, body: unknown, token: string) => fetch(base + '/api/' + path, { method: 'POST', headers: { 'X-KL-Token': token, 'content-type': 'application/json' }, body: JSON.stringify(body) });
const session = async (base: string, token: string, q = 'kind=tv') => (await (await fetch(base + '/api/session.php?' + q, { headers: { 'X-KL-Token': token } })).json()) as { geminiLive: Record<string, unknown> };

beforeAll(async () => {
  if (!hasPhp) return;
  upstream = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      seen.push({ path: req.url ?? '', key: String(req.headers['x-goog-api-key'] ?? ''), body });
      res.setHeader('content-type', 'application/json');
      if (answer) { res.statusCode = answer.status; return void res.end(answer.body); }
      res.end(JSON.stringify({ name: 'auth_tokens/SHORT-LIVED-1' }));
    });
  });
  await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', r));
  upPort = (upstream.address() as { port: number }).port;
});
afterAll(() => { for (const p of procs) p.kill(); upstream?.close(); });

describe.skipIf(!hasPhp)('Gemini Live on the PHP backend (fake token service)', () => {
  it('the new PHP files pass the syntax check', () => {
    for (const f of ['_live.php', 'live_token.php', 'session.php', 'usage.php', 'dashboard.php', 'check.php']) expect(spawnSync('php', ['-l', join(phpDir, 'api', f)]).status, f).toBe(0);
    expect(spawnSync('php', ['-l', join(phpDir, 'config.sample.php')]).status).toBe(0);
  });

  it('is OFF unless enabled, given a key, AND the owner confirmed that billing is disabled', async () => {
    for (const [cfg, reason] of [
      ['', 'off'],
      [`'gemini_live' => ['api_key' => 'K', 'billing_disabled' => true],`, 'off'],
      [`'gemini_live' => ['enabled' => true, 'billing_disabled' => true],`, 'no_key'],
      [`'gemini_live' => ['enabled' => true, 'api_key' => 'K'],`, 'billing_unconfirmed'],
      [`'gemini_live' => ['enabled' => true, 'api_key' => 'K', 'billing_disabled' => 'yes'],`, 'billing_unconfirmed'],
    ] as const) {
      seen.length = 0;
      const base = await server(cfg); const t = await login(base);
      expect((await session(base, t)).geminiLive, reason).toMatchObject({ available: false, reason });
      const res = await post(base, 'live_token.php', { kind: 'tv' }, t);
      expect(res.status, reason).toBe(503);
      expect(seen.length, reason).toBe(0); // Google is not even asked
    }
  }, 30000);

  it('mints a single-use token locked to Khmer translation; the permanent key never reaches the phone', async () => {
    seen.length = 0; answer = null;
    const base = await server(liveCfg()); const t = await login(base);
    expect((await session(base, t)).geminiLive).toMatchObject({ available: true, model: 'gemini-4-live-translate', voice: 'Kore', voices: ['Kore', 'Puck'], capMinutes: 120, usageSource: 'estimated' });
    expect((await fetch(base + '/api/live_token.php', { headers: { 'X-KL-Token': t } })).status).toBe(405);
    expect((await fetch(base + '/api/live_token.php', { method: 'POST', body: '{}' })).status).toBe(401);
    const res = await post(base, 'live_token.php', { kind: 'tv', voice: 'Puck', handle: 'H-1' }, t);
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(text).not.toContain('GEMINI-PERMANENT-KEY');
    const j = JSON.parse(text);
    expect(j).toMatchObject({ token: 'auth_tokens/SHORT-LIVED-1', model: 'gemini-4-live-translate', voice: 'Puck', expiresIn: 1800, resumption: true });
    expect(j.wsUrls).toHaveLength(2); expect(j.wsUrls.every((u: string) => u.startsWith('wss://generativelanguage.googleapis.com/'))).toBe(true);
    expect(seen[0]).toMatchObject({ path: '/v1beta/auth_tokens', key: 'GEMINI-PERMANENT-KEY' });
    const asked = JSON.parse(seen[0]!.body);
    expect(asked.uses).toBe(1);
    expect(asked.bidiGenerateContentSetup).toEqual(j.setup);
    expect(j.setup).toEqual({
      model: 'models/gemini-4-live-translate', inputAudioTranscription: {}, outputAudioTranscription: {},
      generationConfig: { responseModalities: ['AUDIO'], translationConfig: { targetLanguageCode: 'km' }, speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Puck' } } } },
      sessionResumption: { handle: 'H-1' },
    });
    // an unknown voice falls back to the configured one; resumption can be dropped
    const j2 = await (await post(base, 'live_token.php', { kind: 'tv', voice: 'Nope', resumption: false }, t)).json() as { voice: string; setup: Record<string, unknown>; resumption: boolean };
    expect(j2.voice).toBe('Kore'); expect(j2.setup).not.toHaveProperty('sessionResumption'); expect(j2.resumption).toBe(false);
    // neither the dashboard nor the checklist reveals the key
    for (const p of ['dashboard.php', 'check.php', 'health.php']) expect(await (await fetch(base + '/api/' + p, { headers: { 'X-KL-Token': t } })).text(), p).not.toContain('GEMINI-PERMANENT-KEY');
  });

  it('3.6 voice matching: Automatic / Original ask for NO preset voice; Male / Female use the owner\'s presets or say that none is set', async () => {
    seen.length = 0; answer = null;
    const base = await server(liveCfg()); const t = await login(base);
    type G = { voice: string; voiceMode: string; voiceGender: string; voiceNote: string; setup: { generationConfig: Record<string, unknown> } };
    const ask = async (b: string, match: string) => await (await post(b, 'live_token.php', { kind: 'tv', match }, t)).json() as G;
    for (const m of ['auto', 'original']) {
      const g = await ask(base, m);
      expect(g).toMatchObject({ voice: '', voiceMode: 'replicate', voiceGender: '' });
      expect(g.setup.generationConfig).not.toHaveProperty('speechConfig'); // Google's documented default: voice replication
      expect(g.setup.generationConfig).toMatchObject({ translationConfig: { targetLanguageCode: 'km' } });
    }
    // no male / female preset configured: the ordinary preset, and the app is told why (never a claimed gender)
    const m0 = await ask(base, 'male');
    expect(m0).toMatchObject({ voice: 'Kore', voiceMode: 'preset', voiceGender: '' }); expect(m0.voiceNote).toMatch(/no male preset/);
    // an app older than 3.6 sends no match: exactly the 3.5 behaviour
    expect(await ask(base, '')).toMatchObject({ voice: 'Kore', voiceMode: 'preset', voiceNote: '' });
    expect(await ask(base, 'robot')).toMatchObject({ voice: 'Kore', voiceMode: 'preset' });
    // the token Google was asked for is locked to exactly the setup the app receives
    expect(JSON.parse(seen[0]!.body).bidiGenerateContentSetup.generationConfig).not.toHaveProperty('speechConfig');

    const base2 = await server(liveCfg("'voice_male' => 'Charon', 'voice_female' => 'Aoede',")); const t2 = await login(base2);
    const g2 = await (await post(base2, 'live_token.php', { kind: 'tv', match: 'male' }, t2)).json() as G;
    expect(g2).toMatchObject({ voice: 'Charon', voiceMode: 'preset', voiceGender: 'male', voiceNote: '' });
    expect(g2.setup.generationConfig).toMatchObject({ speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Charon' } } } });
    expect(await (await post(base2, 'live_token.php', { kind: 'tv', match: 'female' }, t2)).json()).toMatchObject({ voice: 'Aoede', voiceGender: 'female' });
    // the owner can switch replication off: Automatic then keeps the preset and says so
    const base3 = await server(liveCfg("'voice_matching' => false,")); const t3 = await login(base3);
    const g3 = await (await post(base3, 'live_token.php', { kind: 'tv', match: 'auto' }, t3)).json() as G;
    expect(g3).toMatchObject({ voice: 'Kore', voiceMode: 'preset' }); expect(g3.voiceNote).toMatch(/switched off/);
    // still public media only
    expect((await post(base, 'live_token.php', { kind: 'meeting', match: 'auto' }, t)).status).not.toBe(200);
  });

  it('public media only: meetings, conversations and confidential sessions are refused without asking Google', async () => {
    seen.length = 0; answer = null;
    const base = await server(liveCfg()); const t = await login(base);
    for (const body of [{ kind: 'meeting' }, { kind: 'conversation' }, { kind: 'tv', confidential: true }]) {
      const res = await post(base, 'live_token.php', body, t);
      expect(res.status, JSON.stringify(body)).toBe(403);
      expect(((await res.json()) as { error: string }).error).toBe('not_approved');
    }
    expect(seen.length).toBe(0);
    expect((await session(base, t, 'kind=meeting')).geminiLive).toMatchObject({ available: false, reason: 'media_only' });
  });

  it("this server's daily safety cap: reported seconds count, then the engine pauses until tomorrow", async () => {
    seen.length = 0; answer = null;
    const base = await server(liveCfg(`'daily_minutes_cap' => 2`)); const t = await login(base);
    expect((await post(base, 'usage.php', { listenSeconds: 0, geminiSeconds: 90 }, t)).status).toBe(200);
    expect((await session(base, t)).geminiLive).toMatchObject({ available: true, usedMinutes: 1.5, capMinutes: 2 });
    await post(base, 'usage.php', { listenSeconds: 0, geminiSeconds: 40 }, t);
    const s = (await session(base, t)).geminiLive;
    expect(s).toMatchObject({ available: false, reason: 'daily_cap' }); expect(s.resetAt as number).toBeGreaterThan(Date.now() / 1000);
    const res = await post(base, 'live_token.php', { kind: 'tv' }, t);
    expect(res.status).toBe(402); expect(((await res.json()) as { error: string }).error).toBe('free_exhausted');
    expect(seen.length).toBe(0);
  });

  it("Google's quota refusal means 'free allowance used up' and a cool-down: nothing else is tried", async () => {
    seen.length = 0; answer = { status: 429, body: JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'quota' } }) };
    const base = await server(liveCfg()); const t = await login(base);
    const res = await post(base, 'live_token.php', { kind: 'tv' }, t);
    expect(res.status).toBe(402);
    const j = (await res.json()) as { error: string; resetAt: number };
    expect(j.error).toBe('free_exhausted'); expect(j.resetAt).toBeGreaterThan(Date.now() / 1000 + 800);
    answer = null;
    expect((await session(base, t)).geminiLive).toMatchObject({ available: false, reason: 'cooling' });
    expect((await post(base, 'live_token.php', { kind: 'tv' }, t)).status).toBe(402);
    expect(seen.length).toBe(1); // asked once; the cool-down is respected
  });

  it('any other refusal is reported without the key and without a token', async () => {
    answer = { status: 403, body: JSON.stringify({ error: { status: 'PERMISSION_DENIED', message: 'API key GEMINI-PERMANENT-KEY not valid' } }) };
    const base = await server(liveCfg()); const t = await login(base);
    const res = await post(base, 'live_token.php', { kind: 'tv' }, t);
    const text = await res.text();
    expect(res.status).toBe(502); expect(text).toContain('PERMISSION_DENIED'); expect(text).not.toContain('GEMINI-PERMANENT-KEY'); expect(text).not.toContain('"token"');
    answer = null;
  });
});
