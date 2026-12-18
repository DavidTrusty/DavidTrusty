import type { Snapshot } from '../engine/TranslatorClient';
import type { OrbState } from './Orb';
import type { Strings } from '../i18n';

// Pure helpers shared by the live screens (4.1): no React, so they are unit-tested directly.

/** Map what the engine reports to what the orb shows. Nothing is shown that did not happen. */
export function orbState(snap: Snapshot, voice: 'speaking' | 'generating' | 'idle'): OrbState {
  if (snap.problem) return 'error';
  if (snap.phase !== 'off' && snap.phase !== 'paused') {
    // 4.1: a temporary limit being waited out and a connection being restored have their own calm looks
    if (snap.notice === 'rate_limited') return 'waiting';
    // 4.1.1: no network, server unreachable, server or provider trouble: the calm amber "reconnecting" look
    if (snap.notice === 'offline' || snap.notice === 'unreachable' || snap.notice === 'server_trouble' || snap.notice === 'provider_trouble'
      || snap.notice === 'reconnecting_live' || snap.notice === 'reconnecting_stt') return 'reconnecting';
  }
  switch (snap.phase) {
    case 'off': return 'idle';
    case 'paused': return 'paused';
    case 'reconnecting': case 'connecting': return 'reconnecting';
    case 'translating': return voice === 'speaking' ? 'speaking' : 'translating';
    case 'listening':
      if (voice === 'speaking') return 'speaking';
      if (voice === 'generating') return 'generating';
      return snap.liveSrc && !snap.lang ? 'detecting' : 'listening';
  }
}

export function formatElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const p2 = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${p2(m)}:${p2(sec)}` : `${p2(m)}:${p2(sec)}`;
}

/** "HH:MM" in the phone's own time zone */
export const clockTime = (ms: number): string => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

/** 4.1.1: the notice sentence, with "continues at about HH:MM" when the server said when (waiting notices only). */
export function noticeText(snap: Pick<Snapshot, 'notice' | 'waitUntil'> & { voiceSwitch?: Snapshot['voiceSwitch'] }, t: Strings, now = Date.now()): string | null {
  if (!snap.notice) return null;
  if (snap.notice === 'voice_switch') return voiceSwitchText(snap.voiceSwitch ?? null, snap.waitUntil, t);
  const base = t[`n_${snap.notice}` as const];
  const timed = (snap.notice === 'rate_limited' || snap.notice === 'provider_trouble') && snap.waitUntil && snap.waitUntil > now + 60_000;
  return timed ? `${base} · ${t.n_continuesAt.replace('{time}', clockTime(snap.waitUntil!))}` : base;
}

/** 4.2: a time today as 14:05, another day as 01/01 14:05 */
export const dayTime = (ms: number, now = Date.now()): string => {
  const d = new Date(ms);
  return d.toDateString() === new Date(now).toDateString() ? clockTime(ms) : `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${clockTime(ms)}`;
};

/** 4.2: the voice provider's name as the user sees it */
export function voiceProviderName(id: string, t: Strings): string {
  return id === 'azure' ? 'Azure' : id === 'gemini' ? 'Gemini' : id === 'device' ? t.vp_device : id === 'local' ? t.vp_local : id;
}

/** 4.2: «សំឡេង Azure អស់កូតា … — ប្រើសំឡេង Gemini»: both providers and the reason class, once per switch. */
export function voiceSwitchText(s: { from: string; to: string; why: string } | null, until: number | null, t: Strings): string {
  if (!s) return t.n_voice_device;
  const to = voiceProviderName(s.to, t);
  if (s.why === 'back') return t.n_voiceBack.replace('{to}', to);
  const why = s.why === 'quota' ? (until ? t.n_whyQuotaUntil.replace('{time}', dayTime(until)) : t.n_whyQuota)
    : s.why === 'limit' ? t.n_whyLimit : s.why === 'setup' ? t.n_whySetup : t.n_whyOutage;
  return t.n_voiceSwitch.replace('{from}', voiceProviderName(s.from, t)).replace('{why}', why).replace('{to}', to);
}

/**
 * 4.1.1: the Android Live media service's state → the label, the calm banner and the orb of NativeMedia.
 * Every interruption continues by itself; an older APK only ever sends the 3.6.1 states (or none).
 */
export function nativeStateView(st: { running?: boolean; paused?: boolean; state?: string; error?: string; until?: number; waitUntil?: number } | null, t: Strings, now = Date.now()):
  { label: string; banner: string | null; orb: OrbState } {
  const running = !!st?.running;
  if (!running) return { label: t.nm_ready, banner: null, orb: 'idle' };
  if (st?.paused) return { label: t.paused, banner: null, orb: 'paused' };
  const until = st?.waitUntil || st?.until || 0;
  const at = until > now + 60_000 ? ` ${t.n_continuesAt.replace('{time}', clockTime(until))}` : '';
  switch (st?.state) {
    case 'offline': return { label: t.nm_lblOffline, banner: t.nm_stOffline, orb: 'reconnecting' };
    case 'unreachable': return { label: t.nm_lblUnreachable, banner: t.nm_stUnreachable, orb: 'reconnecting' };
    case 'service': return { label: t.nm_lblService, banner: t.nm_stService + at, orb: 'reconnecting' };
    case 'waiting': return { label: t.nm_lblWaiting, banner: t.nm_stWaiting + at, orb: 'waiting' };
    case 'reconnecting': return { label: t.reconnecting, banner: t.nm_stReconnecting, orb: 'reconnecting' };
    case 'translating': return { label: t.nm_listening, banner: null, orb: 'translating' };
    case 'starting': return { label: t.nm_listening, banner: null, orb: 'detecting' };
    default: return { label: t.nm_listening, banner: null, orb: st?.error ? 'error' : 'listening' };
  }
}
