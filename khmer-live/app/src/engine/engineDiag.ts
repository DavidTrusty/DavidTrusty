import { appliedBoostDb, boostDb, boostLabel, voiceOut } from '../audio/loudness';
import { voiceDiag } from './voiceManager';
import type { CaptureInfo } from '../audio/types';
import type { Strings } from '../i18n';
import type { MediaDiagnostics } from '../native/mediaDiag';
import { liveStats, median, type EngineRun } from './liveStats';

/** What api/dashboard.php says about Gemini Live: this server's own estimate, never Google's remaining allowance. */
export interface LiveQuota { available: boolean; reason: string; model: string; voice: string; capMinutes: number; usedMinutes: number; resetAt: number }

export interface DiagRow { id: string; label: keyof Strings; value: string; warn?: boolean }

const ms = (v: number | null | undefined): string => (v == null ? '–' : `${Math.round(v)} ms`);
const sec = (v: number): string => `${(v / 1000).toFixed(1)} s`;
const engine = (e: string): string => (e === 'gemini' ? 'Gemini Live (Experimental)' : e === 'standard' ? 'Standard (Reliable)' : '–');

export function quotaText(q: LiveQuota | null | undefined, reported: number | null | undefined): string {
  const parts: string[] = [];
  if (q) {
    parts.push(q.available ? 'available' : `not available (${q.reason})`);
    parts.push(`${q.usedMinutes} min used today${q.capMinutes > 0 ? ` of this server's cap of ${q.capMinutes} min` : ''} — estimated by this server`);
  }
  // Google's count for one connection is a usage figure, not what is left: it is shown as exactly that
  parts.push(reported != null ? `${reported} tokens used on this connection — reported by Google` : 'Google does not report a remaining allowance');
  return parts.join(' · ');
}

const feedback = (c: CaptureInfo | null): { v: string; warn: boolean } =>
  !c ? { v: '–', warn: false }
  : c.ownAudio === 'excluded' ? { v: 'on — the browser reports that this tab’s sound is left out (restrictOwnAudio)', warn: false }
  : c.ownAudio === 'not_captured' ? { v: 'not needed — only the chosen tab is captured', warn: false }
  : { v: `browser gives none${c.restrictSupported ? ' for this surface' : ' (restrictOwnAudio unknown to this browser)'} — half-duplex: listening stops while the Khmer voice plays`, warn: true };

/** The browser (Windows / desktop) engine rows. Everything is measured or reported here; nothing is assumed. */
export function webEngineRows(o: { quota: LiveQuota | null; volume: number; route: string }): DiagRow[] {
  const cap = liveStats.capture;
  const s = liveStats, g = s.gemini, run = s.run ?? s.history.at(-1) ?? null;
  const fb = feedback(cap);
  return [
    { id: 'selected', label: 'dg_eSelected', value: engine(s.selected) },
    { id: 'active', label: 'dg_eActive', value: engine(s.active), warn: !!s.active && s.active !== s.selected },
    { id: 'model', label: 'dg_eModel', value: s.active === 'gemini' ? g?.model || '–' : s.providers.translate || '–' },
    { id: 'stt', label: 'dg_eStt', value: s.providers.stt || '–' },
    { id: 'translate', label: 'dg_eTr', value: s.providers.translate || '–' },
    { id: 'voice', label: 'dg_eVoice', value: s.providers.tts || '–' },
    { id: 'conn', label: 'dg_eConn', value: g ? g.state : '–', warn: g?.state === 'reconnecting' },
    { id: 'reconn', label: 'dg_eReconn', value: g ? `${g.reconnections} (connections ${g.connects}; new sessions ${g.freshSessions}; network outages ${g.outages}; recovered ${g.recoveries})` : '–' },
    { id: 'events', label: 'dg_eEvents', value: g?.log.length ? g.log.join(' | ') : '–' },
    { id: 'resume', label: 'dg_eResume', value: g ? g.resumption : '–' },
    { id: 'close', label: 'dg_eLastClose', value: g?.lastClose || '–' },
    { id: 'quota', label: 'dg_eQuota', value: quotaText(o.quota, g?.reportedTokens) },
    { id: 'fallback', label: 'dg_eFallback', value: s.fallbacks.length ? s.fallbacks.map((f) => `${new Date(f.at).toISOString().slice(11, 19)} ${f.from} → ${f.to}: ${f.reason}`).join(' | ') : 'none', warn: s.fallbacks.length > 0 },
    { id: 'capture', label: 'dg_eCapture', value: cap ? `${cap.kind === 'system' ? 'computer sound' : 'one tab'} (${cap.surface || 'surface unknown'}); audio only` : '–' },
    { id: 'feedback', label: 'dg_eFeedback', value: fb.v, warn: fb.warn },
    { id: 'first', label: 'dg_eFirst', value: ms(run?.firstAudioMs) },
    { id: 'delay', label: 'dg_eDelay', value: run && run.delays.length ? `${ms(median(run.delays))} (median of ${run.delays.length}, measured on this device)` : '–' },
    { id: 'lost', label: 'dg_eLost', value: g ? `${g.droppedMs} ms` : '–', warn: !!g && g.droppedMs > 0 },
    { id: 'output', label: 'dg_lRoute', value: `${o.route || 'unknown'} · ${Math.round(o.volume * 100)} %` },
  ];
}

/** The Android app's engine rows, from mediaDiagnostics() (bridge 4). */
export function nativeEngineRows(d: MediaDiagnostics, quota: LiveQuota | null): DiagRow[] {
  if (d.engine === undefined) return [];
  const gem = d.engineActive === 'gemini' || !!d.liveModel;
  return [
    { id: 'selected', label: 'dg_eSelected', value: engine(d.engine) },
    { id: 'active', label: 'dg_eActive', value: engine(d.engineActive ?? ''), warn: !!d.engineActive && d.engineActive !== d.engine },
    { id: 'model', label: 'dg_eModel', value: d.engineActive === 'gemini' ? d.liveModel || '–' : d.translateProvider || '–' },
    { id: 'conn', label: 'dg_eConn', value: gem ? d.liveState || '–' : '–', warn: d.liveState === 'reconnecting' },
    { id: 'reconn', label: 'dg_eReconn', value: gem ? `${d.liveReconnections ?? 0} (connections ${d.liveConnects ?? 0})` : '–' },
    { id: 'resume', label: 'dg_eResume', value: gem ? d.liveResumption || '–' : '–' },
    { id: 'close', label: 'dg_eLastClose', value: d.liveLastClose || '–' },
    { id: 'quota', label: 'dg_eQuota', value: quotaText(quota, d.liveUsageCount) },
    { id: 'fallback', label: 'dg_eFallback', value: d.engineFallback || 'none', warn: !!d.engineFallback },
    { id: 'capture', label: 'dg_eCapture', value: d.capture || '–' },
    { id: 'feedback', label: 'dg_eFeedback', value: d.feedback || '–' },
    { id: 'first', label: 'dg_eFirst', value: gem ? ms(d.liveFirstAudioMs) : '–' },
    { id: 'delay', label: 'dg_eDelay', value: gem && d.liveDelayMs != null ? `${ms(d.liveDelayMs)} (median of ${d.liveDelaySamples ?? 0}, measured on this device)` : '–' },
    { id: 'lost', label: 'dg_eLost', value: gem ? `${d.liveDroppedMs ?? 0} ms` : '–', warn: (d.liveDroppedMs ?? 0) > 0 },
    ...continuityRows(d),
  ];
}

const dur = (s: number): string => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min` : `${Math.floor(s / 60)} min ${s % 60} s`);

/** 3.6.1: how long the Android session has run, every interruption and how it ended. Absent with an older APK. */
export function continuityRows(d: MediaDiagnostics): DiagRow[] {
  if (d.interruptions === undefined) return [];
  const last = (d.lastEnd ?? '').split('|');
  const lastText = last.length === 3 ? `${last[0]} after ${dur(Number(last[2]) || 0)} (${new Date(Number(last[1]) || 0).toISOString().slice(0, 16).replace('T', ' ')} UTC)` : '–';
  return [
    { id: 'length', label: 'dg_eLength', value: d.sessionSeconds ? dur(d.sessionSeconds) : '–' },
    { id: 'interrupt', label: 'dg_eInterrupt', value: `${d.interruptions} (recovered ${d.recoveries ?? 0}; longest ${sec(d.longestInterruptionMs ?? 0)})${d.interruptedNow ? ` · now: ${d.interruptedNow}` : ''}`, warn: !!d.interruptedNow },
    { id: 'events', label: 'dg_eEvents', value: [d.continuityLog, d.liveLog].filter(Boolean).join(' | ') || '–' },
    { id: 'end', label: 'dg_eEnd', value: d.endReason || lastText, warn: ['screen_locked', 'projection_ended', 'quota', 'error', 'system', 'capture_failed'].includes(d.endReason || last[0] || '') },
  ];
}

export const rowsToLines = (rows: DiagRow[], en: Strings): string[] => rows.map((r) => `${en[r.label]}: ${r.value}`);

/** A/B: the last measured run of each engine in this browser, side by side. Measured values only. */
export function abRows(): { engine: 'standard' | 'gemini'; run: EngineRun | null }[] {
  const all = [...liveStats.history, ...(liveStats.run ? [liveStats.run] : [])];
  const last = (e: 'standard' | 'gemini') => [...all].reverse().find((r) => r.engine === e) ?? null;
  return [{ engine: 'standard', run: last('standard') }, { engine: 'gemini', run: last('gemini') }];
}
export const abLine = (r: EngineRun | null): string =>
  r ? `first Khmer sound ${ms(r.firstAudioMs)} · delay ${r.delays.length ? `${ms(median(r.delays))} (median of ${r.delays.length})` : '–'} · ${r.lines} sentences${r.fallback ? ` · fell back: ${r.fallback}` : ''}` : '–';

/**
 * 3.5.1: loudness of the translated voice in the web engine (browser, and the web part of the Android app).
 * Says what was really applied to the last sentence, and says plainly when nothing could be applied.
 */
export function voiceRows(): DiagRow[] {
  const l = voiceOut.last;
  const asked = `${voiceOut.boost} (${boostLabel(voiceOut.boost)})`;
  const eff = appliedBoostDb();
  const held = eff !== boostDb(voiceOut.boost) ? `; headphones: held at +${eff} dB` : '';
  const path = l.path === 'app' ? `the app: boost +${l.appliedDb} dB applied, normalisation ${l.normDb >= 0 ? '+' : ''}${l.normDb} dB, limiter -${l.limiterDb} dB`
    : l.path === 'device' ? "the device's own voice: NOT boosted, not normalised, not limited (the app cannot process it; volume can only be lowered)"
    : l.path === 'element' ? 'the browser audio player (no Web Audio): NOT boosted; volume only'
    : 'nothing played yet';
  return [
    { id: 'vboost', label: 'dg_vBoost', value: `${asked}${held} · volume ${Math.round(voiceOut.volume * 100)} %` },
    { id: 'vpath', label: 'dg_vPath', value: path, warn: (l.path === 'device' || l.path === 'element') && voiceOut.boost !== 'normal' },
  ];
}

/**
 * 4.2 Smart Voice Manager (web engine): the order, each provider's state, the voice that spoke last and the switches.
 * Provider ids, states, times and counts only: no text, no keys.
 */
export function voiceManagerRows(v: typeof voiceDiag = voiceDiag, now = Date.now()): DiagRow[] {
  if (!v.order.length) return [];
  const time = (ms: number) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const states = v.order.map((id) => {
    const s = v.states[id];
    const k = s && s.kind !== 'ready' && s.kind !== 'off' && s.until <= now ? 'ready' : s?.kind ?? 'ready';
    return `${id} ${k}${k !== 'ready' && k !== 'off' && s ? ` until ${time(s.until)}` : ''}`;
  });
  const last = v.events.slice(-5).map((e) => `${time(e.at)} ${e.from}→${e.to} (${e.why})`).join('; ');
  return [
    { id: 'vmorder', label: 'dg_vmOrder', value: `${v.order.join(' → ')}${v.running ? '' : ' (last session)'}` },
    { id: 'vmstates', label: 'dg_vmStates', value: states.join(' · '), warn: v.order.every((id) => (v.states[id]?.kind ?? 'ready') !== 'ready' && (v.states[id]?.until ?? Infinity) > now) },
    { id: 'vmactive', label: 'dg_vmActive', value: v.active ? `${v.active.provider}${v.active.voice ? ` (${v.active.voice})` : ''}` : '–' },
    { id: 'vmswitches', label: 'dg_vmSwitches', value: `${v.switches}${last ? ` — ${last}` : ''} · audio reused ${v.cacheHits} · not spoken (no words) ${v.skippedNoSpeech}` },
  ];
}

/** 4.2: the Android voice manager (bridge 9, mediaDiagnostics().voices); nothing with an older app. */
export function nativeVoiceManagerRows(md: MediaDiagnostics, now = Date.now()): DiagRow[] {
  const v = md.voices;
  if (!v) return [];
  const time = (ms: number) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  return [
    { id: 'vmorder', label: 'dg_vmOrder', value: v.order.join(' → ') || '–' },
    { id: 'vmstates', label: 'dg_vmStates', value: v.states.map((s) => `${s.id} ${s.state}${s.untilMs > now ? ` until ${time(s.untilMs)}` : ''}`).join(' · ') || '–' },
    { id: 'vmactive', label: 'dg_vmActive', value: v.active ? `${v.active}${v.activeName ? ` (${v.activeName})` : ''}${v.azureRes ? ` · Azure resource ${v.azureRes}` : ''}` : '–' },
    { id: 'vmswitches', label: 'dg_vmSwitches', value: String(v.switches) },
  ];
}
