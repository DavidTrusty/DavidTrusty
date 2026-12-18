/**
 * 4.1.1: WHY a request or a connection failed, decided the same way everywhere (web engine, Gemini Live, Diagnostics)
 * and kept identical to the Android classifier. Before 4.1.1 every recognition failure (a provider's 5xx, a timeout,
 * a non-JSON answer) was shown as "No internet", and some brief provider hiccups stopped Live media.
 *
 * Only `browserOffline` (the browser / Android says there is no network) is "offline". A failed fetch with no HTTP
 * status is "unreachable": we could not reach the Khmer Live server, which does NOT prove the internet is down.
 * Platform-neutral (core): no DOM API is read here; the caller passes what the platform knows.
 */

export type NetCause = 'offline' | 'unreachable' | 'server' | 'provider' | 'rate_limit' | 'quota' | 'auth' | 'not_approved' | 'config';

export const NET_CAUSES: readonly NetCause[] = ['offline', 'unreachable', 'server', 'provider', 'rate_limit', 'quota', 'auth', 'not_approved', 'config'];
export const isNetCause = (v: unknown): v is NetCause => typeof v === 'string' && (NET_CAUSES as readonly string[]).includes(v);

/** 3.6.1: refusals that pass by themselves within minutes never end a session (server KL_BRIEF_WAIT). */
export const BRIEF_WAIT_MS = 15 * 60_000;

/** A per-minute limit, or an allowance that comes back within BRIEF_WAIT_MS: wait, never stop. */
export function isTemporary(err: { code?: string; resetAt?: number }, nowMs = Date.now()): boolean {
  if (err.code === 'rate_limited') return true;
  if (err.code !== 'free_exhausted' && err.code !== 'limit_reached' || !err.resetAt) return false;
  const left = err.resetAt * 1000 - nowMs;
  return left >= -60_000 && left <= BRIEF_WAIT_MS;
}

/** What a failure may carry (ApiError, ProviderError, a fetch TypeError, an AbortError…). */
export interface FailureLike {
  name?: string; message?: string;
  /** HTTP status, when an answer arrived */
  status?: number;
  /** the server's error code (`error` in the JSON body) */
  code?: string;
  /** the server's `cause` (e.g. 'provider_error', 'rate_limit'); `serverCause` on ApiError */
  serverCause?: string;
  /** unix seconds */
  resetAt?: number;
  /** seconds (body `retryAfter` or the Retry-After header) */
  retryAfter?: number;
  /** a 2xx answer that was not JSON (a captive portal, another site at this address) */
  notJson?: boolean;
}

const PROVIDER_CODES = ['stt_failed', 'translate_failed', 'provider_unavailable', 'provider_error'];

function fields(err: unknown): FailureLike {
  if (!err || typeof err !== 'object') return { message: typeof err === 'string' ? err : '' };
  const e = err as FailureLike & { cause?: unknown };
  const serverCause = typeof e.serverCause === 'string' ? e.serverCause : typeof e.cause === 'string' ? e.cause : undefined;
  return {
    name: typeof e.name === 'string' ? e.name : undefined, message: typeof e.message === 'string' ? e.message : '',
    status: typeof e.status === 'number' && e.status > 0 ? e.status : undefined,
    code: typeof e.code === 'string' ? e.code : undefined, serverCause,
    resetAt: typeof e.resetAt === 'number' && e.resetAt > 0 ? e.resetAt : undefined,
    retryAfter: typeof e.retryAfter === 'number' && e.retryAfter > 0 ? e.retryAfter : undefined,
    notJson: e.notJson === true,
  };
}

/** Classify one failure. Keep the order of these rules identical to Android's NetCause.kt. */
export function classifyFailure(err: unknown, ctx: { browserOffline?: boolean } = {}, nowMs = Date.now()): NetCause {
  if (ctx.browserOffline) return 'offline';
  const f = fields(err);
  const code = f.code ?? '';
  const status = f.status ?? 0;
  if (status === 401 || code === 'unauthorized') return 'auth';
  if (code === 'not_approved') return 'not_approved';
  if (code === 'https_required') return 'config';
  if (code === 'free_exhausted' || code === 'limit_reached') return isTemporary({ code, resetAt: f.resetAt }, nowMs) ? 'rate_limit' : 'quota';
  if (code === 'rate_limited' || status === 429) return 'rate_limit';
  if (code === 'provider_unavailable') return f.resetAt || f.retryAfter ? 'provider' : 'config';
  if (f.serverCause === 'provider_error') return 'provider';
  if (status >= 502 && status <= 504 && PROVIDER_CODES.includes(code)) return 'provider';
  if (!status && PROVIDER_CODES.includes(code)) return 'provider'; // a failure reported in translate.php's trailer
  if (status >= 500 || f.notJson) return 'server';
  if (!status) {
    const name = f.name ?? '';
    const msg = (f.message ?? '').toLowerCase();
    if (msg.includes('cut off') || msg.includes('trailer') || name === 'SyntaxError') return 'server';
    // fetch() rejected (TypeError), the request timed out or was aborted, a socket error: no answer at all
    return 'unreachable';
  }
  return 'server'; // any other HTTP answer (404, 400…) from a server that did not do what we asked
}

/** Causes that end a session (with their own explanation). Everything else is waited out and retried. */
export function causeStops(c: NetCause): boolean {
  return c === 'quota' || c === 'auth' || c === 'not_approved' || c === 'config';
}

/** How long the server asked us to wait (Retry-After / retryAfter / resetAt), capped at BRIEF_WAIT_MS; null = not said. */
export function retryAfterMs(err: unknown, nowMs = Date.now()): number | null {
  const f = fields(err);
  let ms: number | null = null;
  if (f.retryAfter) ms = f.retryAfter * 1000;
  else if (f.resetAt) ms = f.resetAt * 1000 - nowMs;
  if (ms === null) return null;
  return Math.max(0, Math.min(BRIEF_WAIT_MS, Math.round(ms)));
}

/** Parse a Retry-After header: seconds or an HTTP date. Seconds; undefined when absent or unreadable. */
export function parseRetryAfter(v: string | null | undefined, nowMs = Date.now()): number | undefined {
  if (!v) return undefined;
  const s = v.trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s) > 0 ? Number(s) : undefined;
  const at = Date.parse(s);
  return Number.isFinite(at) && at > nowMs ? Math.ceil((at - nowMs) / 1000) : undefined;
}
