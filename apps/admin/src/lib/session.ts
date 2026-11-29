import 'server-only';
import { cookies } from 'next/headers';

export const SESSION_COOKIE = 'khgopay_admin_session';
export const API_BASE_URL = (process.env.API_BASE_URL ?? 'http://localhost:4000').replace(/\/+$/, '');

export function cookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: 'strict' as const,
    secure: process.env.NODE_ENV === 'production' && process.env.COOKIE_SECURE !== 'false',
    path: '/',
    maxAge: maxAgeSeconds,
  };
}

export async function readToken(): Promise<string | null> {
  const v = (await cookies()).get(SESSION_COOKIE)?.value;
  return v && /^[A-Za-z0-9_\-.]{10,200}$/.test(v) ? v : null;
}

export interface Me {
  admin: { id: string; email: string; name: string; role: 'viewer' | 'support' | 'compliance' | 'admin' };
  environment: string;
  simulated: boolean;
}

export type MeResult = { kind: 'ok'; me: Me } | { kind: 'unauthenticated' } | { kind: 'unreachable'; message: string };

export async function fetchMe(token: string): Promise<MeResult> {
  try {
    const res = await fetch(`${API_BASE_URL}/admin/v1/me`, { headers: { authorization: `Bearer ${token}` }, cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (res.status === 401 || res.status === 403) return { kind: 'unauthenticated' };
    if (!res.ok) return { kind: 'unreachable', message: `The API answered with HTTP ${res.status}.` };
    return { kind: 'ok', me: (await res.json()) as Me };
  } catch {
    return { kind: 'unreachable', message: 'The API could not be reached.' };
  }
}
