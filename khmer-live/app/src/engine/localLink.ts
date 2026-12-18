import type { SpeechSdk } from '../core/providers/azure-auth';
import { AzureStt } from '../core/providers/azure-stt';
import { AzureTts } from '../core/providers/azure-tts';
import { MockStt, MockTranslator, MockTts } from '../core/providers/mock';
import type { Providers, TtsProvider } from '../core/providers/types';
import { isConfidential, type ClientMsg, type ErrorCode, type SessionSettings } from '../core/protocol';
import { Session, type Counters, type Memory, type Meter } from '../core/session';
import { DeviceTts, FallbackTts, deviceHasVoice } from './deviceVoice';
import type { Link, LinkFactory } from './link';
import { causeStops, classifyFailure, retryAfterMs } from '../core/netCause';
import { browserOffline, netDiag, noteNetError } from './netLog';
import { Api, ApiError, AzureTokens, PhpMeter, PhpTranslator, WhisperHttpStt, tokenSource, type Pace, type SessionInfo } from './phpProviders';
import { GeminiTts } from './geminiTts';
import { ManagedTts, voiceDiag } from './voiceManager';
import { DEFAULT_VOICE_ORDER, type VoiceProviderId } from '../core/voiceRouter';

export interface LocalLinkOptions {
  /** Folder the app is served from; the API is `${base}/api/`. */
  base: () => string;
  getToken: () => Promise<string | null>;
  /** Loads the Azure Speech SDK (only when the server says Azure is the engine). */
  loadSdk: () => Promise<SpeechSdk>;
  /** Recording length preference for recording-based recognition. */
  pace?: () => Pace;
  /** 4.1.1: session.php renewed the device token (it expired within 30 days): store it. Never logged. */
  onRenewToken?: (token: string) => void | Promise<void>;
  /** 4.1.1: does the platform say there is no network? (default: navigator.onLine === false) */
  offline?: () => boolean;
  /** 4.2: the user's voice order and Gemini presets (Settings → Voice → Compare voices), read at every sentence */
  voicePrefs?: () => { order: readonly string[]; geminiMale: string; geminiFemale: string };
}

/** What the interpreter remembers across a reconnect (context, numbering). In memory only. */
const parked = new Map<string, Memory>();

const REFUSALS: Record<string, ErrorCode> = { unauthorized: 'unauthorized', free_exhausted: 'free_exhausted', limit_reached: 'limit_reached', not_approved: 'not_approved' };

/**
 * The engine inside the app. The translation session (the same code the Node relay runs) lives
 * here; speech goes straight from the device to the speech provider with a short-lived token from
 * api/token.php, and translation goes through api/translate.php. Nothing needs a long-running
 * server process, which is what makes ordinary PHP shared hosting enough.
 *
 * Which services are used is decided by the server for each session (api/session.php) from the
 * spending mode and whether the session is confidential. This file only follows that decision.
 */
export function localLink(opts: LocalLinkOptions): LinkFactory {
  const api = new Api(opts.base, opts.getToken);
  const sttToken = tokenSource(api, 'stt');
  const prefs = () => opts.voicePrefs?.() ?? { order: DEFAULT_VOICE_ORDER, geminiMale: '', geminiFemale: '' };

  return (h) => {
    let open = true;
    let session: Session | null = null;
    let meter: PhpMeter | null = null;
    let noVoice = false;
    let stopped = false;

    const close = () => {
      if (!open) return;
      open = false;
      const s = session; session = null;
      if (s) { if (!stopped) parked.set(s.id, s.memory); s.close(); }
      meter?.stop();
      h.onClose();
    };

    const start = async (msg: Extract<ClientMsg, { t: 'start' }>) => {
      const confidential = isConfidential(msg);
      api.ctx = { spend: msg.spend, confidential };
      let info: SessionInfo;
      try { info = await api.json<SessionInfo>(`session.php?mode=${msg.spend}&confidential=${confidential ? 1 : 0}&kind=${msg.mode}`, 'GET'); }
      catch (e) {
        if (!open) return;
        const err = e as ApiError;
        const offline = (opts.offline ?? browserOffline)();
        const cause = classifyFailure(err, { browserOffline: offline });
        if (causeStops(cause)) {
          // a real stop: the allowance is used up, not approved, signed out, or nothing is configured on the server
          const code = REFUSALS[err.code ?? ''] ?? (cause === 'auth' ? 'unauthorized' : 'provider_unavailable');
          h.onMessage({ t: 'error', code, message: err.message, fatal: true, resetAt: err.resetAt });
          return;
        }
        // 4.1.1: anything else passes by itself. Say why (never "no internet" unless the browser says so), say when
        // the server asked us to try again (resetAt), and close: TranslatorClient retries. A 404 or a page that is
        // not JSON means this address is not a Khmer Live server ('not_server'); only that may end a first start.
        const wrongAddress = !offline && (err.status === 404 || (err.notJson === true && err.status >= 200 && err.status < 300));
        netDiag.sessionReachable = !!err.status && !wrongAddress;
        noteNetError(wrongAddress ? 'not_server' : cause, err);
        const wait = retryAfterMs(err);
        h.onMessage({ t: 'error', code: 'reconnecting', message: wrongAddress ? 'not_server' : cause, fatal: false, ...(wait ? { resetAt: Math.ceil((Date.now() + wait) / 1000) } : {}) });
        close();
        return;
      }
      netDiag.sessionReachable = true;
      if (!open) return;
      // 4.1.1: a token close to its expiry came back renewed: keep it (never logged, never shown)
      if (typeof info.renewToken === 'string' && info.renewToken) void Promise.resolve(opts.onRenewToken?.(info.renewToken)).catch(() => undefined);
      const m = new PhpMeter(api);
      let providers: Providers;
      let voiceNote: 'device' | 'none' | null = null;
      try {
        const sdk = info.stt === 'azure' || info.tts.includes('azure') ? await opts.loadSdk() : null;
        const offline = opts.offline ?? browserOffline;
        let tts: TtsProvider;
        if (info.tts.includes('demo')) {
          // the simulated server: the 3.x chain with the simulated voice
          const voices: TtsProvider[] = info.tts.map((k) => (k === 'device' ? new DeviceTts() : new MockTts()));
          tts = new FallbackTts(voices, (to) => { if (open) h.onMessage({ t: 'error', code: 'voice_fallback', message: to ? 'device' : 'none', fatal: false }); });
          noVoice = voices.length === 0;
        } else {
          // 4.2 Smart Voice Manager: the providers the server allowed for this session, minus what this device cannot do;
          // the user's order decides who speaks first (core/voiceRouter.ts)
          const engines: Partial<Record<VoiceProviderId, TtsProvider>> = {};
          const allowed: VoiceProviderId[] = [];
          // a new Azure token (and resource) for every session; usage is counted against the resource that served it
          const azureTokens = new AzureTokens(api, 'tts', info.azure.region);
          for (const kind of info.tts) {
            if (kind === 'azure') {
              engines.azure = new AzureTts(sdk!, { get region() { return azureTokens.region; }, token: azureTokens.token }, { female: info.azure.voiceFemale, male: info.azure.voiceMale });
              allowed.push('azure');
            } else if (kind === 'gemini') {
              // public Live media only: never a confidential session (the server refuses as well)
              if (!confidential && info.geminiVoice?.available !== false) {
                engines.gemini = new GeminiTts(api, msg.mode, () => { const p = prefs(); return { male: p.geminiMale, female: p.geminiFemale }; });
                allowed.push('gemini');
              }
            } else if (kind === 'device') {
              // the phone's own voices: needed for Khmer, and in a conversation for the other person's language
              if (msg.mode === 'conversation' || (await deviceHasVoice('km'))) { engines.device = new DeviceTts(); allowed.push('device'); }
            }
          }
          tts = new ManagedTts({
            engines, allowed, order: () => prefs().order, azureTokens, meter: m, confidential, offline,
            onSwitch: (e) => { if (open) h.onMessage({ t: 'error', code: 'voice_fallback', message: `switch:${e.from}:${e.to}:${e.why}`, fatal: false, ...(e.until ? { resetAt: Math.ceil(e.until / 1000) } : {}) }); },
            onNone: () => { if (open) h.onMessage({ t: 'error', code: 'voice_fallback', message: 'none', fatal: false }); },
          });
          noVoice = allowed.length === 0;
        }
        m.azureTts = false; // 4.2: each provider's characters are reported by the voice manager (noteVoice)
        m.azureStt = info.stt === 'azure';
        if (noVoice && msg.speak) voiceNote = 'none';
        providers = {
          stt: info.stt === 'azure' ? new AzureStt(sdk!, { region: info.azure.region, token: sttToken })
            : info.stt === 'whisper' ? new WhisperHttpStt(api, opts.pace, () => msg.mode === 'tv' && (msg.voiceMatch === 'auto' || msg.voiceMatch === 'original'))
            : new MockStt(),
          translate: info.translate === 'server' ? new PhpTranslator(api) : new MockTranslator(),
          tts,
          simulated: info.simulated,
        };
      } catch { m.stop(); close(); return; }
      if (!open) { m.stop(); providers.tts.close?.(); voiceDiag.running = false; return; }
      meter = m;
      const { t: _t, v: _v, token: _token, resume, ...settings } = msg;
      const mem = resume ? parked.get(resume) : undefined;
      if (resume) parked.delete(resume);
      session = new Session(
        { spellNumbers: info.spellNumbers, maxSessionHours: 12, wholeFinals: info.stt === 'whisper', offline: opts.offline ?? browserOffline },
        providers,
        m,
        { sendJson: (x) => { if (open) h.onMessage(x); }, sendAudio: (hd, p) => { if (open) h.onAudio(hd, p); }, close: () => { providers.tts.close?.(); close(); } },
        '', // the glossary lives on the server and is added there
        mem && resume ? { id: resume, mem } : undefined,
      );
      session.start(fix(settings), !!mem);
      if (voiceNote && open) h.onMessage({ t: 'error', code: 'voice_fallback', message: voiceNote, fatal: false });
      if (msg.mode === 'conversation' && info.khmerRecognition === 'weak' && open) h.onMessage({ t: 'error', code: 'weak_khmer_recognition', message: '', fatal: false });
    };

    const fix = <T extends Partial<SessionSettings>>(s: T): T => (noVoice ? { ...s, speak: false } : s);

    const link: Link = {
      get isOpen() { return open; },
      sendJson: (msg) => {
        if (!open) return;
        if (msg.t === 'start') { void start(msg); return; }
        if (msg.t === 'ping') {
          // measure the real connection to the server; no answer = the app reconnects
          const ts = msg.ts;
          const t0 = Date.now();
          api.json('ping.php', 'GET').then(() => {
            netDiag.lastPing = { at: Date.now(), ms: Date.now() - t0 };
            if (open) h.onMessage({ t: 'pong', ts });
          }).catch(() => { netDiag.lastPing = { at: Date.now(), ms: null }; });
          return;
        }
        if (msg.t === 'stop') stopped = true;
        if (msg.t === 'config') { const { t: _t, ...rest } = msg; session?.onMessage({ t: 'config', ...fix(rest) }); return; }
        session?.onMessage(msg);
      },
      sendAudio: (pcm) => { session?.onAudio(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength)); },
      close,
    };
    setTimeout(() => { if (open) h.onOpen(); }, 0);
    return link;
  };
}

/** A meter that counts nothing: for the preview, where nothing real is used. */
const nullMeter: Meter = { add: (_d: Partial<Counters>) => {}, limitReached: () => null, sessionUsd: () => 0, dayUsd: () => 0, dayLimitUsd: () => 0, flush: () => {} };

/**
 * Interface preview: the whole app with SIMULATED engines and no server at all. Used for the
 * "look before you upload" preview page; never part of the installed package's normal operation.
 */
export function previewLink(): LinkFactory {
  return (h) => {
    let open = true;
    let session: Session | null = null;
    const close = () => { if (!open) return; open = false; session?.close(); session = null; h.onClose(); };
    const link: Link = {
      get isOpen() { return open; },
      sendJson: (msg) => {
        if (!open) return;
        if (msg.t === 'start') {
          const { t: _t, v: _v, token: _token, resume: _r, ...settings } = msg;
          session = new Session({ spellNumbers: true, maxSessionHours: 1 }, { stt: new MockStt(), translate: new MockTranslator(350), tts: new MockTts(), simulated: true }, nullMeter,
            { sendJson: (x) => { if (open) h.onMessage(x); }, sendAudio: (hd, p) => { if (open) h.onAudio(hd, p); }, close }, '');
          session.start(settings, false);
          return;
        }
        if (msg.t === 'ping') { h.onMessage({ t: 'pong', ts: msg.ts }); return; }
        session?.onMessage(msg);
      },
      sendAudio: (pcm) => { session?.onAudio(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength)); },
      close,
    };
    setTimeout(() => { if (open) h.onOpen(); }, 0);
    return link;
  };
}
