'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { ROLE_LABEL } from '@/lib/roles';
import { EnvBanner } from './EnvBanner';
import { MeProvider, type MeValue } from './me';

const NAV: { group: string; items: { href: string; label: string; icon: string }[] }[] = [
  {
    group: 'Monitor',
    items: [
      { href: '/', label: 'Overview', icon: 'M3 12l9-8 9 8M5 10v9h5v-5h4v5h5v-9' },
      { href: '/transactions', label: 'Transactions', icon: 'M4 7h13l-3-3M20 17H7l3 3' },
      { href: '/users', label: 'Users', icon: 'M16 19v-1a4 4 0 00-4-4H7a4 4 0 00-4 4v1M9.5 10a3.5 3.5 0 100-7 3.5 3.5 0 000 7M21 19v-1a4 4 0 00-3-3.9M15.5 3.2a3.5 3.5 0 010 6.6' },
    ],
  },
  {
    group: 'Operations',
    items: [
      { href: '/kyc', label: 'Identity verification', icon: 'M4 5h16v14H4zM8 10.5a1.5 1.5 0 100-.01M6 15c.5-1.5 3.5-1.5 4 0M13 10h5M13 14h4' },
      { href: '/alerts', label: 'Alerts', icon: 'M12 4l9 15H3zM12 10v4M12 16.5v.5' },
      { href: '/support', label: 'Support', icon: 'M4 5h16v11H9l-5 4z' },
    ],
  },
  {
    group: 'Platform',
    items: [
      { href: '/system', label: 'System', icon: 'M3 12h4l2-6 4 12 2-6h6' },
      { href: '/rates', label: 'Exchange rates', icon: 'M4 17l5-5 4 3 7-8M15 7h5v5' },
      { href: '/settings', label: 'Fees & limits', icon: 'M5 7h9M18 7h1M5 17h1M10 17h9M16 5v4M8 15v4' },
      { href: '/audit', label: 'Audit log', icon: 'M6 3h9l4 4v14H6zM9 10h7M9 14h7M9 18h4' },
    ],
  },
];

export function Shell({ me, children }: { me: MeValue; children: ReactNode }) {
  const pathname = usePathname();
  const [busy, setBusy] = useState(false);
  const isActive = (href: string) => (href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`));

  async function signOut() {
    setBusy(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } finally {
      window.location.assign('/login');
    }
  }

  return (
    <MeProvider value={me}>
      <a className="skip-link" href="#main">Skip to content</a>
      <EnvBanner environment={me.environment} simulated={me.simulated} />
      <div className="shell">
        <aside className="sidebar">
        <div className="sidebar-inner">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 4v16M5 12l8-8M8.5 9.5L15 20M19 9v6M16 12h6" /></svg>
            </span>
            <span>
              <span className="brand-name">KH GoPay</span>
              <span className="brand-sub">Administration</span>
            </span>
          </div>
          <nav className="nav" aria-label="Main">
            {NAV.map((g) => (
              <div key={g.group} className="nav-group">
                <div className="nav-heading">{g.group}</div>
                {g.items.map((it) => (
                  <Link key={it.href} href={it.href} className={`nav-link${isActive(it.href) ? ' active' : ''}`} aria-current={isActive(it.href) ? 'page' : undefined}>
                    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={it.icon} /></svg>
                    <span>{it.label}</span>
                  </Link>
                ))}
              </div>
            ))}
          </nav>
          <div className="sidebar-foot">
            <div className="who">
              <div className="who-name" title={me.admin.email}>{me.admin.name}</div>
              <div className="who-meta"><span data-testid="role">{ROLE_LABEL[me.admin.role] ?? me.admin.role}</span> · {me.admin.email}</div>
            </div>
            <button className="btn btn-sidebar" onClick={signOut} disabled={busy}>{busy ? 'Signing out…' : 'Sign out'}</button>
          </div>
        </div>
        </aside>
        <main id="main" className="main">
          <div className="content">{children}</div>
        </main>
      </div>
    </MeProvider>
  );
}
