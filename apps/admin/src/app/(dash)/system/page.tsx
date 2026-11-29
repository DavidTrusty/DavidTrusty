'use client';
import { useState } from 'react';
import { useCan, useMe } from '@/components/me';
import { Badge, Card, ErrorState, Notice, PageHeader, RoleHint, Skeleton, StatusBadge } from '@/components/ui';
import { ApiError, api, useApi } from '@/lib/client';
import { compactNumber, dateTime, duration, humanize } from '@/lib/format';
import { rolesFor } from '@/lib/roles';
import type { ReconRun, SystemInfo } from '@/lib/types';

function reconIssues(r: ReconRun): number {
  const s = r.summary ?? {};
  return (s.unbalancedLedgerGroups ?? 0) + (s.paymentsWithLedgerMismatch?.length ?? 0) + (s.errors?.length ?? 0);
}

export default function SystemPage() {
  const me = useMe();
  const canRun = useCan('reconciliation.run');
  const sys = useApi<SystemInfo>('system');
  const recon = useApi<{ runs: ReconRun[] }>('reconciliation');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  async function run() {
    setBusy(true); setMsg(null);
    try {
      const r = await api<NonNullable<ReconRun['summary']>>('reconciliation/run', { method: 'POST' });
      setMsg({ tone: 'ok', text: `Reconciliation finished: ${r.examined ?? 0} examined, ${r.resolved ?? 0} resolved, ${r.stillPending ?? 0} still pending, ${r.unbalancedLedgerGroups ?? 0} unbalanced ledger groups.` });
      sys.reload(); recon.reload();
    } catch (e) { setMsg({ tone: 'error', text: e instanceof ApiError ? e.message : 'Reconciliation failed.' }); }
    finally { setBusy(false); }
  }

  const s = sys.data;
  const last = s?.lastReconciliation ?? null;
  return (
    <>
      <PageHeader title="System" subtitle="Service health, banking-provider integrations and reconciliation for this environment." actions={<button className="btn" onClick={() => { sys.reload(); recon.reload(); }}>Refresh</button>} />
      <Notice tone="info">
        This dashboard instance is connected to exactly <strong>one API</strong>, which serves <strong>one environment</strong> ({me.environment.toUpperCase()}) from <strong>one database</strong>. Environments never share data. To view another environment, an operator runs a separate dashboard instance with a different <span className="mono">API_BASE_URL</span>.
      </Notice>
      {sys.loading ? <div className="card"><Skeleton rows={8} /></div> : null}
      {sys.error ? <div className="card"><ErrorState error={sys.error} onRetry={sys.reload} /></div> : null}
      {s ? (
        <>
          <div className="grid grid-kpi" data-testid="system-health">
            <div className="card kpi"><div className="kpi-label">Environment</div><div className="kpi-value" style={{ fontSize: 20 }}>{s.environment.toUpperCase()}</div><div className="kpi-sub">{s.simulated ? 'Simulated providers' : 'Provider systems'}</div></div>
            <div className="card kpi"><div className="kpi-label">Production payments</div><div className="kpi-value" style={{ fontSize: 20 }} data-testid="production-indicator">{s.productionEnabled ? <Badge tone="red">ENABLED</Badge> : <Badge tone="slate">DISABLED</Badge>}</div><div className="kpi-sub">{s.productionEnabled ? 'Real money can move' : 'No real money can move'}</div></div>
            <div className="card kpi"><div className="kpi-label">Database</div><div className="kpi-value" style={{ fontSize: 20 }}><StatusBadge status={s.database.status} /></div><div className="kpi-sub">{s.database.latencyMs} ms round trip</div></div>
            <div className="card kpi"><div className="kpi-label">API uptime</div><div className="kpi-value">{duration(s.uptimeSeconds)}</div><div className="kpi-sub">since last restart</div></div>
            <div className="card kpi"><div className="kpi-label">Pending payments</div><div className="kpi-value">{compactNumber(s.pendingPayments.count)}</div><div className="kpi-sub">{s.pendingPayments.oldest ? `oldest ${dateTime(s.pendingPayments.oldest)}` : 'none waiting'}</div></div>
            <div className="card kpi"><div className="kpi-label">Webhooks (24 h)</div><div className="kpi-value">{compactNumber(s.webhooks.received24h)}</div><div className="kpi-sub">received from providers</div></div>
          </div>

          <Card title="Banking provider status" aside={s.simulated ? <span className="tag-sim">SIMULATED</span> : undefined} flush testId="providers">
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Capability</th><th>Provider</th><th>Mode</th><th>Status</th><th>Note</th></tr></thead>
                <tbody>
                  {s.providers.map((p) => (
                    <tr key={p.capability}>
                      <td className="cell-main">{p.capability}</td>
                      <td className="mono">{p.provider}</td>
                      <td><Badge tone={p.mode === 'simulated' ? 'amber' : p.mode === 'sandbox' ? 'blue' : 'red'}>{humanize(p.mode)}</Badge></td>
                      <td><StatusBadge status={p.status} /></td>
                      <td className="sub">{p.note ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="Reconciliation" aside={<><RoleHint allowed={canRun} needs={rolesFor('reconciliation.run')} /><button className="btn btn-primary btn-s" disabled={!canRun || busy} onClick={run} data-testid="run-reconciliation">{busy ? 'Running…' : 'Run reconciliation'}</button></>} flush testId="reconciliation">
            <div className="card-body" style={{ borderBottom: '1px solid var(--border)' }}>
              {msg ? <div style={{ marginBottom: 12 }}><Notice tone={msg.tone}>{msg.text}</Notice></div> : null}
              {last ? (
                <p>Last run <strong>#{last.id}</strong> finished {dateTime(last.finishedAt ?? last.startedAt)} (triggered by <span className="mono">{last.triggeredBy}</span>) — {reconIssues(last) === 0 ? <Badge tone="green">No discrepancies</Badge> : <Badge tone="red">{reconIssues(last)} issue(s)</Badge>}</p>
              ) : <p className="muted">Reconciliation has not run yet.</p>}
              <p className="muted small" style={{ marginTop: 6 }}>Reconciliation asks providers about pending payments and verifies that every ledger group balances. It never edits ledger entries.</p>
            </div>
            {recon.loading ? <Skeleton rows={4} /> : null}
            {recon.error ? <ErrorState error={recon.error} onRetry={recon.reload} /> : null}
            {recon.data ? (
              <div className="table-wrap" style={{ maxHeight: 360, overflowY: 'auto' }}>
                <table className="table">
                  <thead><tr><th>Run</th><th>Started</th><th>Triggered by</th><th className="right">Examined</th><th className="right">Resolved</th><th className="right">Still pending</th><th className="right">Unbalanced groups</th><th className="right">Ledger mismatches</th><th className="right">Errors</th></tr></thead>
                  <tbody>
                    {recon.data.runs.length === 0 ? <tr><td colSpan={9} className="muted">No runs recorded.</td></tr> : null}
                    {recon.data.runs.map((r) => (
                      <tr key={r.id}>
                        <td className="num">#{r.id}</td>
                        <td className="num sub">{dateTime(r.startedAt)}</td>
                        <td className="mono">{r.triggeredBy.startsWith('admin:') ? 'admin' : r.triggeredBy}</td>
                        <td className="right num">{r.summary?.examined ?? '—'}</td>
                        <td className="right num">{r.summary?.resolved ?? '—'}</td>
                        <td className="right num">{r.summary?.stillPending ?? '—'}</td>
                        <td className="right num">{r.summary?.unbalancedLedgerGroups ?? '—'}</td>
                        <td className="right num">{r.summary?.paymentsWithLedgerMismatch?.length ?? '—'}</td>
                        <td className="right num">{r.summary?.errors?.length ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </Card>
        </>
      ) : null}
    </>
  );
}
