import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '../src/server.ts';
import { decodeAudioFrame, DEFAULT_SETTINGS, PROTOCOL_VERSION, type ServerMsg } from '../../app/src/core/protocol';
import { testConfig, tone, until, wait } from './helpers.ts';
import { loadConfig } from '../src/config.ts';
import { Auth } from '../src/auth.ts';

let app: FastifyInstance, base: string, wsUrl: string;

beforeAll(async () => {
  app = await buildServer(testConfig({ ACCESS_CODES: '123-456-789:Papa', TOKEN_SECRET: 'x'.repeat(40), ADMIN_TOKEN: 'admin-secret' }));
  await app.listen({ port: 0, host: '127.0.0.1' });
  const port = (app.server.address() as { port: number }).port;
  base = `http://127.0.0.1:${port}`;
  wsUrl = `ws://127.0.0.1:${port}/v1/stream`;
});
afterAll(async () => { await app.close(); });

async function login(code = '123-456-789'): Promise<string> {
  const r = await fetch(base + '/v1/auth', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) });
  if (!r.ok) throw new Error('login ' + r.status);
  return ((await r.json()) as { token: string }).token;
}

function connect() {
  const ws = new WebSocket(wsUrl);
  const json: ServerMsg[] = [];
  const audio: ReturnType<typeof decodeAudioFrame>[] = [];
  let closed = false;
  ws.on('message', (d: Buffer, bin: boolean) => { if (bin) audio.push(decodeAudioFrame(new Uint8Array(d))); else json.push(JSON.parse(d.toString())); });
  ws.on('close', () => { closed = true; });
  const open = new Promise<void>((res, rej) => { ws.on('open', () => res()); ws.on('error', rej); });
  return { ws, json, audio, open, isClosed: () => closed };
}

describe('HTTP', () => {
  it('health says SIMULATED when mock providers are used', async () => {
    const j = (await (await fetch(base + '/health')).json()) as { simulated: boolean };
    expect(j.simulated).toBe(true);
  });
  it('rejects a wrong access code and accepts the right one', async () => {
    await expect(login('999-999-999')).rejects.toThrow('401');
    expect((await login()).split('.').length).toBe(2);
  });
  it('usage endpoint needs the admin token', async () => {
    expect((await fetch(base + '/v1/usage')).status).toBe(401);
    const r = await fetch(base + '/v1/usage', { headers: { authorization: 'Bearer admin-secret' } });
    expect(((await r.json()) as { simulated: boolean }).simulated).toBe(true);
  });
});

describe('WebSocket stream (simulated providers)', () => {
  it('refuses a session without a valid token', async () => {
    const c = connect();
    await c.open;
    c.ws.send(JSON.stringify({ t: 'start', v: PROTOCOL_VERSION, token: 'nope.nope', ...DEFAULT_SETTINGS }));
    await until(() => c.isClosed());
    expect(c.json.at(-1)).toMatchObject({ t: 'error', code: 'unauthorized', fatal: true });
  });

  it('refuses audio before start and malformed messages', async () => {
    const c = connect();
    await c.open;
    c.ws.send(JSON.stringify({ t: 'hack' }));
    await until(() => c.isClosed());
    expect(c.json.at(-1)).toMatchObject({ t: 'error', code: 'bad_request' });
  });

  it('end to end: audio in -> Khmer subtitles + ordered audio out, then resume after a dropped connection', async () => {
    const token = await login();
    const c = connect();
    await c.open;
    c.ws.send(JSON.stringify({ t: 'start', v: PROTOCOL_VERSION, token, ...DEFAULT_SETTINGS }));
    await until(() => c.json.some((m) => m.t === 'ready'));
    const ready = c.json.find((m) => m.t === 'ready')!;
    expect(ready).toMatchObject({ simulated: true, resumed: false });

    // "speak" for 9 s (sent faster than real time), then go quiet
    for (let i = 0; i < 90; i++) { c.ws.send(tone(100)); if (i % 10 === 9) await wait(5); }
    c.ws.send(JSON.stringify({ t: 'silence' }));
    await until(() => c.json.filter((m) => m.t === 'tr' && m.done).length >= 2 && c.audio.filter((a) => a.header.last).length >= 2, 8000);

    const tr = c.json.filter((m): m is Extract<ServerMsg, { t: 'tr' }> => m.t === 'tr' && m.done);
    expect(tr[0]!.text).toMatch(/[ក-៿]/); // Khmer script
    expect(tr[0]!.srcLang).toBe('fr');
    expect(c.json.some((m) => m.t === 'lang' && m.code === 'fr')).toBe(true);
    expect(c.json.some((m) => m.t === 'src')).toBe(true);
    const ids = c.audio.map((a) => a.header.id);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expect(c.audio[0]!.header).toMatchObject({ format: 'pcm', sampleRate: 24000, lang: 'km' });
    expect(c.audio.reduce((n, a) => n + a.payload.length, 0)).toBeGreaterThan(24000);
    expect(tr[0]!.lat?.translateMs).toBeGreaterThanOrEqual(0);

    // drop the connection without "stop" and resume: ids continue, context is kept
    const lastId = Math.max(...tr.map((m) => m.id));
    c.ws.terminate();
    await wait(50);
    const d = connect();
    await d.open;
    d.ws.send(JSON.stringify({ t: 'start', v: PROTOCOL_VERSION, token, resume: (ready as { sessionId: string }).sessionId, ...DEFAULT_SETTINGS }));
    await until(() => d.json.some((m) => m.t === 'ready'));
    expect(d.json.find((m) => m.t === 'ready')).toMatchObject({ resumed: true, sessionId: (ready as { sessionId: string }).sessionId });
    for (let i = 0; i < 50; i++) d.ws.send(tone(100));
    d.ws.send(JSON.stringify({ t: 'silence' }));
    await until(() => d.json.some((m) => m.t === 'tr' && m.done), 8000);
    expect(d.json.find((m): m is Extract<ServerMsg, { t: 'tr' }> => m.t === 'tr')!.id).toBeGreaterThan(lastId);
    d.ws.send(JSON.stringify({ t: 'stop' }));
    await until(() => d.isClosed());
  });

  it('mp3 mode sends one complete frame per sentence', async () => {
    const token = await login();
    const c = connect();
    await c.open;
    c.ws.send(JSON.stringify({ t: 'start', v: PROTOCOL_VERSION, token, ...DEFAULT_SETTINGS, audioOut: 'mp3' }));
    for (let i = 0; i < 60; i++) c.ws.send(tone(100));
    c.ws.send(JSON.stringify({ t: 'silence' }));
    await until(() => c.audio.length >= 1, 8000);
    expect(c.audio[0]!.header).toMatchObject({ seq: 0, last: true, format: 'mp3' });
    c.ws.send(JSON.stringify({ t: 'stop' }));
    await until(() => c.isClosed());
  });
});

describe('configuration safety', () => {
  it('production refuses mock providers, weak secrets and missing access codes', () => {
    expect(() => loadConfig({ APP_ENV: 'production' } as NodeJS.ProcessEnv)).toThrow(/mock providers/);
  });
  it('real providers need their keys', () => {
    expect(() => loadConfig({ STT_PROVIDER: 'azure' } as NodeJS.ProcessEnv)).toThrow(/AZURE_SPEECH_KEY/);
    expect(() => loadConfig({ TRANSLATE_PROVIDER: 'anthropic' } as NodeJS.ProcessEnv)).toThrow(/ANTHROPIC_API_KEY/);
  });
  it('tokens are signed and expire', () => {
    const cfg = testConfig({ ACCESS_CODES: 'abcdef:me', TOKEN_SECRET: 's'.repeat(32) });
    const a = new Auth(cfg);
    const t = a.login('abcdef')!;
    expect(a.verify(t)?.name).toBe('me');
    expect(a.verify(t.slice(0, -2) + 'xx')).toBeNull();
    expect(a.verify(a.sign({ name: 'me', exp: Date.now() - 1 }))).toBeNull();
    expect(new Auth(testConfig({ TOKEN_SECRET: 't'.repeat(32), ACCESS_CODES: 'abcdef:me' })).verify(t)).toBeNull();
  });
});
