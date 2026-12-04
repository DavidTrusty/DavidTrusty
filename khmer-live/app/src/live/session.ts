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
  constructor(public kind: LiveStop | 'network', public resetAt = 0, message = '') { super(message || kind); }
}

export interface LiveDeps {
  /** asks the server for a fresh single-use token; throws GrantError */
  grant(handle: string, resumption: boolean): Promise<LiveGrant>;
  open(url: string): SocketLike;
  onEvent(e: LiveEvent): void;
  /** connected / reconnecting, for the screen and Diagnostics */
  onState(s: 'connecting' | 'live' | 'reconnecting'): void;
  /** the engine cannot continue: the caller falls back to Standard and says why */
  onStop(why: LiveStop, resetAt: number, detail: string): void;
  now?: () => number;
  timers?: { set(fn: () => void, ms: number): unknown; clear(h: unknown): void };
}

export interface LiveStats {
  state: 'idle' | 'connecting' | 'live' | 'reconnecting' | 'stopped';
  model: string; voice: string;
  connects: number; reconnections: number;
  lastClose: string;
  resumption: 'used' | 'not_offered' | 'rejected' | 'unknown';
  /** audio that could not be kept while the connection was being replaced (ms); 0 = nothing lost */
  droppedMs: number;
  /** Google's own count for this connection, when it sends one */
  reportedTokens: number | null;
  sentSeconds: number;
}

const FRAME_MS = 100;
const MAX_BUFFER = 100; // 10 s of sound kept while a connection is replaced
const SETUP_TIMEOUT_MS = 10000;

/**
 * One continuous translation session over as many connections as it takes.
 *  - a fresh single-use token per connection (the permanent key never leaves the server);
 *  - Google ends every connection after about ten minutes: on its warning (goAway) the connection is
 *    replaced at the next quiet moment; sound heard meanwhile is kept and sent once on the new one —
 *    never twice, so nothing is translated twice;
 *  - session resumption is asked for, and dropped by itself if Google rejects it for this model;
 *  - three failed connections in a row, or a quota refusal, stop the engine (onStop): the caller
 *    continues with Standard. Nothing here ever selects a paid service.
 */
export class LiveSession {
  readonly stats: LiveStats = { state: 'idle', model: '', voice: '', connects: 0, reconnections: 0, lastClose: '', resumption: 'unknown', droppedMs: 0, reportedTokens: null, sentSeconds: 0 };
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
  private now: () => number;
  private timers: NonNullable<LiveDeps['timers']>;

  constructor(private deps: LiveDeps) {
    this.now = deps.now ?? Date.now;
    this.timers = deps.timers ?? { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };
  }

  start(): void { this.setState('connecting'); void this.connect(); }

  /** PCM16LE mono 16 kHz, 100 ms frames. */
  sendAudio(pcm: Uint8Array): void {
    if (this.closed) return;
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

  private setState(s: 'connecting' | 'live' | 'reconnecting'): void { this.stats.state = s; this.deps.onState(s); }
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
      if (g.kind === 'network') { this.failed('token: no connection'); return; }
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
    this.stats.connects++;
    let gotReady = false; let readyAt = 0;
    s.onopen = () => { if (this.sock === s) s.send(setupMessage(grant)); };
    s.onmessage = (data) => {
      if (this.sock !== s) return;
      for (const e of parseServer(data)) {
        if (e.t === 'ready') {
          gotReady = true; readyAt = this.now(); this.ready = true; this.urlProven = true;
          if (this.stats.connects === 1) this.failures = 0;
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
      if (looksLikeQuota(reason)) { this.stop('quota', 0, this.stats.lastClose); return; }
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
      this.stats.reconnections++;
      this.setState('reconnecting');
      this.retry(0);
    };
    this.setupTimer = this.timers.set(() => { if (this.sock === s && !this.ready) { this.stats.lastClose = 'no answer to setup'; this.drop(); this.failed('no answer to setup'); } }, SETUP_TIMEOUT_MS);
  }

  private failed(detail: string): void {
    if (this.closed) return;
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
    this.deps.onEvent({ t: 'turn' });
    this.stats.reconnections++;
    this.setState('reconnecting');
    void this.connect();
  }
}
