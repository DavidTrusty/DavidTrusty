/** Small, dependency-free audio helpers shared by the native and web audio back-ends. */

export function floatToInt16(f: Float32Array): Int16Array {
  const out = new Int16Array(f.length);
  for (let i = 0; i < f.length; i++) {
    const v = Math.max(-1, Math.min(1, f[i]!));
    out[i] = v < 0 ? v * 32768 : v * 32767;
  }
  return out;
}

export function int16ToFloat(p: Int16Array): Float32Array<ArrayBuffer> {
  const out = new Float32Array(p.length);
  for (let i = 0; i < p.length; i++) out[i] = p[i]! / 32768;
  return out;
}

/** 0…1 loudness of a frame. */
export function rms(p: Int16Array): number {
  if (!p.length) return 0;
  let s = 0;
  for (let i = 0; i < p.length; i++) { const v = p[i]! / 32768; s += v * v; }
  return Math.sqrt(s / p.length);
}

/** Streaming linear resampler (good enough for speech going to a recogniser). */
export class Resampler {
  private pos = 0;
  private last = 0;
  constructor(private from: number, private to: number) {}
  process(input: Float32Array): Float32Array {
    if (this.from === this.to) return input;
    const step = this.from / this.to;
    const out: number[] = [];
    let pos = this.pos;
    while (pos < input.length) {
      const i = Math.floor(pos);
      const a = i === 0 ? this.last : input[i - 1]!;
      const b = input[i]!;
      out.push(a + (b - a) * (pos - i));
      pos += step;
    }
    this.pos = pos - input.length;
    this.last = input.length ? input[input.length - 1]! : this.last;
    return Float32Array.from(out);
  }
}

/** Collects samples and hands them out in fixed-size frames. */
export class Framer {
  private buf: Int16Array;
  private n = 0;
  constructor(private size: number, private onFrame: (f: Int16Array) => void) { this.buf = new Int16Array(size); }
  push(p: Int16Array): void {
    let off = 0;
    while (off < p.length) {
      const take = Math.min(this.size - this.n, p.length - off);
      this.buf.set(p.subarray(off, off + take), this.n);
      this.n += take; off += take;
      if (this.n === this.size) { this.onFrame(this.buf.slice()); this.n = 0; }
    }
  }
}

/**
 * Voice gate: decides which microphone frames are worth sending. Silence is not uploaded (saves
 * mobile data, battery and recognition cost). It adapts to the room's background level, keeps a
 * short pre-roll so the first syllable is not cut, and holds on for a while after speech ends.
 */
export class VoiceGate {
  private noise = 0.004;
  private hang = 0;
  private open = false;
  private pre: Int16Array[] = [];
  constructor(
    private frameMs = 100,
    private hangMs = 1200,
    private preRollMs = 300,
    /** speech must be this many times louder than the background */
    private ratio = 2.2,
    private floor = 0.006,
  ) {}

  get isOpen(): boolean { return this.open; }

  /** Returns the frames to send now (possibly including pre-roll) and whether the gate just closed. */
  push(frame: Int16Array): { send: Int16Array[]; closed: boolean; level: number } {
    const level = rms(frame);
    const threshold = Math.max(this.floor, this.noise * this.ratio);
    const loud = level > threshold;
    // track the background slowly, and only from frames that are not speech
    if (!loud) this.noise = this.noise * 0.95 + level * 0.05;
    else this.noise = this.noise * 0.999 + level * 0.001; // a constant TV still counts as "sound to translate"
    if (loud) {
      this.hang = this.hangMs;
      if (!this.open) {
        this.open = true;
        const send = [...this.pre, frame];
        this.pre = [];
        return { send, closed: false, level };
      }
      return { send: [frame], closed: false, level };
    }
    if (this.open) {
      this.hang -= this.frameMs;
      if (this.hang > 0) return { send: [frame], closed: false, level };
      this.open = false;
      return { send: [frame], closed: true, level };
    }
    this.pre.push(frame);
    while (this.pre.length * this.frameMs > this.preRollMs) this.pre.shift();
    return { send: [], closed: false, level };
  }

  reset(): void { this.open = false; this.hang = 0; this.pre = []; }
}

/**
 * Slow automatic gain for far-away sound (a television across the room), used instead of the
 * browser's own gain control so that no browser "call mode" processing is switched on.
 * Raises quiet input up to 12x, never clips, and reacts slowly so speech keeps its natural dynamics.
 */
export class AutoGain {
  private gain = 1;
  constructor(private target = 0.12, private maxGain = 12) {}
  apply(frame: Int16Array): Int16Array {
    let peak = 0;
    for (let i = 0; i < frame.length; i++) { const a = Math.abs(frame[i]!); if (a > peak) peak = a; }
    const level = rms(frame);
    if (level > 0.003) {
      // only learn from frames that contain sound; silence must not push the gain to the maximum
      const want = Math.min(this.maxGain, Math.max(1, this.target / level));
      this.gain += (want - this.gain) * (want < this.gain ? 0.3 : 0.04);
    }
    const g = Math.min(this.gain, peak > 0 ? 30000 / peak : this.gain); // never clip
    if (g <= 1.02) return frame;
    const out = new Int16Array(frame.length);
    for (let i = 0; i < frame.length; i++) out[i] = frame[i]! * g;
    return out;
  }
}
