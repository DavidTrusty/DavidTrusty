import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TtsProvider, TtsRequest } from '../core/providers/types';
import { azureRefusalKind } from '../core/providers/azure-tts';
import { classifyFailure } from '../core/netCause';
import { Api, ApiError, AzureTokens, PhpMeter } from './phpProviders';
import { fetchGeminiVoice, GeminiTts, pcmToWav, splitForVoice } from './geminiTts';
import { hasSpeech, ManagedTts, VoiceCache, voiceDiag, type VoiceSwitchEvent } from './voiceManager';
import { voiceManagerRows } from './engineDiag';
import type { VoiceProviderId } from '../core/voiceRouter';

const api = new Api(() => 'https://example.com/kl/', async () => 'tok');
afterEach(() => { vi.unstubAllGlobals(); api.ctx = { spend: 'free', confidential: false }; });

function stubFetch(fn: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit; body: Record<string, unknown> }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => { calls.push({ url, init, body: JSON.parse((init.body as string) || '{}') as Record<string, unknown> }); return fn(url, init); });
  return calls;
}
const pcmResponse = (bytes: number[] | Uint8Array, voice = 'Kore', parts?: number[][]) => new Response(
  parts ? new ReadableStream({ start(c) { for (const p of parts) c.enqueue(new Uint8Array(p)); c.close(); } }) : new Uint8Array(bytes),
  { status: 200, headers: { 'content-type': 'audio/L16; rate=24000; channels=1', 'x-kl-provider': 'gemini-tts-model', 'x-kl-voice': voice } },
);
const sig = () => new AbortController().signal;
const req = (text = 'សួស្តី', gender: 'male' | 'female' = 'female'): TtsRequest => ({ text, lang: 'km', gender, rate: 1, format: 'pcm' });

/** A fake voice provider: answers with audio, or throws what `fail` returns. */
function engine(name: string, fail?: (r: TtsRequest) => unknown) {
  const e = {
    name, calls: [] as TtsRequest[],
    async synthesize(r: TtsRequest, onChunk: (a: Uint8Array) => void, _s?: AbortSignal) {
      e.calls.push(r);
      const err = fail?.(r);
      if (err) throw err;
      onChunk(new Uint8Array([1, 2, 3, 4]));
    },
    voiceFor: (_l: string, g: string) => (g === 'male' ? 'km-KH-PisethNeural' : 'km-KH-SreymomNeural'),
  };
  return e as TtsProvider & typeof e;
}
const refusal = (status: number, body: object) => new ApiError(status, JSON.stringify(body));

function managed(engines: Partial<Record<VoiceProviderId, TtsProvider>>, o: { order?: string[]; clock?: { t: number }; confidential?: boolean; tokens?: AzureTokens; cache?: VoiceCache | null } = {}) {
  const switches: VoiceSwitchEvent[] = [];
  let none = 0;
  const meter = { chars: [] as [string, number, string][], switches: 0, refusals: [] as [string, string][],
    noteVoice(p: string, n: number, res = '') { meter.chars.push([p, n, res]); }, noteSwitch() { meter.switches++; }, refused(res: string, kind: string) { meter.refusals.push([res, kind]); } };
  const clock = o.clock ?? { t: 1_000_000 };
  const tts = new ManagedTts({
    engines, allowed: Object.keys(engines) as VoiceProviderId[], order: () => o.order ?? ['azure', 'gemini', 'device'], meter,
    confidential: o.confidential ?? false, now: () => clock.t, onSwitch: (e) => switches.push(e), onNone: () => { none++; }, azureTokens: o.tokens,
    ...(o.cache !== undefined ? { cache: o.cache } : {}),
  });
  return { tts, switches, meter, clock, none: () => none };
}

describe('4.2 voice manager (web engine)', () => {
  it('Azure quota → the same sentence is spoken by Gemini, one notice naming both and the reason; Azure comes back after the reset', async () => {
    let exhausted = false;
    const azure = engine('azure', () => (exhausted ? refusal(402, { error: 'free_exhausted', resetAt: 1_000_000 / 1000 + 3600 }) : null));
    const gemini = engine('gemini');
    const m = managed({ azure, gemini, device: engine('device') });
    await m.tts.synthesize(req('មួយ'), () => {}, sig());
    exhausted = true; m.clock.t += 1000;
    const got: Uint8Array[] = [];
    await m.tts.synthesize(req('ពីរ'), (a) => got.push(a), sig());
    expect(got.length).toBe(1); // the sentence was not lost
    expect(gemini.calls.map((c) => c.text)).toEqual(['ពីរ']);
    expect(m.switches).toEqual([expect.objectContaining({ from: 'azure', to: 'gemini', why: 'quota', until: (1_000_000 / 1000 + 3600) * 1000 })]);
    await m.tts.synthesize(req('បី'), () => {}, sig());
    expect(azure.calls.length).toBe(2); // not asked again before its reset: no background retry, no extra request
    expect(m.switches.length).toBe(1); // one notice per switch
    exhausted = false; m.clock.t = (1_000_000 / 1000 + 3600) * 1000;
    await m.tts.synthesize(req('បួន'), () => {}, sig());
    expect(m.switches[1]).toMatchObject({ from: 'gemini', to: 'azure', why: 'back' });
    expect(m.meter.switches).toBe(2);
    expect(m.meter.chars.map(([p]) => p)).toEqual(['azure', 'gemini', 'gemini', 'azure']);
  });

  it('passes the sentence\'s gender to whichever provider speaks (Smart Dubbing stays consistent)', async () => {
    const azure = engine('azure', () => new Error('Azure TTS: Connection was closed by the remote host. Error code: 1006'));
    const gemini = engine('gemini');
    const m = managed({ azure, gemini }, { order: ['azure', 'gemini'] });
    await m.tts.synthesize(req('ប្រុស', 'male'), () => {}, sig());
    expect(gemini.calls[0]!.gender).toBe('male');
  });

  it('a temporary outage rests a provider one minute; a per-minute limit waits as asked; "not set up" is off for the session', async () => {
    const gemini = engine('gemini', () => refusal(503, { error: 'provider_unavailable', cause: 'config' }));
    const azure = engine('azure', () => refusal(429, { error: 'rate_limited', retryAfter: 5 }));
    const device = engine('device');
    const m = managed({ gemini, azure, device }, { order: ['gemini', 'azure', 'device'] });
    await m.tts.synthesize(req(), () => {}, sig());
    expect(voiceDiag.states).toMatchObject({ gemini: { kind: 'off' }, azure: { kind: 'limited', until: 1_005_000 }, device: { kind: 'ready' } });
    expect(voiceDiag.active).toEqual({ provider: 'device', voice: 'device' });
    m.clock.t = 1_005_000;
    await m.tts.synthesize(req('ទៀត'), () => {}, sig());
    expect(gemini.calls.length).toBe(1); // off until the session ends
    expect(azure.calls.length).toBe(2);
    expect(voiceManagerRows(voiceDiag, 1_005_000).map((r) => r.id)).toEqual(['vmorder', 'vmstates', 'vmactive', 'vmswitches']);
    expect(voiceManagerRows(voiceDiag, 1_005_000).map((r) => r.value).join(' ')).not.toMatch(/ទៀត|សួស្តី/); // no text in Diagnostics
  });

  it('nothing can speak: the subtitles stay, this is said once, nobody is retried in a loop', async () => {
    const azure = engine('azure', () => refusal(402, { error: 'free_exhausted', resetAt: 9_999_999_999 }));
    const m = managed({ azure }, { order: ['azure'] });
    await m.tts.synthesize(req('មួយ'), () => {}, sig());
    await m.tts.synthesize(req('ពីរ'), () => {}, sig());
    expect(m.none()).toBe(1);
    expect(azure.calls.length).toBe(1);
  });

  it('no request at all for text without words (♪, [music], (applause), punctuation)', async () => {
    const azure = engine('azure');
    const m = managed({ azure });
    for (const t of ['♪ ♪', '[music]', '(applause)', '...', '♪ [ភ្លេង] ♪', '']) await m.tts.synthesize(req(t), () => {}, sig());
    expect(azure.calls.length).toBe(0);
    expect(hasSpeech('♪ សួស្តី ♪')).toBe(true);
    expect(hasSpeech('(laughs) ok')).toBe(true);
    expect(hasSpeech('[សើច]')).toBe(false);
  });

  it('the same sentence again is played from memory, without a new request; at the same time it waits for the first request', async () => {
    let open = false;
    let release: () => void = () => {};
    const slow = engine('gemini');
    const orig = slow.synthesize;
    slow.synthesize = async (r, onChunk, s) => { if (!open) await new Promise<void>((res) => { release = () => { open = true; res(); }; }); return orig(r, onChunk, s); };
    const m = managed({ gemini: slow }, { order: ['gemini'] });
    const a: Uint8Array[] = [], b: Uint8Array[] = [];
    const p1 = m.tts.synthesize(req('ដដែល'), (x) => a.push(x), sig());
    const p2 = m.tts.synthesize(req('ដដែល'), (x) => b.push(x), sig());
    await new Promise((r) => setTimeout(r, 0));
    release();
    await Promise.all([p1, p2]);
    expect(slow.calls.length).toBe(1);
    expect(b).toEqual(a);
    const c: Uint8Array[] = [];
    await m.tts.synthesize(req('ដដែល'), (x) => c.push(x), sig());
    expect(slow.calls.length).toBe(1);
    expect(c).toEqual(a);
    expect(voiceDiag.cacheHits).toBe(1);
    // another voice, rate or gender is another audio
    await m.tts.synthesize({ ...req('ដដែល'), gender: 'male' }, () => {}, sig());
    expect(slow.calls.length).toBe(2);
    m.tts.close();
    expect(m.tts.cache!.size).toBe(0); // cleared when the session ends
  });

  it('keeps nothing for a confidential session', async () => {
    const azure = engine('azure');
    const m = managed({ azure }, { confidential: true });
    await m.tts.synthesize(req('សម្ងាត់'), () => {}, sig());
    await m.tts.synthesize(req('សម្ងាត់'), () => {}, sig());
    expect(azure.calls.length).toBe(2);
    expect(m.tts.cache).toBeNull();
  });

  it('the memory is bounded: 40 sentences and 8 MB, least recently used out', () => {
    const c = new VoiceCache();
    for (let i = 0; i < 45; i++) c.set(`k${i}`, [new Uint8Array(10)]);
    expect(c.size).toBe(40);
    expect(c.get('k0')).toBeNull();
    expect(c.get('k5')).not.toBeNull();
    c.set('big', [new Uint8Array(8 * 1024 * 1024 - 300)]);
    expect(c.totalBytes).toBeLessThanOrEqual(8 * 1024 * 1024);
    expect(c.get('big')).not.toBeNull();
    c.set('huge', [new Uint8Array(9 * 1024 * 1024)]); // larger than the whole memory: not kept
    expect(c.get('huge')).toBeNull();
  });

  it('a device voice without Khmer is skipped for that sentence, not switched off', async () => {
    const device = engine('device', () => Object.assign(new Error('this device has no km voice'), { code: 'no_voice' }));
    const m = managed({ device }, { order: ['device'] });
    await m.tts.synthesize(req(), () => {}, sig());
    expect(voiceDiag.states.device?.kind).toBe('ready');
  });
});

describe('4.2 Azure with several resources (web)', () => {
  it('remembers res, reports usage with azureRes; an Azure refusal is reported, the next token avoids it, the sentence is retried once', async () => {
    let n = 0;
    const calls = stubFetch((url) => {
      if (url.endsWith('token.php')) { n++; return new Response(JSON.stringify({ token: `T${n}`, region: n === 1 ? 'eastasia' : 'southeastasia', expiresIn: 600, res: n === 1 ? 'az-primary' : 'az-second', resName: n === 1 ? 'primary' : 'second', plan: 'F0' })); }
      return new Response('{"ok":true}');
    });
    const tokens = new AzureTokens(api, 'tts', 'westeurope');
    const meter = new PhpMeter(api);
    let first = true;
    const azure = {
      name: 'azure', retired: 0, retire() { azure.retired++; },
      voiceFor: () => 'km-KH-SreymomNeural',
      async synthesize(_r: TtsRequest, onChunk: (a: Uint8Array) => void) {
        const tok = await tokens.token();
        if (first) { first = false; throw new Error('Azure TTS: Quota exceeded (403)'); }
        expect(tok).toBe('T2');
        onChunk(new Uint8Array([1, 2]));
      },
    };
    const tts = new ManagedTts({ engines: { azure }, allowed: ['azure'], order: () => ['azure'], azureTokens: tokens, meter, confidential: false });
    await tts.synthesize(req('សួស្តី'), () => {}, sig());
    await new Promise((r) => setTimeout(r, 0));
    expect(tokens.region).toBe('southeastasia');
    expect(azure.retired).toBe(1);
    const tokenBodies = calls.filter((c) => c.url.endsWith('token.php')).map((c) => c.body);
    expect(tokenBodies[0]).toEqual({ purpose: 'tts', mode: 'free', confidential: false });
    expect(tokenBodies[1]).toEqual({ purpose: 'tts', mode: 'free', confidential: false, avoid: 'az-primary' });
    const refused = calls.find((c) => c.url.endsWith('usage.php') && c.body.azureRefused);
    expect(refused!.body.azureRefused).toEqual({ res: 'az-primary', kind: 'quota', use: 'tts' });
    meter.stop();
    await new Promise((r) => setTimeout(r, 0));
    const usage = calls.filter((c) => c.url.endsWith('usage.php') && !c.body.azureRefused).at(-1)!;
    expect(usage.body).toMatchObject({ azureTtsChars: 6, azureRes: 'az-second', voiceChars: { azure: 6, gemini: 0, local: 0, device: 0 } });
  });

  it('when token.php itself refuses (402 / 429 / 503), the azure provider leaves ready', async () => {
    stubFetch(() => new Response(JSON.stringify({ error: 'free_exhausted', resetAt: 1_900_000_000 }), { status: 402 }));
    const tokens = new AzureTokens(api, 'tts');
    const azure = { name: 'azure', async synthesize() { await tokens.token(); } };
    const device = engine('device');
    const tts = new ManagedTts({ engines: { azure, device }, allowed: ['azure', 'device'], order: () => ['azure', 'device'], azureTokens: tokens, confidential: false });
    await tts.synthesize(req(), () => {}, sig());
    expect(voiceDiag.states.azure).toEqual({ kind: 'exhausted', until: 1_900_000_000_000 });
    expect(device.calls.length).toBe(1);
  });

  it('classifies Azure refusals: quota, 429 rate, 401/403 auth, anything else error', () => {
    expect(azureRefusalKind(new Error('Azure TTS: Quota exceeded'))).toBe('quota');
    expect(azureRefusalKind(new Error('Azure TTS: WebSocket upgrade failed: Too many requests (429)'))).toBe('rate');
    expect(azureRefusalKind(new Error('Azure TTS: WebSocket upgrade failed: Authentication error (401)'))).toBe('auth');
    expect(azureRefusalKind(new Error('Azure TTS: Connection was closed by the remote host. Error code: 1006'))).toBe('error');
  });

  it('the meter reports per-provider characters and switches; an older report keeps its exact shape', async () => {
    const calls = stubFetch(() => new Response('{"ok":true}'));
    const m = new PhpMeter(api);
    m.noteVoice('gemini', 40); m.noteVoice('device', 5); m.noteSwitch();
    m.stop();
    await new Promise((r) => setTimeout(r, 0));
    expect(calls[0]!.body).toEqual({ listenSeconds: 0, azureSttSeconds: 0, azureTtsChars: 0, voiceChars: { azure: 0, gemini: 40, local: 0, device: 5 }, voiceSwitches: 1 });
  });

  it('Azure characters from two resources are reported separately', async () => {
    const calls = stubFetch(() => new Response('{"ok":true}'));
    const m = new PhpMeter(api);
    m.noteVoice('azure', 10, 'az-a'); m.noteVoice('azure', 7, 'az-b');
    m.stop();
    await new Promise((r) => setTimeout(r, 0));
    expect(calls.map((c) => [c.body.azureRes, c.body.azureTtsChars])).toEqual([['az-a', 10], ['az-b', 7]]);
  });
});

describe('4.2 Gemini voice (voice.php)', () => {
  it('sends the sentence, the chosen preset and the kind; streams even-length PCM; reports what really spoke', async () => {
    const calls = stubFetch(() => pcmResponse([], 'Charon', [[1, 2, 3], [4, 5], [6]]));
    const g = new GeminiTts(api, 'tv', () => ({ male: 'Charon', female: '' }));
    const out: number[][] = [];
    await g.synthesize({ ...req('សួស្តី', 'male'), rate: 1.1 }, (a) => out.push([...a]), sig());
    expect(calls[0]!.url).toBe('https://example.com/kl/api/voice.php');
    expect(calls[0]!.body).toMatchObject({ text: 'សួស្តី', voice: 'Charon', kind: 'tv', rate: 1.1, confidential: false });
    expect(out.flat()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(out.every((p) => p.length % 2 === 0)).toBe(true);
    expect(g.last).toEqual({ provider: 'gemini-tts-model', voice: 'Charon' });
    // no preset chosen for female: the server's own female setting
    stubFetch(() => pcmResponse([0, 0]));
    expect(g.voiceFor('female')).toBe('female');
  });

  it('refusals are JSON and classified like every other failure', async () => {
    stubFetch(() => new Response(JSON.stringify({ error: 'free_exhausted', resetAt: 1_900_000_000 }), { status: 402 }));
    const g = new GeminiTts(api, 'tv');
    const e1 = await g.synthesize(req(), () => {}, sig()).catch((e) => e);
    expect(classifyFailure(e1)).toBe('quota');
    stubFetch(() => new Response(JSON.stringify({ error: 'provider_unavailable', cause: 'config' }), { status: 503 }));
    expect(classifyFailure(await g.synthesize(req(), () => {}, sig()).catch((e) => e))).toBe('config');
    stubFetch(() => new Response(JSON.stringify({ error: 'not_approved' }), { status: 403 }));
    expect(classifyFailure(await g.synthesize(req(), () => {}, sig()).catch((e) => e))).toBe('not_approved');
    stubFetch(() => new Response('<html>portal</html>', { status: 200, headers: { 'content-type': 'text/html' } }));
    expect(classifyFailure(await g.synthesize(req(), () => {}, sig()).catch((e) => e))).toBe('server');
  });

  it('never for a confidential session: refused before anything is sent', async () => {
    const calls = stubFetch(() => pcmResponse([0, 0]));
    api.ctx = { spend: 'free', confidential: true };
    const e = await new GeminiTts(api, 'tv').synthesize(req(), () => {}, sig()).catch((x) => x);
    expect(classifyFailure(e)).toBe('not_approved');
    expect(calls.length).toBe(0);
  });

  it('data saver: one WAV per sentence (decoded and levelled like other encoded sentences)', async () => {
    stubFetch(() => pcmResponse([1, 0, 2, 0]));
    const out: Uint8Array[] = [];
    await new GeminiTts(api, 'tv').synthesize({ ...req(), format: 'mp3' }, (a) => out.push(a), sig());
    expect(out.length).toBe(1);
    expect(new TextDecoder().decode(out[0]!.subarray(0, 4))).toBe('RIFF');
    expect(out[0]!.length).toBe(48);
    expect(pcmToWav(new Uint8Array(2)).length).toBe(46);
  });

  it('a long sentence is spoken in pieces of at most 500 characters, nothing cut off', async () => {
    const long = Array.from({ length: 30 }, (_, i) => `ប្រយោគទី ${i} មានពាក្យច្រើន។`).join(' ');
    const parts = splitForVoice(long, 480);
    expect(parts.every((p) => p.length <= 480)).toBe(true);
    expect(parts.join(' ').replace(/\s+/g, '')).toBe(long.replace(/\s+/g, ''));
    const calls = stubFetch(() => pcmResponse([0, 0]));
    await new GeminiTts(api, 'tv').synthesize(req(long), () => {}, sig());
    expect(calls.length).toBe(parts.length);
  });

  it('preview requests use kind "preview"', async () => {
    const calls = stubFetch(() => pcmResponse([0, 0], 'Aoede'));
    const r = await fetchGeminiVoice(api, { text: 'x', voice: 'Aoede', kind: 'preview' }, () => {}, sig());
    expect(calls[0]!.body).toMatchObject({ kind: 'preview', voice: 'Aoede' });
    expect(r.voice).toBe('Aoede');
  });
});
