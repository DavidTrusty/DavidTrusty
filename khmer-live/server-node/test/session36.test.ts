import { describe, expect, it } from 'vitest';
import type { ServerMsg } from '../../app/src/core/protocol';
import { buildSsml } from '../../app/src/core/providers/azure-tts';
import { harness, tone, until, voiceLike } from './helpers.ts';

type Dub = Extract<ServerMsg, { t: 'dub' }>;
const dubs = (h: ReturnType<typeof harness>) => h.json.filter((m): m is Dub => m.t === 'dub');

// 3.6 Smart Dubbing in the Standard engine. Fake providers and SYNTHETIC voice-like sound; no real service, no person.
describe('Session 3.6 — Smart Dubbing (Standard engine)', () => {
  it('a low voice is spoken by the male Khmer voice, a high voice by the female one, and each speaker keeps their voice', async () => {
    const h = harness({ settings: { mode: 'tv', voice: 'female', voiceMatch: 'auto' } });
    const say = async (text: string, hz: number) => { const n = h.ttsCalls.length; h.stt.cb!.onFinal(text, 'zh', voiceLike(hz, 2.5)); await until(() => h.ttsCalls.length > n); };
    await say('First sentence of the man.', 112);
    await say('The woman answers him.', 218);
    await say('The man speaks again.', 110);
    await say('A second man with a deeper voice.', 88);
    await say('The woman once more.', 221);
    expect(h.ttsCalls.map((c) => c.gender)).toEqual(['male', 'female', 'male', 'male', 'female']);
    expect(h.ttsCalls.map((c) => c.pitchPct)).toEqual([0, 0, 0, -6, 0]); // the second man: the same voice, slightly lower
    const d = dubs(h);
    expect(d.map((x) => x.speaker)).toEqual([1, 2, 1, 3, 2]);
    expect(d.every((x) => x.auto && x.matched && x.confidence! > 0.4 && x.analysisMs < 400)).toBe(true);
    expect(d.at(-1)).toMatchObject({ speakers: 3, switches: 4 });
    // the translation itself is untouched: one request per sentence, no extra AI call for the voice
    expect(h.translateCalls.length).toBe(5);
    h.session.close();
  });

  it('music, a tone or silence never changes the voice; before any clear speaker the saved voice is used and reported as fallback', async () => {
    const h = harness({ settings: { mode: 'tv', voice: 'male', voiceMatch: 'auto' } });
    const say = async (text: string, pcm: Uint8Array) => { const n = h.ttsCalls.length; h.stt.cb!.onFinal(text, 'en', pcm); await until(() => h.ttsCalls.length > n); };
    await say('Words over a held note.', tone(3000));
    expect(h.ttsCalls[0]!.gender).toBe('male'); expect(dubs(h)[0]).toMatchObject({ matched: false, speaker: 0, reason: 'steady_tone', confidence: null });
    await say('A woman speaks clearly.', voiceLike(215, 2.5));
    await say('Then the music swells.', tone(3000));
    await say('And silence.', new Uint8Array(32000));
    expect(h.ttsCalls.slice(1).map((c) => c.gender)).toEqual(['female', 'female', 'female']);
    expect(dubs(h).slice(2).every((x) => x.held && x.speaker === 1)).toBe(true);
    expect(dubs(h).at(-1)!.switches).toBe(0);
    h.session.close();
  });

  it('fixed choices and the modes that must not use it: Male / Female always that voice; meetings and conversations never matched', async () => {
    for (const [settings, want] of [
      [{ mode: 'tv', voice: 'female', voiceMatch: 'male' }, 'male'], [{ mode: 'tv', voice: 'male', voiceMatch: 'female' }, 'female'],
      [{ mode: 'tv', voice: 'male' }, 'male'],                                      // no choice (an app older than 3.6): as before
      [{ mode: 'meeting', voice: 'female', voiceMatch: 'auto', confidential: false }, 'female'],
    ] as const) {
      const h = harness({ settings: settings as never });
      h.stt.cb!.onFinal('A deep voice says this.', 'en', voiceLike(95, 2.5));
      await until(() => h.ttsCalls.length === 1);
      expect(h.ttsCalls[0], JSON.stringify(settings)).toMatchObject({ gender: want, pitchPct: 0 });
      expect(dubs(h).every((x) => !x.auto && !x.matched)).toBe(true);
      h.session.close();
    }
  });

  it('"Original voice style" with the Standard engine is Smart Dubbing (it cannot imitate a voice), and a recogniser without recordings uses the sound heard', async () => {
    const h = harness({ settings: { mode: 'tv', voice: 'female', voiceMatch: 'original' } });
    h.session.onAudio(voiceLike(105, 2.5));               // streaming recogniser: the audio passes through the session
    h.stt.cb!.onFinal('Heard from the stream.', 'fr');    // …and the text arrives without a recording
    await until(() => h.ttsCalls.length === 1);
    expect(h.ttsCalls[0]!.gender).toBe('male'); expect(dubs(h)[0]).toMatchObject({ auto: true, matched: true, speaker: 1 });
    // switching to a fixed voice in the middle takes effect with the next sentence
    h.session.onMessage({ t: 'config', voiceMatch: 'female', voice: 'female' });
    h.stt.cb!.onFinal('After the change.', 'fr', voiceLike(105, 2.5));
    await until(() => h.ttsCalls.length === 2);
    expect(h.ttsCalls[1]!.gender).toBe('female');
    h.session.close();
  });

  it('the pitch variant is documented SSML and never leaves a safe range', () => {
    expect(buildSsml('សួស្តី', 'km-KH-PisethNeural', 'km-KH', 1, -6)).toContain('<prosody pitch="-6%">');
    expect(buildSsml('សួស្តី', 'km-KH-PisethNeural', 'km-KH', 1.15, 6)).toContain('<prosody rate="+15%" pitch="+6%">');
    expect(buildSsml('សួស្តី', 'km-KH-SreymomNeural', 'km-KH', 1, 0)).not.toContain('prosody');
    expect(buildSsml('សួស្តី', 'km-KH-SreymomNeural', 'km-KH', 1, 80)).toContain('pitch="+12%"');
  });
});
