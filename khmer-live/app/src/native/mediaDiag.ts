/**
 * 3.4: what the native Android live-media session really used and how fast it was
 * (`KhmerLiveNative.mediaDiagnostics()`, bridge 3). Measured on the device by the Android service;
 * this module only formats it. Service names and numbers only: never a key or any spoken text.
 */
/** 4.2 (bridge 9; absent with an older Android app): the Android voice manager. Ids, states, times and counts only. */
export interface NativeVoices { active: string; activeName: string; order: string[]; states: { id: string; state: string; untilMs: number }[]; switches: number; azureRes: string }

export interface MediaDiagnostics {
  bridge: number; running: boolean; startedAt: number;
  /** 4.2 bridge 9: the voice manager */
  voices?: NativeVoices;
  sttProvider: string; translateProvider: string;
  /** 'azure' | 'device' | '' (subtitles only) */
  voiceEngine: string; voiceName: string; deviceTts: string; deviceDirect: boolean;
  serverVoices: string; fallback: string; lastVoiceError: string;
  frameMs: number; captureBufferMs: number; pace: string; pauseMs: number;
  sentences: number; samples: number;
  /** medians of the last sentences in ms; null = not measured */
  segmentMs: number | null; sttMs: number | null; sttProviderMs: number | null; orderWaitMs: number | null;
  translateMs: number | null; translateFirstMs: number | null; translateProviderMs: number | null;
  voiceFirstAudioMs: number | null; queueMs: number | null;
  totalMs: number | null; totalWorstMs: number | null; lastTotalMs: number | null;
  volumePercent: number; boost: string; boostDb: number; normDb: number; limiterDb: number;
  channel: string; route: string; mediaVolume: string;
  // 3.5 (bridge 4; absent with an older Android app): the engine and Gemini Live's connection. liveUsageCount is
  // Google's own usage figure for the connection when it sends one — not a remaining allowance.
  engine?: string; engineActive?: string; engineFallback?: string;
  liveModel?: string; liveVoice?: string; liveState?: string; liveConnects?: number; liveReconnections?: number;
  liveResumption?: string; liveLastClose?: string; liveDroppedMs?: number; liveUsageCount?: number | null; liveSentSeconds?: number;
  liveFirstAudioMs?: number | null; liveDelayMs?: number | null; liveDelaySamples?: number;
  capture?: string; feedback?: string;
  // 3.6 (bridge 6; absent with an older Android app): voice matching. Numbers only; speaker numbers are temporary.
  voiceMatch?: string; dubActive?: string; dubVoice?: string; dubSpeaker?: number | null; dubHeld?: boolean; dubF0?: number;
  dubSpeakers?: number | null; dubConfidence?: number | null; dubReason?: string; dubSwitches?: number; dubEvents?: string;
  dubAnalysisMs?: number | null; dubSamples?: number;
  // 3.6.1 (APK 3.6.1; absent with an older Android app): continuity of a long session. Reasons, times and counts only.
  liveRecoveries?: number; liveOutages?: number; liveFreshSessions?: number; liveLog?: string;
  sessionSeconds?: number; interruptions?: number; recoveries?: number; longestInterruptionMs?: number; interruptedNow?: string;
  continuityLog?: string; endReason?: string; lastEnd?: string;
  // 3.9 (bridge 8; absent with an older Android app): speaker-turn cuts, expression, output and floating subtitles. No text.
  dubTurnCuts?: number; dubExpr?: string;
  liveOutput?: string; subtitleWindowShown?: boolean; geminiVoiceMuted?: boolean;
  subtitles?: Partial<import('./bridge').SubtitleOptions>;
  // 4.1.1 (APK 4.1.1; every key optional, absent with an older Android app): connection and continuity. Causes,
  // statuses, codes, times and counts only — never a key, a token, an access code or any spoken/translated text.
  net?: { type: 'wifi' | 'cellular' | 'ethernet' | 'vpn' | 'other' | 'none'; validated: boolean; metered: boolean };
  backend?: { reachable: boolean | null; pingMs: number | null; checkedAt: number };
  downCause?: '' | 'offline' | 'unreachable' | 'server' | 'provider' | 'rate_limit' | 'gemini';
  /** ms since 1970; 0 = none */
  lastTranslatedAt?: number;
  lastError?: { at: number; cause: string; status: number; code: string; provider: string } | null;
  /** reconnect attempts */
  probes?: number;
  /** the foreground service is running */
  fgs?: boolean;
  /** 'ended' = Android revoked the capture */
  consent?: 'granted' | 'ended' | '';
  battery?: { ignoringOptimizations: boolean; powerSave: boolean; backgroundRestricted: boolean; standbyBucket: string };
  appVersion?: string; appCode?: number;
  /** persisted on the phone across restarts, at most 40 */
  events?: { at: number; kind: string; detail: string; status?: number; durMs?: number }[];
}

export const ms = (v: number | null | undefined): string => (v == null ? '–' : `${Math.round(v)} ms`);
export const sec = (v: number | null | undefined): string => (v == null ? '–' : `${(v / 1000).toFixed(1)} s`);

/** "420 ms (service 260 ms, network and server 160 ms)" when the server reported its own time. */
export function split(total: number | null, provider: number | null): string {
  if (total == null) return '–';
  if (provider == null) return ms(total);
  return `${ms(total)} (service ${Math.round(provider)} ms + network/server ${Math.max(0, Math.round(total - provider))} ms)`;
}

export { BOOSTS, boostDb, type Boost } from '../audio/loudness';

/** Lines for the copyable report (English, like the rest of the report). */
export function mediaDiagLines(d: MediaDiagnostics | null): string[] {
  if (!d) return ['Live media (Android): no data (browser, or Android app older than 3.4)'];
  const voice = d.voiceEngine === 'gemini' ? `Gemini Live voice ${d.voiceName || d.liveVoice || ''}`.trim() : d.voiceEngine === 'azure' ? `Azure neural voice ${d.voiceName}` : d.voiceEngine === 'device'
    ? `phone text-to-speech ${d.voiceName || d.deviceTts}${d.deviceDirect ? ' (played by the engine itself: no normalisation or boost)' : ''}` : 'none (subtitles only)';
  return [
    `Live media session: ${d.running ? 'running' : d.startedAt ? 'last session' : 'none yet'}; sentences spoken ${d.sentences}, measured ${d.samples}`,
    `Speech recognition provider: ${d.sttProvider || '–'}`,
    `Translation provider: ${d.translateProvider || '–'}`,
    `Voice provider: ${voice}`,
    `Voices allowed by the server: ${d.serverVoices || '–'}`,
    `Provider fallback: ${d.fallback || 'none'}${d.lastVoiceError ? ` (last voice error: ${d.lastVoiceError})` : ''}`,
    `Audio capture: ${d.frameMs} ms frames, buffer capacity ${d.captureBufferMs} ms; pace ${d.pace}, cut at a ${d.pauseMs} ms pause`,
    `Speech segment length (median): ${sec(d.segmentMs)}`,
    `Speech recognition latency: ${split(d.sttMs, d.sttProviderMs)}`,
    `Wait for earlier sentences: ${ms(d.orderWaitMs)}`,
    `Translation latency: ${split(d.translateMs, d.translateProviderMs)}; first text after ${ms(d.translateFirstMs)}`,
    `Voice generation, time to first playable audio: ${ms(d.voiceFirstAudioMs)}`,
    `Audio playback queue delay: ${ms(d.queueMs)}`,
    `Total, segment complete to voice start: median ${ms(d.totalMs)}, worst ${ms(d.totalWorstMs)}, last ${ms(d.lastTotalMs)}`,
    `Voice volume: ${d.volumePercent} %; boost setting ${d.boost} (applied +${d.boostDb} dB); normalisation ${d.normDb >= 0 ? '+' : ''}${d.normDb} dB; limiter -${d.limiterDb} dB`,
    `Audio output: ${d.route || '–'}; channel ${d.channel}; media volume ${d.mediaVolume || '–'}`,
  ];
}
