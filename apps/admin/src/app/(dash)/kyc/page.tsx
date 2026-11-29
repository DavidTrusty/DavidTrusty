'use client';
import { useState } from 'react';
import { useCan } from '@/components/me';
import { Badge, Card, Empty, ErrorState, Notice, PageHeader, ReasonDialog, RoleHint, Skeleton, StatusBadge } from '@/components/ui';
import { api, useApi } from '@/lib/client';
import { dateTime } from '@/lib/format';
import { rolesFor } from '@/lib/roles';
import type { KycSubmission } from '@/lib/types';

export default function KycPage() {
  const canReview = useCan('kyc.review');
  const { data, error, loading, reload } = useApi<{ submissions: KycSubmission[] }>('kyc');
  const [target, setTarget] = useState<{ s: KycSubmission; decision: 'approved' | 'rejected' } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const pending = data?.submissions.filter((s) => s.status === 'pending_review').length ?? 0;
  return (
    <>
      <PageHeader title="Identity verification" subtitle="Review queue for customer identity checks. Submissions awaiting review are listed first." actions={<RoleHint allowed={canReview} needs={rolesFor('kyc.review')} />} />
      <Notice tone="warn"><strong>Documents are simulated.</strong> No passport or selfie images are captured or stored in this build — only whether each step was completed. Do not treat an approval here as a real identity check.</Notice>
      {done ? <Notice tone="ok">{done}</Notice> : null}
      <Card title="Submissions" aside={data ? `${pending} awaiting review · ${data.submissions.length} shown` : undefined} flush>
        {loading ? <Skeleton rows={6} /> : null}
        {error ? <ErrorState error={error} onRetry={reload} /> : null}
        {data && data.submissions.length === 0 ? <Empty title="No submissions yet">When a customer submits identity verification in the app it appears here for review.</Empty> : null}
        {data && data.submissions.length > 0 ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Customer</th><th>Country</th><th>Status</th><th>Passport step</th><th>Selfie step</th><th>Submitted</th><th>Reviewed</th><th>Review note</th><th /></tr></thead>
              <tbody>
                {data.submissions.map((s) => (
                  <tr key={s.id}>
                    <td><span className="cell-main">{s.userName}</span> {s.simulated ? <span className="tag-sim">SIMULATED</span> : null}</td>
                    <td>{s.nationality ?? '—'}</td>
                    <td><StatusBadge status={s.status} /></td>
                    <td>{s.passportCaptured ? <Badge tone="green">Completed</Badge> : <Badge tone="slate">Missing</Badge>}</td>
                    <td>{s.selfieCaptured ? <Badge tone="green">Completed</Badge> : <Badge tone="slate">Missing</Badge>}</td>
                    <td className="num sub">{dateTime(s.submittedAt ?? s.createdAt)}</td>
                    <td className="num sub">{dateTime(s.reviewedAt)}</td>
                    <td className="sub wrap-anywhere">{s.reviewNote ?? '—'}</td>
                    <td className="right nowrap">
                      {s.status === 'pending_review' ? (
                        <span className="row gap-s" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                          <button className="btn btn-s btn-primary" disabled={!canReview} onClick={() => setTarget({ s, decision: 'approved' })}>Approve</button>
                          <button className="btn btn-s" disabled={!canReview} onClick={() => setTarget({ s, decision: 'rejected' })}>Reject</button>
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Card>
      <ReasonDialog open={!!target} danger={target?.decision === 'rejected'} label="Review note" minLength={3}
        title={target ? `${target.decision === 'approved' ? 'Approve' : 'Reject'} verification for ${target.s.userName}?` : ''}
        description={target?.decision === 'approved' ? 'The customer moves to verified payment limits and is notified.' : 'The customer stays on unverified limits and is asked to try again.'}
        confirmLabel={target?.decision === 'approved' ? 'Approve' : 'Reject'}
        onClose={() => setTarget(null)}
        onConfirm={async (note) => {
          if (!target) return;
          await api(`kyc/${target.s.id}/review`, { method: 'POST', body: { decision: target.decision, note } });
          setDone(`Verification ${target.decision} for ${target.s.userName}.`);
          reload();
        }} />
    </>
  );
}
