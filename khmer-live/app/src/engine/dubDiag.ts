/**
 * 3.6 Smart Dubbing: what the voice matching really did in this browser (or in the web part of the Android app).
 * Numbers only, memory only. The temporary speaker numbers mean nothing outside the running session.
 */
import type { ServerMsg } from '../core/protocol';
import type { VoiceMatch } from '../core/speaker';
import type { Strings } from '../i18n';
import type { MediaDiagnostics } from '../native/mediaDiag';
import { liveStats } from './liveStats';

export type DubMsg = Extract<ServerMsg, { t: 'dub' }>;
export interface DubEvent { at: number; speaker: number; gender: 'male' | 'female'; pitchPct: number }

export const dub: {
  mode: VoiceMatch;
  last: DubMsg | null;
  events: DubEvent[];        // the last voice changes
  analysis: number[];        // ms per recording, last 50
  /** Gemini Live: 'replicate' = Google imitates each speaker (no preset voice); 'preset' = one fixed voice */
  gemini: { voiceMode: '' | 'replicate' | 'preset'; voice: string; gender: string; note: string };
} = { mode: 'female', last: null, events: [], analysis: [], gemini: { voiceMode: '', voice: '', gender: '', note: '' } };

export function dubReset(): void { dub.last = null; dub.events = []; dub.analysis = []; dub.gemini = { voiceMode: '', voice: '', gender: '', note: '' }; }

export function noteDub(m: DubMsg): void {
  const prev = dub.last;
  if (m.auto && m.matched && (!prev || prev.speaker !== m.speaker)) { dub.events.push({ at: Date.now(), speaker: m.speaker, gender: m.gender, pitchPct: m.pitchPct }); if (dub.events.length > 12) dub.events.shift(); }
  if (m.auto) { dub.analysis.push(m.analysisMs); if (dub.analysis.length > 50) dub.analysis.shift(); }
  dub.last = m;
}

const REASON: Record<string, string> = {
  '': '', fixed: 'fixed voice chosen', too_short: 'too little speech in the recording', unvoiced: 'no clear voice (noise, effects, whisper)',
  steady_tone: 'a held tone or music, not speech', scattered: 'several pitches at once (overlapping voices or music)', between: 'pitch between low and high',
};
const MODE: Record<VoiceMatch, string> = { auto: 'Automatic — Smart Dubbing', original: 'Original voice style', male: 'Male voice (fixed)', female: 'Female voice (fixed)' };
const median = (a: number[]): number => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)]! : 0; };
const voiceName = (g: string, pitch: number): string => `${g === 'male' ? 'male-sounding' : 'female-sounding'} Khmer voice${pitch ? ` (same voice, pitch ${pitch > 0 ? '+' : ''}${pitch} %)` : ''}`;

const EXPR: Record<string, string> = { '': 'normal', raised: 'raised (a little faster and higher)', soft: 'soft (a little slower and lower)' };
export interface DubRow { id: string; label: keyof Strings; value: string; warn?: boolean }

/** Is automatic matching really choosing the voice right now, and if not, why not. Never a guess. */
export function dubActive(): { active: boolean; text: string } {
  const gem = liveStats.active === 'gemini';
  const wantsAuto = dub.mode === 'auto' || dub.mode === 'original';
  if (!wantsAuto) return { active: false, text: 'no — a fixed voice is chosen' };
  if (gem) {
    return dub.gemini.voiceMode === 'replicate'
      ? { active: true, text: 'yes — done by Gemini Live itself (it imitates each speaker; this app cannot measure how well)' }
      : { active: false, text: `no — Gemini Live is using one preset voice${dub.gemini.note ? ` (${dub.gemini.note})` : ''}` };
  }
  const tts = liveStats.providers.tts;
  if (!dub.last) return { active: false, text: 'not started yet' };
  if (tts && !/azure/i.test(tts)) return { active: false, text: `no — the voice in use (${tts}) has only one Khmer voice: fixed voice. Smart Dubbing needs the natural Khmer voices (Azure)` };
  if (!dub.last.matched) return { active: false, text: `fallback voice for now — ${REASON[dub.last.reason] || dub.last.reason || 'no clear speaker yet'}` };
  return { active: true, text: dub.mode === 'original' ? 'yes — Smart Dubbing (the Standard engine cannot imitate a voice; it chooses between the two Khmer voices)' : 'yes — chosen from the pitch of the original speaker' };
}

/** Rows for Diagnostics → Translation engine (browser engine). */
export function dubRows(): DubRow[] {
  const l = dub.last, gem = liveStats.active === 'gemini', a = dubActive();
  const auto = dub.mode === 'auto' || dub.mode === 'original';
  return [
    { id: 'dmode', label: 'dg_dubMode', value: MODE[dub.mode] },
    { id: 'dactive', label: 'dg_dubActive', value: a.text, warn: auto && !a.active && (!!l || gem) },
    { id: 'dvoice', label: 'dg_dubVoice', value: gem ? (dub.gemini.voiceMode === 'replicate' ? 'imitated from each speaker by Gemini Live' : dub.gemini.voice ? `preset "${dub.gemini.voice}"${dub.gemini.gender ? ` (${dub.gemini.gender}, as set by the owner)` : ''}` : '–') : l ? voiceName(l.gender, l.pitchPct) : '–' },
    { id: 'dspeaker', label: 'dg_dubSpeaker', value: gem ? 'not reported by Gemini Live' : l && l.auto ? (l.speaker ? `speaker ${l.speaker}${l.held ? ' (kept: this recording was unclear)' : ''} · pitch about ${l.f0 || '–'} Hz` : 'none (fallback voice)') : '–' },
    { id: 'dcount', label: 'dg_dubCount', value: gem ? 'not reported by Gemini Live' : l && l.auto ? String(l.speakers) : '–' },
    { id: 'dconf', label: 'dg_dubConf', value: gem ? 'not reported by Gemini Live' : l && l.auto ? (l.confidence == null ? `none — ${REASON[l.reason] || l.reason}` : `${l.confidence} (0–1, from the pitch only; not a probability)`) : '–' },
    { id: 'dswitch', label: 'dg_dubSwitch', value: gem ? 'not reported by Gemini Live' : l && l.auto ? `${l.switches}${dub.events.length ? ' · ' + dub.events.slice(-5).map((e) => `${new Date(e.at).toISOString().slice(11, 19)} speaker ${e.speaker} ${e.gender}`).join(' | ') : ''}` : '–' },
    { id: 'dturn', label: 'dg_dubTurn', value: gem ? 'not reported by Gemini Live' : l && l.auto ? `${l.turns ?? 0} recordings cut at a speaker change; this sentence: ${EXPR[l.expr ?? ''] ?? l.expr}` : '–' },
    { id: 'dms', label: 'dg_dubMs', value: gem ? 'none in this app' : dub.analysis.length ? `${median(dub.analysis)} ms per recording (median of ${dub.analysis.length}, measured here; runs on this device, no request)` : '–' },
  ];
}

/** The same rows from the Android service (bridge 6). Empty for an older app. */
export function nativeDubRows(d: MediaDiagnostics): DubRow[] {
  if (d.voiceMatch === undefined) return [];
  const gem = d.engineActive === 'gemini';
  const auto = d.voiceMatch === 'auto' || d.voiceMatch === 'original';
  const mode = (MODE as Record<string, string>)[d.voiceMatch] ?? d.voiceMatch;
  return [
    { id: 'dmode', label: 'dg_dubMode', value: mode },
    { id: 'dactive', label: 'dg_dubActive', value: d.dubActive || '–', warn: auto && !!d.dubActive && !/^yes/.test(d.dubActive) && d.dubActive !== 'not started yet' },
    { id: 'dvoice', label: 'dg_dubVoice', value: d.dubVoice || d.voiceName || '–' },
    { id: 'dspeaker', label: 'dg_dubSpeaker', value: gem ? 'not reported by Gemini Live' : auto && d.dubSpeaker != null ? (d.dubSpeaker ? `speaker ${d.dubSpeaker}${d.dubHeld ? ' (kept: this recording was unclear)' : ''} · pitch about ${d.dubF0 || '–'} Hz` : 'none (fallback voice)') : '–' },
    { id: 'dcount', label: 'dg_dubCount', value: gem ? 'not reported by Gemini Live' : auto && d.dubSpeakers != null ? String(d.dubSpeakers) : '–' },
    { id: 'dconf', label: 'dg_dubConf', value: gem ? 'not reported by Gemini Live' : auto ? (d.dubConfidence == null || d.dubConfidence < 0 ? `none${d.dubReason ? ' — ' + (REASON[d.dubReason] || d.dubReason) : ''}` : `${d.dubConfidence} (0–1, from the pitch only; not a probability)`) : '–' },
    { id: 'dswitch', label: 'dg_dubSwitch', value: gem ? 'not reported by Gemini Live' : auto ? `${d.dubSwitches ?? 0}${d.dubEvents ? ' · ' + d.dubEvents : ''}` : '–' },
    ...(d.dubTurnCuts === undefined ? [] : [{ id: 'dturn', label: 'dg_dubTurn' as const, value: gem ? 'not reported by Gemini Live' : auto ? `${d.dubTurnCuts} recordings cut at a speaker change; last sentence: ${EXPR[d.dubExpr ?? ''] ?? d.dubExpr}` : '–' }]),
    { id: 'dms', label: 'dg_dubMs', value: gem ? 'none in this app' : auto && d.dubAnalysisMs != null && d.dubAnalysisMs >= 0 ? `${d.dubAnalysisMs} ms per recording (median of ${d.dubSamples ?? 0}, measured on this phone; no request)` : '–' },
  ];
}

/** One short line for the Live media screen: what is speaking now (English or Khmer words come from i18n). */
export function dubNow(): { speaker: number; gender: 'male' | 'female'; matched: boolean } | null {
  const l = dub.last;
  return l && l.auto ? { speaker: l.speaker, gender: l.gender, matched: l.matched } : null;
}
