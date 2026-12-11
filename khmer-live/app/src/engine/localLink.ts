import type { SpeechSdk } from '../core/providers/azure-auth';
import { AzureStt } from '../core/providers/azure-stt';
import { AzureTts } from '../core/providers/azure-tts';
import { MockStt, MockTranslator, MockTts } from '../core/providers/mock';
import type { Providers, TtsProvider } from '../core/providers/types';
import { isConfidential, type ClientMsg, type ErrorCode, type SessionSettings } from '../core/protocol';
import { Session, type Counters, type Memory, type Meter } from '../core/session';
import { DeviceTts, FallbackTts, deviceHasVoice } from './deviceVoice';
import type { Link, LinkFactory } from './link';
import { Api, ApiError, PhpMeter, PhpTranslator, WhisperHttpStt, tokenSource, type Pace, type SessionInfo } from './phpProviders';

export interface LocalLinkOptions {
  /** Folder the app is served from; the API is `${base}/api/`. */
  base: () => string;
  getToken: () => Promise<string | null>;
  /** Loads the Azure Speech SDK (only when the server says Azure is the engine). */
  loadSdk: () => Promise<SpeechSdk>;
  /** Recording length preference for recording-based recognition. */
  pace?: () => Pace;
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
  const ttsToken = tokenSource(api, 'tts');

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
        const code = REFUSALS[err.code ?? ''] ?? (err.status === 401 ? 'unauthorized' : undefined);
        if (code) h.onMessage({ t: 'error', code, message: err.message, fatal: true, resetAt: err.resetAt });
        else close(); // no connection: the app retries
        return;
      }
      if (!open) return;
      const m = new PhpMeter(api);
      let providers: Providers;
      let voiceNote: 'device' | 'none' | null = null;
      try {
        const sdk = info.stt === 'azure' || info.tts.includes('azure') ? await opts.loadSdk() : null;
        // voice engines, in the server's order, minus what this device cannot do
        const voices: TtsProvider[] = [];
        for (const kind of info.tts) {
          if (kind === 'azure') voices.push(new AzureTts(sdk!, { region: info.azure.region, token: ttsToken }, { female: info.azure.voiceFemale, male: info.azure.voiceMale }));
          // the phone's own voices: needed for Khmer, and in a conversation for the other person's language
          else if (kind === 'device') { if (msg.mode === 'conversation' || (await deviceHasVoice('km'))) voices.push(new DeviceTts()); }
          else voices.push(new MockTts());
        }
        const isAzure = (t: TtsProvider | null) => t instanceof AzureTts;
        const tts = new FallbackTts(voices, (to) => {
          m.azureTts = isAzure(to);
          if (open) h.onMessage({ t: 'error', code: 'voice_fallback', message: to ? 'device' : 'none', fatal: false });
        });
        m.azureTts = isAzure(tts.current);
        m.azureStt = info.stt === 'azure';
        noVoice = voices.length === 0;
        if (noVoice && msg.speak) voiceNote = 'none';
        else if (!info.tts.includes('azure') && voices[0] instanceof DeviceTts) voiceNote = null; // device voice is simply the voice here
        providers = {
          stt: info.stt === 'azure' ? new AzureStt(sdk!, { region: info.azure.region, token: sttToken })
            : info.stt === 'whisper' ? new WhisperHttpStt(api, opts.pace, () => msg.mode === 'tv' && (msg.voiceMatch === 'auto' || msg.voiceMatch === 'original'))
            : new MockStt(),
          translate: info.translate === 'server' ? new PhpTranslator(api) : new MockTranslator(),
          tts,
          simulated: info.simulated,
        };
      } catch { m.stop(); close(); return; }
      if (!open) { m.stop(); providers.tts.close?.(); return; }
      meter = m;
      const { t: _t, v: _v, token: _token, resume, ...settings } = msg;
      const mem = resume ? parked.get(resume) : undefined;
      if (resume) parked.delete(resume);
      session = new Session(
        { spellNumbers: info.spellNumbers, maxSessionHours: 12, wholeFinals: info.stt === 'whisper' },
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
          api.json('ping.php', 'GET').then(() => { if (open) h.onMessage({ t: 'pong', ts }); }).catch(() => undefined);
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
