import type { Strings } from '../i18n';
import type { MediaDiagnostics } from '../native/mediaDiag';
import type { DiagRow } from './engineDiag';
import type { NetLogEntry, netDiag as NetDiag } from './netLog';

/**
 * 4.1.1: Diagnostics → "Connection and continuity". Pure (no React, no DOM): the screen passes what it read.
 * Values are technical English, like the rest of the report. Only causes, HTTP statuses, error codes, service
 * names, times and counts are ever shown or copied — never a token, an access code, a URL, a transcript or a
 * translation. Text that comes from the Android app's event log is reduced to short ASCII words (`safe`).
 */

export interface ConnInput {
  now: number;
  /** navigator.onLine (null = unknown) */
  browserOnline: boolean | null;
  web: typeof NetDiag;
  log: NetLogEntry[];
  webVersion: string;
  /** inside the Android app */
  apk: { name: string; code: number } | null;
  bridge: number | null;
  /** the Android service's facts (null = website, or an app older than 3.4) */
  android: MediaDiagnostics | null;
}

const yn = (v: boolean | null | undefined): string => (v == null ? '–' : v ? 'yes' : 'no');
export const when = (at: number | null | undefined): string => (at ? new Date(at).toISOString().slice(0, 19).replace('T', ' ') + ' UTC' : '–');
const dur = (ms: number): string => { const s = Math.max(0, Math.round(ms / 1000)); return s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min` : `${Math.floor(s / 60)} min ${s % 60} s`; };
const word = (v: unknown, max = 40): string => (typeof v === 'string' ? v.replace(/[^A-Za-z0-9_:.\-]/g, '').slice(0, max) : '');

/** Words an event detail may contain (besides snake_case codes and numbers): anything else is shown as "…". */
const DETAIL_WORDS = new Set(('offline unreachable server provider rate_limit gemini quota auth config not_approved http https wifi cellular ethernet vpn other none '
  + 'validated metered network lost back available unavailable reachable not ping failed ok error timeout timed out retry retrying waiting wait '
  + 'interrupted interruption recovered resumed started starting stopped ended end user screen locked consent granted revoked denied '
  + 'service foreground background killed restarted restart capture projection battery doze standby power saver restricted '
  + 'session token refused busy limit daily minute reset after for by from to in on at of the with no yes android app web '
  + 'stt translate tts voice recognition translation azure whisper groq google device ms s min h '
  // the Android app's OutageLog details (TranslateService): fixed technical phrases, never free text
  + 'trouble internet free reconnecting live standard switched engine lock low-power sound again quiet media mic still -> as').split(' '));

/**
 * Reduce free text (the Android app's event details) to something that cannot carry a secret or a sentence:
 * only known technical words, snake_case codes and numbers are kept; every other word becomes "…".
 * So no transcript, translation, token or access code can reach the screen or the copied report.
 */
export function safe(v: unknown): string {
  if (typeof v !== 'string') return '';
  const out: string[] = [];
  for (const raw of v.split(/\s+/)) {
    if (!raw) continue;
    const w = raw.replace(/[(),;:]+$/g, '').replace(/^[(]+/, '');
    const ok = DETAIL_WORDS.has(w.toLowerCase())
      || /^[a-z]+(_[a-z0-9]+)+$/.test(w)                 // an error code: stt_failed, provider_unavailable
      || /^HTTP$/i.test(w) || /^\d{1,6}(\.\d+)?(ms|s|min|h|%)?$/.test(w); // a status, a duration, a count
    const word = ok ? w : '…';
    if (word === '…' && out.at(-1) === '…') continue;
    out.push(word);
    if (out.length >= 12) break;
  }
  return out.join(' ').slice(0, 80);
}

function errText(e: { at: number; cause: string; status?: number; code?: string; provider?: string } | null | undefined): string {
  if (!e) return 'none';
  const parts = [word(e.cause) || '?'];
  if (e.status) parts.push(`HTTP ${Math.round(e.status)}`);
  if (e.code) parts.push(word(e.code));
  if (e.provider) parts.push(word(e.provider));
  return `${parts.join(' · ')} (${when(e.at)})`;
}

export const webLogLine = (e: NetLogEntry): string =>
  `${when(e.at)} ${e.kind} ${word(e.cause)}${e.status ? ` HTTP ${e.status}` : ''}${e.code ? ` ${word(e.code)}` : ''}${e.durMs != null ? ` ${dur(e.durMs)}` : ''}`;
const eventLine = (e: { at: number; kind: string; detail: string; status?: number; durMs?: number }): string =>
  `${when(e.at)} ${word(e.kind)}${e.detail ? ` ${safe(e.detail)}` : ''}${e.status ? ` HTTP ${Math.round(e.status)}` : ''}${typeof e.durMs === 'number' ? ` ${dur(e.durMs)}` : ''}`;

export function connectionRows(i: ConnInput): DiagRow[] {
  const w = i.web;
  const rows: DiagRow[] = [
    { id: 'online', label: 'dg_cOnline', value: yn(i.browserOnline), warn: i.browserOnline === false },
    { id: 'ping', label: 'dg_cPing', value: w.lastPing ? (w.lastPing.ms == null ? `failed (${when(w.lastPing.at)})` : `${w.lastPing.ms} ms (${when(w.lastPing.at)})`) : '–', warn: w.lastPing?.ms === null },
    { id: 'session', label: 'dg_cSession', value: yn(w.sessionReachable), warn: w.sessionReachable === false },
    { id: 'providers', label: 'dg_cProviders', value: w.providers ? [w.providers.stt, w.providers.translate, w.providers.tts].map((p) => word(p) || '–').join(' · ') : '–' },
    { id: 'lastok', label: 'dg_cLastOk', value: w.lastTranslatedAt ? when(w.lastTranslatedAt) : 'none' },
    { id: 'lasterr', label: 'dg_cLastErr', value: errText(w.lastError), warn: !!w.lastError },
    { id: 'reconn', label: 'dg_cReconn', value: `${w.probes} · ${w.interruptions} · ${w.recoveries}` },
    { id: 'duration', label: 'dg_cDuration', value: w.sessionStartedAt ? `${dur(i.now - w.sessionStartedAt)} (running)` : w.lastSessionMs ? `${dur(w.lastSessionMs)} (last session)` : '–' },
    { id: 'web', label: 'dg_cWeb', value: word(i.webVersion) || '–' },
  ];
  if (i.apk || i.bridge != null) {
    const a = i.android;
    const name = a?.appVersion ? word(a.appVersion) : i.apk ? word(i.apk.name) : '–';
    const code = a?.appCode ?? i.apk?.code;
    rows.push({ id: 'apk', label: 'dg_cApk', value: `${name}${code ? ` (${code})` : ''} · bridge ${i.bridge ?? '–'}` });
  }
  const a = i.android;
  if (!a) return rows;
  if (a.net) rows.push({ id: 'net', label: 'dg_cNet', value: `${word(a.net.type)} · validated ${yn(a.net.validated)} · metered ${yn(a.net.metered)}`, warn: !a.net.validated });
  if (a.backend) rows.push({ id: 'backend', label: 'dg_cBackend', value: a.backend.reachable == null ? 'not checked yet' : `${a.backend.reachable ? 'reachable' : 'not reachable'}${a.backend.pingMs != null ? ` · ${Math.round(a.backend.pingMs)} ms` : ''} (${when(a.backend.checkedAt)})`, warn: a.backend.reachable === false });
  if (a.downCause !== undefined) rows.push({ id: 'down', label: 'dg_cDown', value: a.downCause ? word(a.downCause) : 'no', warn: !!a.downCause });
  if (a.lastTranslatedAt !== undefined) rows.push({ id: 'alastok', label: 'dg_cAndroidLast', value: a.lastTranslatedAt ? when(a.lastTranslatedAt) : 'none' });
  if (a.lastError !== undefined) rows.push({ id: 'alasterr', label: 'dg_cAndroidErr', value: errText(a.lastError), warn: !!a.lastError });
  if (a.probes !== undefined || a.interruptions !== undefined) rows.push({ id: 'acount', label: 'dg_cAndroidCount', value: `${a.probes ?? '–'} · ${a.interruptions ?? '–'} · ${a.recoveries ?? '–'}` });
  if (a.sessionSeconds !== undefined) rows.push({ id: 'aduration', label: 'dg_cDuration', value: a.sessionSeconds ? dur(a.sessionSeconds * 1000) : '–' });
  if (a.fgs !== undefined) rows.push({ id: 'fgs', label: 'dg_cFgs', value: a.fgs ? 'running' : 'not running' });
  if (a.consent !== undefined) rows.push({ id: 'consent', label: 'dg_cConsent', value: a.consent === 'granted' ? 'granted' : a.consent === 'ended' ? 'ended by Android' : '–', warn: a.consent === 'ended' });
  if (a.battery) rows.push({ id: 'battery', label: 'dg_cBattery', value: `battery optimisation ${a.battery.ignoringOptimizations ? 'off for this app' : 'on'} · power saver ${a.battery.powerSave ? 'on' : 'off'} · background ${a.battery.backgroundRestricted ? 'restricted' : 'allowed'} · standby bucket ${word(a.battery.standbyBucket) || '–'}`, warn: a.battery.backgroundRestricted || !a.battery.ignoringOptimizations });
  if (a.endReason !== undefined || a.lastEnd !== undefined) rows.push({ id: 'end', label: 'dg_cEnd', value: word(a.endReason) || word((a.lastEnd ?? '').split('|')[0]) || '–' });
  if (a.events?.length) rows.push({ id: 'events', label: 'dg_cEvents', value: a.events.slice(-6).map(eventLine).join(' | ') });
  return rows;
}

/** The copyable / shareable report of this section. */
export function connectionReport(i: ConnInput, en: Strings): string {
  const rows = connectionRows(i).filter((r) => r.id !== 'events');
  return [
    `Khmer Live — connection and continuity — ${when(i.now)}`,
    ...rows.map((r) => `${en[r.label]}: ${r.value}`),
    '',
    `${en.dg_cLog} (${i.log.length})`,
    ...(i.log.length ? i.log.map(webLogLine) : ['none']),
    ...(i.android?.events ? ['', `${en.dg_cEvents} (${i.android.events.length})`, ...(i.android.events.length ? i.android.events.map(eventLine) : ['none'])] : []),
  ].join('\n');
}
