import type { SpendMode } from '../core/protocol';
import { ApiError, type Api, type SessionInfo } from '../engine/phpProviders';
import { textTranslate } from '../tools/client';

/**
 * Phone diagnostics (3.1): real calls to the owner's server, run when the user presses the button.
 * Each step reports what actually happened (ok / problem / skipped) with timing; nothing here
 * decides that a phone or headphone "works". Uses a handful of free-tier requests. The report never
 * contains the access code, the device token or any key.
 */
export type StepId = 'server' | 'signin' | 'recognition' | 'voiceEngine' | 'tr_en' | 'tr_zh' | 'tr_fr' | 'tr_km_en';
export type StepState = 'ok' | 'problem' | 'skipped';
export interface StepResult { id: StepId; state: StepState; ms?: number; detail: string; code?: string }

export const TEST_SENTENCES: Record<'en' | 'zh' | 'fr' | 'km', string> = {
  en: 'Good evening. Here are tonight’s main news stories.',
  zh: '晚上好，下面是今晚的主要新闻。',
  fr: 'Bonsoir à tous, voici les titres de ce soir.',
  km: 'សួស្តី តើអ្នកសុខសប្បាយជាទេ?',
};

export interface DiagDeps {
  api: Api;
  spend: SpendMode;
  glossary: string;
  now?: () => number;
  onStep?: (r: StepResult) => void;
}

const errCode = (e: unknown): string => (e instanceof ApiError ? e.code || `http_${e.status}` : (e as Error)?.name === 'AbortError' ? 'timeout' : 'network');

export async function runDiagnostics(d: DiagDeps): Promise<{ steps: StepResult[]; session: SessionInfo | null }> {
  const now = d.now ?? (() => performance.now());
  const steps: StepResult[] = [];
  const push = (r: StepResult) => { steps.push(r); d.onStep?.(r); };
  const timed = async <T,>(f: () => Promise<T>): Promise<[T, number]> => { const t0 = now(); const v = await f(); return [v, Math.round(now() - t0)]; };

  // 1. the server answers at all (public endpoint)
  try { const [, ms] = await timed(() => d.api.json('ping.php', 'GET')); push({ id: 'server', state: 'ok', ms, detail: '' }); }
  catch (e) {
    push({ id: 'server', state: 'problem', detail: '', code: errCode(e) });
    for (const id of ['signin', 'recognition', 'voiceEngine', 'tr_en', 'tr_zh', 'tr_fr', 'tr_km_en'] as StepId[]) push({ id, state: 'skipped', detail: '' });
    return { steps, session: null };
  }

  // 2. signed in + what the server allows for a conversation session
  let session: SessionInfo | null = null;
  try {
    const [s, ms] = await timed(() => d.api.json<SessionInfo>(`session.php?mode=${d.spend}&confidential=0&kind=conversation`, 'GET'));
    session = s;
    push({ id: 'signin', state: 'ok', ms, detail: `mode ${s.mode} (max ${s.modeCeiling})` });
  } catch (e) {
    push({ id: 'signin', state: 'problem', detail: '', code: errCode(e) });
  }
  if (session) {
    const khmerOk = session.stt === 'azure' && !session.simulated;
    push({ id: 'recognition', state: session.simulated || session.stt === 'demo' ? 'problem' : khmerOk ? 'ok' : 'problem', detail: `${session.stt}; Khmer speech: ${session.khmerRecognition ?? (khmerOk ? 'good' : 'weak')}`, code: session.simulated ? 'simulated' : khmerOk ? undefined : 'no_khmer_recognition' });
    push({ id: 'voiceEngine', state: session.tts.includes('azure') ? 'ok' : session.tts.includes('device') ? 'problem' : 'problem', detail: session.tts.join(' → ') || 'none', code: session.tts.includes('azure') ? undefined : 'no_natural_voice' });
  } else {
    push({ id: 'recognition', state: 'skipped', detail: '' });
    push({ id: 'voiceEngine', state: 'skipped', detail: '' });
  }

  // 3. real translations: Chinese, English, French → Khmer, and Khmer → English
  const pairs: [StepId, 'en' | 'zh' | 'fr' | 'km', string][] = [['tr_en', 'en', 'km'], ['tr_zh', 'zh', 'km'], ['tr_fr', 'fr', 'km'], ['tr_km_en', 'km', 'en']];
  for (const [id, src, tgt] of pairs) {
    if (!session) { push({ id, state: 'skipped', detail: '' }); continue; }
    try {
      const [r, ms] = await timed(() => textTranslate(d.api, { text: TEST_SENTENCES[src], srcLang: src, tgtLang: tgt, register: 'everyday', explain: false, glossary: d.glossary, spend: d.spend, confidential: false }));
      push({ id, state: r.translation.trim() ? 'ok' : 'problem', ms, detail: `${r.translation.trim()}${r.provider ? ` (${r.provider})` : ''}`, code: r.translation.trim() ? undefined : 'empty' });
    } catch (e) {
      push({ id, state: 'problem', detail: '', code: errCode(e) });
    }
  }
  return { steps, session };
}

/** Plain-text report for copying to the owner (no secrets). */
export function diagReport(o: {
  app: string; when: Date; userAgent: string; steps: StepResult[]; label: (id: StepId) => string;
  native?: { platform: string; versionName: string; versionCode: number; sdk: number } | null;
  media?: { running: boolean; source: string; error: string } | null;
  route?: string; voiceHeard?: 'yes' | 'no' | null; voiceMs?: number | null; voiceError?: string;
  mic?: { text: string; language: string; ms: number } | { error: string } | null;
  /** 3.3: measurements of the current/last live session (medians of real timings; no text) */
  live?: { recognition: number | null; translation: number | null; voice: number | null; total: number | null; n: number; lagMs: number; input: string; capture: string } | null;
  /** which services the server offers this device (names only, never keys) */
  providers?: { stt: string; translate: string; tts: string[]; khmerRecognition?: string } | null;
  /** 3.3.2: permission and bridge state, names and states only (permissionReportLines) */
  /** 3.5.2: device, Android version, app or website, bridge, capture support, consent, service, battery */
  device?: string[];
  permissions?: string[];
  /** 3.4: the native live-media session (mediaDiagLines) */
  liveMedia?: string[];
  /** 3.5: the engine (Standard / Gemini Live), its connection, allowance and the A/B measurements (names and numbers only) */
  engine?: string[];
  /** 4.1.1: connection and continuity (connectionReport: causes, codes, times, counts only) */
  connection?: string[];
}): string {
  const ms = (v: number | null) => (v === null ? '–' : `${v} ms`);
  const mark = (s: StepState) => (s === 'ok' ? '✓' : s === 'problem' ? '✗' : '–');
  const lines = [
    `Khmer Live diagnostics ${o.app} — ${o.when.toISOString()}`,
    `Device: ${o.userAgent}`,
    o.native ? `Native app: ${o.native.platform} ${o.native.versionName} (${o.native.versionCode}), SDK ${o.native.sdk}` : 'Native app: no (browser)',
    o.media ? `Media translation service: ${o.media.running ? 'running' : 'stopped'} · source ${o.media.source}${o.media.error ? ` · last error: ${o.media.error}` : ''}` : '',
    o.route ? `Audio output: ${o.route}` : '',
    o.live ? `Sound source: ${o.live.capture} · microphone: ${o.live.input}` : '',
    o.live ? `Live timings (median of ${o.live.n} sentences): recognition ${ms(o.live.recognition)} · translation ${ms(o.live.translation)} · voice ${ms(o.live.voice)} · total to first Khmer sound ${ms(o.live.total)}` : '',
    o.live ? `Voice queue delay now: ${Math.round(o.live.lagMs / 100) / 10} s` : '',
    o.providers ? `Services: recognition ${o.providers.stt}${o.providers.khmerRecognition ? ` (Khmer ${o.providers.khmerRecognition})` : ''} · translation ${o.providers.translate} · voice ${o.providers.tts.join(' → ') || 'none'}` : '',
    ...(o.device?.length ? ['', 'Device and app', ...o.device] : []),
    ...(o.permissions?.length ? ['', 'Permissions', ...o.permissions] : []),
    ...(o.liveMedia?.length ? ['', 'Live media (measured by the Android app)', ...o.liveMedia] : []),
    ...(o.engine?.length ? ['', 'Translation engine (Live media)', ...o.engine] : []),
    ...(o.connection?.length ? ['', 'Connection and continuity', ...o.connection] : []),
    '',
    ...o.steps.map((s) => `${mark(s.state)} ${o.label(s.id)}${s.ms !== undefined ? ` — ${s.ms} ms` : ''}${s.detail ? ` — ${s.detail}` : ''}${s.code ? ` [${s.code}]` : ''}`),
    o.voiceMs !== undefined || o.voiceHeard || o.voiceError ? `Khmer voice test: ${o.voiceError ? `error ${o.voiceError}` : `played in ${o.voiceMs ?? '?'} ms`} · heard by the tester: ${o.voiceHeard ?? 'not answered'}` : '',
    o.mic ? ('error' in o.mic ? `Microphone + recognition: error ${o.mic.error}` : `Microphone + recognition: "${o.mic.text}" (${o.mic.language || '?'}) in ${o.mic.ms} ms`) : '',
  ];
  return lines.filter((l, i, a) => l !== '' || (i > 0 && a[i - 1] !== '')).join('\n').trim();
}
