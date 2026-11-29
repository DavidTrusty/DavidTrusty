'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Card, Empty, ErrorState, PageHeader, Pagination, SimTag, Skeleton, StatusBadge } from '@/components/ui';
import { qs, useApi, useDebounced } from '@/lib/client';
import { dateTime, humanize, money } from '@/lib/format';
import type { PaymentList } from '@/lib/types';

const STATUSES = ['pending', 'succeeded', 'failed', 'declined', 'reversed', 'refunded'];
const LIMIT = 25;

export default function TransactionsPage() {
  return <Suspense fallback={<div className="card"><Skeleton /></div>}><Transactions /></Suspense>;
}

function Transactions() {
  const router = useRouter();
  const sp = useSearchParams();
  const initialStatus = sp.get('status') ?? '';
  const [q, setQ] = useState('');
  const [status, setStatus] = useState(STATUSES.includes(initialStatus) ? initialStatus : '');
  const [offset, setOffset] = useState(0);
  const dq = useDebounced(q.trim());
  const { data, error, loading, refreshing, reload } = useApi<PaymentList>(`payments${qs({ q: dq, status, limit: LIMIT, offset })}`);
  return (
    <>
      <PageHeader title="Transactions" subtitle="Every payment attempt. Records are read-only: amounts, statuses and ledger entries cannot be edited here." />
      <Card flush>
        <div className="toolbar">
          <input type="search" placeholder="Search reference, merchant or customer" aria-label="Search transactions" value={q} maxLength={80} onChange={(e) => { setQ(e.target.value); setOffset(0); }} />
          <select aria-label="Filter by status" value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0); }}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
          </select>
          {refreshing ? <span className="muted small">Updating…</span> : null}
        </div>
        {loading ? <Skeleton rows={8} /> : null}
        {error ? <ErrorState error={error} onRetry={reload} /> : null}
        {data && data.payments.length === 0 ? <Empty title="No transactions match">Try a different search term or clear the status filter.</Empty> : null}
        {data && data.payments.length > 0 ? (
          <div className="table-wrap">
            <table className="table" data-testid="transactions-table">
              <thead><tr><th>Reference</th><th>Created</th><th>Customer</th><th>Merchant</th><th className="right">Amount</th><th className="right">Charged</th><th>Status</th></tr></thead>
              <tbody>
                {data.payments.map((p) => (
                  <tr key={p.id} className="clickable" data-status={p.status} tabIndex={0} role="link" aria-label={`Open payment ${p.reference}`}
                    onClick={() => router.push(`/transactions/${p.id}`)} onKeyDown={(e) => { if (e.key === 'Enter') router.push(`/transactions/${p.id}`); }}>
                    <td className="nowrap"><span className="mono cell-main">{p.reference}</span> {p.simulated ? <SimTag /> : null}</td>
                    <td className="num sub">{dateTime(p.createdAt)}</td>
                    <td>{p.userName ?? '—'}</td>
                    <td>{p.recipient.name ?? '—'}<div className="sub">{[p.recipient.city, humanize(p.category)].filter(Boolean).join(' · ')}</div></td>
                    <td className="right num">{money(p.transactionAmountMinor, p.transactionCurrency)}</td>
                    <td className="right num">{money(p.totalChargeMinor, p.homeCurrency)}{!p.charged ? <div className="sub">not charged</div> : null}</td>
                    <td><StatusBadge status={p.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {data ? <Pagination offset={offset} limit={LIMIT} total={data.total} count={data.payments.length} onChange={setOffset} /> : null}
      </Card>
    </>
  );
}
