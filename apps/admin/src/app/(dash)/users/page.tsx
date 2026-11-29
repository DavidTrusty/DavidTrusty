'use client';
import { useState } from 'react';
import { useCan } from '@/components/me';
import { Badge, Card, Empty, ErrorState, Notice, PageHeader, Pagination, ReasonDialog, RoleHint, Skeleton, StatusBadge } from '@/components/ui';
import { api, qs, useApi, useDebounced } from '@/lib/client';
import { dateOnly, dateTime, humanize } from '@/lib/format';
import { rolesFor } from '@/lib/roles';
import type { UserRow } from '@/lib/types';

const KYC = ['not_started', 'in_progress', 'pending_review', 'approved', 'rejected'];
const LIMIT = 25;

export default function UsersPage() {
  const canEdit = useCan('user.setStatus');
  const [q, setQ] = useState('');
  const [kyc, setKyc] = useState('');
  const [offset, setOffset] = useState(0);
  const [target, setTarget] = useState<{ user: UserRow; status: 'active' | 'suspended' } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const dq = useDebounced(q.trim());
  const { data, error, loading, reload } = useApi<{ total: number; users: UserRow[] }>(`users${qs({ q: dq, kyc, limit: LIMIT, offset })}`);
  return (
    <>
      <PageHeader title="Users" subtitle="Registered customers. Contact details are masked by the API in list views." actions={<RoleHint allowed={canEdit} needs={rolesFor('user.setStatus')} />} />
      {done ? <Notice tone="ok">{done}</Notice> : null}
      <Card flush>
        <div className="toolbar">
          <input type="search" placeholder="Search name or email" aria-label="Search users" value={q} maxLength={80} onChange={(e) => { setQ(e.target.value); setOffset(0); }} />
          <select aria-label="Filter by identity verification status" value={kyc} onChange={(e) => { setKyc(e.target.value); setOffset(0); }}>
            <option value="">All verification statuses</option>
            {KYC.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
          </select>
        </div>
        {loading ? <Skeleton rows={6} /> : null}
        {error ? <ErrorState error={error} onRetry={reload} /> : null}
        {data && data.users.length === 0 ? <Empty title="No users match">Try a different search or filter.</Empty> : null}
        {data && data.users.length > 0 ? (
          <div className="table-wrap">
            <table className="table" data-testid="users-table">
              <thead><tr><th>Name</th><th>Contact (masked)</th><th>Country</th><th>Home currency</th><th>Verification</th><th>Account</th><th className="right">Payments</th><th className="right">Cards</th><th>Joined</th><th>Last active</th><th /></tr></thead>
              <tbody>
                {data.users.map((u) => (
                  <tr key={u.id}>
                    <td><span className="cell-main">{u.fullName}</span>{u.isDemoAccount ? <div className="sub">Demo account</div> : null}</td>
                    <td className="mono">{u.email ?? '—'}{u.phone ? <div>{u.phone}</div> : null}</td>
                    <td>{u.nationality ?? '—'}</td>
                    <td>{u.homeCurrency}</td>
                    <td><StatusBadge status={u.kycStatus} /></td>
                    <td><div className="row gap-s"><StatusBadge status={u.status} />{u.locked ? <Badge tone="amber">Locked</Badge> : null}</div></td>
                    <td className="right num">{u.payments}</td>
                    <td className="right num">{u.cards}</td>
                    <td className="num sub">{dateOnly(u.createdAt)}</td>
                    <td className="num sub">{u.lastActiveAt ? dateTime(u.lastActiveAt) : 'Never'}</td>
                    <td className="right">
                      {u.status === 'suspended'
                        ? <button className="btn btn-s" disabled={!canEdit} onClick={() => setTarget({ user: u, status: 'active' })}>Reactivate</button>
                        : <button className="btn btn-s" disabled={!canEdit} onClick={() => setTarget({ user: u, status: 'suspended' })}>Suspend</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {data ? <Pagination offset={offset} limit={LIMIT} total={data.total} count={data.users.length} onChange={setOffset} /> : null}
      </Card>
      <ReasonDialog open={!!target} danger={target?.status === 'suspended'}
        title={target?.status === 'suspended' ? `Suspend ${target.user.fullName}?` : `Reactivate ${target?.user.fullName ?? ''}?`}
        description={target?.status === 'suspended' ? 'The customer is signed out of all devices and cannot make payments until reactivated.' : 'The customer will be able to sign in and pay again.'}
        confirmLabel={target?.status === 'suspended' ? 'Suspend user' : 'Reactivate user'}
        onClose={() => setTarget(null)}
        onConfirm={async (reason) => {
          if (!target) return;
          await api(`users/${target.user.id}/status`, { method: 'POST', body: { status: target.status, reason } });
          setDone(`${target.user.fullName} is now ${target.status}.`);
          reload();
        }} />
    </>
  );
}
