/**
 * Smart Dubbing (3.6): which Khmer voice should say a sentence, judged from how the ORIGINAL speaker sounds.
 *
 * Platform-neutral and local: a few milliseconds of arithmetic on the recording that is sent to speech
 * recognition anyway. No request, no service, nothing stored. The Android app has the same logic in
 * core/SpeakerMatch.kt; keep the two in step (the tests use the same signals and expectations).
 *
 * What it measures: the pitch (fundamental frequency) of the voiced parts of the recording.
 *   - lower-pitched voice  → the male-sounding Khmer voice
 *   - higher-pitched voice → the female-sounding Khmer voice
 * It describes how a voice SOUNDS. It does not know, and never claims, who is speaking or what a person's
 * gender is; children, high male voices and low female voices are matched by their sound.
 *
 * Temporary speakers: voices whose median pitch stays about two semitones apart are kept as separate
 * numbered speakers for this session only (memory only; forgotten when the session ends). With two Khmer
 * voices available, a second speaker of the same kind gets the SAME voice with a slightly shifted pitch:
 * a variant, not another voice.
 *
 * Stability first: music, effects, noise, overlapping speakers and very short recordings give "uncertain",
 * and an uncertain recording never changes the voice.
 */
export type VoiceClass = 'low' | 'high';
export type DubGender = 'male' | 'female';
export type ObsReason = '' | 'too_short' | 'unvoiced' | 'steady_tone' | 'scattered' | 'between';

export interface SpeakerObs {
  /** analysed 20 ms steps with sound, and those with a clear pitch */
  frames: number; voicedFrames: number;
  /** median pitch of the voiced steps in Hz (0 = none) and its spread (inter-quartile range, semitones) */
  f0: number; spreadSt: number;
  reliable: boolean; cls: VoiceClass | null;
  /** 0–1, from the pitch only: distance from the low/high boundary × amount of voiced sound. Not a probability. */
  confidence: number;
  reason: ObsReason;
}

const RATE = 8000;            // analysis rate after halving 16 kHz
const WIN = 320, HOP = 160;   // 40 ms window, 20 ms step
const LAG_MIN = 20;           // 400 Hz
const LAG_MAX = 123;          // 65 Hz
export const BOUNDARY_HZ = 165, LOW_MAX_HZ = 150, HIGH_MIN_HZ = 180;
const st = (a: number, b: number): number => 12 * Math.log2(a / b);

/** PCM16LE bytes or samples, mono. `rate` 16000 (halved) or 8000. */
export function analyzeVoice(input: Uint8Array | Int16Array, rate = 16000): SpeakerObs {
  const s16 = input instanceof Int16Array ? input : new Int16Array(input.buffer, input.byteOffset, input.byteLength >> 1);
  const step = rate >= 16000 ? Math.round(rate / RATE) : 1;
  const n = Math.floor(s16.length / step);
  const x = new Float32Array(n);
  let mean = 0;
  for (let i = 0; i < n; i++) { let a = 0; for (let k = 0; k < step; k++) a += s16[i * step + k]!; x[i] = a / step / 32768; mean += x[i]!; }
  mean /= Math.max(1, n);
  for (let i = 0; i < n; i++) x[i]! -= mean;

  const total = Math.max(0, Math.floor((n - WIN - LAG_MAX) / HOP) + 1);
  const rms = new Float32Array(total);
  for (let f = 0; f < total; f++) { let e = 0; const o = f * HOP; for (let i = 0; i < WIN; i++) e += x[o + i]! * x[o + i]!; rms[f] = Math.sqrt(e / WIN); }
  const sorted = Array.from(rms).sort((a, b) => a - b);
  const loud = sorted.length ? sorted[Math.floor(sorted.length * 0.9)]! : 0;
  const gate = Math.max(0.004, loud * 0.12);

  const f0s: number[] = [];
  let frames = 0;
  const corr = new Float32Array(LAG_MAX + 2);
  for (let f = 0; f < total; f++) {
    if (rms[f]! < gate) continue;
    frames++;
    const o = f * HOP;
    let e0 = 0;
    for (let i = 0; i < WIN; i++) e0 += x[o + i]! * x[o + i]!;
    let best = 0;
    for (let l = LAG_MIN - 1; l <= LAG_MAX + 1; l++) {
      let c = 0, e1 = 0;
      for (let i = 0; i < WIN; i++) { const b = x[o + i + l]!; c += x[o + i]! * b; e1 += b * b; }
      const v = e1 > 0 && e0 > 0 ? c / Math.sqrt(e0 * e1) : 0;
      corr[l] = v;
      if (l >= LAG_MIN && l <= LAG_MAX && v > best) best = v;
    }
    if (best < 0.62) continue;
    // the shortest period that is nearly as good as the best one (avoids picking twice the period)
    let lag = 0;
    for (let l = LAG_MIN; l <= LAG_MAX; l++) {
      if (corr[l]! >= best * 0.88 && corr[l]! >= corr[l - 1]! && corr[l]! >= corr[l + 1]!) { lag = l; break; }
    }
    if (!lag) continue;
    const a = corr[lag - 1]!, b = corr[lag]!, c = corr[lag + 1]!;
    const d = a - 2 * b + c;
    const fine = lag + (d < 0 ? (0.5 * (a - c)) / d : 0);
    f0s.push(RATE / fine);
  }

  const none = (reason: ObsReason, f0 = 0, spreadSt = 0): SpeakerObs => ({ frames, voicedFrames: f0s.length, f0, spreadSt, reliable: false, cls: null, confidence: 0, reason });
  if (f0s.length < 12) return none(frames < 12 ? 'too_short' : 'unvoiced');
  f0s.sort((a, b) => a - b);
  const q = (p: number) => f0s[Math.min(f0s.length - 1, Math.floor(f0s.length * p))]!;
  const f0 = q(0.5), spreadSt = st(q(0.75), q(0.25));
  if (f0s.length / Math.max(1, frames) < 0.2) return none('unvoiced', f0, spreadSt);
  if (spreadSt < 0.2 && f0s.length >= 40) return none('steady_tone', f0, spreadSt); // a held note, a hum, a tone
  if (spreadSt > 9) return none('scattered', f0, spreadSt);                         // two voices at once, music, effects
  const cls: VoiceClass | null = f0 < LOW_MAX_HZ ? 'low' : f0 > HIGH_MIN_HZ ? 'high' : null;
  const confidence = Math.min(1, Math.abs(st(f0, BOUNDARY_HZ)) / 5) * Math.min(1, f0s.length / 30) * Math.min(1, f0s.length / frames / 0.4);
  return { frames, voicedFrames: f0s.length, f0, spreadSt, reliable: true, cls, confidence: Math.round(confidence * 100) / 100, reason: cls ? '' : 'between' };
}

// ------------------------------------------------------------------------------------------------

export interface DubVoice {
  gender: DubGender;
  /** pitch shift of the synthetic voice in percent (0 = the voice as it is); only for a 2nd/3rd speaker of the same kind */
  pitchPct: number;
  /** temporary number of the speaker in this session (0 = none: fixed or fallback voice) */
  speaker: number;
  /** true = chosen from the sound of this or the previous recordings; false = the fixed fallback voice */
  matched: boolean;
  /** true = this recording was uncertain and the previous speaker's voice was kept */
  held: boolean;
  confidence: number | null;
  reason: ObsReason | 'fixed';
}

interface Cluster { id: number; logF0: number; cls: VoiceClass; count: number; lastAt: number; pitchPct: number }

export const SAME_SPEAKER_ST = 2;      // closer than this in median pitch: the same temporary speaker
export const HOLD_MS = 20_000;         // an uncertain recording keeps the last speaker this long
export const MAX_SPEAKERS = 6;
export const VARIANT_PCT = 6;          // pitch shift of a same-kind second / third speaker
const SWITCH_CONFIDENCE = 0.45;        // below this a change of voice needs two recordings in a row
const NEW_SPEAKER_CONFIDENCE = 0.35;
const FORGET_MS = 10 * 60_000;
export const CONTRAST_ST = 5;         // this far from a known speaker of the other kind: a different kind of voice
const CONTRAST_CONFIDENCE = 0.5;

export interface DubStats { speakers: number; switches: number; observations: number; uncertain: number; lastF0: number; lastConfidence: number | null; lastReason: string; current: number }

/** One per translation session. Memory only. */
export class SpeakerTracker {
  private clusters: Cluster[] = [];
  private nextId = 1;
  private current: Cluster | null = null;
  private pending = 0;
  private lastReliableAt = 0;
  private s: DubStats = { speakers: 0, switches: 0, observations: 0, uncertain: 0, lastF0: 0, lastConfidence: null, lastReason: '', current: 0 };

  constructor(private fallback: DubGender, private variants = true) {}

  setFallback(g: DubGender): void { this.fallback = g; }
  get stats(): DubStats { return { ...this.s, speakers: this.clusters.length, current: this.current?.id ?? 0 }; }

  /** A new video or a long break: forget the temporary speakers. */
  reset(): void { this.clusters = []; this.current = null; this.pending = 0; this.lastReliableAt = 0; }

  private voiceOf(c: Cluster, o: SpeakerObs, held: boolean): DubVoice {
    return { gender: c.cls === 'low' ? 'male' : 'female', pitchPct: c.pitchPct, speaker: c.id, matched: true, held, confidence: o.reliable ? o.confidence : null, reason: o.reason };
  }
  private keep(o: SpeakerObs, now: number): DubVoice {
    this.pending = 0;
    if (this.current && now - this.lastReliableAt <= HOLD_MS) return this.voiceOf(this.current, o, true);
    this.current = null;
    return { gender: this.fallback, pitchPct: 0, speaker: 0, matched: false, held: false, confidence: o.reliable ? o.confidence : null, reason: o.reason };
  }

  observe(o: SpeakerObs, now: number): DubVoice {
    this.s.observations++; this.s.lastF0 = Math.round(o.f0); this.s.lastConfidence = o.reliable ? o.confidence : null; this.s.lastReason = o.reason;
    this.clusters = this.clusters.filter((c) => c === this.current || now - c.lastAt < FORGET_MS);
    if (!o.reliable) { this.s.uncertain++; return this.keep(o, now); }
    const logF0 = Math.log2(o.f0);
    // A pitch between "low" and "high" says little by itself, but next to a speaker already heard it does:
    // clearly higher than a low voice of this scene → the higher voice, and the other way round.
    if (!o.cls) {
      const far = (c: Cluster) => (logF0 - c.logF0) * 12;
      if (this.clusters.some((c) => c.cls === 'low' && far(c) >= CONTRAST_ST) && !this.clusters.some((c) => c.cls === 'high' && far(c) <= -CONTRAST_ST)) o = { ...o, cls: 'high', confidence: Math.max(o.confidence, CONTRAST_CONFIDENCE), reason: '' };
      else if (this.clusters.some((c) => c.cls === 'high' && far(c) <= -CONTRAST_ST) && !this.clusters.some((c) => c.cls === 'low' && far(c) >= CONTRAST_ST)) o = { ...o, cls: 'low', confidence: Math.max(o.confidence, CONTRAST_CONFIDENCE), reason: '' };
    }
    let near: Cluster | null = null, dist = Infinity;
    for (const c of this.clusters) { const d = Math.abs(logF0 - c.logF0) * 12; if (d < dist) { dist = d; near = c; } }
    let target: Cluster | null = near && dist <= SAME_SPEAKER_ST && (!o.cls || o.cls === near.cls) ? near : null;
    let created = false;
    if (!target && o.cls) {
      const same = this.clusters.filter((c) => c.cls === o.cls);
      if (o.confidence >= NEW_SPEAKER_CONFIDENCE && this.clusters.length < MAX_SPEAKERS) {
        // the first speaker of a kind gets the voice as it is; the next two get it slightly lower / higher
        const used = new Set(same.map((c) => c.pitchPct));
        const first = same[0];
        const prefer = first && logF0 < first.logF0 ? [-VARIANT_PCT, VARIANT_PCT] : [VARIANT_PCT, -VARIANT_PCT];
        const pitchPct = !this.variants || !first ? 0 : prefer.find((v) => !used.has(v)) ?? 0;
        target = { id: this.nextId++, logF0, cls: o.cls, count: 0, lastAt: now, pitchPct };
        created = true;
      } else if (same.length) target = same.reduce((a, b) => (Math.abs(logF0 - a.logF0) <= Math.abs(logF0 - b.logF0) ? a : b));
    }
    if (!target) { this.s.uncertain++; return this.keep(o, now); } // between low and high, and like nobody heard so far
    this.lastReliableAt = now;
    if (target !== this.current && this.current) {
      // a change of voice: at once when the sound is clear, otherwise only when the next recording agrees
      const sure = o.confidence >= SWITCH_CONFIDENCE || this.pending === target.id || (created && this.pending === -1);
      if (!sure) { this.pending = created ? -1 : target.id; if (created) this.nextId--; return this.voiceOf(this.current, o, true); }
    }
    this.pending = 0;
    if (created) this.clusters.push(target);
    target.logF0 += (logF0 - target.logF0) * (target.count ? 0.2 : 1);
    target.count++; target.lastAt = now;
    if (this.current && this.current !== target) this.s.switches++;
    this.current = target;
    return this.voiceOf(target, o, false);
  }
}

// ------------------------------------------------------------------------------------------------

/** The four choices of the "Voice matching" setting (Live media). */
export type VoiceMatch = 'auto' | 'original' | 'male' | 'female';
export const VOICE_MATCHES: VoiceMatch[] = ['auto', 'original', 'male', 'female'];
export const isVoiceMatch = (v: unknown): v is VoiceMatch => typeof v === 'string' && (VOICE_MATCHES as string[]).includes(v);

/** The fixed voice of a session without matching (or when matching cannot work). */
export const fixedVoice = (gender: DubGender): DubVoice => ({ gender, pitchPct: 0, speaker: 0, matched: false, held: false, confidence: null, reason: 'fixed' });
