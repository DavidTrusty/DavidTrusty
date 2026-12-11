import { noteDub } from './dubDiag';
import { micProblem, shouldRetryAfterPermission, type PermState } from '../native/permissions';
import { VoiceGate } from '../audio/pcm';
import type { AudioIO, RouteInfo } from '../audio/types';
import {
  DEFAULT_SETTINGS, PROTOCOL_VERSION, isConfidential,
  type AudioHeader, type ClientMsg, type ErrorCode, type Latency, type ServerMsg, type SessionSettings,
} from '../core/protocol';
import type { LinkFactory, Link } from './link';
import { DelayMeter, liveStats } from './liveStats';

export type Phase = 'off' | 'connecting' | 'listening' | 'translating' | 'paused' | 'reconnecting';

export interface Line {
  id: number;
  src: string;
  text: string;
  srcLang: string;
  tgtLang: string;
  done: boolean;
  /** the voice did not (or will not) read this line */
  skipped?: 'catch_up' | 'tts_failed' | 'user';
  failed?: boolean;
  at: number;
  lat?: Latency;
  /** the user marked it as an important moment */
  bookmarked?: boolean;
  /** diarisation label from the recogniser, if any */
  speakerId?: string;
}

/** Things the app shows to the user; each maps to one Khmer sentence in i18n. */
export type Problem = 'mic_denied' | 'mic_blocked' | 'mic_system' | 'mic_busy' | 'mic_missing' | 'share_cancelled' | 'share_no_audio' | 'share_unsupported' | 'share_ended' | 'need_code' | 'no_server' | 'limit' | 'free_exhausted' | 'not_approved' | 'server_busy' | 'provider' | 'update' | 'audio' | 'offline_paused' | null;

export interface Snapshot {
  phase: Phase;
  simulated: boolean;
  lang: string;
  route: RouteInfo | null;
  lines: Line[];
  liveSrc: string;
  problem: Problem;
  /** a short-lived, non-fatal notice (one sentence failed, voice skipped ahead…) */
  notice: 'translate_failed' | 'tts_failed' | 'catch_up' | 'reconnecting_stt' | 'voice_device' | 'voice_none' | 'weak_khmer' | 'skipped_user' | 'unplugged' | 'interrupted' | 'engine_quota' | 'engine_unavailable' | 'rate_limited' | 'offline' | 'reconnecting_live' | 'resumed' | null;
  /** estimated delay of the Khmer voice behind the original speech, ms (0 = live) */
  lagMs: number;
  /** unix seconds at which a used-up allowance comes back (with problem 'free_exhausted' / 'limit') */
  resetAt: number | null;
  online: boolean;
  pingMs: number | null;
  sessionUsd: number;
  canReplay: boolean;
  /** which services really run this session (from the engine's own `ready`) */
  providers: { stt: string; translate: string; tts: string } | null;
}

export interface StatRow { median: number | null; p95: number | null; n: number }
export interface Stats { recognition: StatRow; translation: StatRow; voice: StatRow; total: StatRow }

export interface ClientDeps {
  audio: AudioIO;
  /** How the engine is reached: in-process (PWA + PHP) or over a WebSocket (Node relay). */
  link: LinkFactory;
  getToken: () => Promise<string | null>;
  clearToken: () => Promise<void>;
  now?: () => number;
  texts?: { title: string; text: string };
  /** inside the Android app: the REAL Android microphone permission, read at the moment of the call */
  nativeMic?: () => PermState | null;
}

const MAX_LINES = 200;
const BUFFER_FRAMES = 100; // 10 s of speech kept while the connection is down
const PING_MS = 5000;
/** After this many failed reconnects in a row (about 2½ minutes) stop trying and wait for the user. */
const MAX_RECONNECTS = 20;
/** Lag above which the app offers "catch up" (ms). */
export const LAG_BEHIND_MS = 8000;

export class TranslatorClient {
  private snap: Snapshot = {
    phase: 'off', simulated: false, lang: '', route: null, lines: [], liveSrc: '', problem: null, notice: null,
    online: true, pingMs: null, sessionUsd: 0, canReplay: false, resetAt: null, lagMs: 0, providers: null,
  };
  private listeners = new Set<(s: Snapshot) => void>();
  private levelListeners = new Set<(level: number) => void>();
  private lineDone: ((l: Line) => void) | null = null;
  private settings: SessionSettings = { ...DEFAULT_SETTINGS };
  private link: Link | null = null;
  private active = false;
  private paused = false;
  private sessionId: string | null = null;
  private gate = new VoiceGate();
  private backlog: Int16Array[] = [];
  private retry = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private lastPong = 0;
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;
  private guardUntil = 0;
  private lastAudio: { id: number; pcm: Int16Array[]; rate: number; mp3: ArrayBuffer[] } = { id: 0, pcm: [], rate: 24000, mp3: [] };
  /** the last sentences' audio, in memory only, for instant replay */
  private audioRing: { id: number; pcm: Int16Array[]; rate: number; mp3: ArrayBuffer[] }[] = [];
  private now: () => number;
  /** audio for sentences up to this id is ignored (the user skipped ahead) */
  private skipThroughId = 0;
  /** pause automatically when headphones are unplugged (private speech must not go to the loudspeaker) */
  private pauseOnUnplug = true;
  /** paused by an interruption (phone call…), not by the user: resume when it ends */
  private autoPaused = false;
  private delay = new DelayMeter(() => liveStats.run);

  constructor(private deps: ClientDeps) {
    this.now = deps.now ?? Date.now;
  }

  // ------------------------------------------------------------ public API

  get snapshot(): Snapshot { return this.snap; }
  subscribe(fn: (s: Snapshot) => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  onLevel(fn: (level: number) => void): () => void { this.levelListeners.add(fn); return () => this.levelListeners.delete(fn); }
  onLineDone(fn: ((l: Line) => void) | null): void { this.lineDone = fn; }

  /**
   * The Android permission changed (dialog answered, back from Settings). When the start was stopped
   * by a missing microphone permission and it is granted now, start again by itself: no restart, no second tap.
   */
  retryAfterPermission(nativeMic: PermState | null): void {
    if (this.active || !this.settings) return;
    if (shouldRetryAfterPermission(this.snap.problem, nativeMic)) void this.start(this.settings);
    else if (nativeMic === 'granted' && this.snap.problem === 'mic_system') this.set({ problem: null });
  }

  /** why the page could not open the microphone at the last start (null = it could) */
  get lastMicFailure() { return this.deps.audio.lastMicFailure ?? null; }

  /** The one button. */
  async start(settings: SessionSettings): Promise<void> {
    if (this.active) return;
    this.deps.audio.prime?.(); // must happen inside the tap, before the first await
    this.settings = { ...settings };
    this.set({ problem: null, resetAt: null, notice: null, phase: 'connecting', lines: [], liveSrc: '', lang: '', canReplay: false });
    if (!(await this.deps.getToken())) { this.set({ phase: 'off', problem: 'need_code' }); return; }
    if (!(await this.deps.audio.requestPermission())) {
      // say what is really wrong: a refusal, a permission only Settings can change, a busy or missing microphone
      // 3.5: a shared tab / computer sound that did not start is never replaced by the microphone
      const share = this.deps.audio.lastShareFailure;
      this.set({ phase: 'off', problem: share ? (`share_${share}` as Problem) : micProblem(this.deps.audio.lastMicFailure ?? 'denied', this.deps.nativeMic?.() ?? null) });
      return;
    }
    this.active = true; this.paused = false; this.autoPaused = false; this.sessionId = null; this.retry = 0; this.backlog = []; this.gate.reset(); this.skipThroughId = 0;
    try {
      await this.deps.audio.start({
        onFrame: (f) => this.onFrame(f),
        onRoute: (route) => this.onRoute(route),
        onInterruption: (began) => this.onInterruption(began),
        onError: (m) => { if (m === 'sharing stopped') void this.fatal('share_ended'); else this.set({ problem: 'audio' }); },
      }, this.deps.texts ?? { title: 'Khmer Live', text: '' });
    } catch {
      this.active = false;
      this.set({ phase: 'off', problem: 'audio' });
      return;
    }
    liveStats.capture = this.deps.audio.captureInfo?.() ?? null;
    void this.connect();
  }

  async stop(): Promise<void> {
    if (!this.active && this.snap.phase === 'off') return;
    this.active = false;
    clearTimeout(this.retryTimer); clearInterval(this.pingTimer);
    this.sendJson({ t: 'stop' });
    const link = this.link; this.link = null;
    try { link?.close(); } catch { /* already closed */ }
    this.deps.audio.flush();
    await this.deps.audio.stop().catch(() => undefined);
    this.emitLevel(0);
    this.set({ phase: 'off', liveSrc: '' });
  }

  pause(): void {
    if (!this.active || this.paused) return;
    this.paused = true;
    this.sendJson({ t: 'pause' });
    this.set({ phase: 'paused' });
  }

  resume(): void {
    if (!this.active || !this.paused) return;
    this.paused = false;
    this.autoPaused = false;
    this.gate.reset();
    if (this.snap.problem === 'offline_paused') this.set({ problem: null });
    this.sendJson({ t: 'resume' });
    this.set({ phase: this.link?.isOpen ? 'listening' : 'reconnecting' });
    // gave up reconnecting earlier: try again now that the user asks
    if (!this.link) { this.retry = 0; clearTimeout(this.retryTimer); void this.connect(); }
  }

  /**
   * Jump back to live: stop the voice now and drop every translation still waiting to be spoken
   * (a new video, or the voice fell too far behind). The subtitles stay on screen; the user is told.
   */
  skipAhead(): void {
    if (!this.active) return;
    this.deps.audio.flush();
    this.skipThroughId = Math.max(this.skipThroughId, ...this.snap.lines.map((l) => l.id), this.lastAudio.id);
    this.sendJson({ t: 'skip_all' });
    this.set({ lagMs: 0 });
    this.notify('skipped_user', 2500);
  }

  setPauseOnUnplug(on: boolean): void { this.pauseOnUnplug = on; }

  private onRoute(route: RouteInfo): void {
    const was = this.snap.route?.output;
    this.set({ route });
    const private_ = (o: string | undefined) => o === 'bluetooth' || o === 'wired';
    // Headphones came out: the translation would suddenly play on the loudspeaker. Pause and say so.
    if (this.active && !this.paused && this.pauseOnUnplug && private_(was) && route.output === 'speaker') {
      this.deps.audio.flush();
      this.pause();
      this.notify('unplugged', 8000);
    }
  }

  private onInterruption(began: boolean): void {
    if (began) {
      this.deps.audio.flush();
      this.gate.reset();
      if (this.active && !this.paused) { this.pause(); this.autoPaused = true; this.notify('interrupted', 6000); }
    } else if (this.autoPaused) {
      this.resume();
    }
  }

  /** Voice, speed, mode… can change while listening. */
  updateSettings(s: SessionSettings): void {
    const old = this.settings;
    const changed = (Object.keys(s) as (keyof SessionSettings)[]).filter((k) => s[k] !== old[k]);
    this.settings = { ...s };
    if (!changed.length || !this.active) return;
    if (changed.includes('audioOut') || changed.includes('speak')) this.deps.audio.flush();
    // A different spending mode, or entering/leaving a confidential meeting, changes which services
    // may be used at all: the session is rebuilt (the server decides again), keeping its context.
    if (changed.includes('spend') || isConfidential(old) !== isConfidential(s)) {
      this.deps.audio.flush();
      const l = this.link;
      if (l) { this.retry = 0; l.close(); }
      return;
    }
    this.sendJson({ t: 'config', ...Object.fromEntries(changed.map((k) => [k, s[k]])) } as ClientMsg);
  }

  setVolume(v: number): void { this.deps.audio.setVolume(v); }
  setInput(id: string): Promise<void> { return this.deps.audio.setInput(id); }
  /** Web: the user tells the app whether headphones are worn. */
  setOutputHint(kind: 'bluetooth' | 'speaker'): void {
    this.deps.audio.setOutputHint?.(kind);
    if (!this.active) this.set({ route: { output: kind, outputName: '', inputs: this.snap.route?.inputs ?? [], inputId: this.snap.route?.inputId ?? '' } });
  }

  /** What the voice is doing right now (for the orb): speaking, generating (translated, sound not started yet) or idle. */
  voiceState(): 'speaking' | 'generating' | 'idle' {
    if (!this.active || !this.settings.speak) return 'idle';
    if (this.deps.audio.queuedMs() > 0) return 'speaking';
    const last = [...this.snap.lines].reverse().find((l) => l.done && l.text && l.tgtLang);
    if (last && last.id > this.lastAudio.id && Date.now() - last.at < 15_000 && !last.skipped) return 'generating';
    return 'idle';
  }

  /**
   * 4.1: the real level of the translated voice playing now (0..1), or null when the platform cannot
   * measure it (then the orb shows a plain "speaking" rhythm, never an invented waveform).
   */
  outputLevel(): number | null {
    const f = this.deps.audio.outputLevel;
    return f ? f.call(this.deps.audio) : null;
  }

  /** Recent translated sentences that can be replayed (newest last). */
  recentAudio(): { id: number }[] { return this.audioRing.map((a) => ({ id: a.id })); }

  /** Play one recent sentence again (instant replay). */
  replayLine(id: number): boolean {
    const a = this.audioRing.find((x) => x.id === id);
    if (!a) return false;
    this.deps.audio.flush();
    for (const p of a.pcm) this.deps.audio.playPcm(p, a.rate);
    for (const m of a.mp3) void this.deps.audio.playEncoded(m.slice(0));
    return true;
  }

  /** Mark or unmark a line as an important moment (kept with the line). */
  toggleBookmark(id: number): void {
    this.set({ lines: this.snap.lines.map((l) => (l.id === id ? { ...l, bookmarked: !l.bookmarked } : l)) });
    const l = this.snap.lines.find((x) => x.id === id);
    if (l) this.bookmarkListener?.(l);
  }
  onBookmark(fn: ((l: Line) => void) | null): void { this.bookmarkListener = fn; }
  private bookmarkListener: ((l: Line) => void) | null = null;

  /** Say the most recent sentence again. */
  replay(): void {
    const a = this.lastAudio;
    if (!a.pcm.length && !a.mp3.length) return;
    this.deps.audio.flush();
    for (const p of a.pcm) this.deps.audio.playPcm(p, a.rate);
    for (const m of a.mp3) void this.deps.audio.playEncoded(m.slice(0));
  }

  /** Browser: translate from the microphone, a media file the user chose, or (desktop) a browser tab. */
  setSource(src: import('../audio/types').AudioSource): void { this.deps.audio.setSource?.(src); }
  /** 3.5: what the browser's sharing dialog really gave (null = the source is not a shared one) */
  captureInfo(): import('../audio/types').CaptureInfo | null { return this.deps.audio.captureInfo?.() ?? null; }

  /**
   * How fast this session has been, from the timings the engine attaches to every sentence:
   * recognition, translation, voice, and the total until the first translated sound.
   */
  stats(): Stats {
    const pick = (f: (l: Latency) => number | undefined) => this.snap.lines.map((l) => (l.lat ? f(l.lat) : undefined)).filter((v): v is number => typeof v === 'number').sort((a, b) => a - b);
    const q = (a: number[], p: number) => (a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))]! : null);
    const row = (a: number[]) => ({ median: q(a, 0.5), p95: q(a, 0.95), n: a.length });
    return { recognition: row(pick((l) => l.sttMs)), translation: row(pick((l) => l.translateMs)), voice: row(pick((l) => l.ttsFirstMs)), total: row(pick((l) => l.totalMs)) };
  }

  clearProblem(): void { this.set({ problem: null, resetAt: null }); }

  // ------------------------------------------------------------ microphone

  private onFrame(frame: Int16Array): void {
    if (!this.active) return;
    // Half-duplex guard: when the Khmer voice comes out of the phone's own loudspeaker the
    // microphone would hear it. While it plays (and a moment after) nothing is sent.
    const out = this.snap.route?.output;
    // (When the output is unknown — a browser cannot tell — this is applied only to conversations:
    // there Khmer is a language to translate, so our own voice must never be heard as speech.)
    // 3.5, shared sound: a shared tab never contains this page's voice, and the whole computer's sound does not
    // either when the browser reports that it leaves this tab out. Otherwise the voice WOULD be captured and
    // translated again, so the same guard applies whatever the output is.
    const cap = this.deps.audio.captureInfo?.() ?? null;
    const guard = cap ? cap.ownAudio === 'not_excluded' : (out === 'speaker' || (out === 'unknown' && this.settings.mode === 'conversation'));
    if (guard && this.settings.speak) {
      if (this.deps.audio.queuedMs() > 0) this.guardUntil = this.now() + 350;
      if (this.now() < this.guardUntil) { this.emitLevel(0); this.gate.reset(); return; }
    }
    const { send, closed, level } = this.gate.push(frame);
    this.emitLevel(level);
    if (this.paused) return;
    if (send.length) this.delay.speech(this.now());
    for (const f of send) this.sendAudio(f);
    if (closed) { this.delay.silence(); this.sendJson({ t: 'silence' }); }
  }

  private sendAudio(f: Int16Array): void {
    if (this.link?.isOpen && this.sessionId) {
      this.link.sendAudio(f);
    } else {
      // connection down: keep the most recent speech and deliver it after reconnecting
      this.backlog.push(f);
      if (this.backlog.length > BUFFER_FRAMES) this.backlog.shift();
    }
  }

  // ------------------------------------------------------------ connection

  private async connect(): Promise<void> {
    if (!this.active) return;
    const token = await this.deps.getToken();
    if (!this.active) return;
    if (!token) { await this.fatal('need_code'); return; }
    const link: Link = this.deps.link({
      onOpen: () => {
        if (this.link !== link) return;
        this.sendJson({ t: 'start', v: PROTOCOL_VERSION, token, ...(this.sessionId ? { resume: this.sessionId } : {}), ...this.settings });
      },
      onMessage: (m) => { if (this.link === link) this.onServer(m); },
      onAudio: (h, payload) => { if (this.link === link) this.onAudio(h, payload); },
      onClose: () => {
        if (this.link !== link) return;
        this.link = null;
        clearInterval(this.pingTimer);
        if (!this.active) return;
        // Lost the server (weak internet, Wi-Fi change…): keep listening locally and try again.
        this.set({ phase: this.paused ? 'paused' : 'reconnecting', online: false, pingMs: null });
        const delay = Math.min(8000, 500 * 2 ** Math.min(this.retry++, 4));
        // Before the very first successful connection, a few failures mean the address is wrong.
        if (!this.sessionId && this.retry > 4) { void this.fatal('no_server'); return; }
        // A long outage: stop retrying (battery, requests) and wait. The transcript stays; Resume tries again.
        if (this.retry > MAX_RECONNECTS) { this.paused = true; this.set({ phase: 'paused', problem: 'offline_paused' }); return; }
        this.retryTimer = setTimeout(() => void this.connect(), delay);
      },
    });
    this.link = link;
  }

  private onServer(m: ServerMsg): void {
    switch (m.t) {
      case 'ready': {
        this.sessionId = m.sessionId;
        this.retry = 0;
        this.lastPong = this.now();
        this.set({ simulated: m.simulated, online: true, phase: this.paused ? 'paused' : 'listening', providers: m.providers });
        if (this.paused) this.sendJson({ t: 'pause' });
        for (const f of this.backlog.splice(0)) this.sendAudio(f);
        clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => this.heartbeat(), PING_MS);
        break;
      }
      case 'state':
        if (!this.paused && (m.state === 'listening' || m.state === 'translating')) this.set({ phase: m.state });
        break;
      case 'lang': this.set({ lang: m.code }); break;
      case 'src': this.set({ liveSrc: m.text }); break;
      case 'tr': this.onLine(m); break;
      case 'skip': {
        this.patchLine(m.id, { skipped: m.reason });
        if (m.reason !== 'user') this.notify(m.reason === 'catch_up' ? 'catch_up' : 'tts_failed');
        break;
      }
      case 'dub': noteDub(m); break; // 3.6: which Khmer voice and why (Diagnostics)
      case 'lag': this.set({ lagMs: Math.max(0, m.ms) }); break;
      case 'usage': this.set({ sessionUsd: m.sessionUsd }); break;
      case 'pong': this.lastPong = this.now(); this.set({ pingMs: Math.max(0, this.now() - m.ts), online: true }); break;
      case 'error': this.onError(m.code, m.fatal, m.message, m.resetAt); break;
    }
  }

  private onLine(m: Extract<ServerMsg, { t: 'tr' }>): void {
    const lines = this.snap.lines.slice();
    const i = lines.findIndex((l) => l.id === m.id);
    const line: Line = {
      id: m.id, src: m.src, text: m.text, srcLang: m.srcLang, tgtLang: m.tgtLang, done: m.done,
      failed: m.done && !m.text ? true : undefined, at: i >= 0 ? lines[i]!.at : this.now(), lat: m.lat, skipped: i >= 0 ? lines[i]!.skipped : undefined, bookmarked: i >= 0 ? lines[i]!.bookmarked : undefined,
    };
    if (i >= 0) lines[i] = line; else lines.push(line);
    if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES);
    this.set({ lines, liveSrc: m.done ? '' : this.snap.liveSrc });
    if (m.done) this.lineDone?.(line); // also untranslated lines: a meeting record must not lose them
  }

  private patchLine(id: number, patch: Partial<Line>): void {
    this.set({ lines: this.snap.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) });
  }

  private onAudio(header: AudioHeader, payload: Uint8Array): void {
    if (!this.settings.speak || !this.active) return;
    if (header.id <= this.skipThroughId) return; // skipped by the user
    if (header.seq === 0 && header.id !== this.lastAudio.id) {
      this.lastAudio = { id: header.id, pcm: [], rate: header.sampleRate, mp3: [] };
      this.audioRing.push(this.lastAudio);
      if (this.audioRing.length > 12) this.audioRing.shift();
    }
    if (header.lat) this.patchLine(header.id, { lat: { ...this.snap.lines.find((l) => l.id === header.id)?.lat, ...header.lat } });
    if (!payload.length) return;
    this.delay.audio(this.now());
    if (header.format === 'pcm') {
      const bytes = payload.byteLength - (payload.byteLength % 2);
      const pcm = new Int16Array(payload.buffer.slice(payload.byteOffset, payload.byteOffset + bytes));
      if (header.id === this.lastAudio.id) this.lastAudio.pcm.push(pcm);
      this.deps.audio.playPcm(pcm, header.sampleRate);
    } else {
      const buf = payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength) as ArrayBuffer;
      if (header.id === this.lastAudio.id) this.lastAudio.mp3.push(buf.slice(0));
      void this.deps.audio.playEncoded(buf).catch(() => this.notify('tts_failed'));
    }
    if (!this.snap.canReplay) this.set({ canReplay: true });
  }

  private onError(code: ErrorCode, fatal: boolean, message = '', resetAt?: number): void {
    if (!fatal) {
      if (code === 'engine_fallback') { this.notify(message === 'quota' ? 'engine_quota' : 'engine_unavailable', 15000); return; }
      if (code === 'weak_khmer_recognition') { this.notify('weak_khmer', 12000); return; }
      if (code === 'voice_fallback') { this.deps.audio.flush(); this.notify(message === 'device' ? 'voice_device' : 'voice_none', 9000); return; }
      if (code === 'translate_failed') this.notify('translate_failed');
      else if (code === 'tts_failed') this.notify('tts_failed');
      else if (code === 'provider_unavailable') this.notify('reconnecting_stt');
      // 3.6.1: waiting is said plainly, and so is the recovery; the session carries on by itself
      else if (code === 'rate_limited') this.notify('rate_limited', 12000);
      else if (code === 'reconnecting') this.notify(message === 'offline' ? 'offline' : message === 'resumed' ? 'resumed' : 'reconnecting_live', message === 'resumed' ? 4000 : 30000);
      return;
    }
    const problem: Problem =
      code === 'unauthorized' ? 'need_code'
      : code === 'limit_reached' ? 'limit'
      : code === 'free_exhausted' ? 'free_exhausted'
      : code === 'not_approved' ? 'not_approved'
      : code === 'bad_request' ? 'update'
      : 'provider';
    if (code === 'unauthorized') void this.deps.clearToken();
    void this.fatal(problem, resetAt);
  }

  private async fatal(problem: Problem, resetAt?: number): Promise<void> {
    await this.stop();
    this.set({ problem, resetAt: resetAt ?? null });
  }

  private heartbeat(): void {
    if (!this.link?.isOpen) return;
    if (this.now() - this.lastPong > PING_MS * 2.5) { const l = this.link; try { l.close(); } catch { /* ignore */ } return; }
    this.sendJson({ t: 'ping', ts: this.now() });
    if (this.settings.speak) this.sendJson({ t: 'playback', queuedMs: Math.round(this.deps.audio.queuedMs()) });
  }

  private sendJson(m: ClientMsg): void {
    if (this.link?.isOpen) this.link.sendJson(m);
  }

  // ------------------------------------------------------------ plumbing

  private notify(n: Snapshot['notice'], ms = 4000): void {
    this.set({ notice: n });
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => this.set({ notice: null }), ms);
  }

  private emitLevel(l: number): void { for (const fn of this.levelListeners) fn(l); }

  private set(patch: Partial<Snapshot>): void {
    this.snap = { ...this.snap, ...patch };
    for (const fn of this.listeners) fn(this.snap);
  }
}
