import { audioMessage, looksLikeQuota, parseServer, setupMessage, wsAddress, type LiveEvent, type LiveGrant } from './protocol';

/** The part of a WebSocket this needs (the browser's, OkHttp's on Android has its own twin). */
export interface SocketLike {
  send(text: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((data: string) => void) | null;
  /** code and reason as the peer gave them; reason may be empty */
  onclose: ((code: number, reason: string) => void) | null;
}

export type LiveStop = 'quota' | 'unavailable' | 'not_approved' | 'unauthorized';
export class GrantError extends Error {
  /** 4.1.1: 'rate_limited' = the server asked to wait (429): waited out (resetAt), never counted as a failure */
  constructor(public kind: LiveStop | 'network' | 'busy' | 'rate_limited', public resetAt = 0, message = '') { super(message || kind); }
}

export interface LiveDeps {
  /** asks the server for a fresh single-use token; throws GrantError */
  grant(handle: string, resumption: boolean): Promise<LiveGrant>;
  open(url: string): SocketLike;
  onEvent(e: LiveEvent): void;
  /** connected / reconnecting, for the screen and Diagnostics */
  /** 3.6.1: 'offline' = no network, waiting to try again; 'idle' = no sound for a while, reopened when sound returns.
   *  4.1.1: 'unreachable' = the network is there but the Khmer Live server did not answer (token); 'waiting' = the server
   *  asked to wait (a free limit), until stats.waitUntil. Both are waited out and never end the engine. */
  onState(s: LiveState): void;
  /** the engine cannot continue: the caller falls back to Standard and says why */
  onStop(why: LiveStop, resetAt: number, detail: string): void;
  now?: () => number;
  /** 3.6.1: does the device have a network (navigator.onLine)? A connection that fails while it does is Gemini being
   *  unreachable and counts toward the fallback to Standard; without one it is only waiting. */
  online?: () => boolean;
  timers?: { set(fn: () => void, ms: number): unknown; clear(h: unknown): void };
}

export type LiveState = 'connecting' | 'live' | 'reconnecting' | 'offline' | 'unreachable' | 'waiting' | 'idle';
export interface LiveStats {
  state: LiveState | 'stopped';
  /** 4.1.1: with state 'waiting': when it continues (ms since 1970) */
  waitUntil?: number;
  model: string; voice: string;
  connects: number; reconnections: number;
  lastClose: string;
  resumption: 'used' | 'not_offered' | 'rejected' | 'unknown';
  /** audio that could not be kept while the connection was being replaced (ms); 0 = nothing lost */
  droppedMs: number;
  /** Google's own count for this connection, when it sends one */
  reportedTokens: number | null;
  sentSeconds: number;
  /** 3.6.1: interruptions recovered, connections lost to the network, new sessions started, last events (no text, no token) */
  recoveries: number; outages: number; freshSessions: number; log: string[];
}

const FRAME_MS = 100;
const MAX_BUFFER = 100; // 10 s of sound kept while a connection is replaced
const SETUP_TIMEOUT_MS = 10000;
/** 3.6.1 — see the Android twin core/GeminiLive.kt */
export const STABLE_MS = 30_000;
export const IDLE_MS = 90_000;
export const SESSION_LIMIT_MS = 50 * 60_000;
const MAX_NET_WAIT_MS = 15_000;
/** 4.1.1: the longest a server-requested wait is honoured (server KL_BRIEF_WAIT) */
const MAX_LIMIT_WAIT_MS = 15 * 60_000;

/**
 * One continuous translation session over as many connections as it takes.
 *  - a fresh single-use token per connection (the permanent key never leaves the server);
 *  - Google ends every connection after about ten minutes: on its warning (goAway) the connection is
 *    replaced at the next quiet moment; sound heard meanwhile is kept and sent once on the new one —
 *    never twice, so nothing is translated twice;
 *  - session resumption is asked for, and dropped by itself if Google rejects it for this model;
 *  - three failed connections in a row, or a quota refusal, stop the engine (onStop): the caller
 *    continues with Standard. Nothing here ever selects a paid service.
 * 3.6.1: no network = wait and retry (never ends the engine); failures counted afresh after a connection that
 * worked; GoAway / the 60-minute translate limit / Google's idle close → a NEW session; no sound for a while →
 * reopened only when sound returns. Same rules as android core/GeminiLive.kt.
 */
export class LiveSession {
  readonly stats: LiveStats = { state: 'idle', model: '', voice: '', connects: 0, reconnections: 0, lastClose: '', resumption: 'unknown', droppedMs: 0, reportedTokens: null, sentSeconds: 0, recoveries: 0, outages: 0, freshSessions: 0, log: [] };
  private sock: SocketLike | null = null;
  private ready = false;
  private closed = false;
  private handle = '';
  private useResumption = true;
  private urlIndex = 0;
  private urlProven = false;
  private failures = 0;
  private buffer: Uint8Array[] = [];
  private setupTimer: unknown; private retryTimer: unknown; private drainTimer: unknown;
  private draining = false;
  private gen = 0;
  private netWaitMs = 0;
  private lastAudioAt = 0;
  private dormant = false;
  private downSince = 0;
  private downWhy = '';
  private resumedTry = false;
  private now: () => number;
  private timers: NonNullable<LiveDeps['timers']>;

  constructor(private deps: LiveDeps) {
    this.now = deps.now ?? Date.now;
    this.timers = deps.timers ?? { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };
  }

  start(): void { this.lastAudioAt = this.now(); this.setState('connecting'); void this.connect(); }

  private log(what: string): void {
    const d = new Date(this.now());
    const t = [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
    this.stats.log.push(`${t} ${what}`); if (this.stats.log.length > 8) this.stats.log.shift();
  }
  private markDown(why: string): void { if (!this.downSince) { this.downSince = this.now(); this.downWhy = why; } }
  /** no network (or, 4.1.1, our server not answering): wait and try again as long as the user lets it run; never ends the engine */
  private offline(detail: string, state: 'offline' | 'unreachable' = 'offline'): void {
    if (this.closed) return;
    if (!this.downSince || !this.netWaitMs) { this.stats.outages++; this.log(detail); }
    this.markDown(detail);
    this.netWaitMs = this.netWaitMs ? Math.min(MAX_NET_WAIT_MS, this.netWaitMs * 2) : 1000;
    this.setState(state);
    this.retry(this.netWaitMs);
  }

  /** 4.1.1: the server asked to wait (429 on the token): wait as long as it said, without counting a failure */
  private waitFor(resetAt: number, detail: string): void {
    if (this.closed) return;
    const ms = Math.max(1000, Math.min(MAX_LIMIT_WAIT_MS, resetAt > 0 ? resetAt * 1000 - this.now() : 30_000));
    this.markDown(detail);
    this.log(`waiting ${Math.round(ms / 1000)} s: ${detail}`);
    this.stats.waitUntil = this.now() + ms;
    this.setState('waiting');
    this.retry(ms);
  }

  /** PCM16LE mono 16 kHz, 100 ms frames. */
  sendAudio(pcm: Uint8Array): void {
    if (this.closed) return;
    this.lastAudioAt = this.now();
    if (this.dormant) { this.dormant = false; this.log('sound again: reconnecting'); this.setState('reconnecting'); void this.connect(); }
    if (this.ready && this.sock && !this.draining) { this.sock.send(audioMessage(pcm)); this.stats.sentSeconds += FRAME_MS / 1000; return; }
    this.buffer.push(pcm);
    if (this.buffer.length > MAX_BUFFER) { this.buffer.shift(); this.stats.droppedMs += FRAME_MS; }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.clearTimers();
    this.drop();
    this.stats.state = 'stopped';
  }

  private setState(s: LiveState): void { this.stats.state = s; if (s !== 'waiting') this.stats.waitUntil = undefined; this.deps.onState(s); }
  private clearTimers(): void { for (const t of [this.setupTimer, this.retryTimer, this.drainTimer]) if (t !== undefined) this.timers.clear(t); this.setupTimer = this.retryTimer = this.drainTimer = undefined; }
  private drop(): void {
    const s = this.sock; this.sock = null; this.ready = false;
    if (s) { s.onopen = s.onmessage = s.onclose = null; try { s.close(); } catch { /* already closed */ } }
  }

  private stop(why: LiveStop, resetAt: number, detail: string): void {
    if (this.closed) return;
    this.close();
    this.deps.onStop(why, resetAt, detail);
  }

  private async connect(): Promise<void> {
    if (this.closed) return;
    const gen = ++this.gen;
    let grant: LiveGrant;
    try { grant = await this.deps.grant(this.useResumption ? this.handle : '', this.useResumption); }
    catch (e) {
      if (this.closed || gen !== this.gen) return;
      const g = e instanceof GrantError ? e : new GrantError('network');
      // 4.1.1: no answer from our server is "no internet" only when the device says it has no network
      if (g.kind === 'network') { if (this.deps.online?.() === false) this.offline('token: no network'); else this.offline('token: server not reachable', 'unreachable'); return; }
      if (g.kind === 'rate_limited') { this.waitFor(g.resetAt, 'token: ' + g.message); return; }
      if (g.kind === 'busy') { this.failed('token: ' + g.message); return; }
      this.stop(g.kind, g.resetAt, g.message); return;
    }
    if (this.closed || gen !== this.gen) return;
    this.stats.model = grant.model; this.stats.voice = grant.voice;
    if (!grant.resumption) { this.useResumption = false; if (this.stats.resumption === 'unknown') this.stats.resumption = 'not_offered'; }
    const url = grant.wsUrls[Math.min(this.urlIndex, grant.wsUrls.length - 1)];
    if (!url) { this.stop('unavailable', 0, 'no address'); return; }
    let s: SocketLike;
    try { s = this.deps.open(wsAddress(url, grant.token)); } catch { this.failed('socket could not be opened'); return; }
    this.sock = s; this.ready = false; this.draining = false;
    this.resumedTry = this.useResumption && !!this.handle;
    this.stats.connects++;
    let gotReady = false; let readyAt = 0;
    s.onopen = () => { if (this.sock === s) s.send(setupMessage(grant)); };
    s.onmessage = (data) => {
      if (this.sock !== s) return;
      for (const e of parseServer(data)) {
        if (e.t === 'ready') {
          gotReady = true; readyAt = this.now(); this.ready = true; this.urlProven = true;
          if (this.stats.connects === 1) this.failures = 0;
          this.netWaitMs = 0;
          if (this.downSince) { this.stats.recoveries++; this.log(`recovered after ${((this.now() - this.downSince) / 1000).toFixed(1)} s (${this.downWhy})`); this.downSince = 0; }
          if (this.setupTimer !== undefined) { this.timers.clear(this.setupTimer); this.setupTimer = undefined; }
          if (this.useResumption && this.handle) this.stats.resumption = 'used';
          this.setState('live');
          // what was heard while the connection was being replaced: sent once, in order
          for (const f of this.buffer.splice(0)) { s.send(audioMessage(f)); this.stats.sentSeconds += FRAME_MS / 1000; }
        } else if (e.t === 'handle') this.handle = e.handle;
        else if (e.t === 'usage') this.stats.reportedTokens = e.totalTokens;
        else if (e.t === 'goAway') this.onGoAway(e.ms);
        if (e.t !== 'ready' && e.t !== 'handle' && e.t !== 'usage') this.deps.onEvent(e);
        else if (e.t === 'ready') this.deps.onEvent(e);
        if (e.t === 'turn' && this.draining) this.replace();
      }
    };
    s.onclose = (code, reason) => {
      if (this.sock !== s) return;
      this.sock = null; this.ready = false;
      this.stats.lastClose = `${code}${reason ? ' ' + reason.slice(0, 120) : ''}`;
      if (looksLikeQuota(reason)) { this.log('closed for quota: ' + this.stats.lastClose); this.stop('quota', 0, this.stats.lastClose); return; }
      // the browser reports a lost network as 1006 without a reason before the session existed
      if (!gotReady && (code === 0 || code === 1006) && !reason.startsWith('HTTP') && this.deps.online?.() === false) { this.offline('no network: ' + this.stats.lastClose); return; }
      if (this.resumedTry && this.handle && (!gotReady || this.now() - readyAt < 3000)) {
        this.handle = ''; this.resumedTry = false; this.stats.freshSessions++; this.log(`resumed session refused (${this.stats.lastClose}): new session`); this.retry(0); return;
      }
      if (!gotReady) {
        // refused before the session existed: first without resumption (not documented for this model), then the next address
        if (this.useResumption && grant.resumption) { this.useResumption = false; this.handle = ''; this.stats.resumption = 'rejected'; this.retry(0); return; }
        if (!this.urlProven && this.urlIndex < grant.wsUrls.length - 1) { this.urlIndex++; this.useResumption = grant.resumption; this.retry(0); return; }
        this.failed('refused during setup: ' + this.stats.lastClose);
        return;
      }
      // an established connection ended (the ten-minute limit, the network): continue on a new one
      this.deps.onEvent({ t: 'turn' });
      // …unless it ends again and again right after starting: that is a refusal, not a time limit
      if (this.now() - readyAt < 3000) { this.failed('closed right after setup: ' + this.stats.lastClose); return; }
      if (this.now() - readyAt >= STABLE_MS) this.failures = 0; // it worked: earlier hiccups no longer count
      this.stats.reconnections++;
      this.markDown('closed ' + this.stats.lastClose);
      if (this.now() - readyAt >= SESSION_LIMIT_MS || code === 1008) { this.handle = ''; this.stats.freshSessions++; }
      if (this.now() - this.lastAudioAt >= IDLE_MS) { this.dormant = true; this.downSince = 0; this.log('no sound for a while: waiting for sound'); this.setState('idle'); return; }
      this.setState('reconnecting');
      this.retry(0);
    };
    this.setupTimer = this.timers.set(() => { if (this.sock === s && !this.ready) { this.stats.lastClose = 'no answer to setup'; this.drop(); if (this.deps.online?.() === false) this.offline('no network: no answer to setup'); else this.failed('no answer to setup'); } }, SETUP_TIMEOUT_MS);
  }

  private failed(detail: string): void {
    if (this.closed) return;
    this.markDown(detail);
    this.log('failed: ' + detail);
    this.failures++;
    if (this.failures >= 3) { this.stop('unavailable', 0, detail); return; }
    this.setState(this.stats.connects > 1 || this.urlProven ? 'reconnecting' : 'connecting');
    this.retry(this.failures === 1 ? 500 : 1500);
  }

  private retry(ms: number): void {
    if (this.closed) return;
    if (this.retryTimer !== undefined) this.timers.clear(this.retryTimer);
    this.retryTimer = this.timers.set(() => { this.retryTimer = undefined; void this.connect(); }, ms);
  }

  /** Google will end this connection soon: replace it at the next quiet moment, at the latest shortly before the deadline. */
  private onGoAway(ms: number): void {
    if (this.draining || this.closed) return;
    this.draining = true; // from now on new sound is kept for the next connection
    const wait = Math.max(0, Math.min(4000, (ms || 4000) - 1500));
    this.drainTimer = this.timers.set(() => { this.drainTimer = undefined; this.replace(); }, wait);
  }

  private replace(): void {
    if (this.closed || !this.draining) return;
    if (this.drainTimer !== undefined) { this.timers.clear(this.drainTimer); this.drainTimer = undefined; }
    this.drop();
    this.handle = ''; this.stats.freshSessions++; // the server is ending this session: continue in a NEW one
    this.markDown("Google's GoAway");
    this.deps.onEvent({ t: 'turn' });
    this.stats.reconnections++;
    this.setState('reconnecting');
    void this.connect();
  }
}
