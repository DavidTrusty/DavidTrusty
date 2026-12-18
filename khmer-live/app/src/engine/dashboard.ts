import type { SpendMode } from '../core/protocol';
import type { Api } from './phpProviders';

/** Where a number comes from: the provider's own report, or this server's count against configured limits. */
export type Source = 'reported' | 'estimated' | 'unknown';

export interface ProviderRow {
  name: string;
  tier: 'free' | 'paid';
  confidentialOk: boolean;
  state: 'ok' | 'busy' | 'cooldown' | 'exhausted' | 'bad_key' | 'not_in_free_mode';
  availableAt: number | null;
  requests: { used: number; limit: number | null };
  remainingRequests: number | null;
  remainingMinutes: number | null;
  source: Source;
  resetAt: number;
  lastMs: number | null;
}

export type VoiceKey = 'azure' | 'gemini' | 'local' | 'device';

/** 4.2: one Azure Speech resource as the server describes it (public facts only, never a key) */
export interface AzureResourceRow {
  id: string; name: string; region: string; plan: string; tier: 'free' | 'paid'; priority: number; enabled: boolean;
  quotaGroup: string; state: string; availableAt: number | null;
  usedChars: number; limitChars: number | null; remainingChars: number | null;
  refusedForQuota: boolean; source: Source; resetAt: number; lastOkAt: number | null; lastFailAt: number | null; sharedSuspect: boolean;
}
export interface GeminiVoiceDash {
  available: boolean; reason: string; models: ProviderRow[]; todayChars: number; todayRequests: number; dailyCharsCap: number | null; limitsSource: 'owner' | 'unknown';
}
export interface VoiceCapacity {
  charsPerHour: number; charsPerHourSource: 'measured' | 'assumed'; listenedHoursThisMonth: number;
  azureHoursLeft: number | null; azureHoursPerDayLeft: number | null; charsFor150Hours: number; charsFor180Hours: number; freeAzureChars: number;
}

export interface Dashboard {
  now: number;
  mode: SpendMode;
  modeCeiling: SpendMode;
  simulated: boolean;
  /** providers that answered in the last few minutes */
  current?: { recognition: string | null; translation: string | null };
  /** true only in the interface preview: every number below is an example */
  example?: boolean;
  recognition: {
    providers: ProviderRow[];
    azure: { plan: string; tier: 'free' | 'paid'; usedSeconds: number; limitSeconds: number | null; remainingMinutes: number | null; source: Source; resetAt: number; inMode: boolean } | null;
    remainingMinutesToday: number | null;
  };
  voice: {
    azure: { plan: string; tier: 'free' | 'paid'; usedChars: number; limitChars: number | null; remainingChars: number | null; remainingMinutes: number | null; source: Source; resetAt: number; inMode: boolean } | null;
    device: boolean;
    /** 4.2 (absent from older servers) */
    azureResources?: { resources: AzureResourceRow[]; allowances: number };
    gemini?: GeminiVoiceDash;
    byProvider?: { today: Partial<Record<VoiceKey, number>>; month: Partial<Record<VoiceKey, number>> };
    switches?: { today: number; month: number };
    capacity?: VoiceCapacity;
  };
  translation: { providers: ProviderRow[]; remainingMinutesToday: number | null };
  usage: {
    today: { listenMinutes: number; recognitionRequests: number; translationRequests: number; voiceChars: number; paidUsd: number };
    month: { listenMinutes: number; azureRecognitionMinutes: number; azureVoiceChars: number; paidUsd: number };
    budget: { dailyUsd: number; monthlyUsd: number };
  };
  resets: { dailyAt: number; monthlyAt: number };
}

export function fetchDashboard(api: Api, mode: SpendMode): Promise<Dashboard> {
  return api.json<Dashboard>(`dashboard.php?mode=${mode}`, 'GET');
}

/** Example numbers for the interface preview (there is no server there). Clearly labelled in the UI. */
export function exampleDashboard(mode: SpendMode): Dashboard {
  const now = Math.floor(Date.now() / 1000);
  const tomorrow = now + 9 * 3600, month = now + 29 * 86400;
  const row = (name: string, used: number, limit: number, source: Source, per: number, state: ProviderRow['state'] = 'ok'): ProviderRow => ({
    name, tier: 'free', confidentialOk: false, state, availableAt: state === 'ok' ? null : tomorrow, requests: { used, limit },
    remainingRequests: Math.max(0, limit - used), remainingMinutes: Math.floor(Math.max(0, limit - used) / per), source, resetAt: tomorrow, lastMs: 420,
  });
  const whisper = [row('groq-whisper-turbo', 640, 2000, 'reported', 10), row('groq-whisper-v3', 0, 2000, 'estimated', 10)];
  const llm = [row('gemini-flash-lite', 500, 500, 'estimated', 10, 'exhausted'), row('groq-gpt-oss', 310, 1000, 'reported', 10), row('sea-lion', 45, 3000, 'estimated', 10)];
  const sum = (r: ProviderRow[]) => r.filter((x) => x.state === 'ok').reduce((n, x) => n + (x.remainingMinutes ?? 0), 0);
  return {
    now, mode, modeCeiling: 'free', simulated: true, example: true,
    recognition: { providers: whisper, azure: null, remainingMinutesToday: sum(whisper) },
    voice: {
      azure: { plan: 'F0', tier: 'free', usedChars: 182000, limitChars: 500000, remainingChars: 303000, remainingMinutes: 336, source: 'estimated', resetAt: month, inMode: true }, device: true,
      azureResources: { allowances: 1, resources: [
        { id: 'az-primary', name: 'primary', region: 'southeastasia', plan: 'F0', tier: 'free', priority: 1, enabled: true, quotaGroup: 'allowance 1', state: 'ok', availableAt: null, usedChars: 182000, limitChars: 500000, remainingChars: 303000, refusedForQuota: false, source: 'estimated', resetAt: month, lastOkAt: now - 600, lastFailAt: null, sharedSuspect: false },
      ] },
      gemini: { available: false, reason: 'off', models: [], todayChars: 0, todayRequests: 0, dailyCharsCap: null, limitsSource: 'unknown' },
      byProvider: { today: { azure: 58000 }, month: { azure: 182000, device: 4000 } },
      switches: { today: 0, month: 2 },
      capacity: { charsPerHour: 17600, charsPerHourSource: 'assumed', listenedHoursThisMonth: 0.4, azureHoursLeft: 17.2, azureHoursPerDayLeft: 0.59, charsFor150Hours: 2640000, charsFor180Hours: 3168000, freeAzureChars: 500000 },
    },
    translation: { providers: llm, remainingMinutesToday: sum(llm) },
    usage: { today: { listenMinutes: 64, recognitionRequests: 640, translationRequests: 855, voiceChars: 58000, paidUsd: 0 }, month: { listenMinutes: 1210, azureRecognitionMinutes: 0, azureVoiceChars: 182000, paidUsd: 0 }, budget: { dailyUsd: 1, monthlyUsd: 10 } },
    resets: { dailyAt: tomorrow, monthlyAt: month },
  };
}
