import type * as SDK from 'microsoft-cognitiveservices-speech-sdk';
import { langInfo } from '../languages';
import { TOKEN_REFRESH_MS, speechConfig, type AzureAuth, type SpeechSdk } from './azure-auth';
import type { TtsProvider, TtsRequest } from './types';

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

export function buildSsml(text: string, voice: string, locale: string, rate: number, pitchPct = 0): string {
  const pct = Math.round((Math.min(2, Math.max(0.5, rate)) - 1) * 100);
  const pitch = Math.round(Math.min(12, Math.max(-12, pitchPct))); // documented SSML: prosody pitch as a relative percentage
  const sign = (v: number) => (v > 0 ? '+' : '') + v + '%';
  const attrs = (pct !== 0 ? ` rate="${sign(pct)}"` : '') + (pitch !== 0 ? ` pitch="${sign(pitch)}"` : '');
  const prosody = attrs === '' ? xml(text) : `<prosody${attrs}>${xml(text)}</prosody>`;
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${locale}"><voice name="${voice}">${prosody}</voice></speak>`;
}

interface Entry { synth: SDK.SpeechSynthesizer; busy: Promise<void>; born: number; }

/**
 * Azure neural text-to-speech (Khmer: Sreymom / Piseth) through the official Speech SDK, in Node
 * or in the browser. Synthesizers are kept alive and reused (the SDK holds a warm WebSocket), and
 * audio is forwarded chunk by chunk from the `synthesizing` event so playback can start before the
 * sentence is fully generated.
 */
export class AzureTts implements TtsProvider {
  readonly name = 'azure-neural-tts';
  private pools: Record<string, Entry[]> = {};

  constructor(
    private sdk: SpeechSdk,
    private auth: AzureAuth,
    private khmerVoices: { female: string; male: string } = { female: 'km-KH-SreymomNeural', male: 'km-KH-PisethNeural' },
    private poolSize = 2,
  ) {}

  private async pick(format: 'pcm' | 'mp3'): Promise<Entry> {
    const sdk = this.sdk;
    const pool = (this.pools[format] ??= []);
    // a synthesizer created with a token is retired before the token expires
    if ('token' in this.auth) {
      for (let i = pool.length - 1; i >= 0; i--) {
        if (Date.now() - pool[i]!.born > TOKEN_REFRESH_MS) { const old = pool.splice(i, 1)[0]!; void old.busy.then(() => old.synth.close()); }
      }
    }
    if (pool.length < this.poolSize) {
      const cfg = await speechConfig(sdk, this.auth);
      cfg.speechSynthesisOutputFormat =
        format === 'pcm' ? sdk.SpeechSynthesisOutputFormat.Raw24Khz16BitMonoPcm : sdk.SpeechSynthesisOutputFormat.Audio24Khz48KBitRateMonoMp3;
      // null audio config = do not play locally; we take the bytes
      const entry: Entry = { synth: new sdk.SpeechSynthesizer(cfg, null as unknown as SDK.AudioConfig), busy: Promise.resolve(), born: Date.now() };
      pool.push(entry);
      return entry;
    }
    const e = pool.shift()!; // round-robin
    pool.push(e);
    return e;
  }

  async synthesize(req: TtsRequest, onChunk: (audio: Uint8Array) => void, signal: AbortSignal): Promise<void> {
    const sdk = this.sdk;
    const info = langInfo(req.lang);
    if (!info) throw Object.assign(new Error(`no voice for language ${req.lang}`), { code: 'no_voice' });
    const voice = req.lang === 'km' ? this.khmerVoices[req.gender] : info.azureVoice[req.gender];
    const ssml = buildSsml(req.text, voice, info.azure, req.rate, req.pitchPct ?? 0);
    const entry = await this.pick(req.format);
    const run = entry.busy.then(
      () =>
        new Promise<void>((resolve, reject) => {
          if (signal.aborted) return resolve();
          let streamed = 0;
          entry.synth.synthesizing = (_s, e) => {
            if (signal.aborted) return;
            const b = new Uint8Array(e.result.audioData);
            streamed += b.length;
            if (b.length) onChunk(b);
          };
          entry.synth.speakSsmlAsync(
            ssml,
            (r) => {
              entry.synth.synthesizing = () => {};
              if (r.reason === sdk.ResultReason.SynthesizingAudioCompleted) {
                // safety net: if the SDK delivered nothing through the streaming event, send the whole result
                if (!streamed && !signal.aborted && r.audioData?.byteLength) onChunk(new Uint8Array(r.audioData));
                resolve();
              } else {
                this.drop(entry); // a failed synthesizer (often an expired token) is not reused
                reject(new Error('Azure TTS: ' + (r.errorDetails || sdk.ResultReason[r.reason])));
              }
            },
            (err) => { entry.synth.synthesizing = () => {}; this.drop(entry); reject(new Error('Azure TTS: ' + err)); },
          );
        }),
    );
    entry.busy = run.catch(() => {});
    return run;
  }

  private drop(entry: Entry): void {
    for (const pool of Object.values(this.pools)) {
      const i = pool.indexOf(entry);
      if (i >= 0) { pool.splice(i, 1); try { entry.synth.close(); } catch { /* already closed */ } }
    }
  }

  close(): void {
    for (const pool of Object.values(this.pools)) for (const e of pool) { try { e.synth.close(); } catch { /* ignore */ } }
    this.pools = {};
  }
}
