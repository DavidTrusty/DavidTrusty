/**
 * Gemini Live Translate wire format (3.5, EXPERIMENTAL). Platform-neutral: runs in the browser and in Node.
 * The Android app has the same logic in core/GeminiLive.kt; keep the two in step.
 *
 * Field names follow Google's pages read on 4 Dec 2026 (live-translate guide, api-reference/live):
 *   client:  {"setup": …}   {"realtimeInput":{"audio":{"data":"<base64>","mimeType":"audio/pcm;rate=16000"}}}
 *   server:  setupComplete · serverContent{modelTurn.parts[].inlineData.data, inputTranscription.text,
 *            outputTranscription.text, turnComplete, generationComplete, interrupted} · goAway{timeLeft}
 *            · sessionResumptionUpdate{newHandle, resumable} · usageMetadata{totalTokenCount}
 * Nothing here was run against the real service in the build environment.
 */

/** What api/live_token.php hands out: a single-use token locked to `setup`. Never a permanent key. */
export interface LiveGrant {
  token: string;
  wsUrls: string[];
  setup: Record<string, unknown>;
  model: string;
  voice: string;
  expiresIn: number;
  resumption: boolean;
  /** 3.6: 'replicate' = no preset voice, Google imitates each speaker; 'preset' = one voice for everyone */
  voiceMode?: 'replicate' | 'preset';
  /** 3.6: 'male' | 'female' when the owner configured a preset for that choice; '' = not known */
  voiceGender?: string;
  voiceNote?: string;
}

export type LiveEvent =
  | { t: 'ready' }
  | { t: 'audio'; pcm: Uint8Array } // PCM16LE mono 24 kHz
  | { t: 'input'; text: string; lang: string }
  | { t: 'output'; text: string }
  | { t: 'turn' } // the model finished a stretch of translation
  | { t: 'interrupted' }
  | { t: 'goAway'; ms: number }
  | { t: 'handle'; handle: string }
  | { t: 'usage'; totalTokens: number };

export const INPUT_MIME = 'audio/pcm;rate=16000';

export function wsAddress(url: string, token: string): string {
  return url + (url.includes('?') ? '&' : '?') + 'access_token=' + encodeURIComponent(token);
}

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export const setupMessage = (g: Pick<LiveGrant, 'setup'>): string => JSON.stringify({ setup: g.setup });
export const audioMessage = (pcm: Uint8Array): string => JSON.stringify({ realtimeInput: { audio: { data: toBase64(pcm), mimeType: INPUT_MIME } } });

/** "5s", "4.500s" (protobuf duration) or a number of seconds → milliseconds; unknown → 0. */
export function durationMs(v: unknown): number {
  if (typeof v === 'number') return Math.max(0, v * 1000);
  if (typeof v === 'string') { const m = /^(\d+(?:\.\d+)?)s$/.exec(v.trim()); if (m) return Math.round(parseFloat(m[1]!) * 1000); }
  if (v && typeof v === 'object') { const o = v as { seconds?: unknown; nanos?: unknown }; return Math.round(Number(o.seconds ?? 0) * 1000 + Number(o.nanos ?? 0) / 1e6); }
  return 0;
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null);

/** One server message → the events it carries, in the order they must be handled. Unknown fields are ignored. */
export function parseServer(text: string): LiveEvent[] {
  let m: Json | null;
  try { m = obj(JSON.parse(text)); } catch { return []; }
  if (!m) return [];
  const out: LiveEvent[] = [];
  if ('setupComplete' in m) out.push({ t: 'ready' });
  const sc = obj(m.serverContent);
  if (sc) {
    const it = obj(sc.inputTranscription);
    if (it && typeof it.text === 'string' && it.text) out.push({ t: 'input', text: it.text, lang: typeof it.languageCode === 'string' ? it.languageCode : '' });
    const parts = obj(sc.modelTurn)?.parts;
    if (Array.isArray(parts)) for (const p of parts) {
      const d = obj(obj(p)?.inlineData)?.data;
      if (typeof d === 'string' && d) { try { out.push({ t: 'audio', pcm: fromBase64(d) }); } catch { /* malformed chunk */ } }
    }
    const ot = obj(sc.outputTranscription);
    if (ot && typeof ot.text === 'string' && ot.text) out.push({ t: 'output', text: ot.text });
    if (sc.interrupted === true) out.push({ t: 'interrupted' });
    if (sc.turnComplete === true || sc.generationComplete === true) out.push({ t: 'turn' });
  }
  const ga = obj(m.goAway);
  if (ga) out.push({ t: 'goAway', ms: durationMs(ga.timeLeft) });
  const ru = obj(m.sessionResumptionUpdate);
  if (ru && ru.resumable !== false && typeof ru.newHandle === 'string' && ru.newHandle) out.push({ t: 'handle', handle: ru.newHandle });
  const um = obj(m.usageMetadata);
  if (um && typeof um.totalTokenCount === 'number') out.push({ t: 'usage', totalTokens: um.totalTokenCount });
  return out;
}

/** Does this refusal text mean "allowance used up"? (Google documents 429 RESOURCE_EXHAUSTED; close codes are not documented.) */
export const looksLikeQuota = (reason: string): boolean => /RESOURCE_EXHAUSTED|quota|rate.?limit|\b429\b|\b402\b|billing/i.test(reason);

// ------------------------------------------------------------------------------------------------

export interface TranscriptLine { id: number; src: string; text: string; lang: string; done: boolean }

/**
 * Turns the two streams of text fragments into numbered subtitle lines, each exactly once.
 * A line ends when the model says its turn is complete, or — because a continuous translation may
 * never say so — when the Khmer text ends a sentence and is long enough, or the line is old.
 */
export class TranscriptAssembler {
  private id = 0;
  private src = ''; private text = ''; private lang = '';
  private startedAt = 0;
  private open = false;
  constructor(private emit: (l: TranscriptLine) => void, private opts = { minChars: 40, maxChars: 220, maxAgeMs: 12000 }, firstId = 1) { this.id = firstId - 1; }

  get currentId(): number { return this.open ? this.id : this.id + 1; }
  get lastId(): number { return this.id; }

  private begin(now: number): void { if (!this.open) { this.open = true; this.id++; this.src = ''; this.text = ''; this.startedAt = now; } }

  input(text: string, lang: string, now: number): void {
    this.begin(now);
    this.src += text; if (lang) this.lang = lang;
    this.emit(this.line(false));
  }

  output(text: string, now: number): void {
    this.begin(now);
    this.text += text;
    const t = this.text.trimEnd();
    const sentenceEnd = /[។៕.!?…]$/.test(t);
    if ((sentenceEnd && t.length >= this.opts.minChars) || t.length >= this.opts.maxChars || now - this.startedAt >= this.opts.maxAgeMs) this.cut();
    else this.emit(this.line(false));
  }

  /** The model's turn is over, or the connection is being replaced: close the line that is open. */
  cut(): void {
    if (!this.open) return;
    this.open = false;
    if (this.src.trim() || this.text.trim()) this.emit(this.line(true));
  }

  private line(done: boolean): TranscriptLine { return { id: this.id, src: this.src.trim(), text: this.text.trim(), lang: this.lang, done }; }
}
