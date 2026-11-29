import { NextResponse } from 'next/server';
import { SESSION_COOKIE, cookieOptions } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Reached when the API rejects the session (401): drop the stale cookie and go to the sign-in page. */
export async function GET() {
  const res = new NextResponse(null, { status: 303, headers: { location: '/login?expired=1' } });
  res.cookies.set(SESSION_COOKIE, '', cookieOptions(0));
  return res;
}
