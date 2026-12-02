import { normLang } from '../core/languages';
import type { Counters, Meter } from '../core/session';
import type { SttCallbacks, SttProvider, SttStream, TranslateRequest, TranslateResult, Translator } from '../core/providers/types';

/**
 * Client side of the PHP backend (server-php/api). The phone never holds a provider key: it only
 * has its own device token, which the PHP backend checks on every call.
 */
export class Api {
  constructor(private base: () => string, private token: () => Promise<string | null>) {}

  url(path: string): string { return this.base().replace(/\/+$/, '') + '/api/' + path; }

  async headers(extra: Record<string, string> = {}): Promise<Record<string, string>> {
    const t = (await this.token()) ?? '';
    // X-KL-Token as well: some shared hosts strip Authorization before PHP sees it
    return { Authorization: `Bearer ${t}`, 'X-KL-Token': t, ...extra };
  }

  async json<T>(path: string, method: 'GET' | 'POST', body?: unknown, signal?: AbortSignal): Promise<T> {
    const res = await fetch(this.url(path), {
      method, signal, cache: 'no-store',
      headers: await this.headers(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      body: body !== undefined ? JSON.stringify(body) : method === 'POST' ? '' : undefined,
    });
    if (!res.ok) throw new ApiError(res.status, await res.text().catch(() => ''));
    return (await res.json()) as T;
  }
}

export class ApiError extends Error {
  code: string;
  constructor(public status: number, body: string) {
    let code = 'http_' + status;
    try { code = (JSON.parse(body) as { error?: string }).error ?? code; } catch { /* not JSON */ }
    super(code);
    this.code = code;
  }
}

export interface SessionInfo {
  v: number;
  simulated: boolean;
  stt: 'azure' | 'whisper' | 'demo';
  tts: 'azure' | 'none' | 'demo';
  translate: 'server' | 'demo';
  azure: { region: string; voiceFemale: string; voiceMale: string };
  spellNumbers: boolean;
  usage: UsageStatus;
}
export interface UsageStatus { dayUsd: number; dayLimitUsd: number; blocked: string | null; }

/** Azure authorization tokens live 10 minutes; one is reused for 8 and then replaced. */
export function tokenSource(api: Api): () => Promise<string> {
  let cached: { token: string; at: number } | null = null;
  let pending: Promise<string> | null = null;
  return () => {
    if (cached && Date.now() - cached.at < 8 * 60_000) return Promise.resolve(cached.token);
    pending ??= api.json<{ token: string }>('token.php', 'POST')
      .then((r) => { cached = { token: r.token, at: Date.now() }; return r.token; })
      .finally(() => { pending = null; });
    return pending;
  };
}

const TRAILER = '\x1e';

/** Translation through api/translate.php. The prompt is built on the server, not here. */
export class PhpTranslator implements Translator {
  readonly name = 'server';
  constructor(private api: Api) {}

  async translate(req: TranslateRequest, onDelta: (d: string) => void, signal: AbortSignal): Promise<TranslateResult> {
    const res = await fetch(this.api.url('translate.php'), {
      method: 'POST', signal, cache: 'no-store',
      headers: await this.api.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ text: req.text, srcLang: req.srcLang, tgtLang: req.tgtLang, mode: req.mode, register: req.register, endOfPhrase: req.endOfPhrase, context: req.context }),
    });
    if (!res.ok) throw new ApiError(res.status, await res.text().catch(() => ''));
    let all = '', emitted = 0;
    const emit = () => {
      const cut = all.indexOf(TRAILER);
      const text = cut >= 0 ? all.slice(0, cut) : all;
      if (text.length > emitted) { onDelta(text.slice(emitted)); emitted = text.length; }
    };
    const reader = res.body?.getReader?.();
    if (reader) {
      const dec = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        all += dec.decode(value, { stream: true });
        emit();
      }
      all += dec.decode();
    } else all = await res.text(); // no streaming support: the whole answer at once
    emit();
    const cut = all.indexOf(TRAILER);
    if (cut < 0) throw new Error('translation was cut off');
    const trailer = JSON.parse(all.slice(cut + 1)) as { ok?: boolean; error?: string };
    if (!trailer.ok) throw new Error(trailer.error ?? 'translate_failed');
    return { text: all.slice(0, cut), inTokens: 0, outTokens: 0 }; // counted by the server
  }
}

/** Usage is accumulated here and reported to the server, which enforces the spending limits. */
export class PhpMeter implements Meter {
  private pending = { sttSeconds: 0, ttsChars: 0 };
  private status: UsageStatus;
  private timer: ReturnType<typeof setInterval>;

  constructor(private api: Api, initial: UsageStatus, private simulated: boolean, private serverCountsStt: boolean) {
    this.status = initial;
    this.timer = setInterval(() => this.flush(), 20_000);
  }

  add(d: Partial<Counters>): void {
    if (!this.serverCountsStt) this.pending.sttSeconds += d.sttSeconds ?? 0;
    this.pending.ttsChars += d.ttsChars ?? 0;
  }
  limitReached(): string | null { return this.status.blocked; }
  sessionUsd(): number { return 0; } // prices are known only to the server; the day total is shown instead
  dayUsd(): number { return this.simulated ? 0 : this.status.dayUsd; }
  dayLimitUsd(): number { return this.status.dayLimitUsd; }

  flush(): void {
    const body = this.pending;
    if (!body.sttSeconds && !body.ttsChars) return;
    this.pending = { sttSeconds: 0, ttsChars: 0 };
    this.api.json<UsageStatus>('usage.php', 'POST', body)
      .then((s) => { this.status = s; })
      .catch(() => { this.pending.sttSeconds += body.sttSeconds; this.pending.ttsChars += body.ttsChars; }); // offline: report later
  }

  stop(): void { clearInterval(this.timer); this.flush(); }
}

// ------------------------------------------------------------------------------------------------

function wav(pcm: Uint8Array, rate = 16000): Uint8Array {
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

function energy(pcm: Uint8Array, from: number, to: number): number {
  const dv = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let s = 0, n = 0;
  for (let i = from & ~1; i + 1 < to; i += 2) { const v = dv.getInt16(i, true) / 32768; s += v * v; n++; }
  return n ? Math.sqrt(s / n) : 0;
}

const BYTES_PER_SEC = 32000;
const WINDOW = 3200; // 100 ms

/**
 * Speech recognition through an OpenAI-compatible /audio/transcriptions service, via
 * api/transcribe.php. It is not a streaming recogniser: speech is cut into short recordings at
 * pauses (or after `maxSeconds` when nobody pauses) and each one is transcribed as a whole, so the
 * translation comes several seconds after the words — the price of using a free tier.
 */
export class WhisperHttpStt implements SttProvider {
  readonly name = 'whisper-http';
  constructor(private api: Api, private maxSeconds = 7, private minSeconds = 1) {}

  open(_languages: string[], cb: SttCallbacks): SttStream {
    let chunks: Uint8Array[] = [];
    let bytes = 0, quietMs = 0, voicedMs = 0, closed = false;
    let chain: Promise<void> = Promise.resolve();
    let failures = 0;

    const flush = (upTo?: number) => {
      const all = new Uint8Array(bytes);
      let off = 0;
      for (const c of chunks) { all.set(c, off); off += c.length; }
      const cut = upTo ?? all.length;
      const send = all.subarray(0, cut);
      const rest = all.slice(cut);
      chunks = rest.length ? [rest] : []; bytes = rest.length;
      const hadVoice = voicedMs >= 300;
      voicedMs = 0; quietMs = 0;
      if (!hadVoice || send.length < BYTES_PER_SEC * 0.4) return; // silence or noise: nothing to transcribe
      const body = wav(send);
      // strictly one after another, so sentences can never arrive out of order
      chain = chain.then(async () => {
        if (closed) return;
        try {
          const res = await fetch(this.api.url('transcribe.php'), { method: 'POST', cache: 'no-store', headers: await this.api.headers({ 'Content-Type': 'audio/wav' }), body: body as unknown as BodyInit });
          if (!res.ok) throw new ApiError(res.status, await res.text().catch(() => ''));
          const j = (await res.json()) as { text: string; language: string };
          failures = 0;
          if (!closed && j.text) cb.onFinal(j.text, normLang(j.language));
        } catch (e) {
          failures++;
          const err = e as ApiError;
          if (!closed) cb.onError(new Error('transcription: ' + err.message), err.status === 401 || err.status === 402 || failures >= 6);
        }
      });
    };

    return {
      write: (pcm) => {
        if (closed) return;
        chunks.push(pcm.slice()); bytes += pcm.length;
        for (let o = 0; o < pcm.length; o += WINDOW) {
          if (energy(pcm, o, Math.min(pcm.length, o + WINDOW)) > 0.008) { voicedMs += 100; quietMs = 0; } else quietMs += 100;
        }
        const seconds = bytes / BYTES_PER_SEC;
        if (quietMs >= 500 && seconds >= this.minSeconds) flush(); // a pause: send what we have
        else if (seconds >= this.maxSeconds) {
          // nobody paused: cut at the quietest moment of the last two seconds, to avoid splitting a word
          const all = new Uint8Array(bytes);
          let off = 0;
          for (const c of chunks) { all.set(c, off); off += c.length; }
          chunks = [all];
          let best = all.length, bestE = Infinity;
          for (let o = Math.max(0, all.length - 2 * BYTES_PER_SEC); o + WINDOW <= all.length - WINDOW; o += WINDOW) {
            const e = energy(all, o, o + WINDOW);
            if (e < bestE) { bestE = e; best = o + WINDOW / 2; }
          }
          const keepVoice = voicedMs;
          flush(best & ~1);
          voicedMs = Math.min(keepVoice, 300); // the remainder is the start of the next recording
        }
      },
      close: () => { closed = true; chunks = []; bytes = 0; },
    };
  }
}
