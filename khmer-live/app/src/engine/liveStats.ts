import type { CaptureInfo } from '../audio/types';
import type { LiveStats } from '../live/session';

/**
 * What the Live media engines really did in this browser, for Diagnostics and the A/B comparison (3.5).
 * Measured here, in memory only. No text, no keys.
 */
export interface EngineRun {
  engine: 'standard' | 'gemini';
  startedAt: number;
  /** ms from pressing Start to the first Khmer sound (null = none yet) */
  firstAudioMs: number | null;
  /** ms from the beginning of a stretch of speech to the first Khmer sound that follows it */
  delays: number[];
  lines: number;
  /** stretches of speech that never got a Khmer voice */
  unanswered: number;
  fallback: string;
}

export const liveStats: {
  selected: 'standard' | 'gemini';
  active: 'standard' | 'gemini' | '';
  providers: { stt: string; translate: string; tts: string };
  fallbacks: { at: number; from: string; to: string; reason: string }[];
  gemini: LiveStats | null;
  run: EngineRun | null;
  history: EngineRun[];
  /** what the browser's sharing dialog gave at the last start (kept after the session ends, for Diagnostics) */
  capture: CaptureInfo | null;
} = { capture: null, selected: 'standard', active: '', providers: { stt: '', translate: '', tts: '' }, fallbacks: [], gemini: null, run: null, history: [] };

export function beginRun(engine: 'standard' | 'gemini', now: number): EngineRun {
  endRun();
  liveStats.run = { engine, startedAt: now, firstAudioMs: null, delays: [], lines: 0, unanswered: 0, fallback: '' };
  return liveStats.run;
}
export function endRun(): void {
  const r = liveStats.run;
  if (r && (r.lines || r.delays.length)) { liveStats.history.push(r); if (liveStats.history.length > 6) liveStats.history.shift(); }
  liveStats.run = null;
}

export const median = (a: number[]): number | null => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]!; };

/** Measures "speech began → first Khmer sound" for either engine, from what the client sees. */
export class DelayMeter {
  private speechAt = 0; private answered = true;
  constructor(private run: () => EngineRun | null) {}
  speech(now: number): void {
    if (!this.speechAt) { this.speechAt = now; this.answered = false; }
  }
  /** a pause in the speech: the next words start a new stretch (an unanswered one stays open until its voice arrives) */
  silence(): void { if (this.answered) this.speechAt = 0; }
  audio(now: number): void {
    const r = this.run(); if (!r) return;
    if (r.firstAudioMs === null) r.firstAudioMs = now - r.startedAt;
    if (this.speechAt && !this.answered) { this.answered = true; r.delays.push(now - this.speechAt); if (r.delays.length > 200) r.delays.shift(); }
  }
}
