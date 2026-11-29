import { redirect } from 'next/navigation';
import { EnvBanner } from '@/components/EnvBanner';
import { API_BASE_URL, readToken } from '@/lib/session';
import { LoginForm } from './LoginForm';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Sign in' };

async function publicEnvironment(): Promise<{ environment: string | null; simulated: boolean }> {
  try {
    const res = await fetch(`${API_BASE_URL}/v1/config`, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (!res.ok) return { environment: null, simulated: false };
    const c = (await res.json()) as { environment?: string; simulated?: boolean };
    return { environment: c.environment ?? null, simulated: !!c.simulated };
  } catch {
    return { environment: null, simulated: false };
  }
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ expired?: string }> }) {
  const sp = await searchParams;
  if (!sp.expired && (await readToken())) redirect('/');
  const env = await publicEnvironment();
  return (
    <>
      <EnvBanner environment={env.environment} simulated={env.simulated} />
      <div className="login-wrap">
        <LoginForm expired={!!sp.expired} apiReachable={env.environment !== null} />
      </div>
    </>
  );
}
