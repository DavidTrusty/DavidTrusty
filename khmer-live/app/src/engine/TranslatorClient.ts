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
import { BRIEF_WAIT_MS, isNetCause, type NetCause } from '../core/netCause';
import { browserOffline, netDiag, recordNet } from './netLog';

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
  notice: 'translate_failed' | 'tts_failed' | 'catch_up' | 'reconnecting_stt' | 'voice_device' | 'voice_none' | 'weak_khmer' | 'skipped_user' | 'unplugged' | 'interrupted' | 'engine_quota' | 'engine_unavailable' | 'rate_limited' | 'offline' | 'reconnecting_live' | 'resumed'
    // 4.1.1: why translation is interrupted, honestly: the Khmer Live server cannot be reached / had a problem /
    // the free translation service is not answering. 'offline' only when the browser itself says there is no network.
    | 'unreachable' | 'server_trouble' | 'provider_trouble'
    // 4.2: the voice changed provider (voiceSwitch says from which, to which and why)
    | 'voice_switch' | null;
  /** 4.2: with notice 'voice_switch' */
  voiceSwitch?: VoiceSwitchNotice | null;
  /** 4.1.1: with a waiting notice (rate_limited, provider_trouble): when it continues (ms since 1970), if the server said */
  waitUntil: number | null;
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

/** 4.2: one voice switch as the user is told (provider ids and the reason class; no text) */
export interface VoiceSwitchNotice { from: string; to: string; why: string }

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
  /** 4.1.1: does the platform say there is no network at all? (default: navigator.onLine === false) */
  offline?: () => boolean;
  /** 4.1.1: where window 'online' and document 'visibilitychange' are listened to (default: the global ones; none in Node) */
  events?: { win?: EventTarget | null; doc?: (EventTarget & { visibilityState?: string }) | null };
}

/** 4.1.1: why translation is interrupted: a NetCause, 'not_server' (the address is not a Khmer Live server) or 'gemini' (Gemini Live replacing its connection) */
export type DownCause = NetCause | 'not_server' | 'gemini';

/** 4.1.1: the notice that says why translation is interrupted */
export function noticeForCause(c: DownCause | null): Snapshot['notice'] {
  switch (c) {
    case 'offline': return 'offline';
    case 'rate_limit': return 'rate_limited';
    case 'provider': return 'provider_trouble';
    case 'server': return 'server_trouble';
    case 'unreachable': case 'not_server': return 'unreachable';
    default: return 'reconnecting_live';
  }
}

const MAX_LINES = 200;
const BUFFER_FRAMES = 100; // 10 s of speech kept while the connection is down
const PING_MS = 5000;
/** After this many failed reconnects in a row (about 2½ minutes) stop trying and wait for the user (microphone sessions). */
const MAX_RECONNECTS = 20;
/** 4.1.1: Live media (tv) never gives up; its back-off grows to this and stays there */
const TV_MAX_BACKOFF_MS = 30_000;
/** 4.1.1: an interruption notice stays until the recovery notice replaces it (or the session ends) */
const DOWN_NOTICE_MS = 15 * 60_000;
const DOWN_NOTICES: Snapshot['notice'][] = ['offline', 'unreachable', 'server_trouble', 'provider_trouble', 'rate_limited', 'reconnecting_stt', 'reconnecting_live'];
/** Lag above which the app offers "catch up" (ms). */
export const LAG_BEHIND_MS = 8000;

export class TranslatorClient {
  private snap: Snapshot = {
    phase: 'off', simulated: false, lang: '', route: null, lines: [], liveSrc: '', problem: null, notice: null,
    online: true, pingMs: null, sessionUsd: 0, canReplay: false, resetAt: null, lagMs: 0, providers: null, waitUntil: null,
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
  // ---- 4.1.1 continuity
  /** why the link is about to close / closed (said by the engine just before closing) */
  private pendingCause: DownCause | null = null;
  /** the running interruption: since when and why (0 = none) */
  private downSince = 0;
  private downCause: DownCause | null = null;
  /** recognition interrupted inside a working connection (the engine said so); recovered with 'resumed' */
  private sttDownSince = 0;
  /** the server asked us not to try before this time (Retry-After) */
  private retryNotBefore = 0;
  /** a connect() is in progress (between its awaits): never two at once */
  private connecting = false;
  /** the link was closed on purpose (settings changed): reconnect without reporting an interruption */
  private expectClose = false;
  private unlisten: (() => void) | null = null;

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
    this.downSince = 0; this.downCause = null; this.sttDownSince = 0; this.pendingCause = null; this.retryNotBefore = 0; this.expectClose = false;
    netDiag.sessionStartedAt = this.now();
    this.listen();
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

  async stop(reason = 'user'): Promise<void> {
    if (!this.active && this.snap.phase === 'off') return;
    if (this.active && netDiag.sessionStartedAt) {
      netDiag.lastSessionMs = this.now() - netDiag.sessionStartedAt;
      recordNet({ at: this.now(), kind: 'end', cause: reason, durMs: netDiag.lastSessionMs });
      netDiag.sessionStartedAt = 0;
    }
    this.active = false;
    this.unlisten?.(); this.unlisten = null;
    clearTimeout(this.retryTimer); this.retryTimer = undefined; clearInterval(this.pingTimer);
    this.sendJson({ t: 'stop' });
    const link = this.link; this.link = null;
    try { link?.close(); } catch { /* already closed */ }
    this.deps.audio.flush();
    await this.deps.audio.stop().catch(() => undefined);
    this.emitLevel(0);
    this.set({ phase: 'off', liveSrc: '' });
    // an interruption notice must not stay after the session ended (never show an active state after the end)
    if (DOWN_NOTICES.includes(this.snap.notice)) { clearTimeout(this.noticeTimer); this.set({ notice: null, waitUntil: null }); }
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
    if (!this.link) { this.retry = 0; this.retryNotBefore = 0; clearTimeout(this.retryTimer); this.retryTimer = undefined; void this.connect(); }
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
      if (l) { this.retry = 0; this.expectClose = true; l.close(); }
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
    if (!this.active || this.link || this.connecting) return;
    this.connecting = true;
    let token: string | null;
    try { token = await this.deps.getToken(); } finally { this.connecting = false; }
    if (!this.active || this.link) return;
    if (!token) { await this.fatal('need_code'); return; }
    if (this.downSince) netDiag.probes++;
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
        const purposely = this.expectClose;
        this.expectClose = false;
        // 4.1.1: why: what the engine said just before closing, else no answer at all. "No internet" only when the
        // browser itself says so; otherwise we merely could not reach the Khmer Live server.
        const cause = this.pendingCause ?? (this.isOffline() ? 'offline' : 'unreachable');
        this.pendingCause = null;
        // Lost the server (weak internet, Wi-Fi change, a provider hiccup…): keep listening locally and try again.
        this.set({ phase: this.paused ? 'paused' : 'reconnecting', online: false, pingMs: null });
        if (!purposely) this.noteDown(cause);
        // Before the very first successful connection, only an address that is not a Khmer Live server (404, a page that
        // is not JSON) is "no server". A provider error, a 429 or a short outage is waited out like any other.
        this.retry++;
        if (!this.sessionId && cause === 'not_server' && this.retry > 4) { void this.fatal('no_server'); return; }
        // A microphone session (interpreter, meeting, conversation): after a long outage stop retrying (battery,
        // requests) and wait. The transcript stays; Resume tries again. Live media (tv) never gives up by itself.
        if (this.settings.mode !== 'tv' && this.retry > MAX_RECONNECTS) {
          this.paused = true;
          recordNet({ at: this.now(), kind: 'pause', cause: this.downCause ?? cause });
          this.set({ phase: 'paused', problem: 'offline_paused' });
          return;
        }
        this.scheduleRetry(purposely ? 500 : undefined);
      },
    });
    this.link = link;
  }

  private isOffline(): boolean { return (this.deps.offline ?? browserOffline)(); }

  /** One retry timer only: a new schedule replaces the old one. Honours the server's Retry-After. */
  private scheduleRetry(fixed?: number): void {
    const n = Math.max(0, this.retry - 1);
    const backoff = fixed ?? (this.settings.mode === 'tv' ? Math.min(TV_MAX_BACKOFF_MS, 500 * 2 ** Math.min(n, 6)) : Math.min(8000, 500 * 2 ** Math.min(n, 4)));
    const asked = Math.min(BRIEF_WAIT_MS, Math.max(0, this.retryNotBefore - this.now()));
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => { this.retryTimer = undefined; void this.connect(); }, Math.max(backoff, asked));
  }

  /** 4.1.1: the network is back or the page is visible again: try now instead of waiting out the back-off. */
  private retryNow(): void {
    if (!this.active || this.link || this.connecting || this.retryTimer === undefined) return;
    if (this.now() < this.retryNotBefore) return; // the server asked us to wait (a limit, a provider outage)
    clearTimeout(this.retryTimer); this.retryTimer = undefined;
    void this.connect();
  }

  private listen(): void {
    this.unlisten?.();
    const g = globalThis as { window?: EventTarget; document?: EventTarget & { visibilityState?: string } };
    const win = this.deps.events ? this.deps.events.win ?? null : g.window ?? null;
    const doc = this.deps.events ? this.deps.events.doc ?? null : g.document ?? null;
    if (!win?.addEventListener && !doc?.addEventListener) { this.unlisten = null; return; }
    const online = () => this.retryNow();
    const visible = () => { if (!doc || (doc as { visibilityState?: string }).visibilityState !== 'hidden') this.retryNow(); };
    win?.addEventListener?.('online', online);
    doc?.addEventListener?.('visibilitychange', visible);
    this.unlisten = () => { win?.removeEventListener?.('online', online); doc?.removeEventListener?.('visibilitychange', visible); };
  }

  /** An interruption begins (or changes cause): log it once, show why. */
  private noteDown(cause: DownCause): void {
    if (!this.downSince) {
      this.downSince = this.now();
      netDiag.interruptions++;
      recordNet({ at: this.now(), kind: 'down', cause });
    } else if (this.downCause !== cause) recordNet({ at: this.now(), kind: 'down', cause });
    this.downCause = cause;
    // shown until the recovery ('resumed') replaces it; refreshed at every failed attempt
    this.notify(noticeForCause(cause), DOWN_NOTICE_MS, this.retryNotBefore > this.now() ? this.retryNotBefore : null);
  }

  /** An interruption inside a working link (recognition, or Gemini Live's own connection): log it once. */
  private markSttDown(cause: DownCause): void {
    if (!this.sttDownSince && !this.downSince) { this.sttDownSince = this.now(); netDiag.interruptions++; recordNet({ at: this.now(), kind: 'down', cause }); }
    this.downCause = cause;
  }

  /** The interruption is over: log it, count it, say so once. */
  private noteUp(): void {
    const since = this.downSince || this.sttDownSince;
    if (!since) return;
    const cause = this.downCause ?? 'provider';
    this.downSince = 0; this.sttDownSince = 0; this.downCause = null; this.retryNotBefore = 0;
    netDiag.recoveries++;
    recordNet({ at: this.now(), kind: 'up', cause, durMs: this.now() - since });
    this.notify('resumed', 4000);
  }

  private onServer(m: ServerMsg): void {
    switch (m.t) {
      case 'ready': {
        this.sessionId = m.sessionId;
        this.retry = 0;
        this.lastPong = this.now();
        netDiag.providers = m.providers;
        this.set({ simulated: m.simulated, online: true, phase: this.paused ? 'paused' : 'listening', providers: m.providers });
        if (this.downSince) this.noteUp();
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
    if (m.done && m.text) netDiag.lastTranslatedAt = this.now();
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
      if (code === 'voice_fallback' && message.startsWith('switch:')) {
        // 4.2: only the voice stage changed: what is already playing continues, nothing is flushed or restarted
        const [, from = '', to = '', why = ''] = message.split(':');
        this.set({ voiceSwitch: { from, to, why } });
        this.notify('voice_switch', 9000, why !== 'back' && resetAt ? resetAt * 1000 : null);
        return;
      }
      if (code === 'voice_fallback') { this.deps.audio.flush(); this.notify(message === 'device' ? 'voice_device' : 'voice_none', 9000); return; }
      if (code === 'translate_failed') this.notify('translate_failed');
      else if (code === 'tts_failed') this.notify('tts_failed');
      // 4.1.1: recognition is interrupted inside a working connection; `message` says why (offline | unreachable |
      // server | provider). Older engines sent a sentence there: then the plain "reconnecting" notice.
      else if (code === 'provider_unavailable') {
        const cause = isNetCause(message) ? message : null;
        this.markSttDown(cause ?? 'provider');
        this.notify(cause ? noticeForCause(cause) : 'reconnecting_stt', DOWN_NOTICE_MS, resetAt ? resetAt * 1000 : null);
      }
      // 3.6.1: waiting is said plainly, and so is the recovery; the session carries on by itself
      else if (code === 'rate_limited') {
        this.markSttDown('rate_limit');
        this.notify('rate_limited', 12000, resetAt ? resetAt * 1000 : null);
      }
      else if (code === 'reconnecting') {
        if (message === 'resumed') { if (this.sttDownSince || this.downSince) this.noteUp(); else this.notify('resumed', 4000); return; }
        // the engine is about to close the link and says why (localLink: a NetCause or 'not_server'; Gemini: offline / reconnecting)
        if (isNetCause(message) || message === 'not_server') {
          this.pendingCause = message;
          if (resetAt) this.retryNotBefore = Math.min(this.now() + BRIEF_WAIT_MS, resetAt * 1000);
          return; // shown when the link closes (noteDown), once
        }
        // Gemini Live: its own connection is being restored; the link stays open
        this.markSttDown(message === 'offline' ? 'offline' : 'gemini');
        if (message === 'offline') { this.notify('offline', DOWN_NOTICE_MS); return; }
        this.notify('reconnecting_live', DOWN_NOTICE_MS);
      }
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
    await this.stop(problem ?? 'error');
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

  private notify(n: Snapshot['notice'], ms = 4000, waitUntil: number | null = null): void {
    this.set({ notice: n, waitUntil });
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => this.set({ notice: null, waitUntil: null }), ms);
  }

  private emitLevel(l: number): void { for (const fn of this.levelListeners) fn(l); }

  private set(patch: Partial<Snapshot>): void {
    this.snap = { ...this.snap, ...patch };
    for (const fn of this.listeners) fn(this.snap);
  }
}
