'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useCan } from '@/components/me';
import { Badge, Card, Empty, ErrorState, Notice, PageHeader, ReasonDialog, RoleHint, Skeleton, StatusBadge } from '@/components/ui';
import { api, useApi } from '@/lib/client';
import { dateTime, humanize, statusTone } from '@/lib/format';
import { rolesFor } from '@/lib/roles';
import type { Alert } from '@/lib/types';

type Next = 'reviewing' | 'resolved' | 'dismissed';
const VERB: Record<Next, string> = { reviewing: 'Mark as reviewing', resolved: 'Resolve', dismissed: 'Dismiss' };

export default function AlertsPage() {
  const canEdit = useCan('alert.update');
  const { data, error, loading, reload } = useApi<{ alerts: Alert[] }>('alerts');
  const [target, setTarget] = useState<{ a: Alert; status: Next } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const open = data?.alerts.filter((a) => a.status === 'open' || a.status === 'reviewing').length ?? 0;
  return (
    <>
      <PageHeader title="Alerts" subtitle="Suspicious-activity alerts raised by the risk rules (velocity, duplicates, limits). Open alerts are listed first." actions={<RoleHint allowed={canEdit} needs={rolesFor('alert.update')} />} />
      {done ? <Notice tone="ok">{done}</Notice> : null}
      <Card title="Risk alerts" aside={data ? `${open} open · ${data.alerts.length} shown` : undefined} flush>
        {loading ? <Skeleton rows={6} /> : null}
        {error ? <ErrorState error={error} onRetry={reload} /> : null}
        {data && data.alerts.length === 0 ? <Empty title="No alerts">Nothing has tripped the risk rules. New alerts appear here automatically.</Empty> : null}
        {data && data.alerts.length > 0 ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Severity</th><th>Type</th><th>Customer</th><th>Detail</th><th>Status</th><th>Raised</th><th>Note</th><th /></tr></thead>
              <tbody>
                {data.alerts.map((a) => {
                  const active = a.status === 'open' || a.status === 'reviewing';
                  return (
                    <tr key={a.id}>
                      <td><Badge tone={statusTone(a.severity)}>{humanize(a.severity)}</Badge></td>
                      <td><span className="cell-main">{humanize(a.type)}</span>{a.paymentId ? <div className="sub"><Link href={`/transactions/${a.paymentId}`}>View payment</Link></div> : null}</td>
                      <td>{a.userName ?? '—'}</td>
                      <td style={{ minWidth: 220, maxWidth: 360 }}>{a.detail && Object.keys(a.detail as object).length ? <pre className="code-block" style={{ margin: 0 }}>{JSON.stringify(a.detail, null, 1)}</pre> : '—'}</td>
                      <td><StatusBadge status={a.status} /></td>
                      <td className="num sub">{dateTime(a.createdAt)}</td>
                      <td className="sub wrap-anywhere">{a.resolutionNote ?? '—'}</td>
                      <td className="right">
                        {active ? (
                          <span className="row gap-s" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                            {a.status === 'open' ? <button className="btn btn-s" disabled={!canEdit} onClick={() => setTarget({ a, status: 'reviewing' })}>Reviewing</button> : null}
                            <button className="btn btn-s btn-primary" disabled={!canEdit} onClick={() => setTarget({ a, status: 'resolved' })}>Resolve</button>
                            <button className="btn btn-s" disabled={!canEdit} onClick={() => setTarget({ a, status: 'dismissed' })}>Dismiss</button>
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </Card>
      <ReasonDialog open={!!target} optional label="Note" title={target ? `${VERB[target.status]}: ${humanize(target.a.type)}?` : ''} confirmLabel={target ? VERB[target.status] : ''}
        description="The alert status changes and the note is stored with it. This does not change any payment."
        onClose={() => setTarget(null)}
        onConfirm={async (note) => {
          if (!target) return;
          await api(`alerts/${target.a.id}`, { method: 'PATCH', body: note ? { status: target.status, note } : { status: target.status } });
          setDone(`Alert marked ${target.status}.`);
          reload();
        }} />
    </>
  );
}
