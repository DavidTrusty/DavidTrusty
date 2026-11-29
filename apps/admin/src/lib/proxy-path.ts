/**
 * Allow-list for the server-side proxy. The browser may only reach `${API_BASE_URL}/admin/v1/<resource>/...`
 * for the resources and methods the dashboard actually uses. Everything else is refused before any
 * upstream request is made. The API remains the authority for role enforcement.
 */
export const ADMIN_PREFIX = '/admin/v1';

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH';

/** Route patterns: literal segments, or `:id` for one opaque identifier segment. */
const ROUTES: readonly (readonly [Method, string])[] = [
  ['GET', 'me'],
  ['GET', 'overview'],
  ['GET', 'payments'],
  ['GET', 'payments/:id'],
  ['POST', 'payments/:id/refund'],
  ['POST', 'payments/:id/status-inquiry'],
  ['GET', 'users'],
  ['POST', 'users/:id/status'],
  ['GET', 'kyc'],
  ['POST', 'kyc/:id/review'],
  ['GET', 'alerts'],
  ['PATCH', 'alerts/:id'],
  ['GET', 'tickets'],
  ['POST', 'tickets/:id/reply'],
  ['GET', 'system'],
  ['GET', 'reconciliation'],
  ['POST', 'reconciliation/run'],
  ['GET', 'rates'],
  ['PUT', 'rates/:id'],
  ['GET', 'settings'],
  ['PUT', 'settings/:id'],
  ['GET', 'audit-logs'],
];

const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export function isAllowedProxyRequest(method: string, segments: readonly string[]): boolean {
  if (segments.length === 0 || segments.length > 4) return false;
  if (!segments.every((s) => SEGMENT.test(s))) return false;
  const m = method.toUpperCase();
  return ROUTES.some(([rm, pattern]) => {
    if (rm !== m) return false;
    const parts = pattern.split('/');
    return parts.length === segments.length && parts.every((p, i) => p === ':id' || p === segments[i]);
  });
}

/**
 * Builds the upstream URL, or returns null when the request is not on the allow-list.
 * `search` is the raw query string (with or without the leading "?").
 */
export function buildUpstreamUrl(apiBaseUrl: string, method: string, segments: readonly string[], search = ''): string | null {
  if (!isAllowedProxyRequest(method, segments)) return null;
  const base = apiBaseUrl.replace(/\/+$/, '');
  const qs = search.replace(/^\?/, '');
  const url = `${base}${ADMIN_PREFIX}/${segments.join('/')}${qs ? `?${qs}` : ''}`;
  // Defence in depth: the resolved URL must still sit under the admin prefix of the configured origin.
  const parsed = new URL(url);
  const expected = new URL(base);
  if (parsed.origin !== expected.origin) return null;
  if (!parsed.pathname.startsWith(`${expected.pathname.replace(/\/+$/, '')}${ADMIN_PREFIX}/`)) return null;
  return url;
}

/** State-changing requests must come from this origin (CSRF defence on top of SameSite=Strict). */
export function isSameOrigin(originHeader: string | null, hostHeader: string | null): boolean {
  if (!originHeader) return true; // non-browser client or same-origin GET; the cookie is SameSite=Strict regardless
  if (!hostHeader) return false;
  try {
    return new URL(originHeader).host === hostHeader;
  } catch {
    return false;
  }
}
