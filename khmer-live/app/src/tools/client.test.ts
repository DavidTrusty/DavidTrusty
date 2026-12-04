import { afterEach, describe, expect, it, vi } from 'vitest';
import { Api, PhpTranslator } from '../engine/phpProviders';
import { errorKey, scopedApi, summarizeText, textTranslate, transcribeWav, visionTranslate } from './client';
import { encodeWav } from './audio';

const api = new Api(() => 'https://example.com/kl/', async () => 'tok');
afterEach(() => vi.unstubAllGlobals());
function stubFetch(fn: (url: string, init: RequestInit) => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => { calls.push({ url, init }); return fn(url, init); });
  return calls;
}
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

describe('tool client', () => {
  it('vision: posts the image with spend/confidential and keeps only the fixed shape', async () => {
    const calls = stubFetch(() => json({ blocks: [{ text: 'A', lang: 'en', box: [1] }, { nope: 1 }], translation: 'ក', srcLang: 'en', uncertain: 0, provider: 'p', secret: 'x' }));
    const r = await visionTranslate(api, { image: 'data:image/jpeg;base64,AAAA', register: 'formal', glossary: 'g', spend: 'free', confidential: true });
    expect(r).toEqual({ blocks: [{ text: 'A', lang: 'en' }], translation: 'ក', srcLang: 'en', uncertain: false, provider: 'p' });
    expect(calls[0]!.url).toBe('https://example.com/kl/api/vision.php');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ image: 'data:image/jpeg;base64,AAAA', task: 'translate', tgtLang: 'km', register: 'formal', glossary: 'g', spend: 'free', confidential: true });
    expect((calls[0]!.init.headers as Record<string, string>)['X-KL-Token']).toBe('tok');
  });

  it('text: posts to text.php; refusals become error keys with the reset time', async () => {
    stubFetch(() => json({ error: 'free_exhausted', resetAt: 1900000000 }, 402));
    const e = await textTranslate(api, { text: 'hi', srcLang: 'auto', tgtLang: 'km', register: 'everyday', explain: true, glossary: '', spend: 'free', confidential: false }).catch((x) => x);
    expect(errorKey(e)).toBe('free_exhausted');
    expect(e.resetAt).toBe(1900000000);
    expect(errorKey(new TypeError('Failed to fetch'))).toBe('network');
    expect(errorKey({ code: 'no_vision_provider' })).toBe('no_vision_provider');
    expect(errorKey(new Error('weird'))).toBe('failed');
  });

  it('transcribe: sends the WAV with spend, confidential, language and base64 context prompt', async () => {
    const calls = stubFetch(() => json({ text: 'Bonjour', language: 'french', provider: 'w' }));
    const wav = encodeWav(new Uint8Array(3200));
    const r = await transcribeWav(api, { spend: 'free', confidential: true }, wav, 'Élysée', 'fr');
    expect(r).toEqual({ text: 'Bonjour', language: 'french' });
    const h = calls[0]!.init.headers as Record<string, string>;
    expect(calls[0]!.url).toBe('https://example.com/kl/api/transcribe.php');
    expect(h).toMatchObject({ 'Content-Type': 'audio/wav', 'X-KL-Spend': 'free', 'X-KL-Confidential': '1', 'X-KL-Lang': 'fr' });
    expect(new TextDecoder().decode(Uint8Array.from(atob(h['X-KL-Prompt']!), (c) => c.charCodeAt(0)))).toBe('Élysée');
    await transcribeWav(api, { spend: 'free', confidential: false }, wav, '', 'auto');
    const h2 = calls[1]!.init.headers as Record<string, string>;
    expect(h2['X-KL-Lang']).toBeUndefined(); expect(h2['X-KL-Prompt']).toBeUndefined(); expect(h2['X-KL-Confidential']).toBe('0');
  });

  it('summary: stage notes, only summary and key points are used', async () => {
    const calls = stubFetch(() => json({ minutes: { summary: 'S', keyPoints: ['a', 3, 'b'], decisions: ['ignored'] }, provider: 'p' }));
    expect(await summarizeText(api, { spend: 'free', confidential: false }, 'transcript', 'g')).toEqual({ summary: 'S', keyPoints: ['a', 'b'], provider: 'p' });
    expect(JSON.parse(String(calls[0]!.init.body))).toMatchObject({ stage: 'notes', text: 'transcript', spend: 'free', confidential: false, glossary: 'g' });
  });

  it('scopedApi gives PhpTranslator the tool\'s context without changing the shared Api', async () => {
    api.ctx = { spend: 'premium', confidential: false };
    const calls = stubFetch(() => new Response('ក\x1e{"ok":true}'));
    const t = new PhpTranslator(scopedApi(api, { spend: 'free', confidential: true }));
    await t.translate({ text: 'x', srcLang: 'fr', tgtLang: 'km', mode: 'meeting', register: 'formal', context: [], endOfPhrase: true, glossary: '' }, () => undefined, new AbortController().signal);
    expect(JSON.parse(String(calls[0]!.init.body))).toMatchObject({ spend: 'free', confidential: true, mode: 'meeting' });
    expect(api.ctx).toEqual({ spend: 'premium', confidential: false });
  });
});
