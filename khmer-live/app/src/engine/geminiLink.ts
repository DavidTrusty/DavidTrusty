import { dub } from './dubDiag';
import { isConfidential, type ClientMsg, type ErrorCode } from '../core/protocol';
import { TranscriptAssembler } from '../live/protocol';
import { GrantError, LiveSession, type LiveStop, type SocketLike } from '../live/session';
import type { LiveGrant } from '../live/protocol';
import type { Link, LinkFactory } from './link';
import { liveStats } from './liveStats';
import { Api, ApiError } from './phpProviders';
import { classifyFailure, retryAfterMs } from '../core/netCause';
import { browserOffline, noteNetError } from './netLog';

export interface GeminiLinkOptions {
  base: () => string;
  getToken: () => Promise<string | null>;
  /** the preset voice the user chose ('' = the server's default) */
  voice?: () => string;
  /** 3.6: the voice-matching choice; 'auto' and 'original' ask for no preset voice (Google then imitates each speaker) */
  match?: () => string;
  /** tests: a fake socket */
  open?: (url: string) => SocketLike;
  /** told when the engine cannot continue, instead of ending the session: the caller switches to Standard */
  onStop: (why: LiveStop, resetAt: number, detail: string) => void;
}

/** The browser's WebSocket as a SocketLike. Google's messages are JSON, as text or as binary frames. */
export function browserSocket(url: string): SocketLike {
  const ws = new WebSocket(url);
  ws.binaryType = 'arraybuffer';
  const s: SocketLike = { send: (t) => { if (ws.readyState === 1) ws.send(t); }, close: () => ws.close(), onopen: null, onmessage: null, onclose: null };
  ws.onopen = () => s.onopen?.();
  ws.onmessage = (ev) => s.onmessage?.(typeof ev.data === 'string' ? ev.data : new TextDecoder().decode(ev.data as ArrayBuffer));
  ws.onclose = (ev) => s.onclose?.(ev.code, ev.reason);
  return s;
}

const SILENCE = new Uint8Array(3200); // 100 ms of silence, 16 kHz PCM16

/**
 * Gemini Live (EXPERIMENTAL, 3.5): the sound goes straight from this browser to Google's speech-to-speech
 * translation model with a single-use token from api/live_token.php, and Google's Khmer voice comes back.
 * Public media only: the server refuses meetings, conversations and confidential sessions, and so does this.
 * To the rest of the app it is one more Link: same subtitles, same player, same controls.
 */
export function geminiLink(opts: GeminiLinkOptions): LinkFactory {
  const api = new Api(opts.base, opts.getToken);
  return (h) => {
    let open = true;
    let live: LiveSession | null = null;
    let paused = false;
    let seq = 0, audioId = 0;
    let reported = 0;
    let usageTimer: ReturnType<typeof setInterval> | undefined;
    let tail: ReturnType<typeof setTimeout>[] = [];
    const lines = new TranscriptAssembler((l) => {
      if (!open) return;
      if (!l.done && !l.text) { h.onMessage({ t: 'src', text: l.src, lang: l.lang }); return; }
      h.onMessage({ t: 'tr', id: l.id, srcLang: l.lang || 'auto', tgtLang: 'km', src: l.src, text: l.text, done: l.done });
    });
    const report = () => {
      const s = live?.stats.sentSeconds ?? 0;
      const d = s - reported; if (d < 1) return;
      reported = s;
      api.json('usage.php', 'POST', { listenSeconds: d, geminiSeconds: d }).catch(() => { reported -= d; });
    };
    const close = () => {
      if (!open) return;
      open = false;
      clearInterval(usageTimer); tail.forEach(clearTimeout); tail = [];
      report();
      lines.cut();
      live?.close(); live = null;
      h.onClose();
    };
    const start = (msg: Extract<ClientMsg, { t: 'start' }>) => {
      if (msg.mode !== 'tv' || isConfidential(msg)) { h.onMessage({ t: 'error', code: 'not_approved', message: 'Gemini Live is for public media only', fatal: true }); return; }
      api.ctx = { spend: 'free', confidential: false };
      const session = new LiveSession({
        grant: async (handle, resumption) => {
          try {
            const g = await api.json<LiveGrant>('live_token.php', 'POST', { kind: 'tv', confidential: false, mode: 'free', voice: opts.voice?.() ?? '', match: opts.match?.() ?? '', handle, resumption });
            // 3.6: what the server really granted. An older server sends no voiceMode: a preset voice when it names one.
            dub.gemini = { voiceMode: g.voiceMode ?? (g.voice ? 'preset' : 'replicate'), voice: g.voice, gender: g.voiceGender ?? '', note: g.voiceNote ?? '' };
            return g;
          }
          catch (e) {
            if (!(e instanceof ApiError)) throw new GrantError('network');
            // 4.1.1: the shared classifier. A 429 (or a free limit that comes back within minutes) is waited out as long as
            // the server said, without counting toward the fallback; a server or provider error counts (3 → Standard).
            const c = classifyFailure(e, { browserOffline: browserOffline() });
            noteNetError(c, e);
            const kind: LiveStop | 'network' | 'busy' | 'rate_limited' = c === 'quota' ? 'quota' : c === 'not_approved' ? 'not_approved' : c === 'auth' ? 'unauthorized'
              : c === 'rate_limit' ? 'rate_limited' : c === 'provider' || c === 'server' ? 'busy' : c === 'offline' || c === 'unreachable' ? 'network' : 'unavailable';
            const wait = retryAfterMs(e);
            throw new GrantError(kind, kind === 'rate_limited' && wait ? Math.ceil((Date.now() + wait) / 1000) : e.resetAt ?? 0, e.code);
          }
        },
        open: opts.open ?? browserSocket,
        online: () => typeof navigator === 'undefined' || navigator.onLine !== false,
        onState: (s) => {
          liveStats.gemini = session.stats;
          if (!open) return;
          // 3.6.1: every interruption is shown, and so is the recovery; nothing is silently "live" while it is not
          if (s === 'offline' || s === 'reconnecting') { down = true; h.onMessage({ t: 'error', code: 'reconnecting', message: s, fatal: false }); }
          // 4.1.1: our server did not answer although the device is online (never "no internet"); a free limit: wait
          if (s === 'unreachable') { down = true; h.onMessage({ t: 'error', code: 'provider_unavailable', message: 'unreachable', fatal: false }); }
          if (s === 'waiting') { down = true; const u = session.stats.waitUntil; h.onMessage({ t: 'error', code: 'rate_limited', message: 'waiting', fatal: false, ...(u ? { resetAt: Math.ceil(u / 1000) } : {}) }); }
          if (s === 'live') {
            if (down) { down = false; h.onMessage({ t: 'error', code: 'reconnecting', message: 'resumed', fatal: false }); }
            h.onMessage({ t: 'state', state: 'listening' });
          }
        },
        onEvent: (e) => {
          if (!open) return;
          liveStats.gemini = session.stats;
          switch (e.t) {
            case 'ready':
              if (session.stats.connects === 1 || !announced) {
                announced = true;
                h.onMessage({ t: 'ready', v: msg.v, sessionId: 'gemini-live', simulated: false, resumed: false, providers: { stt: 'gemini-live', translate: session.stats.model, tts: 'gemini:' + (session.stats.voice || 'speaker') } });
              }
              break;
            case 'input': lines.input(e.text, e.lang, Date.now()); if (e.lang) h.onMessage({ t: 'lang', code: e.lang.split('-')[0]! }); break;
            case 'output': lines.output(e.text, Date.now()); break;
            case 'audio': {
              if (paused) break;
              const id = lines.currentId;
              if (id !== audioId) { audioId = id; seq = 0; }
              h.onAudio({ id, seq: seq++, last: false, format: 'pcm', sampleRate: 24000, lang: 'km' }, e.pcm);
              h.onMessage({ t: 'state', state: 'translating' });
              break;
            }
            case 'turn': lines.cut(); h.onMessage({ t: 'state', state: 'listening' }); break;
            case 'interrupted': case 'goAway': break;
          }
        },
        onStop: (why, resetAt, detail) => {
          liveStats.gemini = session.stats;
          if (!open) return;
          if (why === 'unauthorized') { h.onMessage({ t: 'error', code: 'unauthorized' as ErrorCode, message: '', fatal: true }); return; }
          opts.onStop(why, resetAt, detail);
        },
      });
      let announced = false;
      let down = false;
      live = session;
      liveStats.gemini = session.stats;
      session.start();
      usageTimer = setInterval(report, 20_000);
    };
    const link: Link = {
      get isOpen() { return open; },
      sendJson: (m) => {
        if (!open) return;
        if (m.t === 'start') { start(m); return; }
        if (m.t === 'ping') { const ts = m.ts; api.json('ping.php', 'GET').then(() => { if (open) h.onMessage({ t: 'pong', ts }); }).catch(() => undefined); return; }
        if (m.t === 'pause') paused = true;
        if (m.t === 'resume') paused = false;
        // the voice gate closed (or the user paused): a second of real silence lets the model finish its sentence
        if (m.t === 'silence' || m.t === 'pause') for (let i = 0; i < 10; i++) tail.push(setTimeout(() => live?.sendAudio(SILENCE), i * 100));
      },
      sendAudio: (pcm) => { if (!paused) { tail.forEach(clearTimeout); tail = []; live?.sendAudio(new Uint8Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength))); } },
      close,
    };
    setTimeout(() => { if (open) h.onOpen(); }, 0);
    return link;
  };
}
