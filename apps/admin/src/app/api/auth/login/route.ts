import { NextResponse } from 'next/server';
import { isSameOrigin } from '@/lib/proxy-path';
import { API_BASE_URL, SESSION_COOKIE, cookieOptions } from '@/lib/session';

export const dynamic = 'force-dynamic';

const err = (status: number, code: string, message: string) => NextResponse.json({ error: { code, message } }, { status });

export async function POST(req: Request) {
  if (!isSameOrigin(req.headers.get('origin'), req.headers.get('host'))) return err(403, 'FORBIDDEN_ORIGIN', 'Cross-origin request refused.');
  let body: { email?: unknown; password?: unknown };
  try {
    body = await req.json();
  } catch {
    return err(400, 'BAD_REQUEST', 'Invalid request.');
  }
  if (typeof body.email !== 'string' || typeof body.password !== 'string' || !body.email || !body.password) return err(400, 'BAD_REQUEST', 'Email and password are required.');

  let upstream: Response;
  try {
    upstream = await fetch(`${API_BASE_URL}/admin/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: body.email, password: body.password }),
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return err(502, 'API_UNREACHABLE', 'The KH GoPay API could not be reached.');
  }
  const data = (await upstream.json().catch(() => null)) as any;
  if (!upstream.ok || !data?.token) {
    return err(upstream.status >= 400 ? upstream.status : 502, data?.error?.code ?? 'LOGIN_FAILED', data?.error?.message ?? 'Sign-in failed.');
  }
  const ttl = Math.max(60, Math.floor((new Date(data.expiresAt).getTime() - Date.now()) / 1000) || 8 * 3600);
  // The token goes into an httpOnly cookie only; it is never returned to browser JavaScript.
  const res = NextResponse.json({ admin: data.admin, environment: data.environment });
  res.cookies.set(SESSION_COOKIE, data.token, cookieOptions(ttl));
  return res;
}
