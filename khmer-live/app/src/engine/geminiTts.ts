import type { TtsProvider, TtsRequest } from '../core/providers/types';
import { ApiError, type Api } from './phpProviders';

/**
 * 4.2: Gemini text-to-speech through the Khmer Live server (`api/voice.php`; the key stays there).
 * The answer is raw PCM16LE, 24 kHz, mono, played by the app's own output path like Azure's voice, so the
 * loudness stage and the boost apply (rule 21). A refusal is the server's JSON (402 / 429 / 503 / 403) and is
 * thrown as an ApiError, which netCause classifies.
 *
 * Google's preset voices have no gender. `voice` is the preset the user chose in Compare voices for male or
 * female sentences; without a choice the server's own setting is used ('male' / 'female').
 * Never for a confidential session and never for a session kind the server did not allow (it refuses as well).
 */

export const GEMINI_RATE = 24000;

export interface VoiceSpoken { provider: string; voice: string }

export interface GeminiVoiceRequest { text: string; voice: string; kind: string; rate?: number; style?: 'natural' | 'calm' | 'lively' | 'serious' | 'gentle' }

/** Strictly a preset-like name, or the gender words the server maps itself. */
export const isPresetName = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z]{2,24}$/.test(v);

/**
 * One request to voice.php. Streams the PCM as it arrives (even byte counts only) and returns which model and
 * preset really spoke (X-KL-Provider / X-KL-Voice).
 */
export async function fetchGeminiVoice(api: Api, req: GeminiVoiceRequest, onPcm: (pcm: Uint8Array) => void, signal: AbortSignal): Promise<VoiceSpoken> {
  const res = await fetch(api.url('voice.php'), {
    method: 'POST', signal, cache: 'no-store',
    headers: await api.headers({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      text: req.text, voice: req.voice, kind: req.kind, rate: Math.min(1.3, Math.max(0.8, req.rate ?? 1)), style: req.style ?? 'natural',
      spend: api.ctx.spend, confidential: api.ctx.confidential,
    }),
  });
  if (!res.ok) throw new ApiError(res.status, await res.text().catch(() => ''), res.headers);
  const type = (res.headers.get('content-type') ?? '').toLowerCase();
  if (!type.startsWith('audio/l16')) throw new ApiError(res.status, await res.text().catch(() => ''), res.headers, true);
  const spoken = { provider: res.headers.get('x-kl-provider') ?? '', voice: res.headers.get('x-kl-voice') ?? '' };
  let carry: Uint8Array | null = null;
  const emit = (b: Uint8Array) => {
    let x = b;
    if (carry) { const j = new Uint8Array(carry.length + b.length); j.set(carry); j.set(b, carry.length); x = j; carry = null; }
    if (x.length % 2) { carry = x.slice(x.length - 1); x = x.subarray(0, x.length - 1); }
    if (x.length && !signal.aborted) onPcm(x.slice());
  };
  const reader = res.body?.getReader?.();
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value?.length) emit(value);
    }
  } else emit(new Uint8Array(await res.arrayBuffer()));
  return spoken;
}

/** A WAV file around PCM16 mono (for the data-saver path, which plays whole encoded sentences). */
export function pcmToWav(pcm: Uint8Array, rate = GEMINI_RATE): Uint8Array {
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

/** Pieces of at most `max` characters, cut after punctuation or a space where possible. */
export function splitForVoice(text: string, max: number): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const head = rest.slice(0, max);
    let cut = Math.max(head.lastIndexOf('។'), head.lastIndexOf('. '), head.lastIndexOf('? '), head.lastIndexOf('! '), head.lastIndexOf(', '));
    if (cut < max / 3) cut = head.lastIndexOf(' ');
    if (cut < max / 3) cut = max - 1;
    out.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) out.push(rest);
  return out;
}

export class GeminiTts implements TtsProvider {
  readonly name = 'gemini-tts';
  /** what really spoke the last sentence (from the server's headers) */
  last: VoiceSpoken | null = null;

  /**
   * `presets()`: the user's choice for male and female sentences ('' = the server's setting).
   * `kind`: the session kind sent to the server ('tv' in Live media).
   */
  constructor(private api: Api, private kind: string, private presets: () => { male: string; female: string } = () => ({ male: '', female: '' })) {}

  /** The voice asked for a sentence of this gender. */
  voiceFor(gender: 'female' | 'male'): string {
    const p = this.presets()[gender];
    return isPresetName(p) ? p : gender;
  }

  async synthesize(req: TtsRequest, onChunk: (audio: Uint8Array) => void, signal: AbortSignal): Promise<void> {
    if (this.api.ctx.confidential) throw new ApiError(403, JSON.stringify({ error: 'not_approved' }));
    if (req.lang !== 'km') throw Object.assign(new Error(`no voice for language ${req.lang}`), { code: 'no_voice' });
    const parts: Uint8Array[] = [];
    const whole = req.format === 'mp3';
    // the server takes up to 500 characters per request: a longer sentence is spoken in pieces, nothing is cut off
    for (const piece of splitForVoice(req.text, 480)) {
      if (signal.aborted) return;
      this.last = await fetchGeminiVoice(this.api, { text: piece, voice: this.voiceFor(req.gender), kind: this.kind, rate: req.rate }, (pcm) => {
        if (whole) parts.push(pcm); else onChunk(pcm);
      }, signal);
    }
    if (whole && parts.length && !signal.aborted) {
      const n = parts.reduce((a, p) => a + p.length, 0);
      const pcm = new Uint8Array(n); let o = 0;
      for (const p of parts) { pcm.set(p, o); o += p.length; }
      onChunk(pcmToWav(pcm)); // decoded as one file and levelled like any encoded sentence
    }
  }
}
