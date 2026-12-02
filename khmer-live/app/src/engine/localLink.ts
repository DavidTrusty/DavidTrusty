import type { SpeechSdk } from '../core/providers/azure-auth';
import { AzureStt } from '../core/providers/azure-stt';
import { AzureTts } from '../core/providers/azure-tts';
import { MockStt, MockTranslator, MockTts } from '../core/providers/mock';
import type { Providers } from '../core/providers/types';
import type { ClientMsg, SessionSettings } from '../core/protocol';
import { Session, type Memory } from '../core/session';
import type { Link, LinkFactory } from './link';
import { Api, ApiError, PhpMeter, PhpTranslator, WhisperHttpStt, tokenSource, type SessionInfo } from './phpProviders';

export interface LocalLinkOptions {
  /** Folder the app is served from; the API is `${base}/api/`. */
  base: () => string;
  getToken: () => Promise<string | null>;
  /** Loads the Azure Speech SDK (only when the server says Azure is the engine). */
  loadSdk: () => Promise<SpeechSdk>;
}

/** What the interpreter remembers across a reconnect (context, numbering). In memory only. */
const parked = new Map<string, Memory>();

/**
 * The engine inside the app. The translation session (the same code the Node relay runs) lives
 * here; speech goes straight from the device to the speech provider with a short-lived token from
 * api/token.php, and translation goes through api/translate.php. Nothing needs a long-running
 * server process, which is what makes ordinary PHP shared hosting enough.
 */
export function localLink(opts: LocalLinkOptions): LinkFactory {
  const api = new Api(opts.base, opts.getToken);
  const azureToken = tokenSource(api);

  return (h) => {
    let open = true;
    let session: Session | null = null;
    let meter: PhpMeter | null = null;
    let ttsOff = false;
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
      let info: SessionInfo;
      try { info = await api.json<SessionInfo>('session.php', 'GET'); }
      catch (e) {
        if (!open) return;
        const code = (e as ApiError).status;
        if (code === 401) h.onMessage({ t: 'error', code: 'unauthorized', message: 'access code required', fatal: true });
        else if (code === 402) h.onMessage({ t: 'error', code: 'limit_reached', message: 'limit reached', fatal: true });
        else close(); // no connection: the app retries
        return;
      }
      if (!open) return;
      let providers: Providers;
      try {
        const needSdk = info.stt === 'azure' || info.tts === 'azure';
        const sdk = needSdk ? await opts.loadSdk() : null;
        const auth = { region: info.azure.region, token: azureToken };
        providers = {
          stt: info.stt === 'azure' ? new AzureStt(sdk!, auth) : info.stt === 'whisper' ? new WhisperHttpStt(api) : new MockStt(),
          translate: info.translate === 'server' ? new PhpTranslator(api) : new MockTranslator(),
          tts: info.tts === 'azure' ? new AzureTts(sdk!, auth, { female: info.azure.voiceFemale, male: info.azure.voiceMale }) : new MockTts(),
          simulated: info.simulated,
        };
      } catch { close(); return; }
      if (!open) { providers.tts.close?.(); return; }
      ttsOff = info.tts === 'none';
      meter = new PhpMeter(api, info.usage, info.simulated, info.stt === 'whisper');
      const { t: _t, v: _v, token: _token, resume, ...settings } = msg;
      const mem = resume ? parked.get(resume) : undefined;
      if (resume) parked.delete(resume);
      session = new Session(
        { spellNumbers: info.spellNumbers, maxSessionHours: 12 },
        providers,
        meter,
        { sendJson: (m) => { if (open) h.onMessage(m); }, sendAudio: (hd, p) => { if (open) h.onAudio(hd, p); }, close: () => { providers.tts.close?.(); close(); } },
        '', // the glossary lives on the server and is added there
        mem && resume ? { id: resume, mem } : undefined,
      );
      session.start(fix(settings), !!mem);
    };

    const fix = <T extends Partial<SessionSettings>>(s: T): T => (ttsOff ? { ...s, speak: false } : s);

    const link: Link = {
      get isOpen() { return open; },
      sendJson: (m) => {
        if (!open) return;
        if (m.t === 'start') { void start(m); return; }
        if (m.t === 'ping') {
          // measure the real connection to the server; no answer = the app reconnects
          const ts = m.ts;
          api.json('ping.php', 'GET').then(() => { if (open) h.onMessage({ t: 'pong', ts }); }).catch(() => undefined);
          return;
        }
        if (m.t === 'stop') stopped = true;
        if (m.t === 'config') { const { t: _t, ...rest } = m; session?.onMessage({ t: 'config', ...fix(rest) }); return; }
        session?.onMessage(m);
      },
      sendAudio: (pcm) => { session?.onAudio(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength)); },
      close,
    };
    setTimeout(() => { if (open) h.onOpen(); }, 0);
    return link;
  };
}
