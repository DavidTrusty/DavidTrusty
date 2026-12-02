import { afterEach, describe, expect, it, vi } from 'vitest';
import { Api, PhpMeter, PhpTranslator, WhisperHttpStt, tokenSource } from './phpProviders';

const api = new Api(() => 'https://example.com/khmerlive/', async () => 'tok');
afterEach(() => vi.unstubAllGlobals());

function stubFetch(fn: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => { calls.push({ url, init }); return fn(url, init); });
  return calls;
}
const req = { text: 'Bonjour', srcLang: 'fr', tgtLang: 'km', mode: 'tv' as const, register: 'everyday' as const, context: [], endOfPhrase: true, glossary: '' };

describe('Api', () => {
  it('builds URLs under the app folder and sends the device token twice (header fallback)', async () => {
    expect(api.url('token.php')).toBe('https://example.com/khmerlive/api/token.php');
    expect(await api.headers()).toEqual({ Authorization: 'Bearer tok', 'X-KL-Token': 'tok' });
  });
});

describe('PhpTranslator', () => {
  it('streams text and stops at the trailer', async () => {
    stubFetch(() => new Response(new ReadableStream({
      start(c) { const e = new TextEncoder(); c.enqueue(e.encode('សួ')); c.enqueue(e.encode('ស្តី។')); c.enqueue(e.encode('\x1e{"ok":true,"provider":"a"}')); c.close(); },
    })));
    const deltas: string[] = [];
    const r = await new PhpTranslator(api).translate(req, (d) => deltas.push(d), new AbortController().signal);
    expect(r.text).toBe('សួស្តី។');
    expect(deltas.join('')).toBe('សួស្តី។');
  });
  it('a buffered (non-streamed) response works the same', async () => {
    stubFetch(() => new Response('សួស្តី។\x1e{"ok":true}'));
    expect((await new PhpTranslator(api).translate(req, () => {}, new AbortController().signal)).text).toBe('សួស្តី។');
  });
  it('fails on an error trailer, a cut-off response, or an HTTP error', async () => {
    const sig = new AbortController().signal;
    stubFetch(() => new Response('\x1e{"error":"translate_failed"}'));
    await expect(new PhpTranslator(api).translate(req, () => {}, sig)).rejects.toThrow('translate_failed');
    stubFetch(() => new Response('half a sent'));
    await expect(new PhpTranslator(api).translate(req, () => {}, sig)).rejects.toThrow(/cut off/);
    stubFetch(() => new Response('{"error":"limit_reached"}', { status: 402 }));
    await expect(new PhpTranslator(api).translate(req, () => {}, sig)).rejects.toThrow('limit_reached');
  });
  it('sends the sentence and settings, never a prompt', async () => {
    const calls = stubFetch(() => new Response('x\x1e{"ok":true}'));
    await new PhpTranslator(api).translate(req, () => {}, new AbortController().signal);
    expect(Object.keys(JSON.parse(calls[0]!.init.body as string)).sort()).toEqual(['context', 'endOfPhrase', 'mode', 'register', 'srcLang', 'text', 'tgtLang']);
  });
});

describe('tokenSource', () => {
  it('reuses a token and shares one request between simultaneous callers', async () => {
    const calls = stubFetch(() => new Response('{"token":"T1"}'));
    const get = tokenSource(api);
    expect(await Promise.all([get(), get(), get()])).toEqual(['T1', 'T1', 'T1']);
    expect(await get()).toBe('T1');
    expect(calls).toHaveLength(1);
  });
});

describe('PhpMeter', () => {
  it('reports usage and applies the limit the server returns', async () => {
    const calls = stubFetch(() => new Response('{"dayUsd":1.5,"dayLimitUsd":2,"blocked":"daily spending limit reached"}'));
    const m = new PhpMeter(api, { dayUsd: 0, dayLimitUsd: 2, blocked: null }, false, false);
    expect(m.limitReached()).toBeNull();
    m.add({ sttSeconds: 30, ttsChars: 100, llmIn: 999 });
    m.flush();
    await new Promise((r) => setTimeout(r, 5));
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({ sttSeconds: 30, ttsChars: 100 });
    expect(m.limitReached()).toMatch(/daily/);
    expect(m.dayUsd()).toBe(1.5);
    m.stop();
  });
});

describe('WhisperHttpStt', () => {
  const pcm = (ms: number, loud: boolean) => {
    const a = new Int16Array(16 * ms);
    if (loud) for (let i = 0; i < a.length; i++) a[i] = Math.sin(i / 6) * 9000;
    return new Uint8Array(a.buffer);
  };
  it('sends one recording per utterance, cut at the pause, and returns text with the language', async () => {
    const calls = stubFetch(() => new Response('{"text":"Bonjour à tous.","language":"french"}'));
    const finals: [string, string][] = [];
    const s = new WhisperHttpStt(api).open(['fr'], { onPartial: () => {}, onFinal: (t, l) => finals.push([t, l]), onError: () => {} });
    for (let i = 0; i < 20; i++) s.write(pcm(100, true)); // 2 s of speech
    expect(calls).toHaveLength(0);
    for (let i = 0; i < 6; i++) s.write(pcm(100, false)); // a pause
    await new Promise((r) => setTimeout(r, 10));
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toContain('/api/transcribe.php');
    const body = calls[0]!.init.body as Uint8Array;
    expect(new TextDecoder().decode(body.subarray(0, 4))).toBe('RIFF');
    expect(body.length).toBe(44 + 32 * 2500); // 2.0 s speech + 0.5 s pause
    expect(finals).toEqual([['Bonjour à tous.', 'fr']]);
  });
  it('never uploads silence', async () => {
    const calls = stubFetch(() => new Response('{}'));
    const s = new WhisperHttpStt(api).open(['fr'], { onPartial: () => {}, onFinal: () => {}, onError: () => {} });
    for (let i = 0; i < 100; i++) s.write(pcm(100, false));
    await new Promise((r) => setTimeout(r, 5));
    expect(calls).toHaveLength(0);
  });
  it('cuts continuous speech (a presenter who never pauses) every few seconds, losing no audio', async () => {
    const calls = stubFetch(() => new Response('{"text":"x","language":"english"}'));
    const s = new WhisperHttpStt(api, 7).open(['en'], { onPartial: () => {}, onFinal: () => {}, onError: () => {} });
    for (let i = 0; i < 200; i++) s.write(pcm(100, true)); // 20 s without a pause
    for (let i = 0; i < 6; i++) s.write(pcm(100, false));
    await new Promise((r) => setTimeout(r, 20));
    expect(calls.length).toBeGreaterThanOrEqual(3);
    const bytes = calls.reduce((n, c) => n + (c.init.body as Uint8Array).length - 44, 0);
    expect(bytes).toBe(32 * 20500); // all 20 s of speech + the 0.5 s pause that closed it
  });
});
