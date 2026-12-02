import type { Mode, Register } from '../protocol';

/** Platform-neutral on purpose: these run in Node (relay server) and in the browser (PWA). */

/** A new provider = implement one of these interfaces and register it in registry.ts. Nothing else changes. */

export interface SttCallbacks {
  /** Unstable hypothesis of the current phrase. `stableText` = leading part the provider guarantees will not change. */
  onPartial(text: string, lang: string, stableText?: string): void;
  /** The phrase is finished (a pause followed). */
  onFinal(text: string, lang: string): void;
  /** The stream died. The session reopens a new one (with back-off) unless `fatal`. */
  onError(err: Error & { code?: string; resetAt?: number }, fatal: boolean): void;
}

export interface SttStream {
  /** PCM16LE mono 16 kHz. */
  write(pcm: Uint8Array): void;
  close(): void;
}

export interface SttProvider {
  readonly name: string;
  readonly simulated?: boolean;
  /** `languages`: short codes the stream should listen for (may include 'km'). */
  open(languages: string[], cb: SttCallbacks): SttStream;
}

export interface TranslateRequest {
  text: string;
  srcLang: string;
  tgtLang: string;
  mode: Mode;
  register: Register;
  /** Most recent source/translation pairs, oldest first. */
  context: { src: string; tgt: string }[];
  /** false = the speaker has not finished the sentence; more of it follows in the next request. */
  endOfPhrase: boolean;
  glossary: string;
}

export interface TranslateResult { text: string; inTokens: number; outTokens: number; }

export interface Translator {
  readonly name: string;
  readonly simulated?: boolean;
  translate(req: TranslateRequest, onDelta: (delta: string) => void, signal: AbortSignal): Promise<TranslateResult>;
}

export interface TtsRequest {
  text: string;
  lang: string;
  gender: 'female' | 'male';
  /** 1.0 = normal speed. */
  rate: number;
  format: 'pcm' | 'mp3';
}

export interface TtsProvider {
  readonly name: string;
  readonly simulated?: boolean;
  /** pcm: 24 kHz 16-bit mono chunks as they are produced. mp3: chunks that together form one complete MP3 file. */
  synthesize(req: TtsRequest, onChunk: (audio: Uint8Array) => void, signal: AbortSignal): Promise<void>;
  close?(): void;
}

export interface Providers { stt: SttProvider; translate: Translator; tts: TtsProvider; simulated: boolean; }

/** Providers throw this when the reason matters to the user (allowance used up, not approved…). */
export class ProviderError extends Error {
  constructor(message: string, public code?: string, public resetAt?: number) { super(message); }
}
