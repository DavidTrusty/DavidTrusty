import { isTemporary } from '../core/session';
import { classifyFailure, parseRetryAfter } from '../core/netCause';
import { browserOffline, noteNetError } from './netLog';
import { analyzeVoice, TURN_GAP_MS, TURN_MIN_AFTER_S, TURN_MIN_BEFORE_S, TurnBudget, turnChange } from '../core/speaker';
import { normLang } from '../core/languages';
import type { SpendMode } from '../core/protocol';
import type { Counters, Meter } from '../core/session';
import { ProviderError, type SttCallbacks, type SttProvider, type SttStream, type TranslateRequest, type TranslateResult, type Translator } from '../core/providers/types';

/**
 * Client side of the PHP backend (server-php/api). The phone never holds a provider key: it only
 * has its own device token, which the PHP backend checks on every call.
 */
export class Api {
  /** Spending mode and confidentiality of the running session; sent with every engine request. */
  ctx: { spend: SpendMode; confidential: boolean } = { spend: 'free', confidential: false };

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
      body: body !== undefined ? JSON.stringify(body) : method === 'POST' ? '{}' : undefined,
    });
    if (!res.ok) throw new ApiError(res.status, await res.text().catch(() => ''), res.headers);
    // 4.1.1: a 200 that is not JSON is not our server (a captive portal, another site at this address)
    const text = await res.text();
    try { return JSON.parse(text) as T; } catch { throw new ApiError(res.status, text, res.headers, true); }
  }
}

/** A refusal from the backend. `code` is what the app explains to the user. */
export class ApiError extends ProviderError {
  /** 4.1.1: the server's `cause` ('provider_error' | 'rate_limit'); named so as not to clash with Error.cause */
  serverCause?: string;
  /** 4.1.1: seconds to wait (body `retryAfter`, else the Retry-After header) */
  retryAfter?: number;
  /** 4.1.1: the answer was not JSON (2xx or an error page): probably not the Khmer Live server */
  notJson: boolean;
  constructor(public status: number, body: string, headers?: { get(name: string): string | null } | null, notJson?: boolean) {
    let code = 'http_' + status, resetAt: number | undefined, cause: string | undefined, retryAfter: number | undefined, json = false;
    try {
      const j = JSON.parse(body) as { error?: string; resetAt?: number; cause?: string; retryAfter?: number };
      if (j && typeof j === 'object') {
        json = true;
        code = j.error ?? code;
        resetAt = j.resetAt || undefined;
        cause = typeof j.cause === 'string' ? j.cause : undefined;
        retryAfter = typeof j.retryAfter === 'number' && j.retryAfter > 0 ? j.retryAfter : undefined;
      }
    } catch { /* not JSON */ }
    super(code, code, resetAt);
    this.serverCause = cause;
    this.retryAfter = retryAfter ?? parseRetryAfter(headers?.get?.('retry-after'));
    this.notJson = notJson ?? !json;
  }
}

export interface GeminiVoiceInfo { available: boolean; reason: string; resetAt?: number; models?: string[]; voices?: string[]; voiceFemale?: string; voiceMale?: string; genderSet?: boolean }

export interface SessionInfo {
  v: number;
  simulated: boolean;
  mode: SpendMode;
  modeCeiling: SpendMode;
  confidential: boolean;
  stt: 'azure' | 'whisper' | 'demo';
  translate: 'server' | 'demo';
  /** voice engines the server permits, best first (4.2: may include 'gemini') */
  tts: ('azure' | 'gemini' | 'device' | 'demo')[];
  /** 4.2: Gemini text-to-speech for this session (presets have no gender: the user or the owner chooses) */
  geminiVoice?: GeminiVoiceInfo;
  azure: { region: string; voiceFemale: string; voiceMale: string };
  spellNumbers: boolean;
  /** whether this session's recogniser handles spoken Khmer well (matters for two-way conversation) */
  khmerRecognition?: 'good' | 'weak' | 'simulated';
  /** 4.1.1: a renewed device token when the presented one expires within 30 days */
  renewToken?: string;
}

/** Azure authorization tokens live 10 minutes; one is reused for 8 and then replaced. */
export function tokenSource(api: Api, purpose: 'stt' | 'tts'): () => Promise<string> {
  return new AzureTokens(api, purpose).token;
}

/** token.php's answer (4.2: which Azure resource the server picked; its public name only, never a key) */
export interface AzureToken { token: string; region?: string; expiresIn?: number; res?: string; resName?: string; plan?: string }

/**
 * 4.2: the Azure token of a session, with the resource it belongs to. Usage is reported against `res`; when Azure
 * refuses that resource, `refused()` drops the token and the next one is asked with `avoid: res`, so the server
 * picks another resource (if it has one whose allowance is not the same). The server alone knows keys.
 */
export class AzureTokens {
  /** the resource of the current token ('' = not known: an older server) */
  res = '';
  resName = '';
  plan = '';
  private regionNow = '';
  private avoid = '';
  private cached: { token: string; at: number } | null = null;
  private pending: Promise<string> | null = null;

  constructor(private api: Api, private purpose: 'stt' | 'tts', private fallbackRegion = '', private clock: () => number = Date.now) {}

  /** the region of the current token's resource (resources may live in different regions) */
  get region(): string { return this.regionNow || this.fallbackRegion; }

  token = (): Promise<string> => {
    if (this.cached && this.clock() - this.cached.at < 8 * 60_000) return Promise.resolve(this.cached.token);
    const body: Record<string, unknown> = { purpose: this.purpose, mode: this.api.ctx.spend, confidential: this.api.ctx.confidential };
    if (this.avoid) body.avoid = this.avoid;
    this.pending ??= this.api.json<AzureToken>('token.php', 'POST', body)
      .then((r) => {
        this.cached = { token: r.token, at: this.clock() };
        this.res = typeof r.res === 'string' ? r.res : ''; this.resName = typeof r.resName === 'string' ? r.resName : '';
        this.plan = typeof r.plan === 'string' ? r.plan : '';
        if (typeof r.region === 'string' && r.region) this.regionNow = r.region;
        this.avoid = '';
        return r.token;
      })
      .finally(() => { this.pending = null; });
    return this.pending;
  };

  /** Azure refused the current resource: forget its token; the next token is asked with avoid = that resource. */
  refused(): string {
    const res = this.res;
    this.cached = null;
    this.avoid = res;
    return res;
  }
}

const TRAILER = '\x1e';

/** Translation through api/translate.php. The prompt is built on the server, not here. */
export class PhpTranslator implements Translator {
  readonly name = 'server';
  constructor(private api: Api) {}

  async translate(req: TranslateRequest, onDelta: (d: string) => void, signal: AbortSignal): Promise<TranslateResult> {
    try { return await this.request(req, onDelta, signal); }
    catch (e) {
      // 4.1.1: remember the cause for Diagnostics (status and code only); a cancelled request is not a failure
      if (!signal.aborted) noteNetError(classifyFailure(e, { browserOffline: browserOffline() }), e);
      throw e;
    }
  }

  private async request(req: TranslateRequest, onDelta: (d: string) => void, signal: AbortSignal): Promise<TranslateResult> {
    const res = await fetch(this.api.url('translate.php'), {
      method: 'POST', signal, cache: 'no-store',
      headers: await this.api.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        text: req.text, srcLang: req.srcLang, tgtLang: req.tgtLang, mode: req.mode, register: req.register, endOfPhrase: req.endOfPhrase, context: req.context,
        spend: this.api.ctx.spend, confidential: this.api.ctx.confidential, glossary: req.glossary,
      }),
    });
    if (!res.ok) throw new ApiError(res.status, await res.text().catch(() => ''), res.headers);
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
    let trailer: { ok?: boolean; error?: string; cause?: string };
    try { trailer = JSON.parse(all.slice(cut + 1)) as typeof trailer; } catch { throw new Error('bad trailer'); }
    if (!trailer.ok) {
      // 4.1.1: the translation services failed (not this server, not the connection): keep the code and cause
      const e = new ProviderError(trailer.error ?? 'translate_failed', trailer.error ?? 'translate_failed') as ProviderError & { serverCause?: string };
      e.serverCause = trailer.cause;
      throw e;
    }
    return { text: all.slice(0, cut), inTokens: 0, outTokens: 0 }; // counted by the server
  }
}

/**
 * Reports to the server what the phone used at Azure directly (the server cannot see that), plus
 * listening time. The server keeps the allowances and refuses at the source when one is spent.
 */
export class PhpMeter implements Meter {
  private pending = { listenSeconds: 0, azureSttSeconds: 0, azureTtsChars: 0 };
  /** 4.2: the Azure resource the pending voice characters were spoken with, characters per provider, switches */
  private res = '';
  private voice: Record<'azure' | 'gemini' | 'local' | 'device', number> = { azure: 0, gemini: 0, local: 0, device: 0 };
  private switches = 0;
  private timer: ReturnType<typeof setInterval>;
  /** set by the link: which engines are Azure right now */
  azureStt = false;
  /** 3.x: count every voice character as Azure's (4.2 links report per provider with `noteVoice` instead) */
  azureTts = false;

  constructor(private api: Api) { this.timer = setInterval(() => this.flush(), 20_000); }

  add(d: Partial<Counters>): void {
    this.pending.listenSeconds += d.sttSeconds ?? 0;
    if (this.azureStt) this.pending.azureSttSeconds += d.sttSeconds ?? 0;
    if (this.azureTts) this.pending.azureTtsChars += d.ttsChars ?? 0;
  }

  /** 4.2: characters a voice provider really spoke (Azure: with the resource of the token used). */
  noteVoice(provider: 'azure' | 'gemini' | 'local' | 'device', chars: number, res = ''): void {
    if (chars <= 0) return;
    if (provider === 'azure') {
      // one resource per report: usage is counted against the allowance that served it
      if (res !== this.res && this.pending.azureTtsChars > 0) this.flush();
      this.res = res;
      this.pending.azureTtsChars += chars;
    }
    this.voice[provider] += chars;
  }

  /** 4.2: the voice changed provider (one per switch) */
  noteSwitch(): void { this.switches++; }

  /** 4.2: Azure refused a resource (quota | rate | auth | error): told to the server at once, counts only. */
  refused(res: string, kind: 'quota' | 'rate' | 'auth' | 'error', use: 'tts' | 'stt' = 'tts'): void {
    if (!res) return;
    this.api.json('usage.php', 'POST', { listenSeconds: 0, azureSttSeconds: 0, azureTtsChars: 0, azureRefused: { res, kind, use } }).catch(() => undefined);
  }

  limitReached(): string | null { return null; } // the server refuses at the source
  sessionUsd(): number { return 0; }
  dayUsd(): number { return 0; }
  dayLimitUsd(): number { return 0; }

  flush(): void {
    const body = this.pending;
    const voice = this.voice, switches = this.switches, res = this.res;
    const anyVoice = Object.values(voice).some((n) => n > 0);
    if (!body.listenSeconds && !body.azureSttSeconds && !body.azureTtsChars && !anyVoice && !switches) return;
    this.pending = { listenSeconds: 0, azureSttSeconds: 0, azureTtsChars: 0 };
    this.voice = { azure: 0, gemini: 0, local: 0, device: 0 }; this.switches = 0;
    const send: Record<string, unknown> = { ...body };
    if (res && body.azureTtsChars) send.azureRes = res;
    if (anyVoice) send.voiceChars = voice;
    if (switches) send.voiceSwitches = switches;
    this.api.json('usage.php', 'POST', send).catch(() => {
      // offline: report later
      this.pending.listenSeconds += body.listenSeconds; this.pending.azureSttSeconds += body.azureSttSeconds; this.pending.azureTtsChars += body.azureTtsChars;
      for (const k of Object.keys(voice) as (keyof typeof voice)[]) this.voice[k] += voice[k];
      this.switches += switches;
    });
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

function b64utf8(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

const BYTES_PER_SEC = 32000;
const WINDOW = 3200; // 100 ms

/**
 * How long a recording may get before it is sent even though nobody paused.
 * Shorter = the Khmer voice follows sooner; longer = fewer requests, so the daily free allowance
 * lasts more hours (free tiers count requests, and bill a minimum length per request).
 */
export type Pace = 'fast' | 'balanced' | 'saver';
export const PACE: Record<Pace, { max: number; min: number; pauseMs: number }> = {
  fast: { max: 4, min: 1.5, pauseMs: 300 },
  balanced: { max: 6, min: 2.5, pauseMs: 400 },
  saver: { max: 9, min: 4, pauseMs: 500 },
};

interface TranscribeReply { text: string; language: string; provider: string; remainingRequests: number | null; rpm: number; }

/**
 * Speech recognition through an OpenAI-compatible /audio/transcriptions service (e.g. a free
 * Whisper tier), via api/transcribe.php. It is not a streaming recogniser: speech is cut into
 * short recordings and each is transcribed as a whole. What keeps the delay and the request count
 * down:
 *  - a recording ends at the first pause once it has a minimum length, or at the quietest moment
 *    near the maximum length when nobody pauses (never in the middle of a loud syllable);
 *  - up to two recordings are transcribed at the same time, results are delivered in order;
 *  - the previous words are sent as context, so names and spelling stay consistent across cuts;
 *  - once the language is clear it is sent as a hint (faster, fewer wrong-language guesses), and
 *    re-checked regularly so a change of language is still noticed;
 *  - when the day's remaining requests run low, recordings get longer by themselves.
 */
export class WhisperHttpStt implements SttProvider {
  readonly name = 'whisper-http';
  /** `turns` (3.9 Smart Dubbing 2.0): also cut where the speaker changes (Live media with automatic voice matching only). */
  constructor(private api: Api, private pace: () => Pace = () => 'balanced', private turns: () => boolean = () => false, private clock: () => number = Date.now) {}
  /** 3.9: recordings cut at a change of speaker (for diagnostics and tests) */
  turnCuts = 0;

  open(languages: string[], cb: SttCallbacks): SttStream {
    // exactly one possible language (the user fixed who is speaking): tell the recogniser, always
    const fixed = languages.length === 1 ? languages[0]! : '';
    let chunks: Uint8Array[] = [];
    let bytes = 0, quietMs = 0, voicedMs = 0, closed = false, failures = 0;
    let seq = 0, nextDeliver = 0, inFlight = 0;
    const done = new Map<number, { text: string; lang: string; pcm?: Uint8Array; turn?: boolean } | null>();
    let gapAt = 0, nextTurn = false;
    const budget = new TurnBudget();
    const waiting: (() => void)[] = [];
    let tail = '';              // last recognised words, as context for the next recording
    let lang = '', langRuns = 0, sinceCheck = 0;
    let stretch = 1;            // >1 when the daily allowance is running low

    const limits = () => {
      const p = PACE[this.pace()];
      return { max: Math.min(25, p.max * stretch), min: Math.min(10, p.min * stretch), pauseMs: p.pauseMs };
    };

    const deliver = () => {
      while (done.has(nextDeliver)) {
        const r = done.get(nextDeliver)!;
        done.delete(nextDeliver++);
        if (r && r.text && !closed) cb.onFinal(r.text, r.lang, r.pcm, r.turn);
      }
    };

    const send = async (id: number, body: Uint8Array, pcm: Uint8Array, turn = false) => {
      if (inFlight >= 2) await new Promise<void>((r) => waiting.push(r));
      inFlight++;
      try {
        if (closed) return;
        // hint the language when it has been stable; every 6th recording goes without, as a re-check
        const useHint = fixed !== '' || (lang !== '' && langRuns >= 2 && sinceCheck < 5);
        sinceCheck = useHint ? sinceCheck + 1 : 0;
        const res = await fetch(this.api.url('transcribe.php'), {
          method: 'POST', cache: 'no-store', body: body as unknown as BodyInit,
          headers: await this.api.headers({
            'Content-Type': 'audio/wav', 'X-KL-Spend': this.api.ctx.spend, 'X-KL-Confidential': this.api.ctx.confidential ? '1' : '0',
            ...(useHint ? { 'X-KL-Lang': fixed || lang } : {}), ...(tail ? { 'X-KL-Prompt': b64utf8(tail) } : {}),
          }),
        });
        if (!res.ok) throw new ApiError(res.status, await res.text().catch(() => ''), res.headers);
        const raw = await res.text();
        let j: TranscribeReply;
        try { j = JSON.parse(raw) as TranscribeReply; } catch { throw new ApiError(res.status, raw, res.headers, true); }
        failures = 0;
        const l = fixed || (normLang(j.language) === 'und' ? lang : normLang(j.language));
        if (j.text) {
          if (l === lang) langRuns++; else { lang = l; langRuns = 1; }
          tail = (tail + ' ' + j.text).slice(-200);
        }
        if (typeof j.remainingRequests === 'number') stretch = j.remainingRequests > 900 ? 1 : j.remainingRequests > 400 ? 1.4 : j.remainingRequests > 150 ? 2 : 3;
        done.set(id, j.text ? { text: j.text, lang: l || 'und', pcm, turn } : null);
      } catch (e) {
        done.set(id, null);
        failures++;
        const err = e as ApiError;
        // 3.6.1: only a real stop (allowance gone for the day, not approved, signed out) ends the session. A per-minute
        // limit or a run of failed recordings (network) does not: the session reopens with back-off until it works again.
        noteNetError(classifyFailure(err, { browserOffline: browserOffline() }), err);
        const stop = ['free_exhausted', 'limit_reached', 'not_approved', 'unauthorized'].includes(err.code ?? '') && !isTemporary(err);
        // 4.1.1: a network failure (TypeError, no HTTP answer) is passed on as it is, so it is classified
        // as "could not reach the server" — never as a provider refusal or "no internet"
        if (!closed) cb.onError(err.code ? err : Object.assign(new ProviderError('transcription: ' + err.message), { name: err.name }), stop);
      } finally {
        inFlight--;
        waiting.shift()?.();
        deliver();
      }
    };

    const flush = (upTo?: number, turnCut = false) => {
      const all = new Uint8Array(bytes);
      let off = 0;
      for (const c of chunks) { all.set(c, off); off += c.length; }
      const cut = upTo ?? all.length;
      const part = all.subarray(0, cut);
      const rest = all.slice(cut);
      chunks = rest.length ? [rest] : []; bytes = rest.length;
      const hadVoice = voicedMs >= 300;
      voicedMs = 0; quietMs = 0; gapAt = 0;
      const turn = nextTurn; nextTurn = turnCut;
      if (turnCut) for (let o = 0; o + WINDOW <= rest.length; o += WINDOW) { if (energy(rest, o, o + WINDOW) > 0.008) { voicedMs += 100; quietMs = 0; } else quietMs += 100; }
      if (!hadVoice || part.length < BYTES_PER_SEC * 0.4) return; // silence or noise: nothing to transcribe
      void send(seq++, wav(part), part, turn);
    };

    return {
      write: (pcm) => {
        if (closed) return;
        const startAt = bytes;
        chunks.push(pcm.slice()); bytes += pcm.length;
        for (let o = 0; o < pcm.length; o += WINDOW) {
          if (energy(pcm, o, Math.min(pcm.length, o + WINDOW)) > 0.008) {
            // 3.9: voice resumes after a short gap → a possible change of speaker, judged once enough of the new voice is heard
            if (quietMs >= TURN_GAP_MS && startAt + o >= TURN_MIN_BEFORE_S * BYTES_PER_SEC) gapAt = (startAt + o) & ~1;
            voicedMs += 100; quietMs = 0;
          } else quietMs += 100;
        }
        if (gapAt && bytes - gapAt >= TURN_MIN_AFTER_S * BYTES_PER_SEC) {
          const at = gapAt; gapAt = 0;
          if (this.turns()) {
            const all = new Uint8Array(bytes);
            let off = 0;
            for (const c of chunks) { all.set(c, off); off += c.length; }
            chunks = [all];
            const before = analyzeVoice(all.slice(Math.max(0, at - 2.5 * BYTES_PER_SEC) & ~1, at));
            const after = analyzeVoice(all.slice(at, Math.min(bytes, at + 2.5 * BYTES_PER_SEC) & ~1));
            if (turnChange(before, after) && budget.take(this.clock())) { this.turnCuts++; flush(at, true); return; }
          }
        }
        const L = limits();
        const seconds = bytes / BYTES_PER_SEC;
        // a pause once the recording is long enough — or a long pause whatever its length, so the
        // last words before a silence are never left waiting
        if ((quietMs >= L.pauseMs && seconds >= L.min) || quietMs >= 1500) flush();
        else if (seconds >= L.max) {
          // nobody paused: cut at the quietest moment of the last 1.5 seconds, to avoid splitting a word
          const all = new Uint8Array(bytes);
          let off = 0;
          for (const c of chunks) { all.set(c, off); off += c.length; }
          chunks = [all];
          let best = all.length, bestE = Infinity;
          for (let o = Math.max(0, all.length - 1.5 * BYTES_PER_SEC); o + WINDOW <= all.length - WINDOW; o += WINDOW) {
            const e = energy(all, o, o + WINDOW);
            if (e < bestE) { bestE = e; best = o + WINDOW / 2; }
          }
          const keepVoice = voicedMs;
          flush(best & ~1);
          voicedMs = Math.min(keepVoice, 300); // the remainder is the start of the next recording
        }
      },
      close: () => { closed = true; chunks = []; bytes = 0; for (const w of waiting.splice(0)) w(); },
    };
  }
}
