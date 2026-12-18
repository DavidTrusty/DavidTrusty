import { classifyFailure, retryAfterMs, type NetCause } from '../core/netCause';
import { azureRefusalKind, type AzureTts } from '../core/providers/azure-tts';
import type { TtsProvider, TtsRequest } from '../core/providers/types';
import { VoiceRouter, type SwitchWhy, type VoiceOutcome, type VoiceProviderId, type VoiceStateKind } from '../core/voiceRouter';
import { GeminiTts } from './geminiTts';
import type { AzureTokens } from './phpProviders';

/**
 * 4.2 Smart Voice Manager, the web engine's voice stage (docs/VOICE_MANAGER_4.2.md). Replaces the 3.x FallbackTts
 * for sessions run by localLink: every sentence is spoken by the first ready provider in the user's order (∩ what
 * the server allowed); a failure moves that one sentence to the next provider once; providers come back by
 * themselves at a later sentence (core/voiceRouter.ts). Only the voice stage changes: recognition, translation and
 * subtitles are untouched and Live media is never restarted for a voice change.
 *
 * Efficiency (§4): audio made for a sentence is kept in memory for this session only (≤ 40 sentences, ≤ 8 MB, LRU;
 * never for a confidential session, never on disk); the same sentence again, or while its first request is still
 * running, is spoken from that audio. Text without letters (♪, [music], (applause)) is not sent anywhere.
 */

/** Text with nothing to say: no letters once music signs and bracketed noise ([music], (applause)) are removed. */
export function hasSpeech(text: string): boolean {
  const rest = text.replace(/\[[^\]]*\]|\([^)]*\)|（[^）]*）|[♪♫♬♩🎵🎶]/gu, ' ');
  return /\p{L}/u.test(rest);
}

/** Session-only audio memory: least recently used first out. */
export class VoiceCache {
  private map = new Map<string, Uint8Array[]>();
  private bytes = 0;
  hits = 0;
  constructor(readonly maxEntries = 40, readonly maxBytes = 8 * 1024 * 1024) {}
  get size(): number { return this.map.size; }
  get totalBytes(): number { return this.bytes; }
  get(key: string): Uint8Array[] | null {
    const v = this.map.get(key);
    if (!v) return null;
    this.map.delete(key); this.map.set(key, v); // most recent
    this.hits++;
    return v;
  }
  set(key: string, chunks: Uint8Array[]): void {
    const n = chunks.reduce((a, c) => a + c.length, 0);
    if (!n || n > this.maxBytes) return;
    const old = this.map.get(key);
    if (old) { this.map.delete(key); this.bytes -= old.reduce((a, c) => a + c.length, 0); }
    this.map.set(key, chunks); this.bytes += n;
    while (this.map.size > this.maxEntries || this.bytes > this.maxBytes) {
      const first = this.map.keys().next().value as string;
      const v = this.map.get(first)!;
      this.map.delete(first); this.bytes -= v.reduce((a, c) => a + c.length, 0);
    }
  }
  clear(): void { this.map.clear(); this.bytes = 0; }
}

export interface VoiceSwitchEvent { at: number; from: VoiceProviderId; to: VoiceProviderId; why: SwitchWhy; /** ms since 1970 when the previous voice may come back, when known */ until: number | null }

/** What Diagnostics and the AI Usage screen show about the running (or last) session. Numbers and names only: no text, no keys. */
export const voiceDiag = {
  running: false,
  order: [] as VoiceProviderId[],
  allowed: [] as VoiceProviderId[],
  states: {} as Partial<Record<VoiceProviderId, { kind: VoiceStateKind; until: number }>>,
  /** the provider and voice that spoke the last sentence */
  active: null as { provider: VoiceProviderId; voice: string } | null,
  switches: 0,
  events: [] as VoiceSwitchEvent[],
  cacheHits: 0,
  skippedNoSpeech: 0,
  reset(): void {
    this.running = false; this.order = []; this.allowed = []; this.states = {}; this.active = null; this.switches = 0; this.events = []; this.cacheHits = 0; this.skippedNoSpeech = 0;
  },
};

export interface VoiceMeter {
  noteVoice(provider: VoiceProviderId, chars: number, res?: string): void;
  noteSwitch(): void;
  refused(res: string, kind: 'quota' | 'rate' | 'auth' | 'error'): void;
}

export interface ManagedTtsOptions {
  engines: Partial<Record<VoiceProviderId, TtsProvider>>;
  /** what the server allowed for this session, in its order (ids this device cannot do are already left out) */
  allowed: VoiceProviderId[];
  /** the user's order (`voiceOrder`), read at every sentence */
  order: () => readonly string[];
  /** the Azure token of this session (resource, avoid on refusal) */
  azureTokens?: AzureTokens;
  meter?: VoiceMeter;
  /** a confidential session: nothing is kept, even in memory */
  confidential: boolean;
  offline?: () => boolean;
  now?: () => number;
  /** one notice per switch: names both providers and the reason class */
  onSwitch?: (e: VoiceSwitchEvent) => void;
  /** nothing could speak (announced once until a voice speaks again) */
  onNone?: () => void;
  /** set to null for no memory (tests) */
  cache?: VoiceCache | null;
}

type Attempt = VoiceOutcome | 'skip';

export class ManagedTts implements TtsProvider {
  readonly router: VoiceRouter;
  readonly cache: VoiceCache | null;
  private inflight = new Map<string, Promise<Uint8Array[] | null>>();
  private announcedNone = false;
  private clock: () => number;

  constructor(private o: ManagedTtsOptions) {
    this.router = new VoiceRouter(o.order(), o.allowed);
    this.cache = o.confidential ? null : o.cache === undefined ? new VoiceCache() : o.cache;
    this.clock = o.now ?? Date.now;
    voiceDiag.reset();
    voiceDiag.running = true;
    this.publish();
  }

  get name(): string {
    const first = this.router.candidates(this.clock())[0];
    return (first && this.o.engines[first]?.name) || 'none';
  }

  /** The voice a provider will use for this request (cache key and "which voice really spoke"). */
  private voiceName(id: VoiceProviderId, req: TtsRequest): string {
    const e = this.o.engines[id];
    if (id === 'azure') return (e as AzureTts & { voiceFor?: AzureTts['voiceFor'] }).voiceFor?.(req.lang, req.gender) ?? req.gender;
    if (id === 'gemini' && e instanceof GeminiTts) return e.voiceFor(req.gender);
    return id === 'device' ? 'device' : req.gender;
  }

  private key(id: VoiceProviderId, req: TtsRequest): string | null {
    if (!this.cache || id === 'device' || id === 'local') return null; // the device speaks by itself: nothing to keep
    return [id, this.voiceName(id, req), req.lang, req.rate.toFixed(2), Math.round(req.pitchPct ?? 0), req.format, req.text].join('|');
  }

  async synthesize(req: TtsRequest, onChunk: (audio: Uint8Array) => void, signal: AbortSignal): Promise<void> {
    if (!hasSpeech(req.text)) { voiceDiag.skippedNoSpeech++; return; } // ♪, [music], (applause): nothing to say, nothing sent
    this.router.setOrder(this.o.order());
    const now = this.clock();
    let spoke: VoiceProviderId | null = null;
    let voice = '';
    for (const id of this.router.candidates(now)) {
      if (signal.aborted) return;
      const engine = this.o.engines[id];
      if (!engine) continue;
      const key = this.key(id, req);
      // the same sentence again (or still being made): its audio, without a new request
      const kept = key ? this.cache!.get(key) ?? (this.inflight.has(key) ? await this.inflight.get(key)! : null) : null;
      if (kept && kept.length) {
        for (const c of kept) { if (signal.aborted) return; onChunk(c); }
        voiceDiag.cacheHits = this.cache?.hits ?? voiceDiag.cacheHits;
        spoke = id; voice = this.voiceName(id, req);
        break;
      }
      const chunks: Uint8Array[] = [];
      let produced = false;
      const run = this.attempt(id, engine, req, (a) => { produced = true; chunks.push(a); onChunk(a); }, signal);
      let settle: (v: Uint8Array[] | null) => void = () => undefined;
      if (key) this.inflight.set(key, new Promise((r) => { settle = r; }));
      let r: Attempt;
      try { r = await run; }
      catch (e) { settle(null); if (key) this.inflight.delete(key); throw e; }
      if (key) { this.inflight.delete(key); settle(r === 'ok' ? chunks : null); }
      if (signal.aborted) return;
      if (r === 'skip') continue;
      if (r !== 'ok' && produced) throw new Error('voice cut off'); // part of the sentence was heard: never spoken twice
      this.router.report(id, r, this.clock());
      if (r === 'ok') {
        spoke = id;
        voice = id === 'gemini' && engine instanceof GeminiTts && engine.last?.voice ? engine.last.voice : this.voiceName(id, req);
        if (key && chunks.length) this.cache!.set(key, chunks);
        this.o.meter?.noteVoice(id, req.text.length, id === 'azure' ? this.o.azureTokens?.res ?? '' : '');
        break;
      }
    }
    const { switched, from } = this.router.finish(spoke);
    if (spoke) {
      this.announcedNone = false;
      voiceDiag.active = { provider: spoke, voice };
      if (switched && from) {
        const s = this.router.state(from, this.clock());
        const e: VoiceSwitchEvent = { at: this.clock(), from, to: spoke, why: this.router.why(from, spoke, this.clock()), until: s.kind === 'ready' || s.kind === 'off' ? null : s.until };
        this.o.meter?.noteSwitch();
        voiceDiag.switches = this.router.switches;
        voiceDiag.events = [...voiceDiag.events, e].slice(-20);
        this.o.onSwitch?.(e);
      }
    } else if (!this.announcedNone && !signal.aborted) {
      // nothing could speak this sentence: the subtitles stay, and this is said once (not for every sentence)
      this.announcedNone = true;
      this.o.onNone?.();
    }
    this.publish();
  }

  /** One provider, one sentence. Azure: a refusal by Azure is reported and the same sentence is tried once more with another resource. */
  private async attempt(id: VoiceProviderId, engine: TtsProvider, req: TtsRequest, onChunk: (a: Uint8Array) => void, signal: AbortSignal): Promise<Attempt> {
    let produced = false;
    const out = (a: Uint8Array) => { produced = true; onChunk(a); };
    const once = async (): Promise<unknown> => {
      try { await engine.synthesize(req, out, signal); return null; } catch (e) { return e ?? new Error('voice failed'); }
    };
    let err = await once();
    if (!err || signal.aborted) return 'ok';
    if (produced) throw err;
    if (isNoVoice(err)) return 'skip'; // no voice for THIS language on this engine (a conversation's other language)
    const tokens = this.o.azureTokens;
    if (id === 'azure' && tokens && isAzureRefusal(err)) {
      // Azure itself refused (the token was given): tell the server, drop the token, ask for another resource once
      const res = tokens.refused();
      this.o.meter?.refused(res, azureRefusalKind(err));
      (engine as AzureTts).retire?.();
      err = await once();
      if (!err || signal.aborted) return 'ok';
      if (produced) throw err;
      if (isAzureRefusal(err)) return { cause: this.offline() ? 'offline' : 'provider' }; // rests a minute; the server now knows
    }
    if (id === 'device' && !isServerAnswer(err)) return { cause: 'provider' }; // the phone's own engine failed
    return this.outcome(err);
  }

  private offline(): boolean { return this.o.offline?.() ?? false; }

  private outcome(err: unknown): VoiceOutcome {
    const now = this.clock();
    const cause: NetCause = classifyFailure(err, { browserOffline: this.offline() }, now);
    const f = err as { resetAt?: number };
    // a used-up allowance comes back at the server's reset time (next day / next month), not within 15 minutes
    const until = cause === 'quota' && f.resetAt ? f.resetAt * 1000 : (() => { const w = retryAfterMs(err, now); return w ? now + w : undefined; })();
    return until ? { cause, untilMs: until } : { cause };
  }

  private publish(): void {
    const now = this.clock();
    voiceDiag.order = this.router.providers();
    voiceDiag.allowed = [...this.o.allowed];
    voiceDiag.states = Object.fromEntries(voiceDiag.order.map((id) => { const s = this.router.state(id, now); return [id, { kind: s.kind, until: s.until }]; }));
  }

  close(): void {
    for (const e of Object.values(this.o.engines)) e?.close?.();
    this.cache?.clear(); // memory only, for this session only
    this.inflight.clear();
    voiceDiag.running = false;
  }
}

const isNoVoice = (e: unknown): boolean => {
  const x = e as { code?: string; message?: string };
  return x?.code === 'no_voice' || /no voice for language/.test(x?.message ?? '');
};
/** Azure's own service refused or failed a synthesis (AzureTts reports these as 'Azure TTS: …') */
const isAzureRefusal = (e: unknown): boolean => /^Azure TTS:/.test((e as { message?: string })?.message ?? '');
/** an answer of the Khmer Live server (token.php / voice.php refusal) rather than of Azure's own service */
const isServerAnswer = (e: unknown): boolean => typeof (e as { status?: unknown })?.status === 'number' && typeof (e as { code?: unknown })?.code === 'string';
