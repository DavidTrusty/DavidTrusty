import { afterEach, describe, expect, it, vi } from 'vitest';
import { strings } from '../i18n';
import { Api } from '../engine/phpProviders';
import { fromNative, geminiReason, moveProvider, playWebPreview, spokenText, unavailableText, voiceRows, type VoiceOffer } from './compare';
import { SAMPLE_CATEGORIES, samplesOf, VOICE_SAMPLES } from './samples';

const en = strings.en, km = strings.km;
const api = new Api(() => 'https://example.com/kl/', async () => 'tok');
afterEach(() => vi.unstubAllGlobals());

describe('4.2 Compare voices: samples', () => {
  it('eight sentences, two of each kind, exactly the owner\'s text', () => {
    expect(VOICE_SAMPLES.length).toBe(8);
    for (const c of SAMPLE_CATEGORIES) expect(samplesOf(c).length).toBe(2);
    expect(VOICE_SAMPLES.map((s) => s.text)).toEqual([
      'សួស្តី តើអ្នកសុខសប្បាយជាទេ?', 'ថ្ងៃនេះ ខ្ញុំនឹងទៅផ្សារជាមួយកូនស្រីរបស់ខ្ញុំ។',
      'រដ្ឋាភិបាលបានប្រកាសថា ផ្លូវជាតិលេខ៥ នឹងត្រូវបើកឡើងវិញនៅសប្តាហ៍ក្រោយ។', 'អាកាសធាតុនៅរាជធានីភ្នំពេញថ្ងៃស្អែក នឹងមានភ្លៀងធ្លាក់នៅពេលរសៀល។',
      'ចាំខ្ញុំបន្តិច! កុំទៅចោលខ្ញុំអី!', 'ខ្ញុំមិនដែលភ្លេចអ្នកទេ ទោះបីជាយើងនៅឆ្ងាយពីគ្នាក៏ដោយ។',
      'សូមគោរពជូនចំពោះឯកឧត្តម លោកជំទាវ និងភ្ញៀវកិត្តិយសទាំងអស់។', 'កិច្ចប្រជុំនេះនឹងពិភាក្សាអំពីការអភិវឌ្ឍវិស័យអប់រំនៅកម្ពុជា។',
    ]);
    expect(new Set(VOICE_SAMPLES.map((s) => s.id)).size).toBe(8);
  });
});

describe('4.2 Compare voices: rows and reasons', () => {
  const offer: VoiceOffer = { tts: ['azure', 'gemini', 'device'], azure: { region: 'x', voiceFemale: 'km-KH-SreymomNeural', voiceMale: 'km-KH-PisethNeural' }, gemini: { available: true, reason: 'ok', voices: ['Kore', 'Charon', 'bad name!'] } };
  it('Azure male and female, each Gemini preset the server offers, the phone', () => {
    expect(voiceRows(offer).map((r) => r.id)).toEqual(['azure-male', 'azure-female', 'gemini-Kore', 'gemini-Charon', 'device']);
    expect(voiceRows({ ...offer, gemini: { available: false, reason: 'off' } }).map((r) => r.id)).toEqual(['azure-male', 'azure-female', 'device']);
  });
  it('says why a voice is unavailable, with the time it comes back', () => {
    const at = new Date(2026, 11, 18, 23, 5).getTime();
    expect(unavailableText({ cause: 'quota', untilMs: at }, en)).toMatch(/used up until .*23:05/);
    expect(unavailableText({ cause: 'config' }, en)).toBe(en.cmp_whySetup);
    expect(unavailableText({ cause: 'offline' }, en)).toBe('needs internet');
    expect(unavailableText({ cause: 'offline' }, km)).toBe(km.cmp_whyOffline);
    expect(geminiReason({ available: false, reason: 'billing_unconfirmed' }, en)).toBe(en.cmp_whySetup);
    expect(geminiReason({ available: false, reason: 'media_only' }, en)).toBe(en.cmp_whyNotApproved);
  });
  it('names the provider and voice that really spoke, and who played it', () => {
    expect(spokenText({ ok: true, provider: 'gemini', voiceName: 'Kore', by: 'website' }, en)).toBe('Really spoken by: Gemini · Kore — played by the website');
    expect(spokenText({ ok: true, provider: 'azure', voiceName: 'km-KH-PisethNeural', by: 'app' }, en)).toContain('played by the app');
  });
  it('the Android app\'s answer is taken as it is; no answer is a failure, never another voice', () => {
    expect(fromNative({ id: 'v1', ok: true, provider: 'gemini', voiceName: 'Charon' }, 'gemini')).toEqual({ ok: true, provider: 'gemini', voiceName: 'Charon', by: 'app' });
    expect(fromNative({ id: 'v1', ok: false, provider: 'azure', voiceName: '', error: { cause: 'quota', untilMs: 5 } }, 'azure').error).toEqual({ cause: 'quota', untilMs: 5 });
    expect(fromNative(null, 'device')).toMatchObject({ ok: false, error: { cause: 'unknown' } });
  });
  it('moves a provider up or down', () => {
    expect(moveProvider(['azure', 'gemini', 'device'], 'gemini', -1)).toEqual(['gemini', 'azure', 'device']);
    expect(moveProvider(['azure', 'gemini', 'device'], 'azure', -1)).toEqual(['azure', 'gemini', 'device']);
  });
});

describe('4.2 Compare voices: website previews', () => {
  const offer: VoiceOffer = { tts: ['gemini'], azure: null, gemini: { available: true, reason: 'ok', voices: ['Kore'] } };
  it('Gemini: kind "preview", the preset; reports the voice from X-KL-Voice', async () => {
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => { bodies.push(JSON.parse(init.body as string)); return new Response(new Uint8Array([0, 0, 1, 0]), { headers: { 'content-type': 'audio/L16; rate=24000', 'x-kl-voice': 'Kore', 'x-kl-provider': 'm1' } }); });
    const played: number[] = [];
    const r = await playWebPreview({ id: 'gemini-Kore', kind: 'gemini', voice: 'Kore' }, 'សួស្តី', { api, offer, loadSdk: async () => { throw new Error('no'); }, offline: () => false, playPcm: async (p) => { played.push(p.length); return true; } }, new AbortController().signal);
    expect(bodies[0]).toMatchObject({ kind: 'preview', voice: 'Kore', text: 'សួស្តី', confidential: false });
    expect(r).toEqual({ ok: true, provider: 'gemini', voiceName: 'Kore (m1)', by: 'website' });
    expect(played).toEqual([4]);
  });
  it('an unavailable voice says why and plays nothing else', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: 'free_exhausted', resetAt: 1_900_000_000 }), { status: 402 }));
    const played: number[] = [];
    const r = await playWebPreview({ id: 'gemini-Kore', kind: 'gemini', voice: 'Kore' }, 'x', { api, offer, loadSdk: async () => { throw new Error('no'); }, offline: () => false, playPcm: async (p) => { played.push(p.length); return true; } }, new AbortController().signal);
    expect(r).toMatchObject({ ok: false, provider: 'gemini', error: { cause: 'quota', untilMs: 1_900_000_000_000 } });
    expect(played).toEqual([]);
    const off = await playWebPreview({ id: 'azure-male', kind: 'azure', voice: 'male' }, 'x', { api, offer, loadSdk: async () => { throw new Error('no'); }, offline: () => true, playPcm: async () => true }, new AbortController().signal);
    expect(off.error).toEqual({ cause: 'offline' });
  });
});
