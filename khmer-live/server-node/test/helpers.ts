import { loadConfig, type Config } from '../src/config.ts';
import { Session, type Transport } from '../../app/src/core/session';
import { DEFAULT_SETTINGS, type AudioHeader, type ServerMsg, type SessionSettings } from '../../app/src/core/protocol';
import type { Providers, SttCallbacks, TranslateRequest, TtsRequest } from '../../app/src/core/providers/types';
import { UsageLedger } from '../src/usage.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const testConfig = (over: Record<string, string> = {}): Config =>
  loadConfig({ DATA_DIR: mkdtempSync(join(tmpdir(), 'khl-')), ...over } as NodeJS.ProcessEnv);

/** Scriptable providers: the test plays the recogniser by hand. */
export function harness(opts: { settings?: Partial<SessionSettings>; cfg?: Record<string, string>; translateDelay?: number; ttsDelay?: number; failTranslate?: (r: TranslateRequest) => boolean; failTts?: (r: TtsRequest) => boolean; translateError?: (r: TranslateRequest) => Error | null; session?: { wholeFinals?: boolean }; glossary?: string; streamTranslation?: string[]; onTts?: (text: string) => void; onTranslated?: () => void } = {}) {
  const cfg = testConfig(opts.cfg);
  const json: ServerMsg[] = [];
  const audio: { header: AudioHeader; bytes: number }[] = [];
  const translateCalls: TranslateRequest[] = [];
  const ttsCalls: TtsRequest[] = [];
  const stt: { cb: SttCallbacks | null; opens: string[][]; written: number; closed: number } = { cb: null, opens: [], written: 0, closed: 0 };
  let transportClosed = false;
  const providers: Providers = {
    simulated: false,
    stt: { name: 'fake-stt', open: (langs, cb) => { stt.cb = cb; stt.opens.push(langs); return { write: (b) => { stt.written += b.length; }, close: () => { stt.closed++; } }; } },
    translate: {
      name: 'fake-translate',
      translate: async (req, onDelta) => {
        translateCalls.push(req);
        await new Promise((r) => setTimeout(r, opts.translateDelay ?? 5));
        if (opts.failTranslate?.(req)) throw new Error('boom');
        const te = opts.translateError?.(req);
        if (te) throw te;
        if (opts.streamTranslation) {
          // deliver the answer piece by piece, like a real streaming model
          for (const part of opts.streamTranslation) { onDelta(part); await new Promise((r) => setTimeout(r, opts.translateDelay ?? 5)); }
          opts.onTranslated?.();
          return { text: opts.streamTranslation.join(''), inTokens: 100, outTokens: 20 };
        }
        const text = `ខ្មែរ<${req.text}>`;
        onDelta(text.slice(0, 3)); onDelta(text.slice(3));
        return { text, inTokens: 100, outTokens: 20 };
      },
    },
    tts: {
      name: 'fake-tts',
      synthesize: async (req, onChunk) => {
        ttsCalls.push(req);
        opts.onTts?.(req.text);
        // later sentences finish FIRST, to prove the session re-orders audio
        await new Promise((r) => setTimeout(r, Math.max(1, (opts.ttsDelay ?? 30) - ttsCalls.length * 3)));
        if (opts.failTts?.(req)) throw new Error('tts boom');
        onChunk(Buffer.alloc(4800)); onChunk(Buffer.alloc(4800));
      },
    },
  };
  const tx: Transport = {
    sendJson: (m) => json.push(m),
    sendAudio: (header, payload) => { audio.push({ header, bytes: payload.length }); },
    close: () => { transportClosed = true; },
  };
  const ledger = new UsageLedger(cfg, false);
  const session = new Session({ spellNumbers: cfg.TTS_SPELL_NUMBERS, maxSessionHours: cfg.MAX_SESSION_HOURS, ...opts.session }, providers, ledger, tx, opts.glossary ?? '');
  session.start({ ...DEFAULT_SETTINGS, ...opts.settings }, false);
  const done = () => json.filter((m): m is Extract<ServerMsg, { t: 'tr' }> => m.t === 'tr' && m.done);
  return { session, json, audio, translateCalls, ttsCalls, stt, ledger, cfg, done, isClosed: () => transportClosed };
}

export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function until(cond: () => boolean, ms = 3000): Promise<void> {
  const t0 = Date.now();
  while (!cond()) { if (Date.now() - t0 > ms) throw new Error('timeout waiting for condition'); await wait(10); }
}

/** 16 kHz PCM16 "speech": a 200 Hz tone loud enough for the simulated recogniser. */
export function tone(ms: number, amp = 0.3): Buffer {
  const n = Math.floor(16 * ms);
  const b = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 200 * i) / 16000) * amp * 32767), i * 2);
  return b;
}

/** SYNTHETIC voice-like sound (harmonics of a wandering pitch, in syllables): 16 kHz PCM16LE. Not a recording of a person. */
export function voiceLike(hz: number, seconds: number, level = 0.5): Uint8Array {
  const n = Math.floor(seconds * 16000), out = new Int16Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / 16000;
    const f = hz * Math.pow(2, (2 * Math.sin(2 * Math.PI * 0.9 * t) + 0.6 * Math.sin(2 * Math.PI * 3.1 * t)) / 12);
    phase += (2 * Math.PI * f) / 16000;
    let v = 0;
    for (let k = 1; k <= 12 && k * f < 7500; k++) v += Math.sin(k * phase) / k;
    out[i] = Math.round(v * 0.3 * (Math.sin(2 * Math.PI * 2.2 * t) > -0.55 ? 1 : 0) * level * 32767);
  }
  return new Uint8Array(out.buffer);
}
