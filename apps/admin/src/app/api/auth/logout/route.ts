import { NextResponse } from 'next/server';
import { isSameOrigin } from '@/lib/proxy-path';
import { API_BASE_URL, SESSION_COOKIE, cookieOptions, readToken } from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!isSameOrigin(req.headers.get('origin'), req.headers.get('host'))) return NextResponse.json({ error: { code: 'FORBIDDEN_ORIGIN', message: 'Cross-origin request refused.' } }, { status: 403 });
  const token = await readToken();
  if (token) {
    // Revoke the session server-side; the cookie is cleared regardless of the outcome.
    await fetch(`${API_BASE_URL}/admin/v1/auth/logout`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, cache: 'no-store', signal: AbortSignal.timeout(5000) }).catch(() => undefined);
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, '', cookieOptions(0));
  return res;
}
