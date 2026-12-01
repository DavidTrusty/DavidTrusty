/**
 * The demo server address typed by the person (e.g. after the computer's Wi-Fi IP changed).
 * Accepts "192.168.1.20", "192.168.1.20:4000", "http://my-pc.local:4000/" and normalises to
 * "http://host:port". The port defaults to 4000 (the API's port). Returns null when it cannot be an
 * address. Deliberately a small regex rather than `URL`, which React Native implements only partly.
 */
export const DEFAULT_API_PORT = 4000;

export function normalizeServerUrl(input: string): string | null {
  const s = input.trim().replace(/\/+$/, '');
  if (!s) return null;
  const m = /^(?:(https?):\/\/)?([A-Za-z0-9.-]+|\[[0-9A-Fa-f:]+\])(?::(\d{1,5}))?$/i.exec(s);
  if (!m) return null;
  const [, scheme = 'http', host, port] = m;
  if (!host || host.startsWith('.') || host.endsWith('.')) return null;
  const p = port ? Number(port) : DEFAULT_API_PORT;
  if (!Number.isInteger(p) || p < 1 || p > 65535) return null;
  return `${scheme.toLowerCase()}://${host}:${p}`;
}

export type ServerCheck =
  | { ok: true; environment: string; simulated: boolean }
  | { ok: false; reason: 'invalid' | 'unreachable' | 'not_khgopay' };

/** Asks the address for `/v1/config` (public, read-only) to prove it is a KH GoPay server. */
export async function checkServer(input: string, timeoutMs = 6000): Promise<ServerCheck> {
  const url = normalizeServerUrl(input);
  if (!url) return { ok: false, reason: 'invalid' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${url}/v1/config`, { headers: { accept: 'application/json' }, signal: controller.signal });
    const body = (await res.json().catch(() => null)) as { environment?: unknown; simulated?: unknown } | null;
    if (!res.ok || !body || typeof body.environment !== 'string') return { ok: false, reason: 'not_khgopay' };
    return { ok: true, environment: body.environment, simulated: body.simulated === true };
  } catch {
    return { ok: false, reason: 'unreachable' };
  } finally {
    clearTimeout(timer);
  }
}
