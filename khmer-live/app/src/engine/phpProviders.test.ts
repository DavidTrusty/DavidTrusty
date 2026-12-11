import { afterEach, describe, expect, it, vi } from 'vitest';
import { Api, ApiError, PhpMeter, PhpTranslator, WhisperHttpStt, tokenSource } from './phpProviders';
import { FallbackTts, voicesFor } from './deviceVoice';
import { AutoGain, rms } from '../audio/pcm';
import type { TtsProvider } from '../core/providers/types';
import { voice } from '../core/testSignals';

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
    stubFetch(() => new Response('{"error":"free_exhausted","resetAt":1900000000}', { status: 402 }));
    const err = await new PhpTranslator(api).translate(req, () => {}, sig).catch((e) => e as ApiError);
    expect(err).toMatchObject({ code: 'free_exhausted', resetAt: 1900000000, status: 402 }); // the app shows when it comes back
  });
  it('sends the sentence and settings, never a prompt', async () => {
    const calls = stubFetch(() => new Response('x\x1e{"ok":true}'));
    await new PhpTranslator(api).translate(req, () => {}, new AbortController().signal);
    expect(Object.keys(JSON.parse(calls[0]!.init.body as string)).sort()).toEqual(['confidential', 'context', 'endOfPhrase', 'glossary', 'mode', 'register', 'spend', 'srcLang', 'text', 'tgtLang']);
    expect(JSON.parse(calls[0]!.init.body as string)).toMatchObject({ spend: 'free', confidential: false });
  });
});

describe('tokenSource', () => {
  it('reuses a token and shares one request between simultaneous callers', async () => {
    const calls = stubFetch(() => new Response('{"token":"T1"}'));
    const get = tokenSource(api, 'tts');
    expect(await Promise.all([get(), get(), get()])).toEqual(['T1', 'T1', 'T1']);
    expect(await get()).toBe('T1');
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({ purpose: 'tts', mode: 'free', confidential: false });
  });
});

describe('PhpMeter', () => {
  it('reports listening time always, and Azure use only while Azure is the engine', async () => {
    const calls = stubFetch(() => new Response('{"ok":true}'));
    const m = new PhpMeter(api);
    m.add({ sttSeconds: 30, ttsChars: 100, llmIn: 999 }); // free recogniser + device voice: nothing to report to Azure's allowance
    m.azureTts = true;
    m.add({ sttSeconds: 10, ttsChars: 50 });
    m.flush();
    await new Promise((r) => setTimeout(r, 5));
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({ listenSeconds: 40, azureSttSeconds: 0, azureTtsChars: 50 });
    expect(m.limitReached()).toBeNull();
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
    for (let i = 0; i < 20; i++) s.write(pcm(100, true)); // 2 s of speech (balanced pace: at least 2.5 s per recording)
    expect(calls).toHaveLength(0);
    for (let i = 0; i < 6; i++) s.write(pcm(100, false)); // a pause
    await new Promise((r) => setTimeout(r, 10));
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toContain('/api/transcribe.php');
    const body = calls[0]!.init.body as Uint8Array;
    expect(new TextDecoder().decode(body.subarray(0, 4))).toBe('RIFF');
    expect(body.length).toBe(44 + 32 * 2500); // 2.0 s speech + 0.5 s of quiet (the minimum length was not reached at the first pause)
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
    const s = new WhisperHttpStt(api, () => 'balanced').open(['en'], { onPartial: () => {}, onFinal: () => {}, onError: () => {} });
    for (let i = 0; i < 200; i++) s.write(pcm(100, true)); // 20 s without a pause
    for (let i = 0; i < 20; i++) s.write(pcm(100, false));
    await new Promise((r) => setTimeout(r, 30));
    expect(calls.length).toBeGreaterThanOrEqual(3);
    expect(calls.length).toBeLessThanOrEqual(5); // about one request per 6 s, not per sentence
    const bytes = calls.reduce((n, c) => n + (c.init.body as Uint8Array).length - 44, 0);
    // all 20 s of speech were sent, plus the short quiet that completed the last recording
    expect(bytes).toBeGreaterThanOrEqual(32 * 20000);
    expect(bytes).toBeLessThan(32 * 21500);
  });

  const reply = (text: string, language: string, remainingRequests: number | null = 1500) => new Response(JSON.stringify({ text, language, provider: 'w', remainingRequests, rpm: 20 }));
  const speak = async (s: ReturnType<WhisperHttpStt['open']>, seconds = 3) => {
    for (let i = 0; i < seconds * 10; i++) s.write(pcm(100, true));
    for (let i = 0; i < 5; i++) s.write(pcm(100, false));
    await new Promise((r) => setTimeout(r, 8));
  };

  it('delivers results in the order spoken even when a later recording is transcribed first', async () => {
    let n = 0;
    stubFetch(async () => { const mine = ++n; await new Promise((r) => setTimeout(r, mine === 1 ? 40 : 2)); return reply('part ' + mine, 'english'); });
    const finals: string[] = [];
    const s = new WhisperHttpStt(api).open(['en'], { onPartial: () => {}, onFinal: (t) => finals.push(t), onError: () => {} });
    for (let k = 0; k < 3; k++) { for (let i = 0; i < 30; i++) s.write(pcm(100, true)); for (let i = 0; i < 5; i++) s.write(pcm(100, false)); }
    await new Promise((r) => setTimeout(r, 80));
    expect(finals).toEqual(['part 1', 'part 2', 'part 3']);
  });

  it('sends the previous words as context and, once the language is clear, a language hint', async () => {
    const calls = stubFetch(() => reply('Le président a parlé.', 'french'));
    const s = new WhisperHttpStt(api).open(['fr', 'en', 'zh'], { onPartial: () => {}, onFinal: () => {}, onError: () => {} });
    for (let k = 0; k < 4; k++) await speak(s);
    const h = (i: number) => calls[i]!.init.headers as Record<string, string>;
    expect(h(0)['X-KL-Lang']).toBeUndefined(); // first recordings: let the recogniser detect the language
    expect(h(0)['X-KL-Prompt']).toBeUndefined();
    expect(atob(h(1)['X-KL-Prompt']!)).toContain('Le pr');
    expect(h(3)['X-KL-Lang']).toBe('fr');
    expect(h(3)['X-KL-Spend']).toBe('free');
    expect(h(3)['X-KL-Confidential']).toBe('0');
  });

  it('when the user says who is speaking (one possible language), the recogniser is always told', async () => {
    const calls = stubFetch(() => reply('សួស្តី', 'thai')); // a recogniser that mistakes Khmer for Thai
    const finals: string[] = [];
    const s = new WhisperHttpStt(api).open(['km'], { onPartial: () => {}, onFinal: (_t, l) => finals.push(l), onError: () => {} });
    await speak(s);
    expect((calls[0]!.init.headers as Record<string, string>)['X-KL-Lang']).toBe('km');
    expect(finals).toEqual(['km']); // and its guess is not believed
  });

  it('makes recordings longer by itself when the daily allowance runs low', async () => {
    const calls = stubFetch(() => reply('x', 'english', 100)); // only 100 requests left today
    const s = new WhisperHttpStt(api, () => 'balanced').open(['en'], { onPartial: () => {}, onFinal: () => {}, onError: () => {} });
    await speak(s, 3); // learns the allowance from the first answer
    const before = calls.length;
    for (let i = 0; i < 360; i++) s.write(pcm(100, true)); // 36 s of continuous speech
    await new Promise((r) => setTimeout(r, 20));
    expect(calls.length - before).toBe(2); // 18 s recordings instead of 6 s
  });

  it('stops with the reason when the free allowance is used up', async () => {
    stubFetch(() => new Response('{"error":"free_exhausted","resetAt":1900000000}', { status: 402 }));
    const errors: [string | undefined, number | undefined, boolean][] = [];
    const s = new WhisperHttpStt(api).open(['en'], { onPartial: () => {}, onFinal: () => {}, onError: (e, fatal) => errors.push([e.code, e.resetAt, fatal]) });
    await speak(s);
    expect(errors).toEqual([['free_exhausted', 1900000000, true]]);
  });

  it('3.6.1 (the five-minute stop): a per-minute limit or a short cooldown is waited out, never the end of the session', async () => {
    const soon = Math.floor(Date.now() / 1000) + 40;
    for (const res of [
      () => new Response(`{"error":"rate_limited","resetAt":${soon},"retryAfter":40}`, { status: 429, headers: { 'Retry-After': '40' } }),
      () => new Response(`{"error":"free_exhausted","resetAt":${soon}}`, { status: 402 }), // an older server's answer for a short wait
    ]) {
      stubFetch(res);
      const errors: [string | undefined, boolean][] = [];
      const s = new WhisperHttpStt(api).open(['en'], { onPartial: () => {}, onFinal: () => {}, onError: (e, fatal) => errors.push([e.code, fatal]) });
      for (let i = 0; i < 8; i++) await speak(s); // many refusals in a row: still not a stop (3.6.0 stopped after 6)
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.every(([, fatal]) => !fatal)).toBe(true);
    }
  });
});

describe('voices', () => {
  const engine = (name: string, fail?: () => Error | null): TtsProvider & { calls: number } => ({
    name, calls: 0,
    async synthesize(_r, onChunk) { this.calls++; const e = fail?.(); if (e) throw e; onChunk(new Uint8Array(4)); },
  });
  const ttsReq = { text: 'សួស្តី', lang: 'km', gender: 'female' as const, rate: 1, format: 'pcm' as const };

  it('when the cloud voice allowance is used up, the next permitted voice takes over and the app is told', async () => {
    let exhausted = false;
    const azure = engine('azure', () => (exhausted ? Object.assign(new Error('free_exhausted'), { code: 'free_exhausted' }) : null));
    const device = engine('device');
    const switches: (string | null)[] = [];
    const tts = new FallbackTts([azure, device], (to) => switches.push(to?.name ?? null));
    const sig = new AbortController().signal;
    await tts.synthesize(ttsReq, () => {}, sig);
    expect(tts.name).toBe('azure');
    exhausted = true;
    await tts.synthesize(ttsReq, () => {}, sig); // the same sentence is spoken by the device voice: nothing is lost
    expect(switches).toEqual(['device']);
    expect(device.calls).toBe(1);
    await tts.synthesize(ttsReq, () => {}, sig);
    expect(azure.calls).toBe(2); // not asked again
  });

  it('with no voice left it becomes subtitles-only, announced once', async () => {
    const azure = engine('azure', () => Object.assign(new Error('x'), { code: 'free_exhausted' }));
    const switches: (string | null)[] = [];
    const tts = new FallbackTts([azure], (to) => switches.push(to?.name ?? null));
    await tts.synthesize(ttsReq, () => {}, new AbortController().signal);
    await tts.synthesize(ttsReq, () => {}, new AbortController().signal);
    expect(switches).toEqual([null]);
  });

  it('a passing network error does not abandon the better voice', async () => {
    let n = 0;
    const azure = engine('azure', () => (++n === 1 ? new Error('socket closed') : null));
    const tts = new FallbackTts([azure, engine('device')], () => { throw new Error('must not switch'); });
    await expect(tts.synthesize(ttsReq, () => {}, new AbortController().signal)).rejects.toThrow('socket closed');
    await tts.synthesize(ttsReq, () => {}, new AbortController().signal);
    expect(tts.name).toBe('azure');
  });

  it('a voice engine without a voice for one language is skipped for that sentence only', async () => {
    // a phone with English but no Khmer voice: Khmer goes to the cloud voice, English may use either
    const azure = engine('azure');
    const device = engine('device', () => null);
    const noKhmer: TtsProvider & { calls: number } = { name: 'device', calls: 0, async synthesize(r, onChunk) { this.calls++; if (r.lang === 'km') throw Object.assign(new Error('this device has no km voice'), { code: 'no_voice' }); onChunk(new Uint8Array(2)); } };
    const tts = new FallbackTts([noKhmer, azure], () => { throw new Error('must not switch permanently'); });
    const sig = new AbortController().signal;
    await tts.synthesize(ttsReq, () => {}, sig);                 // Khmer: device has none -> azure, this once
    await tts.synthesize({ ...ttsReq, lang: 'fr', text: 'Bonjour' }, () => {}, sig); // French: the device voice
    expect(azure.calls).toBe(1);
    expect(noKhmer.calls).toBe(2);
    expect(tts.name).toBe('device');
    expect(device.calls).toBe(0);
  });

  it('finds Khmer device voices however the platform spells the language', () => {
    const v = (lang: string) => ({ lang, name: lang }) as SpeechSynthesisVoice;
    expect(voicesFor([v('km-KH'), v('km_KH'), v('km'), v('en-US'), v('kmr-TR'), v('ko-KR')], 'km').map((x) => x.lang)).toEqual(['km-KH', 'km_KH', 'km']);
  });

  it('AutoGain raises a quiet, distant sound without clipping and leaves silence alone', () => {
    const g = new AutoGain();
    const quiet = new Int16Array(1600); for (let i = 0; i < 1600; i++) quiet[i] = Math.sin(i / 5) * 300;
    let out: Int16Array = quiet;
    for (let i = 0; i < 80; i++) out = g.apply(quiet);
    expect(rms(out)).toBeGreaterThan(rms(quiet) * 6);
    const loud = new Int16Array(1600); for (let i = 0; i < 1600; i++) loud[i] = Math.sin(i / 5) * 28000;
    const o2 = g.apply(loud);
    expect(Math.max(...o2)).toBeLessThanOrEqual(32767);
    expect(Math.max(...o2)).toBeLessThanOrEqual(30100);
    expect(g.apply(new Int16Array(1600))).toEqual(new Int16Array(1600));
  });
});

describe('WhisperHttpStt speaker turns (3.9, SYNTHETIC voices)', () => {
  const silence = (s: number) => new Int16Array(Math.round(s * 16000));
  const feed = (st: ReturnType<WhisperHttpStt['open']>, parts: Int16Array[]) => {
    const all = new Int16Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0;
    for (const p of parts) { all.set(p, o); o += p.length; }
    const b = new Uint8Array(all.buffer);
    for (let i = 0; i < b.length; i += 3200) st.write(b.slice(i, Math.min(b.length, i + 3200)));
  };
  const run = async (turns: boolean, second: number) => {
    const calls = stubFetch(() => new Response('{"text":"x","language":"chinese"}'));
    const turnsSeen: (boolean | undefined)[] = [];
    const stt = new WhisperHttpStt(api, () => 'balanced', () => turns);
    const s = stt.open(['zh'], { onPartial: () => {}, onFinal: (_t, _l, _p, turn) => turnsSeen.push(turn), onError: () => {} });
    feed(s, [voice(110, 2), silence(0.3), voice(second, 2), silence(0.7)]);
    await new Promise((r) => setTimeout(r, 30));
    return { calls: calls.length, turnsSeen, cuts: stt.turnCuts };
  };
  it('a low voice answered quickly by a high voice is cut into two recordings, the second marked as a new turn', async () => {
    expect(await run(true, 230)).toEqual({ calls: 2, turnsSeen: [false, true], cuts: 1 });
  });
  it('without automatic voice matching nothing changes (one recording, as in 3.8)', async () => {
    expect(await run(false, 230)).toMatchObject({ calls: 1, cuts: 0 });
  });
  it('the same voice after a short gap is not cut', async () => {
    expect(await run(true, 115)).toMatchObject({ calls: 1, cuts: 0 });
  });
});
