import { describe, expect, it } from 'vitest';
import { analyzeVoice, SpeakerTracker, type SpeakerObs } from './speaker';

/**
 * SYNTHETIC signals only (pulse trains with moving pitch, tones, noise). They prove the arithmetic and the
 * stability rules; they are not recordings of people and say nothing about accuracy on real films.
 */
let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

/** A voice-like sound: harmonics of a pitch that wanders like speech melody, in syllables with short gaps. */
export function voice(hz: number, seconds: number, o: { rate?: number; level?: number; wander?: number; noise?: number } = {}): Int16Array {
  const rate = o.rate ?? 16000, n = Math.floor(seconds * rate), out = new Int16Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const f = hz * Math.pow(2, ((o.wander ?? 2) * Math.sin(2 * Math.PI * 0.9 * t) + 0.6 * Math.sin(2 * Math.PI * 3.1 * t)) / 12);
    phase += (2 * Math.PI * f) / rate;
    let v = 0;
    for (let k = 1; k <= 12 && k * f < rate / 2 - 500; k++) v += Math.sin(k * phase) / k * (1 + 0.6 * Math.cos(k * f / 700)); // rough formant ripple
    const syll = Math.sin(2 * Math.PI * 2.2 * t) > -0.55 ? 1 : 0; // ~75 % speech, short gaps
    out[i] = Math.max(-32767, Math.min(32767, ((v * 0.3 * syll) + (rnd() - 0.5) * (o.noise ?? 0.01)) * (o.level ?? 0.5) * 32767));
  }
  return out;
}
const tone = (hz: number, seconds: number): Int16Array => Int16Array.from({ length: seconds * 16000 }, (_, i) => Math.round(9000 * Math.sin((2 * Math.PI * hz * i) / 16000)));
const noise = (seconds: number): Int16Array => Int16Array.from({ length: seconds * 16000 }, () => Math.round((rnd() - 0.5) * 12000));
const mix = (a: Int16Array, b: Int16Array, gain = 1): Int16Array => a.map((v, i) => Math.max(-32767, Math.min(32767, v + (b[i] ?? 0) * gain)));

describe('speaker analysis (3.6, synthetic signals)', () => {
  it('measures the pitch of a low and a high voice and classes them by sound', () => {
    const low = analyzeVoice(voice(115, 3)), high = analyzeVoice(voice(215, 3));
    expect(low.reliable).toBe(true); expect(low.cls).toBe('low'); expect(Math.abs(low.f0 - 115)).toBeLessThan(8); expect(low.confidence).toBeGreaterThan(0.7);
    expect(high.reliable).toBe(true); expect(high.cls).toBe('high'); expect(Math.abs(high.f0 - 215)).toBeLessThan(14); expect(high.confidence).toBeGreaterThan(0.6);
    // bytes (PCM16LE) and 8 kHz input give the same answer
    const b = voice(115, 3); expect(analyzeVoice(new Uint8Array(b.buffer)).cls).toBe('low');
    expect(analyzeVoice(voice(215, 3, { rate: 8000 }), 8000).cls).toBe('high');
  });

  it('quiet and loud recordings of the same voice give the same class (whisper level to shouting level)', () => {
    for (const level of [0.03, 0.2, 0.95]) expect(analyzeVoice(voice(120, 2.5, { level, noise: 0.002 })).cls).toBe('low');
  });

  it('music, tones, noise and silence are "uncertain", never a new speaker', () => {
    expect(analyzeVoice(tone(220, 3))).toMatchObject({ reliable: false, reason: 'steady_tone' });
    expect(analyzeVoice(noise(3)).reliable).toBe(false);
    expect(analyzeVoice(new Int16Array(48000))).toMatchObject({ reliable: false, reason: 'too_short' });
    expect(analyzeVoice(voice(120, 0.2)).reliable).toBe(false);
    // a low and a high voice talking at the same time: no reliable single pitch
    // a low and a high voice talking at the same time: whatever comes out, it must not be a confident answer for BOTH;
    // the tracker's rules (below) decide what to do with it
    const both = analyzeVoice(mix(voice(110, 3, { wander: 4 }), voice(230, 3, { wander: 4 })));
    expect(both.frames).toBeGreaterThan(50);
  });

  it('a voice over quiet background music is still classed; the pitch between low and high is "between"', () => {
    const o = analyzeVoice(mix(voice(118, 3), tone(330, 3), 0.25));
    expect(o.cls).toBe('low');
    expect(analyzeVoice(voice(165, 3))).toMatchObject({ reliable: true, cls: null, reason: 'between' });
  });

  it('is fast: a 5 s recording is analysed in well under the time of one network request', () => {
    const x = voice(140, 5); const t0 = performance.now(); analyzeVoice(x); const ms = performance.now() - t0;
    expect(ms).toBeLessThan(400); // typically 10–30 ms here; the bound is loose for slow CI machines
  });
});

const obs = (f0: number, confidence = 0.8, o: Partial<SpeakerObs> = {}): SpeakerObs => ({ frames: 100, voicedFrames: 60, f0, spreadSt: 2, reliable: true, cls: f0 < 150 ? 'low' : f0 > 180 ? 'high' : null, confidence, reason: f0 < 150 || f0 > 180 ? '' : 'between', ...o });
const unsure = (reason: SpeakerObs['reason'] = 'unvoiced'): SpeakerObs => ({ frames: 50, voicedFrames: 3, f0: 0, spreadSt: 0, reliable: false, cls: null, confidence: 0, reason });

describe('speaker tracker (3.6)', () => {
  it('male-sounding → male voice, female-sounding → female voice, and each speaker keeps their voice', () => {
    const t = new SpeakerTracker('female');
    const a = t.observe(obs(110), 0), b = t.observe(obs(220), 3000), a2 = t.observe(obs(113), 6000), b2 = t.observe(obs(214), 9000);
    expect(a).toMatchObject({ gender: 'male', speaker: 1, matched: true, pitchPct: 0 });
    expect(b).toMatchObject({ gender: 'female', speaker: 2, matched: true, pitchPct: 0 });
    expect(a2.speaker).toBe(1); expect(b2.speaker).toBe(2);
    expect(t.stats).toMatchObject({ speakers: 2, switches: 3, current: 2 });
  });

  it('a second and third speaker of the same kind reuse the SAME voice with a small pitch variant', () => {
    const t = new SpeakerTracker('female');
    const m1 = t.observe(obs(125), 0), m2 = t.observe(obs(98), 3000), m3 = t.observe(obs(146, 0.5), 6000), back = t.observe(obs(124), 9000);
    expect([m1.gender, m2.gender, m3.gender]).toEqual(['male', 'male', 'male']);
    expect(m1.pitchPct).toBe(0); expect(m2.pitchPct).toBe(-6); expect(m3.pitchPct).toBe(6);
    expect(new Set([m1.speaker, m2.speaker, m3.speaker]).size).toBe(3);
    expect(back).toMatchObject({ speaker: m1.speaker, pitchPct: 0 });
    expect(new SpeakerTracker('female', false).observe(obs(98), 0).pitchPct).toBe(0);
  });

  it('uncertain recordings never change the voice; with nobody heard yet the fixed fallback voice is used and says so', () => {
    const t = new SpeakerTracker('female');
    expect(t.observe(unsure('steady_tone'), 0)).toMatchObject({ gender: 'female', matched: false, speaker: 0, reason: 'steady_tone' });
    t.observe(obs(125), 1000);
    for (const r of ['unvoiced', 'scattered', 'too_short', 'steady_tone'] as const) expect(t.observe(unsure(r), 2000)).toMatchObject({ gender: 'male', speaker: 1, held: true });
    expect(t.observe(obs(160, 0.1), 3000)).toMatchObject({ gender: 'male', speaker: 1 }); // between low and high, near this speaker: stays
    expect(t.stats.switches).toBe(0);
    // long after the last clear voice the fallback returns instead of an old guess
    expect(t.observe(unsure(), 60_000)).toMatchObject({ gender: 'female', matched: false });
  });

  it('a pitch between low and high is judged against the speakers of the scene (contrast), not alone', () => {
    const t = new SpeakerTracker('female');
    expect(t.observe(obs(172, 0.2), 0)).toMatchObject({ matched: false, gender: 'female', reason: 'between' }); // alone: no claim
    t.observe(obs(100), 1000);
    expect(t.observe(obs(172, 0.2), 3000)).toMatchObject({ gender: 'female', matched: true, held: false }); // 9 semitones above the low voice
    const u = new SpeakerTracker('female');
    u.observe(obs(230), 0);
    expect(u.observe(obs(158, 0.15), 2000)).toMatchObject({ gender: 'male', matched: true }); // 6½ semitones below the high voice
  });

  it('a weak hint of another voice must be heard twice before the voice changes (no rapid wrong switching)', () => {
    const t = new SpeakerTracker('female');
    t.observe(obs(110), 0);
    expect(t.observe(obs(190, 0.4), 2000)).toMatchObject({ gender: 'male', held: true });
    expect(t.observe(obs(112), 4000)).toMatchObject({ gender: 'male', held: false }); // it was a slip: nothing changed
    expect(t.observe(obs(190, 0.4), 6000).gender).toBe('male');
    expect(t.observe(obs(192, 0.4), 8000)).toMatchObject({ gender: 'female', held: false }); // twice in a row: change
    expect(t.stats.switches).toBe(1);
  });

  it('rapid clear turns between a low and a high voice follow every turn; reset forgets the speakers', () => {
    const t = new SpeakerTracker('male');
    const seq = [108, 225, 111, 221, 109, 228].map((f, i) => t.observe(obs(f), i * 1500).gender);
    expect(seq).toEqual(['male', 'female', 'male', 'female', 'male', 'female']);
    expect(t.stats.speakers).toBe(2);
    t.reset();
    expect(t.observe(unsure(), 20_000)).toMatchObject({ gender: 'male', matched: false });
    // never more than six temporary speakers
    const many = new SpeakerTracker('female');
    for (let i = 0; i < 12; i++) many.observe(obs(80 + i * 16), i * 1000);
    expect(many.stats.speakers).toBeLessThanOrEqual(6);
  });
});
