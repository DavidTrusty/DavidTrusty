/** SYNTHETIC test signals shared by the speaker and recogniser tests (never used by the app). */
let seed = 7;
export const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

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
