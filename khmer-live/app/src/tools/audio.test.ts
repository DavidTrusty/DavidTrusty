import { describe, expect, it } from 'vitest';
import { clock, encodeWav, floatToPcm16, MAX_CHUNK_SEC, planChunks, RATE, rms, toMono, transcribeSequential } from './audio';

/** Speech-like signal: 220 Hz tone in "words" with short pauses, plus planted silent gaps. */
function speech(seconds: number, gapsAt: number[] = [], gapLen = 0.25): Float32Array {
  const s = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < s.length; i++) {
    const t = i / RATE;
    const inGap = gapsAt.some((g) => t >= g && t < g + gapLen);
    // syllables ~ every 0.18 s, never fully silent between them
    const env = 0.35 + 0.3 * Math.abs(Math.sin(t * Math.PI / 0.18));
    s[i] = inGap ? 0.0005 * Math.sin(t * 50) : env * Math.sin(2 * Math.PI * 220 * t);
  }
  return s;
}

describe('mono 16 kHz conversion', () => {
  it('averages channels and resamples 48 kHz → 16 kHz keeping the duration', () => {
    const n = 48000;
    const l = new Float32Array(n).fill(0.5), r = new Float32Array(n).fill(-0.1);
    const m = toMono([l, r], 48000);
    expect(m.length).toBe(16000);
    expect(m[100]).toBeCloseTo(0.2, 5);
  });
  it('a 1 kHz tone survives downsampling from 44.1 kHz with its level', () => {
    const src = new Float32Array(44100).map((_, i) => Math.sin(2 * Math.PI * 1000 * i / 44100));
    const m = toMono([src], 44100);
    expect(m.length).toBe(16000);
    expect(rms(m, 0, m.length)).toBeGreaterThan(0.6);
  });
  it('upsamples 8 kHz by interpolation and leaves 16 kHz untouched', () => {
    expect(toMono([new Float32Array(8000).fill(0.25)], 8000).length).toBe(16000);
    const same = new Float32Array([0.1, 0.2]);
    expect(Array.from(toMono([same], 16000))).toEqual(Array.from(same));
    expect(toMono([], 16000).length).toBe(0);
  });
});

describe('chunk planning', () => {
  it('covers every sample exactly once, each chunk ≤ 25 s', () => {
    for (const sec of [3, 25, 25.01, 61, 600]) {
      const s = speech(sec);
      const c = planChunks(s);
      expect(c[0]!.start).toBe(0);
      expect(c[c.length - 1]!.end).toBe(s.length);
      for (let i = 1; i < c.length; i++) expect(c[i]!.start).toBe(c[i - 1]!.end); // no gap, no overlap
      for (const k of c) { expect(k.end - k.start).toBeLessThanOrEqual(MAX_CHUNK_SEC * RATE); expect(k.end).toBeGreaterThan(k.start); }
    }
  });

  it('cuts inside the quiet gap near the limit, not in the middle of speech', () => {
    const s = speech(70, [23.1, 46.5]);
    const c = planChunks(s);
    expect(c).toHaveLength(3);
    const cut1 = c[0]!.end / RATE, cut2 = c[1]!.end / RATE;
    expect(cut1).toBeGreaterThanOrEqual(23.1); expect(cut1).toBeLessThan(23.35);
    expect(cut2).toBeGreaterThanOrEqual(46.5); expect(cut2).toBeLessThan(46.75);
    // the samples around each cut are quiet
    for (const cut of [c[0]!.end, c[1]!.end]) expect(rms(s, cut - 80, cut + 80)).toBeLessThan(0.01);
  });

  it('without any pause, cuts at the quietest moment in the last seconds (a syllable trough)', () => {
    const s = speech(30);
    const [a] = planChunks(s);
    const cut = a!.end;
    expect(cut / RATE).toBeGreaterThan(21);
    expect(cut / RATE).toBeLessThanOrEqual(25);
    expect(rms(s, cut - 240, cut + 240)).toBeLessThan(rms(s, 0, s.length)); // quieter than average
  });
});

describe('WAV encoding', () => {
  it('writes a valid 16 kHz mono PCM16 RIFF header and clamps samples', () => {
    const pcm = floatToPcm16(new Float32Array([0, 1, -1, 2, -2, 0.5]));
    const dv = new DataView(pcm.buffer);
    expect([0, 1, 2, 3, 4, 5].map((i) => dv.getInt16(i * 2, true))).toEqual([0, 32767, -32768, 32767, -32768, 16384]);
    const w = encodeWav(pcm);
    const h = new DataView(w.buffer);
    const str = (o: number, n: number) => String.fromCharCode(...w.subarray(o, o + n));
    expect(str(0, 4)).toBe('RIFF'); expect(str(8, 4)).toBe('WAVE'); expect(str(12, 4)).toBe('fmt '); expect(str(36, 4)).toBe('data');
    expect(h.getUint32(4, true)).toBe(36 + pcm.length);
    expect(h.getUint16(20, true)).toBe(1); // PCM
    expect(h.getUint16(22, true)).toBe(1); // mono
    expect(h.getUint32(24, true)).toBe(16000);
    expect(h.getUint32(28, true)).toBe(32000);
    expect(h.getUint16(34, true)).toBe(16);
    expect(h.getUint32(40, true)).toBe(pcm.length);
    expect(w.length).toBe(44 + 12);
  });
  it('a 25 s chunk stays under transcribe.php\'s 1 MB limit', () => {
    expect(encodeWav(floatToPcm16(new Float32Array(25 * RATE))).length).toBeLessThan(1024 * 1024);
  });
});

describe('sequential transcription', () => {
  it('sends one part at a time, in order, with the previous text as context, and returns ordered results', async () => {
    const s = speech(60, [23.1, 46.5]);
    const chunks = planChunks(s);
    const calls: { prompt: string; bytes: number; lang: string }[] = [];
    let active = 0, maxActive = 0;
    const results = await transcribeSequential(s, chunks, async (wav, prompt, lang) => {
      active++; maxActive = Math.max(maxActive, active);
      calls.push({ prompt, bytes: wav.length, lang });
      await new Promise((r) => setTimeout(r, 5 * (3 - calls.length))); // later calls answer faster
      active--;
      return { text: `part ${calls.length}`, language: 'french' };
    }, { lang: 'fr' });
    expect(maxActive).toBe(1);
    expect(results.map((r) => r.text)).toEqual(['part 1', 'part 2', 'part 3']);
    expect(calls.map((c) => c.prompt)).toEqual(['', ' part 1', ' part 1 part 2']);
    expect(calls.every((c) => c.lang === 'fr')).toBe(true);
    expect(calls.reduce((n, c) => n + (c.bytes - 44) / 2, 0)).toBe(s.length); // no audio lost
    expect(results[1]!.startSec).toBeCloseTo(chunks[1]!.start / RATE, 6);
  });

  it('skips silent parts without a request, reports failed parts, stops on a refusal', async () => {
    const s = new Float32Array(RATE * 60);
    s.set(speech(20), 0); // part 1 speech, then silence, then speech
    s.set(speech(10), RATE * 50);
    const chunks = planChunks(s);
    expect(chunks.length).toBe(3);
    let n = 0;
    const got = await transcribeSequential(s, chunks, async () => { n++; if (n === 1) throw Object.assign(new Error('x'), { code: 'stt_failed' }); return { text: 'ok', language: 'en' }; });
    expect(got.map((r) => r.silent ? 'silent' : r.error ? 'error' : r.text)).toEqual(['error', 'silent', 'ok']);
    expect(n).toBe(2);
    const parts: number[] = [];
    await expect(transcribeSequential(s, chunks, async () => { throw Object.assign(new Error('no'), { code: 'free_exhausted', resetAt: 123 }); }, { onPart: (r) => { parts.push(r.index); } }))
      .rejects.toMatchObject({ code: 'free_exhausted' });
    expect(parts).toEqual([]); // nothing after the refusal
  });

  it('stops when cancelled', async () => {
    const s = speech(60);
    const ac = new AbortController();
    let n = 0;
    const r = await transcribeSequential(s, planChunks(s), async () => { n++; ac.abort(); return { text: 't', language: '' }; }, { signal: ac.signal });
    expect(n).toBe(1);
    expect(r).toHaveLength(1);
  });

  it('formats clock times', () => {
    expect(clock(0)).toBe('0:00'); expect(clock(65.9)).toBe('1:05'); expect(clock(3723)).toBe('1:02:03');
  });
});
