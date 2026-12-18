import { classifyFailure, type NetCause } from '../core/netCause';
import { AzureTts } from '../core/providers/azure-tts';
import type { SpeechSdk } from '../core/providers/azure-auth';
import { DeviceTts, deviceHasVoice } from '../engine/deviceVoice';
import { fetchGeminiVoice, GEMINI_RATE } from '../engine/geminiTts';
import { AzureTokens, type Api, type GeminiVoiceInfo, type SessionInfo } from '../engine/phpProviders';
import type { Strings } from '../i18n';
import type { NativeVoicePreview } from '../native/bridge';
import { dayTime } from '../ui/liveState';

/**
 * 4.2 Settings → Voice → Compare voices (docs/VOICE_MANAGER_4.2.md §5), the part without a screen.
 * Each play reports the provider and voice that ACTUALLY spoke (X-KL-Voice, the Azure voice name, the phone's voice);
 * an unavailable voice says why and nothing else is played in its place.
 */

export type RowKind = 'azure' | 'gemini' | 'device';
export interface VoiceRow { id: string; kind: RowKind; /** 'male' | 'female' for Azure, the preset for Gemini, '' for the device */ voice: string }

export interface PreviewOutcome {
  ok: boolean;
  /** who really spoke: provider id and the voice's own name */
  provider: string; voiceName: string;
  /** 'app' = the Android app's own voice path (bridge 9), 'website' = this page, 'simulated' = the interface preview */
  by: 'app' | 'website' | 'simulated';
  error?: { cause: NetCause | 'no_voice' | 'not_offered' | 'busy' | 'stopped' | 'unknown'; untilMs?: number };
}

/** What the server offers for Live media (session.php, kind tv): the voices allowed and the Gemini presets. */
export interface VoiceOffer { tts: string[]; azure: SessionInfo['azure'] | null; gemini: GeminiVoiceInfo | null; error?: PreviewOutcome['error'] }

export async function loadOffer(api: Api, spend: string): Promise<VoiceOffer> {
  try {
    const prev = api.ctx;
    const info = await api.json<SessionInfo>(`session.php?mode=${spend}&confidential=0&kind=tv`, 'GET').finally(() => { api.ctx = prev; });
    return { tts: info.tts ?? [], azure: info.azure ?? null, gemini: info.geminiVoice ?? null };
  } catch (e) {
    return { tts: [], azure: null, gemini: null, error: failure(e) };
  }
}

/** The rows of the comparison: Azure male and female, each Gemini preset the server offers, the device voice. */
export function voiceRows(offer: VoiceOffer): VoiceRow[] {
  const rows: VoiceRow[] = [{ id: 'azure-male', kind: 'azure', voice: 'male' }, { id: 'azure-female', kind: 'azure', voice: 'female' }];
  for (const p of offer.gemini?.available ? offer.gemini.voices ?? [] : []) if (/^[A-Za-z]{2,24}$/.test(p)) rows.push({ id: `gemini-${p}`, kind: 'gemini', voice: p });
  rows.push({ id: 'device', kind: 'device', voice: '' });
  return rows;
}

export function failure(e: unknown, offline = typeof navigator !== 'undefined' && navigator.onLine === false): NonNullable<PreviewOutcome['error']> {
  if ((e as { code?: string })?.code === 'no_voice') return { cause: 'no_voice' };
  const cause = classifyFailure(e, { browserOffline: offline });
  const f = e as { resetAt?: number; retryAfter?: number };
  const untilMs = f.resetAt ? f.resetAt * 1000 : f.retryAfter ? Date.now() + f.retryAfter * 1000 : undefined;
  return untilMs ? { cause, untilMs } : { cause };
}

/** Why a voice cannot be played, in the user's words. */
export function unavailableText(err: PreviewOutcome['error'] | undefined, t: Strings): string {
  if (!err) return t.cmp_failed;
  switch (err.cause) {
    case 'quota': return err.untilMs ? t.cmp_whyQuotaUntil.replace('{time}', dayTime(err.untilMs)) : t.cmp_whyQuota;
    case 'rate_limit': return t.cmp_whyBusy;
    case 'config': return t.cmp_whySetup;
    case 'not_approved': return t.cmp_whyNotApproved;
    case 'auth': return t.cmp_whyAuth;
    case 'offline': return t.cmp_whyOffline;
    case 'unreachable': case 'server': return t.cmp_whyServer;
    case 'provider': return t.cmp_whyProvider;
    case 'no_voice': return t.cmp_whyNoDevice;
    case 'not_offered': return t.cmp_whyNotOffered;
    case 'busy': return t.cmp_whyLiveBusy;
    case 'stopped': return t.cmp_whyStopped;
    default: return t.cmp_failed;
  }
}

/** Why the server offers no Gemini voice right now (session.php geminiVoice.reason). */
export function geminiReason(g: GeminiVoiceInfo | null, t: Strings): string {
  if (!g) return t.cmp_whyServer;
  switch (g.reason) {
    case 'off': case 'no_key': case 'billing_unconfirmed': case 'no_model': return t.cmp_whySetup;
    case 'confidential': case 'media_only': case 'not_approved': return t.cmp_whyNotApproved;
    case 'daily_cap': case 'exhausted': return g.resetAt ? t.cmp_whyQuotaUntil.replace('{time}', dayTime(g.resetAt * 1000)) : t.cmp_whyQuota;
    case 'busy': return t.cmp_whyBusy;
    case 'unavailable': return t.cmp_whyProvider;
    default: return t.cmp_whySetup;
  }
}

/** The provider and voice a result names, e.g. "Gemini · Kore (gemini-…-tts)". */
export function spokenText(r: PreviewOutcome, t: Strings): string {
  const who = r.provider === 'azure' ? 'Azure' : r.provider === 'gemini' ? 'Gemini' : r.provider === 'device' ? t.vp_device : r.provider;
  const by = r.by === 'app' ? t.cmp_byApp : r.by === 'website' ? t.cmp_byWebsite : t.cmp_bySimulated;
  return `${t.cmp_spokenBy}: ${who}${r.voiceName ? ` · ${r.voiceName}` : ''} — ${by}`;
}

export interface WebPreviewDeps {
  api: Api;
  loadSdk: () => Promise<SpeechSdk>;
  offer: VoiceOffer;
  /** plays PCM16 mono through the loudness stage */
  playPcm: (pcm: Uint8Array, rate: number, signal: AbortSignal) => Promise<boolean>;
  offline?: () => boolean;
  /** the Azure preview's characters are reported like any other use (they count against the allowance) */
  report?: (chars: number, res: string) => void;
}

const join = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};

/** One preview played by this page. Never substitutes another voice: a failure is returned, not covered up. */
export async function playWebPreview(row: VoiceRow, text: string, d: WebPreviewDeps, signal: AbortSignal): Promise<PreviewOutcome> {
  const offline = d.offline?.() ?? (typeof navigator !== 'undefined' && navigator.onLine === false);
  const fail = (e: unknown, provider: string): PreviewOutcome => ({ ok: false, provider, voiceName: '', by: 'website', error: failure(e, offline) });
  if (row.kind === 'device') {
    if (!(await deviceHasVoice('km'))) return { ok: false, provider: 'device', voiceName: '', by: 'website', error: { cause: 'no_voice' } };
    const dev = new DeviceTts();
    try { await dev.synthesize({ text, lang: 'km', gender: 'female', rate: 1, format: 'pcm' }, () => undefined, signal); }
    catch (e) { return { ok: false, provider: 'device', voiceName: dev.lastVoice, by: 'website', error: { cause: (e as { code?: string }).code === 'no_voice' ? 'no_voice' : 'unknown' } }; }
    return { ok: true, provider: 'device', voiceName: dev.lastVoice, by: 'website' };
  }
  if (offline) return { ok: false, provider: row.kind, voiceName: '', by: 'website', error: { cause: 'offline' } };
  if (row.kind === 'gemini') {
    const parts: Uint8Array[] = [];
    const prev = d.api.ctx;
    d.api.ctx = { spend: prev.spend, confidential: false }; // samples are fixed public sentences
    try {
      const spoken = await fetchGeminiVoice(d.api, { text, voice: row.voice, kind: 'preview' }, (p) => parts.push(p), signal);
      if (!signal.aborted) await d.playPcm(join(parts), GEMINI_RATE, signal);
      return { ok: true, provider: 'gemini', voiceName: spoken.voice + (spoken.provider ? ` (${spoken.provider})` : ''), by: 'website' };
    } catch (e) { return fail(e, 'gemini'); } finally { d.api.ctx = prev; }
  }
  // Azure: a token from the server (never a key), the same neural voices the live engine uses
  const gender = row.voice === 'male' ? 'male' : 'female';
  const tokens = new AzureTokens(d.api, 'tts', d.offer.azure?.region ?? '');
  let tts: AzureTts | null = null;
  try {
    const sdk = await d.loadSdk();
    const voices = d.offer.azure ? { female: d.offer.azure.voiceFemale, male: d.offer.azure.voiceMale } : undefined;
    tts = new AzureTts(sdk, { get region() { return tokens.region; }, token: tokens.token }, voices, 1);
    const parts: Uint8Array[] = [];
    await tts.synthesize({ text, lang: 'km', gender, rate: 1, format: 'pcm' }, (a) => parts.push(a.slice()), signal);
    d.report?.(text.length, tokens.res);
    if (!signal.aborted) await d.playPcm(join(parts), 24000, signal);
    return { ok: true, provider: 'azure', voiceName: tts.voiceFor('km', gender) + (tokens.resName ? ` · ${tokens.resName}` : ''), by: 'website' };
  } catch (e) {
    // Azure refused after the token was given: not an answer of our server
    if (/^Azure TTS:/.test((e as Error)?.message ?? '')) return { ok: false, provider: 'azure', voiceName: '', by: 'website', error: { cause: 'provider' } };
    return fail(e, 'azure');
  } finally { tts?.close(); }
}

/** The Android app's answer (bridge 9 'voicePreview') as a result; null (no answer) = the app did not respond. */
export function fromNative(r: NativeVoicePreview | null, kind: RowKind): PreviewOutcome {
  if (!r) return { ok: false, provider: kind, voiceName: '', by: 'app', error: { cause: 'unknown' } };
  const c = r.error?.cause;
  const known = ['no_voice', 'not_offered', 'busy', 'stopped', 'quota', 'rate_limit', 'config', 'not_approved', 'auth', 'offline', 'unreachable', 'server', 'provider'] as const;
  const cause = (known as readonly string[]).includes(c ?? '') ? (c as (typeof known)[number]) : 'unknown';
  return { ok: r.ok, provider: r.provider || kind, voiceName: r.voiceName ?? '', by: 'app', ...(r.ok ? {} : { error: { cause, ...(r.error?.untilMs ? { untilMs: r.error.untilMs } : {}) } }) };
}

/** Move one provider up (-1) or down (+1) in the order. */
export function moveProvider<T extends string>(order: readonly T[], id: T, dir: -1 | 1): T[] {
  const out = [...order];
  const i = out.indexOf(id), j = i + dir;
  if (i < 0 || j < 0 || j >= out.length) return out;
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}
