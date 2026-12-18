import type { NetCause } from '../core/netCause';

/**
 * 4.1.1: connection and continuity facts of the web engine, for Diagnostics → "Connection and continuity".
 * Causes, HTTP statuses, error codes, times and counts ONLY: never a token, an access code, a URL with a token,
 * a message body, a transcript or a translation. The interruption log persists in localStorage ('kl_netlog',
 * ring buffer of at most 40 entries) so the owner can copy it after the fact.
 */

export type NetLogKind = 'down' | 'up' | 'end' | 'pause' | 'error';
export interface NetLogEntry {
  /** ms since 1970 */
  at: number;
  kind: NetLogKind;
  /** a NetCause, 'not_server', or for 'end' the reason ('user', a problem code…) */
  cause: string;
  status?: number;
  code?: string;
  /** for 'up': how long the interruption lasted; for 'end': how long the session ran */
  durMs?: number;
}

export const NETLOG_KEY = 'kl_netlog';
export const NETLOG_MAX = 40;

/** The live facts (memory only; reset at nothing — they describe this page's lifetime). */
export const netDiag = {
  /** last ping.php round trip: ms, or null when it failed; at = when */
  lastPing: null as { at: number; ms: number | null } | null,
  /** did session.php answer at the last Start? null = not asked yet */
  sessionReachable: null as boolean | null,
  /** the providers the engine reported for the running/last session (names only) */
  providers: null as { stt: string; translate: string; tts: string } | null,
  lastTranslatedAt: 0,
  lastError: null as { at: number; cause: NetCause | 'not_server'; status?: number; code?: string } | null,
  /** reconnect attempts, interruptions and recoveries since the page was opened */
  probes: 0,
  interruptions: 0,
  recoveries: 0,
  /** start of the running session (0 = none) and duration of the last one */
  sessionStartedAt: 0,
  lastSessionMs: 0,
};

/** 4.1.1: the browser (or the Android WebView) says there is no network at all. Anything else is not "offline". */
export const browserOffline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

const store = (): Storage | null => {
  try { return (globalThis as { localStorage?: Storage }).localStorage ?? null; } catch { return null; }
};

/** Only the known, harmless fields are kept: whatever a caller passes, nothing else reaches storage. */
function clean(e: NetLogEntry): NetLogEntry {
  const out: NetLogEntry = { at: Math.round(Number(e.at) || 0), kind: e.kind, cause: String(e.cause).replace(/[^a-z_:0-9-]/gi, '').slice(0, 40) };
  if (typeof e.status === 'number' && e.status > 0) out.status = Math.round(e.status);
  if (typeof e.code === 'string' && e.code) out.code = e.code.replace(/[^a-z_0-9]/gi, '').slice(0, 40);
  if (typeof e.durMs === 'number' && e.durMs >= 0) out.durMs = Math.round(e.durMs);
  return out;
}

export function readNetLog(): NetLogEntry[] {
  try {
    const v = JSON.parse(store()?.getItem(NETLOG_KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? (v as NetLogEntry[]).filter((x) => x && typeof x === 'object' && typeof x.at === 'number').map(clean) : [];
  } catch { return []; }
}

export function recordNet(e: NetLogEntry): void {
  const s = store();
  const all = [...readNetLog(), clean(e)].slice(-NETLOG_MAX);
  try { s?.setItem(NETLOG_KEY, JSON.stringify(all)); } catch { /* storage full or unavailable */ }
}

export function clearNetLog(): void { try { store()?.removeItem(NETLOG_KEY); } catch { /* ignore */ } }

/** Remember the last failure (no message body). */
export function noteNetError(cause: NetCause | 'not_server', err: unknown, now = Date.now()): void {
  const e = (err ?? {}) as { status?: unknown; code?: unknown };
  netDiag.lastError = {
    at: now, cause,
    ...(typeof e.status === 'number' && e.status > 0 ? { status: e.status } : {}),
    ...(typeof e.code === 'string' && /^[a-z_0-9]{1,40}$/i.test(e.code) ? { code: e.code } : {}),
  };
}
