'use client';
import { useState } from 'react';
import { Card, Empty, ErrorState, PageHeader, Pagination, Skeleton } from '@/components/ui';
import { qs, useApi, useDebounced } from '@/lib/client';
import { dateTime } from '@/lib/format';
import type { AuditLog } from '@/lib/types';

const LIMIT = 50;

export default function AuditPage() {
  const [action, setAction] = useState('');
  const [offset, setOffset] = useState(0);
  const da = useDebounced(action.trim());
  const { data, error, loading, reload } = useApi<{ logs: AuditLog[] }>(`audit-logs${qs({ action: da, limit: LIMIT, offset })}`);
  return (
    <>
      <PageHeader title="Audit log" subtitle="Immutable record of sign-ins and administrative actions. Sensitive values are redacted by the API before they are stored." />
      <Card flush>
        <div className="toolbar">
          <input type="search" placeholder="Filter by action, e.g. settings, kyc, admin.login" aria-label="Filter by action" value={action} maxLength={60} onChange={(e) => { setAction(e.target.value); setOffset(0); }} />
        </div>
        {loading ? <Skeleton rows={8} /> : null}
        {error ? <ErrorState error={error} onRetry={reload} forbiddenHint="The audit log requires the compliance role (or admin). Ask an administrator if you need access." /> : null}
        {data && data.logs.length === 0 ? <Empty title="No audit entries match">{offset > 0 ? 'There are no more entries.' : 'Try a different action filter.'}</Empty> : null}
        {data && data.logs.length > 0 ? (
          <div className="table-wrap">
            <table className="table" data-testid="audit-table">
              <thead><tr><th>#</th><th>Time</th><th>Action</th><th>Actor</th><th>Target</th><th>IP</th><th>Detail (redacted)</th></tr></thead>
              <tbody>
                {data.logs.map((l) => {
                  const hasDetail = l.detail && typeof l.detail === 'object' && Object.keys(l.detail as object).length > 0;
                  return (
                    <tr key={l.id}>
                      <td className="num sub">{l.id}</td>
                      <td className="num sub">{dateTime(l.at)}</td>
                      <td className="mono cell-main nowrap">{l.action}</td>
                      <td>{l.actorType}{l.actorId ? <div className="sub mono" title={l.actorId}>{l.actorId.slice(0, 8)}…</div> : null}</td>
                      <td>{l.targetType ?? '—'}{l.targetId ? <div className="sub mono" title={l.targetId}>{l.targetId.length > 12 ? `${l.targetId.slice(0, 8)}…` : l.targetId}</div> : null}</td>
                      <td className="mono sub">{l.ip ?? '—'}</td>
                      <td style={{ minWidth: 240, maxWidth: 420 }}>{hasDetail ? <pre className="code-block" style={{ margin: 0 }}>{JSON.stringify(l.detail, null, 1)}</pre> : <span className="muted">—</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
        {data ? <Pagination offset={offset} limit={LIMIT} count={data.logs.length} onChange={setOffset} /> : null}
      </Card>
    </>
  );
}
