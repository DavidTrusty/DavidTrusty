import { beforeEach, describe, expect, it } from 'vitest';
import { LevelStats, VoiceLeveler, appliedBoostDb, boostDb, effectiveBoost, isBoost, levelVoice, noteUnboosted, passiveVolume, voiceOut } from './loudness';
import { voiceRows } from '../engine/engineDiag';

/** Speech-like test signal: a tone with syllable-like bursts, at a given peak level. Not real speech. */
function voice(seconds: number, level: number, rate = 24000): Float32Array {
  const x = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < x.length; i++) {
    const t = i / rate;
    const env = 0.35 + 0.65 * Math.abs(Math.sin(2 * Math.PI * 3 * t));
    x[i] = level * env * Math.sin(2 * Math.PI * 180 * t) * (1 + 0.3 * Math.sin(2 * Math.PI * 1300 * t)) / 1.3;
  }
  return x;
}
const rms = (x: Float32Array, from = 0) => { let s = 0; for (let i = from; i < x.length; i++) s += x[i]! * x[i]!; return Math.sqrt(s / (x.length - from)); };
const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const db = (a: number, b: number) => 20 * Math.log10(a / b);

beforeEach(() => { voiceOut.volume = 1; voiceOut.boost = 'normal'; voiceOut.headphones = false; voiceOut.stats = new LevelStats(); voiceOut.leveler = null; voiceOut.last = { path: '', appliedDb: 0, normDb: 0, limiterDb: 0, at: 0 }; });

describe('translated voice loudness (3.5.1, web engine)', () => {
  it('the four steps are Normal, +3, +6 and +9 dB; +9 is held at +6 on headphones', () => {
    expect(['normal', 'enhanced', 'strong', 'maximum'].map(boostDb)).toEqual([0, 3, 6, 9]);
    expect(effectiveBoost('maximum', true)).toBe('strong'); expect(effectiveBoost('maximum', false)).toBe('maximum'); expect(effectiveBoost('strong', true)).toBe('strong');
    expect(isBoost('strong')).toBe(true); expect(isBoost('loud')).toBe(false); expect(isBoost(undefined)).toBe(false);
    voiceOut.boost = 'maximum'; expect(appliedBoostDb()).toBe(9);
    voiceOut.headphones = true; expect(appliedBoostDb()).toBe(6);
  });

  it('a quiet voice and a loud voice are brought to the same level', () => {
    const quiet = new VoiceLeveler(), loud = new VoiceLeveler();
    const a = voice(3, 0.1), b = voice(3, 0.6);
    quiet.prime(a, 24000); loud.prime(b, 24000);
    quiet.process(a, 24000, 1, 0, false); loud.process(b, 24000, 1, 0, false);
    expect(Math.abs(db(rms(a), rms(b)))).toBeLessThan(1);
    expect(quiet.normDb).toBeGreaterThan(6); expect(loud.normDb).toBeLessThan(-3);
    // the correction is bounded: a nearly silent engine is raised by at most 12 dB, never without limit
    const faint = new VoiceLeveler(); const c = voice(3, 0.04); faint.prime(c, 24000); expect(faint.normDb).toBeCloseTo(12.04, 1);
  });

  it('each boost step raises the level by its dB while there is headroom', () => {
    const level = (boost: number) => { const l = new VoiceLeveler(); const x = voice(3, 0.05); l.prime(x, 24000); l.process(x, 24000, 1, boost, false); return rms(x); };
    const base = level(0);
    expect(db(level(3), base)).toBeCloseTo(3, 0);
    expect(db(level(6), base)).toBeGreaterThan(4.5); // the limiter starts to hold the peaks
    expect(level(9)).toBeGreaterThan(level(6));
  });

  it('no sample ever passes the ceiling: +9 dB, 150 % volume, loud input, arbitrary chunk sizes; and no clicks', () => {
    for (const rate of [24000, 48000, 16000]) {
      const l = new VoiceLeveler();
      const src = voice(4, 0.95, rate);
      const out: number[] = [];
      const gains: [number, number][] = [];
      let o = 0; const sizes = [1, 7, 119, 120, 121, 480, 3333, 5, 10000];
      for (let k = 0; o < src.length; k++) {
        const n = Math.min(sizes[k % sizes.length]!, src.length - o);
        const played = l.process(src.slice(o, o + n), rate, 1.5, 9, true, 'keep');
        for (const v of played) { const at = out.length; out.push(v); if (Math.abs(src[at]!) > 0.2) gains.push([at, v / src[at]!]); }
        o += n;
      }
      expect(src.length - out.length, 'under 10 ms may be waiting for the next piece').toBeLessThan(rate / 100);
      const y = Float32Array.from(out);
      expect(peak(y), `rate ${rate}`).toBeLessThanOrEqual(0.8901);
      // after the first second (level measured), the gain moves smoothly: no jump between neighbouring loud samples
      let slope = 0; for (let i = Math.floor(gains.length / 3) + 1; i < gains.length; i++) slope = Math.max(slope, Math.abs(gains[i]![1] - gains[i - 1]![1]) / (gains[i]![0] - gains[i - 1]![0]));
      expect(slope, `rate ${rate}`).toBeLessThan(0.01); // per sample: a full gain change takes at least a few milliseconds
      expect(rms(y, rate)).toBeGreaterThan(0.25); // loud, not squashed to nothing
    }
  });

  it('a sudden peak after quiet speech is held under the ceiling (look-ahead inside a piece, own bound across pieces)', () => {
    const l = new VoiceLeveler();
    const x = voice(1, 0.05); x.fill(0.9, 12000, 12200);
    l.process(x, 24000, 1, 9);
    expect(peak(x)).toBeLessThanOrEqual(0.8901);
    const next = new Float32Array(240).fill(0.99); l.process(next, 24000, 1.5, 9);
    expect(peak(next)).toBeLessThanOrEqual(0.8901);
  });

  it('volume scales the level; silence stays silent and is not measured', () => {
    const half = new VoiceLeveler(), full = new VoiceLeveler();
    const a = voice(2, 0.1), b = voice(2, 0.1);
    half.prime(a, 24000); full.prime(b, 24000);
    half.process(a, 24000, 0.5, 0, false); full.process(b, 24000, 1, 0, false);
    expect(db(rms(b), rms(a))).toBeCloseTo(6, 0);
    const s = new VoiceLeveler(); const z = new Float32Array(24000);
    s.process(z, 24000, 1.5, 9); expect(peak(z)).toBe(0); expect(s.normDb).toBe(0);
  });

  it('levelVoice applies the saved setting and reports what was really applied', () => {
    voiceOut.boost = 'strong';
    const x = voice(2, 0.05); levelVoice(x, 24000, { whole: true });
    expect(voiceOut.last).toMatchObject({ path: 'app', appliedDb: 6 });
    voiceOut.boost = 'maximum'; voiceOut.headphones = true;
    levelVoice(voice(1, 0.05), 24000, { whole: true });
    expect(voiceOut.last.appliedDb).toBe(6); // headphone safety
    expect(voiceRows().find((r) => r.id === 'vboost')!.value).toMatch(/maximum \(\+9 dB\); headphones: held at \+6 dB/);
    expect(voiceRows().find((r) => r.id === 'vpath')!.value).toMatch(/boost \+6 dB applied/);
  });

  it("the device's own voice is never reported as boosted, and its volume is only ever lowered", () => {
    voiceOut.boost = 'maximum'; voiceOut.volume = 1.5;
    expect(passiveVolume()).toBe(1);
    voiceOut.volume = 0.4; expect(passiveVolume()).toBe(0.4);
    noteUnboosted('device');
    expect(voiceOut.last).toMatchObject({ path: 'device', appliedDb: 0 });
    const row = voiceRows().find((r) => r.id === 'vpath')!;
    expect(row.value).toMatch(/NOT boosted/); expect(row.warn).toBe(true);
    voiceOut.boost = 'normal'; expect(voiceRows().find((r) => r.id === 'vpath')!.warn).toBe(false);
    noteUnboosted('element'); expect(voiceRows().find((r) => r.id === 'vpath')!.value).toMatch(/NOT boosted; volume only/);
  });
});
