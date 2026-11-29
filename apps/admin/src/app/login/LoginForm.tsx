'use client';
import { useState, type FormEvent } from 'react';

export function LoginForm({ expired, apiReachable }: { expired: boolean; apiReachable: boolean }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ email, password }) });
      if (res.ok) {
        window.location.assign('/');
        return;
      }
      const data = (await res.json().catch(() => null)) as any;
      setError(data?.error?.message ?? 'Sign-in failed.');
    } catch {
      setError('The dashboard server could not be reached.');
    }
    setBusy(false);
  }

  return (
    <form className="login-card" onSubmit={submit} noValidate>
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 4v16M5 12l8-8M8.5 9.5L15 20M19 9v6M16 12h6" /></svg>
        </span>
        <span>
          <span className="brand-name">KH GoPay</span>
          <span className="brand-sub">Administration sign-in</span>
        </span>
      </div>
      {expired ? <div className="notice notice-warn" role="status">Your session ended. Please sign in again.</div> : null}
      {!apiReachable ? <div className="notice notice-error" role="alert">The KH GoPay API is not reachable from the dashboard server. Sign-in will not work until it is.</div> : null}
      <label className="field">
        <span className="field-label">Email</span>
        <input type="email" name="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label className="field">
        <span className="field-label">Password</span>
        <input type="password" name="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      {error ? <div className="notice notice-error" role="alert" data-testid="login-error">{error}</div> : null}
      <button className="btn btn-primary" type="submit" disabled={busy || !email || !password}>{busy ? 'Signing in…' : 'Sign in'}</button>
      <p className="muted small">Authorised staff only. Sign-ins and administrative actions are recorded in the audit log.</p>
    </form>
  );
}
