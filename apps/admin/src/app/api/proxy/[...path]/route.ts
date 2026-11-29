import { NextResponse } from 'next/server';
import { buildUpstreamUrl, isSameOrigin } from '@/lib/proxy-path';
import { API_BASE_URL, SESSION_COOKIE, cookieOptions, readToken } from '@/lib/session';

export const dynamic = 'force-dynamic';

const err = (status: number, code: string, message: string) => NextResponse.json({ error: { code, message } }, { status, headers: { 'cache-control': 'no-store' } });

async function handle(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const url = new URL(req.url);
  const target = buildUpstreamUrl(API_BASE_URL, req.method, path, url.search);
  if (!target) return err(404, 'NOT_PROXIED', 'This path is not available through the dashboard proxy.');
  if (req.method !== 'GET' && !isSameOrigin(req.headers.get('origin'), req.headers.get('host'))) return err(403, 'FORBIDDEN_ORIGIN', 'Cross-origin request refused.');

  const token = await readToken();
  if (!token) return err(401, 'UNAUTHENTICATED', 'Please sign in.');

  const headers: Record<string, string> = { authorization: `Bearer ${token}`, accept: 'application/json' };
  let body: string | undefined;
  if (req.method !== 'GET') {
    body = await req.text();
    if (body.length > 64_000) return err(413, 'TOO_LARGE', 'Request body too large.');
    if (body) headers['content-type'] = 'application/json';
  }

  let upstream: Response;
  try {
    upstream = await fetch(target, { method: req.method, headers, body, cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(20_000) });
  } catch {
    return err(502, 'API_UNREACHABLE', 'The KH GoPay API could not be reached.');
  }
  const text = await upstream.text();
  const res = new NextResponse(text, {
    status: upstream.status,
    headers: { 'content-type': upstream.headers.get('content-type') ?? 'application/json', 'cache-control': 'no-store' },
  });
  // Session expired or revoked: drop the cookie so the browser is sent back to /login.
  if (upstream.status === 401) res.cookies.set(SESSION_COOKIE, '', cookieOptions(0));
  return res;
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH };
