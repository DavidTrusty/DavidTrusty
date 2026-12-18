import { levelVoice, noteUnboosted, passiveVolume } from '../audio/loudness';
import type { SpendMode } from '../core/protocol';
import { AzureTts } from '../core/providers/azure-tts';
import { DeviceTts, deviceHasVoice } from '../engine/deviceVoice';
import { Api, tokenSource, type SessionInfo } from '../engine/phpProviders';
import { loadSpeechSdk } from '../engine/sdkLoader';

/**
 * One-off speech for read-aloud, travel phrases and translated results (outside a live session).
 *
 * Order: the phone's own voice when it has one for the language (free, unlimited, offline on
 * Android), otherwise the natural Azure neural voice — but only if the server's session answer
 * permits Azure for this spending mode and confidentiality (the server decides; free allowance
 * rules apply exactly as in live sessions). If neither is available, `speak` rejects with
 * code 'no_voice' and the screen shows the text only.
 */
export interface Speaker {
  speak(text: string, lang: string, opts?: { rate?: number; gender?: 'female' | 'male' }): Promise<void>;
  stop(): void;
  speaking(): boolean;
}

let outCtx: AudioContext | null = null;

const audioCtor = () => (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
  ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

/** 4.2: call at the very start of a tap (before any await) so the browser lets the next sound play. */
export function primeOutput(): void {
  const Ctx = audioCtor();
  if (!Ctx) return;
  try { if (!outCtx || outCtx.state === 'closed') outCtx = new Ctx(); void outCtx.resume().catch(() => undefined); } catch { /* no audio */ }
}

/**
 * 4.2: plays raw PCM16LE mono (Azure / Gemini previews) through the same loudness stage as live translation
 * (normalisation, boost, limiter: rule 21). Resolves when it has finished or was stopped; false = cannot play here.
 */
export async function playPcmLevelled(pcm: Uint8Array, rate: number, signal: AbortSignal): Promise<boolean> {
  const Ctx = audioCtor();
  if (!Ctx || pcm.length < 2) return false;
  let ctx: AudioContext;
  try {
    ctx = outCtx && outCtx.state !== 'closed' ? outCtx : (outCtx = new Ctx());
    if (ctx.state !== 'running') await ctx.resume();
  } catch { return false; }
  const n = pcm.length >> 1;
  const dv = new DataView(pcm.buffer, pcm.byteOffset, n * 2);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = dv.getInt16(i * 2, true) / 32768;
  levelVoice(x, rate, { whole: true });
  if (signal.aborted) return true;
  const buf = ctx.createBuffer(1, n, rate);
  buf.getChannelData(0).set(x);
  await new Promise<void>((resolve) => {
    const src = ctx.createBufferSource();
    src.buffer = buf; src.connect(ctx.destination);
    const stop = () => { try { src.stop(); } catch { /* not started */ } resolve(); };
    signal.addEventListener('abort', stop, { once: true });
    src.onended = () => { signal.removeEventListener('abort', stop); resolve(); };
    src.start();
  });
  return true;
}

/**
 * Plays an encoded sentence through Web Audio with the app's loudness stage. Returns false when this
 * browser cannot (no AudioContext, or it cannot decode the audio): the caller then uses a plain audio element.
 */
async function playLevelled(parts: Uint8Array[], signal: AbortSignal): Promise<boolean> {
  const Ctx = (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return false;
  let buf: AudioBuffer;
  let ctx: AudioContext;
  try {
    ctx = outCtx && outCtx.state !== 'closed' ? outCtx : (outCtx = new Ctx());
    if (ctx.state !== 'running') await ctx.resume();
    if (ctx.state !== 'running') return false; // not allowed to play yet: the audio element may still be
    const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0; for (const p of parts) { bytes.set(p, o); o += p.length; }
    buf = await ctx.decodeAudioData(bytes.buffer);
  } catch { return false; }
  if (signal.aborted) return true;
  const ch0 = buf.getChannelData(0);
  levelVoice(ch0, buf.sampleRate, { whole: true });
  for (let c = 1; c < buf.numberOfChannels; c++) buf.getChannelData(c).set(ch0);
  await new Promise<void>((resolve) => {
    const src = ctx.createBufferSource();
    src.buffer = buf; src.connect(ctx.destination);
    const stop = () => { try { src.stop(); } catch { /* not started */ } resolve(); };
    signal.addEventListener('abort', stop, { once: true });
    src.onended = () => { signal.removeEventListener('abort', stop); resolve(); };
    src.start();
  });
  return true;
}

export function createSpeaker(deps: { api: Api; base: () => string; ctx: () => { spend: SpendMode; confidential: boolean }; simulated?: boolean }): Speaker {
  let ctrl: AbortController | null = null;
  let audio: HTMLAudioElement | null = null;
  let busy = false;
  let azure: { tts: AzureTts; key: string } | null = null;

  const azureFor = async (): Promise<AzureTts | null> => {
    const c = deps.ctx();
    const key = `${c.spend}|${c.confidential}`;
    if (azure?.key === key) return azure.tts;
    const prev = deps.api.ctx;
    deps.api.ctx = c;
    try {
      const info = await deps.api.json<SessionInfo>(`session.php?mode=${c.spend}&confidential=${c.confidential ? 1 : 0}&kind=tv`, 'GET');
      if (!info.tts.includes('azure')) return null;
      const sdk = await loadSpeechSdk(deps.base());
      const tts = new AzureTts(sdk, { region: info.azure.region, token: tokenSource(deps.api, 'tts') }, { female: info.azure.voiceFemale, male: info.azure.voiceMale }, 1);
      azure = { tts, key };
      return tts;
    } catch { return null; } finally { deps.api.ctx = prev; }
  };

  const stop = () => {
    ctrl?.abort(); ctrl = null;
    try { audio?.pause(); } catch { /* ignore */ }
    audio = null;
    try { globalThis.speechSynthesis?.cancel(); } catch { /* ignore */ }
    busy = false;
  };

  return {
    stop,
    speaking: () => busy,
    async speak(text, lang, opts = {}) {
      stop();
      const c = new AbortController(); ctrl = c; busy = true;
      const req = { text: text.slice(0, 3000), lang, gender: opts.gender ?? 'female', rate: opts.rate ?? 1, format: 'mp3' as const };
      try {
        if (deps.simulated) { await new Promise((r) => setTimeout(r, Math.min(4000, 400 + text.length * 40))); return; }
        if (await deviceHasVoice(lang)) { await new DeviceTts().synthesize(req, () => undefined, c.signal); return; }
        const tts = await azureFor();
        if (!tts) throw Object.assign(new Error('no voice for ' + lang), { code: 'no_voice' });
        const parts: Uint8Array[] = [];
        await tts.synthesize(req, (a) => parts.push(a.slice()), c.signal);
        if (c.signal.aborted || !parts.length) return;
        // 3.5.1: through Web Audio, so the same normalisation, boost and limiter apply as in live translation
        if (await playLevelled(parts, c.signal)) return;
        const url = URL.createObjectURL(new Blob(parts as BlobPart[], { type: 'audio/mpeg' }));
        await new Promise<void>((resolve, reject) => {
          const el = new Audio(url); audio = el;
          el.volume = passiveVolume(); noteUnboosted('element'); // no Web Audio here: volume only, no boost
          el.onended = () => resolve(); el.onerror = () => reject(new Error('playback failed'));
          c.signal.addEventListener('abort', () => resolve(), { once: true });
          void el.play().catch(reject);
        }).finally(() => URL.revokeObjectURL(url));
      } finally { if (ctrl === c) { busy = false; ctrl = null; } }
    },
  };
}
