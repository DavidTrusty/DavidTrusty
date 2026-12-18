import { noteUnboosted, passiveVolume } from '../audio/loudness';
import type { TtsProvider, TtsRequest } from '../core/providers/types';

/**
 * The phone's own text-to-speech voice (Web Speech API). Free and unlimited, but only as good as
 * the voice the device has: Android phones with Google's speech engine usually have a Khmer voice;
 * iPhones and iPads have none (as far as research found — check with the device test page).
 * The device speaks by itself, so no audio passes through the app's own player.
 */
type Voice = SpeechSynthesisVoice;

function synth(): SpeechSynthesis | null {
  return typeof speechSynthesis !== 'undefined' ? speechSynthesis : null;
}

/** Voices arrive asynchronously on most browsers. */
export function loadVoices(timeoutMs = 1500): Promise<Voice[]> {
  const s = synth();
  if (!s) return Promise.resolve([]);
  const now = s.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => { s.removeEventListener?.('voiceschanged', done); resolve(s.getVoices()); };
    s.addEventListener?.('voiceschanged', done);
    setTimeout(done, timeoutMs);
  });
}

/** Android reports "km_KH", others "km-KH" or "km". */
export const voicesFor = (voices: Voice[], lang: string): Voice[] => voices.filter((v) => new RegExp(`^${lang}([-_]|$)`, 'i').test(v.lang));

export async function deviceHasVoice(lang: string): Promise<boolean> {
  return voicesFor(await loadVoices(), lang).length > 0;
}

export function deviceIsSpeaking(): boolean {
  const s = synth();
  return !!s && (s.speaking || s.pending);
}

export class DeviceTts implements TtsProvider {
  readonly name = 'device-voice';
  /** 4.2: the name of the phone's voice that spoke last (Compare voices shows it) */
  lastVoice = '';

  async synthesize(req: TtsRequest, _onChunk: (audio: Uint8Array) => void, signal: AbortSignal): Promise<void> {
    const s = synth();
    if (!s) throw new Error('this device has no speech synthesis');
    const voices = voicesFor(await loadVoices(), req.lang);
    if (!voices.length) throw Object.assign(new Error(`this device has no ${req.lang} voice`), { code: 'no_voice' });
    // devices rarely label gender; a name hint is the best available
    const want = req.gender === 'male' ? /male|man|piseth|#male/i : /female|woman|sreymom/i;
    const voice = voices.find((v) => want.test(v.name) && !(req.gender === 'male' && /female/i.test(v.name))) ?? voices[0]!;
    if (signal.aborted) return;
    this.lastVoice = voice.name;
    await new Promise<void>((resolve, reject) => {
      const u = new SpeechSynthesisUtterance(req.text);
      u.voice = voice; u.lang = voice.lang; u.rate = Math.min(2, Math.max(0.5, req.rate));
      // 3.5.1: the device speaks by itself. Its volume can be lowered, never raised: no boost, no normalisation, no limiter.
      u.volume = passiveVolume(); noteUnboosted('device');
      const stop = () => { s.cancel(); resolve(); };
      signal.addEventListener('abort', stop, { once: true });
      u.onend = () => { signal.removeEventListener('abort', stop); resolve(); };
      u.onerror = (e) => { signal.removeEventListener('abort', stop); e.error === 'canceled' || e.error === 'interrupted' ? resolve() : reject(new Error('device voice: ' + e.error)); };
      s.speak(u); // the browser queues utterances, so sentences stay in order
    });
  }

  close(): void { synth()?.cancel(); }
}

/**
 * Uses the first voice engine until it fails (e.g. the free monthly allowance of the cloud voice
 * is used up), then the next one for the rest of the session. It never moves to a paid service:
 * the list it is given contains only what the server permitted for this session's mode.
 */
export class FallbackTts implements TtsProvider {
  private i = 0;
  private strikes = 0;
  constructor(private engines: TtsProvider[], private onSwitch: (to: TtsProvider | null, why: Error) => void) {}

  get name(): string { return this.engines[this.i]?.name ?? 'none'; }
  get current(): TtsProvider | null { return this.engines[this.i] ?? null; }

  async synthesize(req: TtsRequest, onChunk: (audio: Uint8Array) => void, signal: AbortSignal): Promise<void> {
    // an engine without a voice for THIS language is skipped for this sentence only (a phone has
    // English and French voices even when it has no Khmer one, and the other way round)
    let skip = 0;
    for (;;) {
      const engine = this.engines[this.i + skip];
      if (!engine) return; // nothing left: subtitles only (already announced)
      let produced = false;
      try {
        await engine.synthesize(req, (a) => { produced = true; onChunk(a); }, signal);
        if (!skip) this.strikes = 0;
        return;
      } catch (e) {
        if (signal.aborted || produced) throw e;
        const err = e as Error & { code?: string };
        if (err.code === 'no_voice' || /no voice for language/.test(err.message)) { skip++; continue; }
        if (skip) return; // a fallback engine failed for another reason: this sentence stays text-only
        // an allowance problem switches at once; anything else gets two more chances
        const quota = /free_exhausted|limit_reached|not_approved|quota|429/i.test(err.code ?? err.message);
        if (!quota && ++this.strikes < 3) throw e;
        this.strikes = 0;
        this.i++;
        this.onSwitch(this.engines[this.i] ?? null, err);
      }
    }
  }

  close(): void { for (const e of this.engines) e.close?.(); }
}
