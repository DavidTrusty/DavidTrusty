/**
 * Pure audio logic for voice-message / audio-file translation (no DOM, testable in Node):
 * mono 16 kHz conversion, chunk planning at quiet moments, WAV encoding, and sequential
 * transcription with context. The audio stays in memory on the phone; nothing is stored.
 */
import { classifyFailure } from '../core/netCause';

export const RATE = 16000;
/** transcribe.php accepts ≤ 30 s; we stay well under it */
export const MAX_CHUNK_SEC = 25;
/** where to look for the quietest moment: the last seconds before the limit */
export const SEARCH_SEC = 4;
export const MAX_FILE_SEC = 30 * 60;
export const MAX_FILE_BYTES = 100 * 1024 * 1024;

/**
 * Average the channels and resample to `to` Hz. Downsampling averages every source sample that
 * falls into each output sample (a box filter against aliasing); upsampling interpolates linearly.
 */
export function toMono(channels: Float32Array[], rate: number, to = RATE): Float32Array {
  if (!channels.length) return new Float32Array(0);
  const n = channels[0]!.length;
  const mono = new Float32Array(n);
  for (const ch of channels) for (let i = 0; i < n; i++) mono[i]! += ch[i]! / channels.length;
  if (rate === to) return mono;
  const outLen = Math.floor((n * to) / rate);
  const out = new Float32Array(outLen);
  const ratio = rate / to;
  if (ratio > 1) {
    for (let j = 0; j < outLen; j++) {
      const a = Math.floor(j * ratio), b = Math.min(n, Math.max(a + 1, Math.floor((j + 1) * ratio)));
      let s = 0;
      for (let i = a; i < b; i++) s += mono[i]!;
      out[j] = s / (b - a);
    }
  } else {
    for (let j = 0; j < outLen; j++) {
      const p = j * ratio, i = Math.floor(p), f = p - i;
      out[j] = mono[i]! * (1 - f) + (mono[Math.min(n - 1, i + 1)] ?? 0) * f;
    }
  }
  return out;
}

export function rms(s: Float32Array, from: number, to: number): number {
  let sum = 0;
  const a = Math.max(0, from), b = Math.min(s.length, to);
  for (let i = a; i < b; i++) sum += s[i]! * s[i]!;
  return b > a ? Math.sqrt(sum / (b - a)) : 0;
}

export interface Chunk { start: number; end: number }

/**
 * Split into consecutive chunks of at most `maxSec`, covering every sample exactly once. A chunk
 * that would be too long is cut at the centre of the quietest 30 ms window within the last
 * `searchSec` before the limit — a pause between words rather than the middle of a syllable.
 */
export function planChunks(s: Float32Array, rate = RATE, maxSec = MAX_CHUNK_SEC, searchSec = SEARCH_SEC): Chunk[] {
  const max = Math.floor(maxSec * rate), search = Math.floor(searchSec * rate);
  const win = Math.max(1, Math.round(0.03 * rate)), hop = Math.max(1, Math.round(0.01 * rate));
  const out: Chunk[] = [];
  let start = 0;
  while (s.length - start > max) {
    const limit = start + max;
    let best = limit, bestE = Infinity;
    for (let o = Math.max(start + 1, limit - search); o + win <= limit; o += hop) {
      const e = rms(s, o, o + win);
      if (e < bestE) { bestE = e; best = o + (win >> 1); }
    }
    out.push({ start, end: best });
    start = best;
  }
  if (s.length > start) out.push({ start, end: s.length });
  return out;
}

/** Float samples (-1..1) → PCM 16-bit little-endian bytes. */
export function floatToPcm16(f: Float32Array): Uint8Array {
  const out = new Uint8Array(f.length * 2);
  const dv = new DataView(out.buffer);
  for (let i = 0; i < f.length; i++) {
    const v = Math.max(-1, Math.min(1, f[i]!));
    dv.setInt16(i * 2, v < 0 ? Math.round(v * 32768) : Math.round(v * 32767), true);
  }
  return out;
}

/** A RIFF/WAVE file around PCM16 mono (same layout as WhisperHttpStt's writer). */
export function encodeWav(pcm: Uint8Array, rate = RATE): Uint8Array {
  const out = new Uint8Array(44 + pcm.length);
  const dv = new DataView(out.buffer);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + pcm.length, true); str(8, 'WAVE'); str(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  str(36, 'data'); dv.setUint32(40, pcm.length, true);
  out.set(pcm, 44);
  return out;
}

/** Below this level a chunk is silence: it is not sent (saves the allowance, nothing to hear). */
export const SILENCE_RMS = 0.004;

export interface PartResult {
  index: number;
  /** seconds from the start of the file */
  startSec: number;
  endSec: number;
  text: string;
  language: string;
  /** recognition failed for this part (shown to the user, never dropped silently) */
  error?: string;
  silent?: boolean;
}

export type Transcriber = (wav: Uint8Array, prompt: string, lang: string, signal?: AbortSignal) => Promise<{ text: string; language: string }>;

/** Errors after which continuing makes no sense (the server refuses everything that follows). */
export const STOP_CODES = ['free_exhausted', 'limit_reached', 'not_approved', 'unauthorized', 'provider_unavailable'];

/**
 * Transcribe the chunks one after the other, in order. Each request carries the end of the text
 * recognised so far as a prompt (names and spelling stay consistent across cuts). A failed part is
 * reported as such and the next one is tried; a refusal (allowance used up, not approved…) stops
 * and is thrown so the screen can explain it, keeping the parts already done.
 */
export async function transcribeSequential(
  samples: Float32Array, chunks: Chunk[], send: Transcriber,
  opts: { lang?: string; signal?: AbortSignal; onPart?: (r: PartResult, done: number, total: number) => void | Promise<void>; rate?: number } = {},
): Promise<PartResult[]> {
  const rate = opts.rate ?? RATE;
  const results: PartResult[] = [];
  let tail = '';
  for (let i = 0; i < chunks.length; i++) {
    if (opts.signal?.aborted) break;
    const c = chunks[i]!;
    const base: PartResult = { index: i, startSec: c.start / rate, endSec: c.end / rate, text: '', language: opts.lang ?? '' };
    let r: PartResult;
    const slice = samples.subarray(c.start, c.end);
    if (rms(slice, 0, slice.length) < SILENCE_RMS || slice.length < rate * 0.1) r = { ...base, silent: true };
    else {
      try {
        const j = await send(encodeWav(floatToPcm16(slice), rate), tail.slice(-200), opts.lang ?? '', opts.signal);
        r = { ...base, text: (j.text ?? '').trim(), language: j.language || base.language };
        if (r.text) tail = (tail + ' ' + r.text).slice(-400);
      } catch (e) {
        if (opts.signal?.aborted) break;
        const code = (e as { code?: string }).code ?? '';
        // 4.1.1: a translation service that is only failing for a moment (503 with a retry time) is not a stop
        if (STOP_CODES.includes(code) && !(code === 'provider_unavailable' && classifyFailure(e) === 'provider')) throw e;
        r = { ...base, error: code || (e as Error).message || 'failed' };
      }
    }
    results.push(r);
    await opts.onPart?.(r, i + 1, chunks.length);
  }
  return results;
}

/** "1:05" / "1:02:03" */
export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(r)}` : `${m}:${p(r)}`;
}
