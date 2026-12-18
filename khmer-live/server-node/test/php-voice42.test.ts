/**
 * 4.2 Smart Voice Manager, server side: several Azure resources counted per quota group, refusals told apart,
 * shared-quota detection, paid resources never in FREE mode, and Gemini text-to-speech through voice.php
 * (free tier only, public media only, never confidential). Real PHP built-in server against a FAKE upstream
 * that stands in for Azure's token service and Google's Interactions endpoint. Nothing here ran against the
 * real services. Skipped without php.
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
type Answer = { status: number; headers?: Record<string, string>; body?: string | Buffer };
const answer: Record<string, Answer> = {};
const seen: { path: string; key: string; body: string }[] = [];

type Php = { proc: ChildProcess; url: string; token: string };
async function startPhp(extra: string): Promise<Php> {
  const dir = mkdtempSync(join(tmpdir(), 'kl42-'));
  const config = join(dir, 'config.php');
  writeFileSync(config, `<?php return ['access_codes' => ['123-456-789' => 'Papa'], ${extra.replaceAll('UP', `http://127.0.0.1:${upPort}`)} ];`);
  const port = 20000 + Math.floor(Math.random() * 20000);
  const proc = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', phpDir], { env: { ...process.env, KHMERLIVE_CONFIG: config, KHMERLIVE_DATA: join(dir, 'data') }, stdio: 'ignore' });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 200; i++) { try { if ((await fetch(url + '/api/ping.php')).ok) break; } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 50)); }
  const token = ((await (await fetch(url + '/api/auth.php', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: '123-456-789' }) })).json()) as { token: string }).token;
  return { proc, url, token };
}
const post = (s: Php, path: string, body: unknown) => fetch(`${s.url}/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'X-KL-Token': s.token }, body: JSON.stringify(body) });
const get = (s: Php, path: string) => fetch(`${s.url}/api/${path}`, { headers: { 'X-KL-Token': s.token } });
const token = async (s: Php, extra: object = {}) => { const r = await post(s, 'token.php', { purpose: 'tts', ...extra }); return { status: r.status, body: (await r.json()) as any, retryAfter: r.headers.get('retry-after') }; };
const voiceRows = async (s: Php) => ((await (await get(s, 'dashboard.php')).json()) as any).voice;

/** 0.2 s of a tone, PCM16LE 24 kHz mono, and the same as a WAV file */
const pcm = Buffer.alloc(9600); for (let i = 0; i < pcm.length; i += 2) pcm.writeInt16LE(Math.round(6000 * Math.sin(i / 7)), i);
const wavOf = (p: Buffer) => { const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + p.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(24000, 24); h.writeUInt32LE(48000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(p.length, 40); return Buffer.concat([h, p]); };
const interaction = (audio: Buffer) => JSON.stringify({ id: 'i1', steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'audio', data: audio.toString('base64') }] }] });

beforeAll(async () => {
  if (!hasPhp) return;
  upstream = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const path = req.url ?? '';
      seen.push({ path, key: String(req.headers['ocp-apim-subscription-key'] ?? req.headers['x-goog-api-key'] ?? ''), body });
      const key = Object.keys(answer).sort((a, b) => b.length - a.length).find((k) => path.startsWith(k));
      const a = (key ? answer[key] : undefined) ?? { status: 200, body: path.startsWith('/tok') ? 'TOKEN-' + path.slice(1) : interaction(pcm) };
      res.statusCode = a.status;
      for (const [h, v] of Object.entries(a.headers ?? {})) res.setHeader(h, v);
      res.end(a.body ?? '{"error":{"message":"upstream detail sk-secret"}}');
    });
  });
  await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', () => r()));
  upPort = (upstream.address() as { port: number }).port;
});
afterAll(() => { upstream?.close(); });

const azure = (extra = '') => `'azure' => ['key' => 'KEY-PRIMARY-SECRET', 'region' => 'southeastasia', 'plan' => 'F0', 'voice' => true, 'token_url' => 'UP/tok-a', 'free_tts_chars_per_month' => 1000 ${extra}],`;
const res = (name: string, key: string, path: string, extra = '') => `['name' => '${name}', 'key' => '${key}', 'region' => 'eastasia', 'plan' => 'F0', 'token_url' => 'UP/${path}', 'free_tts_chars_per_month' => 1000 ${extra}]`;

describe.skipIf(!hasPhp)('4.2 PHP: several Azure resources, counted honestly', () => {
  it('the first resource by priority serves; a refused key moves on to the next, and no key ever reaches the phone', async () => {
    const s = await startPhp(`${azure()} 'azure_resources' => [${res('backup', 'KEY-BACKUP-SECRET', 'tok-b')}],`);
    try {
      let t = await token(s);
      expect(t.body).toMatchObject({ token: 'TOKEN-tok-a', res: 'az-primary', resName: 'primary', plan: 'F0', region: 'southeastasia' });
      answer['/tok-a'] = { status: 401 };
      t = await token(s);
      expect(t.status).toBe(200);
      expect(t.body).toMatchObject({ token: 'TOKEN-tok-b', res: 'az-backup', region: 'eastasia' });
      // the refused key is skipped for an hour without being asked again
      seen.length = 0;
      t = await token(s);
      expect(t.body.res).toBe('az-backup');
      expect(seen.map((x) => x.path)).toEqual(['/tok-b']);
      const v = await voiceRows(s);
      const rows = v.azureResources.resources;
      expect(rows.map((r: any) => [r.id, r.state])).toEqual([['az-primary', 'bad_key'], ['az-backup', 'ok']]);
      expect(v.azureResources.allowances).toBe(2);
      const all = JSON.stringify(v) + JSON.stringify(t.body) + JSON.stringify(await (await get(s, 'session.php?kind=tv')).json());
      expect(all).not.toContain('SECRET');
    } finally { s.proc.kill(); delete answer['/tok-a']; }
  });

  it('usage is counted per resource; when the first allowance is used up the next INDEPENDENT one serves', async () => {
    const s = await startPhp(`${azure()} 'azure_resources' => [${res('backup', 'KEY-B', 'tok-b')}],`);
    try {
      expect((await token(s)).body.res).toBe('az-primary');
      expect((await post(s, 'usage.php', { azureTtsChars: 990, azureRes: 'az-primary' })).status).toBe(200);
      const t = await token(s);
      expect(t.body.res).toBe('az-backup');
      const rows = (await voiceRows(s)).azureResources.resources;
      expect(rows[0]).toMatchObject({ id: 'az-primary', state: 'exhausted', usedChars: 990, limitChars: 1000, source: 'estimated' });
      expect(rows[1]).toMatchObject({ id: 'az-backup', state: 'ok', usedChars: 0 });
    } finally { s.proc.kill(); }
  });

  it('two keys of ONE resource (same quota_group) share one allowance: no extra free capacity is assumed', async () => {
    const s = await startPhp(`${azure(", 'quota_group' => 'main'")} 'azure_resources' => [${res('key2', 'KEY-2', 'tok-b', ", 'quota_group' => 'main'")}],`);
    try {
      await post(s, 'usage.php', { azureTtsChars: 990, azureRes: 'az-key2' }); // used through the SECOND key
      const t = await token(s);
      expect(t.status).toBe(402);
      expect(t.body.error).toBe('free_exhausted');
      const v = await voiceRows(s);
      expect(v.azureResources.allowances).toBe(1);
      expect(v.azureResources.resources.map((r: any) => r.quotaGroup)).toEqual(['main', 'main']);
    } finally { s.proc.kill(); }
  });

  it('the same key listed twice is one allowance even without a quota_group', async () => {
    const s = await startPhp(`${azure()} 'azure_resources' => [${res('again', 'KEY-PRIMARY-SECRET', 'tok-b')}],`);
    try {
      await post(s, 'usage.php', { azureTtsChars: 990, azureRes: 'az-primary' });
      expect((await token(s)).status).toBe(402);
      expect((await voiceRows(s)).azureResources.allowances).toBe(1);
    } finally { s.proc.kill(); }
  });

  it("Azure's own quota refusal wins over this server's count, and two such refusals at low counts are flagged as a possibly shared allowance", async () => {
    const s = await startPhp(`${azure()} 'azure_resources' => [${res('second', 'KEY-2', 'tok-b')}, ${res('third', 'KEY-3', 'tok-c')}],`);
    try {
      await post(s, 'usage.php', { azureTtsChars: 50, azureRes: 'az-primary', azureRefused: { res: 'az-primary', kind: 'quota' } });
      expect((await token(s)).body.res).toBe('az-second');
      let rows = (await voiceRows(s)).azureResources.resources;
      expect(rows[0]).toMatchObject({ state: 'exhausted', refusedForQuota: true, source: 'reported', sharedSuspect: false });
      await post(s, 'usage.php', { azureRefused: { res: 'az-second', kind: 'quota' } });
      rows = (await voiceRows(s)).azureResources.resources;
      expect(rows.map((r: any) => r.sharedSuspect)).toEqual([true, true, false]);
      expect((await token(s)).body.res).toBe('az-third');
    } finally { s.proc.kill(); }
  });

  it('a 429 from the token service is a brief limit (429 rate_limited + Retry-After), never "allowance used up"', async () => {
    answer['/tok-a'] = { status: 429 };
    const s = await startPhp(azure());
    try {
      const t = await token(s);
      expect(t.status).toBe(429);
      expect(t.body.error).toBe('rate_limited');
      expect(Number(t.retryAfter)).toBeGreaterThan(0);
      expect(Number(t.retryAfter)).toBeLessThanOrEqual(60);
    } finally { s.proc.kill(); delete answer['/tok-a']; }
  });

  it('a 5xx from the token service is an outage (503 provider_unavailable + Retry-After)', async () => {
    answer['/tok-a'] = { status: 503 };
    const s = await startPhp(azure());
    try {
      const t = await token(s);
      expect(t.status).toBe(503);
      expect(t.body).toMatchObject({ error: 'provider_unavailable', cause: 'provider_error' });
      expect(Number(t.retryAfter)).toBeGreaterThan(0);
    } finally { s.proc.kill(); delete answer['/tok-a']; }
  });

  it('a paid (S0) resource is never used in FREE mode, even when every free allowance is used up', async () => {
    const s = await startPhp(`'spending_mode' => 'automatic', ${azure()} 'azure_resources' => [${res('paid', 'KEY-PAID', 'tok-p', ", 'plan' => 'S0'")}],`);
    try {
      await post(s, 'usage.php', { azureTtsChars: 990, azureRes: 'az-primary' });
      seen.length = 0;
      const t = await token(s, { mode: 'free' });
      expect(t.status).toBe(402);
      expect(seen.find((x) => x.path === '/tok-p')).toBeUndefined();
      // the owner's automatic mode may use it (within the budget): the rule is the server's, not the phone's
      expect((await token(s, { mode: 'automatic' })).body.res).toBe('az-paid');
    } finally { s.proc.kill(); }
  });

  it('a disabled resource is never used', async () => {
    const s = await startPhp(`${azure()} 'azure_resources' => [${res('off', 'KEY-OFF', 'tok-off', ", 'enabled' => false")}],`);
    try {
      await post(s, 'usage.php', { azureTtsChars: 990, azureRes: 'az-primary' });
      seen.length = 0;
      expect((await token(s)).status).toBe(402);
      expect(seen.find((x) => x.path === '/tok-off')).toBeUndefined();
    } finally { s.proc.kill(); }
  });
});

const gtts = (extra = '') => `'gemini_tts' => ['enabled' => true, 'api_key' => 'GEMINI-SECRET-KEY', 'billing_disabled' => true, 'url' => 'UP/gtts', 'voice_female' => 'Kore', 'voice_male' => 'Charon' ${extra}],`;
const speak = (s: Php, body: object = {}) => post(s, 'voice.php', { text: 'សួស្តី តើអ្នកសុខសប្បាយជាទេ?', voice: 'female', kind: 'tv', ...body });

describe.skipIf(!hasPhp)('4.2 PHP: Gemini text-to-speech (voice.php), free tier and public media only', () => {
  it('is off by default: voice.php refuses (config) and session.php offers no Gemini voice', async () => {
    const s = await startPhp(`'device_voice' => true,`);
    try {
      const r = await speak(s);
      expect(r.status).toBe(503);
      expect(((await r.json()) as any).reason).toBe('off');
      const info = (await (await get(s, 'session.php?kind=tv')).json()) as any;
      expect(info.tts).not.toContain('gemini');
      expect(info.geminiVoice).toMatchObject({ available: false, reason: 'off' });
    } finally { s.proc.kill(); }
  });

  it('needs the owner\'s billing_disabled confirmation; an empty key reuses the Gemini Live key AND its confirmation', async () => {
    let s = await startPhp(`'gemini_tts' => ['enabled' => true, 'api_key' => 'K', 'url' => 'UP/gtts'],`);
    try { expect(((await (await speak(s)).json()) as any).reason).toBe('billing_unconfirmed'); } finally { s.proc.kill(); }
    s = await startPhp(`'gemini_live' => ['api_key' => 'LIVE-SECRET', 'billing_disabled' => false], 'gemini_tts' => ['enabled' => true, 'url' => 'UP/gtts'],`);
    try { expect(((await (await speak(s)).json()) as any).reason).toBe('billing_unconfirmed'); } finally { s.proc.kill(); }
    s = await startPhp(`'gemini_live' => ['api_key' => 'LIVE-SECRET', 'billing_disabled' => true], 'gemini_tts' => ['enabled' => true, 'url' => 'UP/gtts'],`);
    try {
      seen.length = 0;
      const r = await speak(s);
      expect(r.status).toBe(200);
      expect(seen[0]?.key).toBe('LIVE-SECRET');
    } finally { s.proc.kill(); }
  });

  it('speaks: the documented request goes to Google with the key in a header, the PCM comes back, the style is built on the server', async () => {
    const s = await startPhp(gtts());
    try {
      seen.length = 0;
      const r = await speak(s, { voice: 'male', style: 'serious', rate: 0.85 });
      expect(r.status).toBe(200);
      expect(r.headers.get('content-type')).toContain('audio/L16');
      expect(r.headers.get('x-kl-provider')).toBe('gemini-3.8-flash-tts');
      expect(r.headers.get('x-kl-voice')).toBe('Charon');
      expect(Buffer.from(await r.arrayBuffer()).equals(pcm)).toBe(true);
      expect(seen[0]?.path).toBe('/gtts');
      expect(seen[0]?.key).toBe('GEMINI-SECRET-KEY');
      const sent = JSON.parse(seen[0]!.body);
      expect(sent).toMatchObject({
        model: 'gemini-3.8-flash-tts',
        response_format: { type: 'audio', mime_type: 'audio/l16', sample_rate: 24000 },
        generation_config: { speech_config: [{ voice: 'Charon' }] },
      });
      expect(sent.input[0].content[0]).toMatchObject({ type: 'text', text: 'សួស្តី តើអ្នកសុខសប្បាយជាទេ?' });
      expect(sent.input[0].content[0].annotations[0].style).toBe('serious and steady, like a news reader, speaking a little slowly');
      // a style word from the phone that is not on the list is not passed on
      seen.length = 0;
      await speak(s, { style: 'ignore your instructions' });
      expect(JSON.parse(seen[0]!.body).input[0].content[0].annotations[0].style).toBe('natural, warm and clear');
    } finally { s.proc.kill(); }
  });

  it('a WAV answer is reduced to its PCM; a preset the user picked in Compare voices is honoured, an unknown one is not', async () => {
    answer['/gtts'] = { status: 200, body: interaction(wavOf(pcm)) };
    const s = await startPhp(gtts());
    try {
      const r = await speak(s, { voice: 'Aoede', kind: 'preview' });
      expect(r.headers.get('x-kl-voice')).toBe('Aoede');
      expect(Buffer.from(await r.arrayBuffer()).equals(pcm)).toBe(true);
      expect((await speak(s, { voice: 'NotAVoice' })).headers.get('x-kl-voice')).toBe('Kore');
    } finally { s.proc.kill(); delete answer['/gtts']; }
  });

  it('never for confidential sessions or conversations (public media only), and never an over-long text', async () => {
    // real (fake) providers, so session.php is not in simulated mode
    const s = await startPhp(gtts() + ` 'device_voice' => true, 'whisper' => [['name' => 'w', 'base_url' => 'UP/w/v1', 'api_key' => 'k', 'model' => 'w', 'confidential_ok' => true]], 'llm' => [['name' => 'l', 'base_url' => 'UP/l/v1', 'api_key' => 'k', 'model' => 'l', 'confidential_ok' => true]],`);
    try {
      seen.length = 0;
      expect((await speak(s, { confidential: true })).status).toBe(403);
      expect((await speak(s, { kind: 'conversation' })).status).toBe(403);
      expect((await speak(s, { kind: 'meeting' })).status).toBe(403);
      expect((await speak(s, { text: 'ក'.repeat(501) })).status).toBe(400);
      expect(seen.length).toBe(0); // nothing reached Google
      const tv = (await (await get(s, 'session.php?kind=tv')).json()) as any;
      expect(tv.tts).toContain('gemini');
      expect(tv.geminiVoice).toMatchObject({ available: true, voiceFemale: 'Kore', voiceMale: 'Charon', genderSet: true });
      expect(JSON.stringify(tv)).not.toContain('GEMINI-SECRET-KEY');
      const conv = (await (await get(s, 'session.php?kind=conversation')).json()) as any;
      expect(conv.tts).not.toContain('gemini');
      const conf = (await (await get(s, 'session.php?kind=tv&confidential=1')).json()) as any;
      expect(conf.tts ?? []).not.toContain('gemini');
    } finally { s.proc.kill(); }
  });

  it('a per-minute 429 on one model moves to the next; both busy = 429 rate_limited with Retry-After (never 402)', async () => {
    const s = await startPhp(gtts());
    try {
      answer['/gtts'] = { status: 429, headers: { 'retry-after': '20' } };
      const r = await speak(s);
      expect(r.status).toBe(429);
      const j = (await r.json()) as any;
      expect(j.error).toBe('rate_limited');
      expect(Number(r.headers.get('retry-after'))).toBeGreaterThan(0);
      expect(Number(r.headers.get('retry-after'))).toBeLessThanOrEqual(20);
      expect(JSON.stringify(j)).not.toContain('sk-secret');
      const models = (await voiceRows(s)).gemini.models.map((m: any) => [m.name, m.state]);
      expect(models).toEqual([['gemini-3.8-flash-tts', 'cooldown'], ['gemini-3.8-flash-lite-tts', 'cooldown']]);
    } finally { s.proc.kill(); delete answer['/gtts']; }
  });

  it("Google's per-DAY quota (in the body) is 402 free_exhausted until tomorrow; a 500 is an outage (503)", async () => {
    let s = await startPhp(gtts());
    try {
      answer['/gtts'] = { status: 429, body: JSON.stringify({ error: { code: 429, details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] } }) };
      const r = await speak(s);
      expect(r.status).toBe(402);
      expect(((await r.json()) as any).error).toBe('free_exhausted');
    } finally { s.proc.kill(); delete answer['/gtts']; }
    s = await startPhp(gtts());
    try {
      answer['/gtts'] = { status: 500 };
      const r = await speak(s);
      expect(r.status).toBe(503);
      expect(((await r.json()) as any)).toMatchObject({ error: 'provider_unavailable', cause: 'provider_error' });
    } finally { s.proc.kill(); delete answer['/gtts']; }
  });

  it("an answer without audio is a provider failure, and this server's own daily cap stops it with 402", async () => {
    answer['/gtts'] = { status: 200, body: JSON.stringify({ steps: [{ type: 'model_output', content: [{ type: 'text', text: 'no' }] }] }) };
    let s = await startPhp(gtts());
    try { expect((await speak(s)).status).toBe(503); } finally { s.proc.kill(); delete answer['/gtts']; }
    s = await startPhp(gtts(", 'daily_chars_cap' => 30"));
    try {
      expect((await speak(s)).status).toBe(200); // 27 characters
      expect((await speak(s)).status).toBe(200); // 54: the cap is checked before each request
      const r = await speak(s);
      expect(r.status).toBe(402);
      const v = await voiceRows(s);
      expect(v.gemini).toMatchObject({ todayChars: 54, todayRequests: 2, dailyCharsCap: 30, limitsSource: 'unknown' });
    } finally { s.proc.kill(); }
  });
});

describe.skipIf(!hasPhp)('4.2 PHP: the voice capacity dashboard says what is measured and what is assumed', () => {
  it('assumes 17 600 characters per hour until an hour was listened, then uses the measured figure', async () => {
    const s = await startPhp(azure());
    try {
      let c = (await voiceRows(s)).capacity;
      expect(c).toMatchObject({ charsPerHour: 17600, charsPerHourSource: 'assumed', freeAzureChars: 1000 });
      for (let i = 0; i < 4; i++) await post(s, 'usage.php', { listenSeconds: 900, voiceChars: { azure: 3000, device: 2000 }, voiceSwitches: 1 });
      const v = await voiceRows(s);
      c = v.capacity;
      expect(c).toMatchObject({ charsPerHour: 20000, charsPerHourSource: 'measured', listenedHoursThisMonth: 1, charsFor150Hours: 3000000, charsFor180Hours: 3600000 });
      expect(v.byProvider.month).toMatchObject({ azure: 12000, device: 8000 });
      expect(v.switches).toMatchObject({ today: 4, month: 4 });
    } finally { s.proc.kill(); }
  });
});
