/**
 * Loudness of the translated voice, everywhere the app plays the sound itself (3.5.1).
 *
 * The same three steps as the Android service's VoiceLeveler (android/.../core/Loudness.kt, 3.4):
 *  1. Normalisation: the speech level is measured (mean square of the voiced 5 ms blocks, averaged over
 *     the session) and brought to `targetRms`, whatever level the voice engine delivers.
 *  2. The listener's volume and the "voice boost" (Normal / +3 / +6 / +9 dB) are applied on top.
 *  3. A peak limiter keeps every sample under `ceiling`: the gain is lowered before a peak and released
 *     slowly, with linear ramps (no clipping, no clicks).
 *
 * What it cannot reach: a voice that the device speaks by itself (the browser's speechSynthesis). That
 * sound never passes through the app, so it can only be turned down, never amplified, normalised or
 * limited. `voiceOut.last` says which path the last sentence took, and the screens show it honestly.
 */
export const BOOSTS = ['normal', 'enhanced', 'strong', 'maximum'] as const;
export type Boost = (typeof BOOSTS)[number];
export const isBoost = (b: unknown): b is Boost => typeof b === 'string' && (BOOSTS as readonly string[]).includes(b);
export const boostDb = (b: string): number => ({ normal: 0, enhanced: 3, strong: 6, maximum: 9 } as Record<string, number>)[b] ?? 0;
/** With headphones the strongest step is held at +6 dB: the ear is next to the driver. */
export const effectiveBoost = (b: Boost, headphones: boolean): Boost => (headphones && b === 'maximum' ? 'strong' : b);
export const boostLabel = (b: string): string => (boostDb(b) ? `+${boostDb(b)} dB` : '0 dB');

const VOICED = 0.0004; // louder than -34 dBFS: speech, not the pauses between words

/** The measured speech level, shared by every sample rate the voice arrives in. */
export class LevelStats {
  sumSq = 0; voiced = 0;
  add(meanSquare: number): void {
    if (meanSquare > VOICED) { this.sumSq += meanSquare; this.voiced++; }
    if (this.voiced > 4000) { this.sumSq *= 0.5; this.voiced = Math.floor(this.voiced / 2); } // forget slowly
  }
  /** gain that brings the measured level to the target; 1 until 200 ms of speech were measured */
  gain(targetRms: number, min: number, max: number): number {
    if (this.voiced < 40) return 1;
    return Math.min(max, Math.max(min, targetRms / Math.sqrt(this.sumSq / this.voiced)));
  }
}

export interface LevelerOptions { targetRms?: number; ceiling?: number; maxNormGain?: number; minNormGain?: number; stats?: LevelStats }

export class VoiceLeveler {
  private readonly targetRms: number; private readonly ceiling: number; private readonly maxNorm: number; private readonly minNorm: number;
  readonly stats: LevelStats;
  private readonly release = 0.03; // per 5 ms block: about 170 ms from full reduction back to none
  private lastPre = -1; private lastLim = 1; private smoothNorm = -1;
  /** limiter reduction at the end of the last block, dB (0 = not limiting) */
  reductionDb = 0;

  constructor(o: LevelerOptions = {}) {
    this.targetRms = o.targetRms ?? 0.12; this.ceiling = o.ceiling ?? 0.89; this.maxNorm = o.maxNormGain ?? 4; this.minNorm = o.minNormGain ?? 0.25;
    this.stats = o.stats ?? new LevelStats();
  }

  get normDb(): number { return 20 * Math.log10(this.stats.gain(this.targetRms, this.minNorm, this.maxNorm)); }

  /** Start of a sentence, or a stop in the middle of one: no ramp from the previous sound. */
  reset(): void { this.lastPre = -1; this.lastLim = 1; this.smoothNorm = -1; this.reductionDb = 0; this.carry = null; }

  /** Measure a complete sentence before its first sample is played, so it starts at the right level. */
  prime(x: Float32Array, rate: number): void {
    const block = Math.max(1, Math.round(rate / 200));
    for (let o = 0; o + block <= x.length; o += block) this.stats.add(meanSquare(x, o, block));
  }

  /** inside a sentence the normalisation follows a new measurement by at most 2 % per block: the level never steps */
  private norm(): number {
    const target = this.stats.gain(this.targetRms, this.minNorm, this.maxNorm);
    const s = this.smoothNorm;
    this.smoothNorm = s < 0 ? target : s + Math.min(0.02 * s, Math.max(-0.02 * s, target - s));
    return this.smoothNorm;
  }

  private need(x: Float32Array, o: number, n: number, pre: number): number {
    let peak = 0;
    for (let i = o; i < o + n; i++) { const a = Math.abs(x[i]!); if (a > peak) peak = a; }
    const p = peak * pre;
    return p > this.ceiling ? this.ceiling / p : 1;
  }

  private carry: Float32Array | null = null; private carryRate = 0;

  /**
   * Levels audio and returns what can be played now. `volume` 1 = the normalised level; `learn` false when
   * `prime` already measured it. Every 5 ms block gets a pre-gain (normalisation × volume × boost) and a
   * limiter gain; the limiter gain of a block ends at what the NEXT block of this call needs (look-ahead), and
   * a block is always bounded by its own need, so no sample passes the ceiling, also across calls.
   *
   * @param tail 'emit' (a complete sentence): everything is returned, levelled in place when nothing was held.
   *             'keep' (a piece of a stream): whole 5 ms blocks are returned except the newest one, which waits (with the
   *             rest, under 10 ms in all) for the next piece: it is the look-ahead, so the gain never steps
   *             between pieces, however small they are.
   */
  process(input: Float32Array, rate: number, volume: number, boostDbValue: number, learn = true, tail: 'emit' | 'keep' = 'emit'): Float32Array {
    const block = Math.max(1, Math.round(rate / 200));
    const lin = Math.min(4, Math.max(0, volume)) * Math.pow(10, boostDbValue / 20);
    let x = input;
    if (this.carry && this.carry.length && this.carryRate === rate) { x = new Float32Array(this.carry.length + input.length); x.set(this.carry); x.set(input, this.carry.length); }
    this.carry = null;
    let look: Float32Array | null = null; // the next whole block, not played yet: only looked at
    if (tail === 'keep') {
      const wholeBlocks = Math.floor(x.length / block);
      const emit = Math.max(0, wholeBlocks - 1) * block;
      if (wholeBlocks > 0) look = x.slice(emit, emit + block);
      if (emit < x.length) { this.carry = x.slice(emit); this.carryRate = rate; }
      x = x.subarray(0, emit);
    }
    const blocks: { o: number; n: number; pre: number }[] = [];
    for (let o = 0; o < x.length; o += block) {
      const n = Math.min(block, x.length - o);
      if (learn && n === block) this.stats.add(meanSquare(x, o, n));
      blocks.push({ o, n, pre: this.norm() * lin });
    }
    for (let b = 0; b < blocks.length; b++) {
      const { o, n, pre } = blocks[b]!;
      const startPre = this.lastPre < 0 ? pre : this.lastPre;
      const own = this.need(x, o, n, Math.max(startPre, pre)); // both ramps are linear: bound their product with the larger pre-gain
      const next = blocks[b + 1];
      const ahead = next ? this.need(x, next.o, next.n, Math.max(pre, next.pre)) : look ? this.need(look, 0, look.length, pre * 1.02) : 1;
      const startLim = Math.min(this.lastLim, own);
      const endLim = Math.min(ahead, own, startLim + this.release * (n / block)); // a short piece releases in proportion
      for (let i = 0; i < n; i++) {
        const t = (i + 1) / n;
        const v = x[o + i]! * (startPre + (pre - startPre) * t) * (startLim + (endLim - startLim) * t);
        x[o + i] = v > 1 ? 1 : v < -1 ? -1 : v; // the limiter keeps it inside; this is only a guard
      }
      this.lastPre = pre; this.lastLim = endLim;
      this.reductionDb = -20 * Math.log10(Math.max(1e-6, endLim));
    }
    return x;
  }
}

function meanSquare(x: Float32Array, o: number, n: number): number {
  let s = 0;
  for (let i = o; i < o + n; i++) s += x[i]! * x[i]!;
  return s / n;
}

/** Which way the last translated sentence reached the loudspeaker. */
export type VoicePath =
  | 'app'      // played by the app: normalised, boosted, limited
  | 'device'   // spoken by the device's own voice: volume can only be lowered; no boost, no normalisation, no limiter
  | 'element'  // played by the browser's plain audio element (no Web Audio available): volume only
  | '';

/**
 * The one place that holds the listener's voice loudness for the web engine (browser, and the web part of the
 * Android app: conversations, meetings, read-aloud, saved documents). The Android Live Media service has its own
 * copy of the same setting (bridge `setMediaOptions({voiceBoost})`).
 */
export const voiceOut = {
  volume: 1,
  boost: 'normal' as Boost,
  headphones: false,
  stats: new LevelStats(),
  last: { path: '' as VoicePath, appliedDb: 0, normDb: 0, limiterDb: 0, at: 0 },
  leveler: null as VoiceLeveler | null,
};

let lastPieceAt = 0;
function leveler(): VoiceLeveler { return (voiceOut.leveler ??= new VoiceLeveler({ stats: voiceOut.stats })); }

/** The boost that is really applied now (headphone limit included), in dB. */
export const appliedBoostDb = (): number => boostDb(effectiveBoost(voiceOut.boost, voiceOut.headphones));

/**
 * Level one piece of voice audio before the app plays it; returns the samples to play (a stream piece may come
 * back up to 10 ms shorter or longer: the remainder is played with the next piece).
 * @param whole true for a complete sentence (measured before its first sample), false for a piece of a stream
 * @param fresh true when it does not continue the previous piece (new sentence, after a flush)
 */
export function levelVoice(x: Float32Array, rate: number, o: { whole?: boolean; fresh?: boolean } = {}): Float32Array {
  const l = leveler();
  // A stream whose queue ran dry for a moment (slow network) is still the same sentence: only a real pause,
  // or a complete sentence, starts from scratch. Otherwise the few milliseconds waiting for look-ahead would be lost.
  const now = Date.now();
  if (o.whole || (o.fresh && now - lastPieceAt > 250)) l.reset();
  lastPieceAt = o.whole ? 0 : now;
  if (o.whole) l.prime(x, rate);
  const db = appliedBoostDb();
  const out = l.process(x, rate, voiceOut.volume, db, !o.whole, o.whole ? 'emit' : 'keep');
  voiceOut.last = { path: 'app', appliedDb: db, normDb: round1(l.normDb), limiterDb: round1(l.reductionDb), at: Date.now() };
  return out;
}

/** A sentence was spoken by something the app cannot amplify. */
export function noteUnboosted(path: 'device' | 'element'): void {
  voiceOut.last = { path, appliedDb: 0, normDb: 0, limiterDb: 0, at: Date.now() };
}

/** Volume for a voice the app cannot process: it can be lowered, never raised above the engine's own level. */
export const passiveVolume = (): number => Math.min(1, Math.max(0, voiceOut.volume));

const round1 = (v: number) => Math.round(v * 10) / 10;
