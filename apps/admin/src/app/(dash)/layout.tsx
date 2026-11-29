import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { EnvBanner } from '@/components/EnvBanner';
import { Shell } from '@/components/Shell';
import { fetchMe, readToken } from '@/lib/session';

export const dynamic = 'force-dynamic';

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const token = await readToken();
  if (!token) redirect('/login');
  const result = await fetchMe(token);
  // The route handler clears the stale cookie, then sends the browser to /login.
  if (result.kind === 'unauthenticated') redirect('/api/auth/expired');
  if (result.kind === 'unreachable') {
    return (
      <>
        <EnvBanner environment={null} />
        <div className="login-wrap">
          <div className="login-card" role="alert" data-testid="error-state">
            <h1>API unavailable</h1>
            <p className="muted">{result.message} The dashboard cannot show data until the KH GoPay API responds. Reload the page to try again.</p>
          </div>
        </div>
      </>
    );
  }
  return <Shell me={result.me}>{children}</Shell>;
}
