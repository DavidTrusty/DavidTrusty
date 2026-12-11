/**
 * Khmer Live wire protocol (phone <-> backend), one WebSocket per listening session.
 *
 * This file is the single source of truth. `mobile/src/protocol.ts` must be a byte-for-byte copy
 * (`npm run sync:protocol` in mobile; a backend test fails if they drift).
 *
 * Text frames  : JSON, one of ClientMsg / ServerMsg.
 * Binary frames: client -> server = raw PCM16LE mono 16 kHz microphone audio (any frame size);
 *                server -> client = [u32 BE header length][UTF-8 JSON AudioHeader][audio payload].
 */

import type { VoiceMatch } from './speaker';
export const PROTOCOL_VERSION = 8; // 8 (3.9): dub gains turns and expr; 7 (3.7): Register gains casual and literal
export const MIC_SAMPLE_RATE = 16000;
export const TTS_PCM_SAMPLE_RATE = 24000;

export type Mode = 'tv' | 'meeting' | 'conversation';
/** 3.7: 'everyday' = Natural (the default; the wire value is kept for older servers and saved settings). */
export type Register = 'everyday' | 'formal' | 'casual' | 'literal';
export const REGISTERS: Register[] = ['everyday', 'formal', 'casual', 'literal'];
export const isRegister = (v: unknown): v is Register => REGISTERS.includes(v as Register);
export type VoiceGender = 'female' | 'male';
export type AudioOut = 'pcm' | 'mp3';
/**
 * How much the session may cost.
 *  free      — never use a paid service. When the free allowances are used up, it stops and says so.
 *  automatic — free first; paid services only within the budget the owner approved on the server.
 *  premium   — fastest and most accurate services first, within the same approved budget.
 * The server has the last word: it never goes above the mode set in its own configuration.
 */
export type Direction = 'auto' | 'km' | 'partner';
export type SpendMode = 'free' | 'automatic' | 'premium';

export interface SessionSettings {
  mode: Mode;
  register: Register;
  voice: VoiceGender;
  /**
   * 3.6, Live media (mode 'tv') only: 'auto' = Smart Dubbing (the Khmer voice follows how the original speaker sounds),
   * 'original' = the same here (only Gemini Live can imitate a voice), 'male' / 'female' = always that voice.
   * Absent = the fixed `voice`, as before 3.6.
   */
  voiceMatch?: VoiceMatch;
  /** Speaking speed multiplier chosen by the user, 0.7 – 1.5. */
  rate: number;
  /** Conversation mode: language of the other person ('auto' = detect among the major languages). */
  partnerLang: string;
  /** false = subtitles only (no speech is generated, nothing is billed for TTS). */
  speak: boolean;
  /** TV mode: may the server skip *audio* (never subtitles) of old sentences when far behind live? */
  catchUp: boolean;
  audioOut: AudioOut;
  spend: SpendMode;
  /**
   * Conversation mode: who is speaking. 'auto' = decided from the language heard (Khmer → the other
   * person's language, anything else → Khmer). 'km' / 'partner' = the user says so by hand, for the
   * moments when automatic detection gets it wrong.
   */
  direction: Direction;
  /** The user's own terminology, one "source = translation" per line. Added to the server's glossary. */
  glossary: string;
  /** Meeting mode only: the meeting is confidential, so only providers the owner approved may see it. */
  confidential: boolean;
}

/** True when this session's audio and text may only go to approved providers. */
export const isConfidential = (s: Pick<SessionSettings, 'mode' | 'confidential'>): boolean => s.mode === 'meeting' && s.confidential;

export type ClientMsg =
  | ({ t: 'start'; v: number; token: string; resume?: string } & SessionSettings)
  | ({ t: 'config' } & Partial<SessionSettings>)
  | { t: 'silence' } // the phone's voice gate closed: no audio will be sent until someone speaks
  | { t: 'playback'; queuedMs: number } // how much translated audio is still waiting to be played
  | { t: 'pause' }
  | { t: 'resume' }
  | { t: 'skip_all' } // the listener asked to jump to live: drop the voice of everything said before now (subtitles stay)
  | { t: 'stop' }
  | { t: 'ping'; ts: number };

export type EngineState = 'idle' | 'listening' | 'translating' | 'paused';

export interface Latency {
  /** ms from the end of the spoken words (as estimated by the recogniser) to the unit being cut. */
  sttMs?: number;
  /** ms from the unit being cut to the first translated characters. */
  translateFirstMs?: number;
  /** ms from the unit being cut to the complete translation. */
  translateMs?: number;
  /** ms from the translation being complete to the first audio bytes. */
  ttsFirstMs?: number;
  /** ms from the unit being cut to first audio bytes leaving the server. */
  totalMs?: number;
}

export type ServerMsg =
  | {
      t: 'ready';
      v: number;
      sessionId: string;
      /** true when the server runs the built-in demo providers: nothing is really recognised or translated. */
      simulated: boolean;
      providers: { stt: string; translate: string; tts: string };
      resumed: boolean;
    }
  | { t: 'state'; state: EngineState }
  | { t: 'lang'; code: string }
  | { t: 'src'; text: string; lang: string } // live (unstable) source-language text, for display only
  | {
      t: 'tr';
      id: number;
      srcLang: string;
      tgtLang: string;
      src: string;
      /** Full translation so far (replaces the previous text of this id). */
      text: string;
      done: boolean;
      lat?: Latency;
    }
  | { t: 'skip'; id: number; reason: 'catch_up' | 'tts_failed' | 'user' } // audio of this sentence will not be played; the text stays
  | {
      /** 3.6: which Khmer voice sentence `id` gets and why. Numbers only; the temporary speaker number lives in this session only. */
      t: 'dub'; id: number; auto: boolean; gender: VoiceGender; pitchPct: number; speaker: number; matched: boolean; held: boolean;
      confidence: number | null; f0: number; reason: string; analysisMs: number; speakers: number; switches: number;
      /** 3.9: recordings cut at a speaker change so far; expression of this sentence ('' | 'raised' | 'soft') */
      turns?: number; expr?: string;
    }
  | { t: 'lag'; ms: number } // estimated delay of the Khmer voice behind the original speech (queued + not yet translated)
  | { t: 'usage'; sessionUsd: number; dayUsd: number; dayLimitUsd: number; sessionMinutes: number }
  | { t: 'error'; code: ErrorCode; message: string; fatal: boolean; /** unix seconds when the allowance comes back, if known */ resetAt?: number }
  | { t: 'pong'; ts: number };

export type ErrorCode =
  | 'unauthorized'
  | 'bad_request'
  | 'limit_reached'
  | 'free_exhausted' // the free allowance is used up; nothing switches to a paid service by itself
  | 'not_approved' // confidential session and no approved provider
  | 'weak_khmer_recognition' // conversation without a recogniser that handles Khmer speech well
  | 'engine_fallback' // 3.5: Gemini Live cannot continue (message = quota | unavailable | not_approved); the session goes on with Standard
  | 'voice_fallback' // the cloud voice is unavailable; the device's own voice (or subtitles only) is used
  | 'stt_failed'
  | 'translate_failed'
  | 'tts_failed'
  | 'provider_unavailable'
  | 'rate_limited' // 3.6.1: the free services are at their per-minute limit; the session waits and continues by itself (never fatal)
  | 'reconnecting' // 3.6.1: the engine lost its connection and is coming back by itself (message = 'offline' | 'reconnecting' | 'resumed')
  | 'internal';

export interface AudioHeader {
  id: number; // the 'tr' id this audio belongs to
  seq: number; // 0,1,2… within the id
  last: boolean;
  format: AudioOut;
  sampleRate: number;
  lang: string;
  lat?: Latency;
}

export function encodeAudioFrame(header: AudioHeader, payload: Uint8Array): Uint8Array {
  const h = new TextEncoder().encode(JSON.stringify(header));
  const out = new Uint8Array(4 + h.length + payload.length);
  new DataView(out.buffer).setUint32(0, h.length, false);
  out.set(h, 4);
  out.set(payload, 4 + h.length);
  return out;
}

export function decodeAudioFrame(frame: Uint8Array): { header: AudioHeader; payload: Uint8Array } {
  const len = new DataView(frame.buffer, frame.byteOffset, frame.byteLength).getUint32(0, false);
  if (len <= 0 || 4 + len > frame.byteLength) throw new Error('bad audio frame');
  const header = JSON.parse(new TextDecoder().decode(frame.subarray(4, 4 + len))) as AudioHeader;
  return { header, payload: frame.subarray(4 + len) };
}

export const DEFAULT_SETTINGS: SessionSettings = {
  mode: 'tv',
  register: 'everyday',
  voice: 'female',
  rate: 1.0,
  partnerLang: 'en',
  speak: true,
  catchUp: true,
  audioOut: 'pcm',
  spend: 'free',
  direction: 'auto',
  glossary: '',
  confidential: true,
};
