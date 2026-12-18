import type { Dashboard, VoiceKey } from './dashboard';

/**
 * 4.2 AI Usage → Voice: the numbers of the Smart Voice Manager, each with where it comes from (rule 12):
 *  - 'measured'  = counted from what this app's sessions really spoke or listened to (reported by the phones);
 *  - 'reported'  = the provider's own word (Azure refused a resource for quota);
 *  - 'estimated' = this server's count against the allowance written in its configuration;
 *  - 'assumed'   = an assumption until enough has been measured (characters per hour before one hour of listening);
 *  - 'owner'     = limits the owner copied into the configuration; 'unknown' = nobody knows.
 * Pure (no React), so it is tested without a screen.
 */
export type NumSource = 'measured' | 'reported' | 'estimated' | 'assumed' | 'owner' | 'unknown';
export interface Num { value: number | null; source: NumSource }

export interface ResourceView {
  id: string; name: string; region: string; plan: string; paid: boolean; state: string; enabled: boolean;
  used: Num; limit: number | null; remaining: Num; resetAt: number; availableAt: number | null; quotaGroup: string; sharedSuspect: boolean;
}

export interface VoiceView {
  resources: ResourceView[];
  /** separate allowances (quota groups), as the server counts them; null = older server */
  allowances: number | null;
  /** two resources in one quota group: they share ONE allowance */
  sharedGroups: string[];
  gemini: { available: boolean; reason: string; todayChars: Num; todayRequests: Num; cap: number | null; limitsSource: NumSource; models: { name: string; state: string; availableAt: number | null }[] } | null;
  chars: { today: Record<VoiceKey, number>; month: Record<VoiceKey, number>; source: NumSource } | null;
  switches: { today: number; month: number; source: NumSource } | null;
  capacity: null | {
    perHour: Num; listenedHours: Num;
    azureHoursLeft: Num; azureHoursPerDayLeft: Num;
    need150: Num; need180: Num; freeAzure: Num;
    /** how many times the free Azure allowance 150 / 180 hours a month would need (≥ 1 = more than the allowance) */
    times150: number | null; times180: number | null;
  };
}

const keys: VoiceKey[] = ['azure', 'gemini', 'local', 'device'];
const fill = (o: Partial<Record<VoiceKey, number>> | undefined): Record<VoiceKey, number> =>
  Object.fromEntries(keys.map((k) => [k, Math.max(0, Math.round(Number(o?.[k] ?? 0)) || 0)])) as Record<VoiceKey, number>;

export function voiceView(d: Dashboard): VoiceView {
  const v = d.voice;
  const list = v.azureResources?.resources ?? [];
  const resources: ResourceView[] = list.map((r) => ({
    id: r.id, name: r.name, region: r.region, plan: r.plan, paid: r.tier === 'paid', state: r.state, enabled: r.enabled,
    // Azure's own refusal wins over this server's count: then the numbers are the provider's word
    used: { value: r.usedChars, source: r.refusedForQuota ? 'reported' : 'estimated' },
    limit: r.limitChars,
    remaining: { value: r.refusedForQuota ? 0 : r.remainingChars, source: r.refusedForQuota ? 'reported' : r.remainingChars === null ? 'unknown' : 'estimated' },
    resetAt: r.resetAt, availableAt: r.availableAt, quotaGroup: r.quotaGroup, sharedSuspect: r.sharedSuspect,
  }));
  const groups = new Map<string, number>();
  for (const r of list) groups.set(r.quotaGroup, (groups.get(r.quotaGroup) ?? 0) + 1);
  const g = v.gemini;
  const c = v.capacity;
  const free = c && c.freeAzureChars > 0 ? c.freeAzureChars : null;
  const est = c?.charsPerHourSource === 'measured' ? 'estimated' : 'assumed'; // a figure built on an assumption is an assumption
  return {
    resources,
    allowances: v.azureResources ? v.azureResources.allowances : null,
    sharedGroups: [...groups].filter(([, n]) => n > 1).map(([k]) => k),
    gemini: g ? {
      available: g.available, reason: g.reason, cap: g.dailyCharsCap, limitsSource: g.limitsSource === 'owner' ? 'owner' : 'unknown',
      todayChars: { value: g.todayChars, source: 'measured' }, todayRequests: { value: g.todayRequests, source: 'measured' },
      models: (g.models ?? []).map((m) => ({ name: m.name, state: m.state, availableAt: m.availableAt })),
    } : null,
    chars: v.byProvider ? { today: fill(v.byProvider.today), month: fill(v.byProvider.month), source: 'measured' } : null,
    switches: v.switches ? { ...v.switches, source: 'measured' } : null,
    capacity: c ? {
      perHour: { value: c.charsPerHour, source: c.charsPerHourSource === 'measured' ? 'measured' : 'assumed' },
      listenedHours: { value: c.listenedHoursThisMonth, source: 'measured' },
      azureHoursLeft: { value: c.azureHoursLeft, source: c.azureHoursLeft === null ? 'unknown' : est },
      azureHoursPerDayLeft: { value: c.azureHoursPerDayLeft, source: c.azureHoursPerDayLeft === null ? 'unknown' : est },
      need150: { value: c.charsFor150Hours, source: est }, need180: { value: c.charsFor180Hours, source: est },
      freeAzure: { value: free, source: free === null ? 'unknown' : 'owner' }, // the allowance written in the server's settings
      times150: free ? Math.round((c.charsFor150Hours / free) * 10) / 10 : null,
      times180: free ? Math.round((c.charsFor180Hours / free) * 10) / 10 : null,
    } : null,
  };
}

/** 1234567 → "1.2 M", 17600 → "17.6 k" (characters) */
export function compact(n: number | null): string {
  if (n === null) return '—';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)} M`;
  if (n >= 10_000) return `${(n / 1000).toFixed(1)} k`;
  return String(Math.round(n));
}
