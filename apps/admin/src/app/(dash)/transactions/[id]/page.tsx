'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { useCan } from '@/components/me';
import { Card, Dialog, ErrorState, KV, Notice, ReasonDialog, SimTag, Skeleton, StatusBadge } from '@/components/ui';
import { api, useApi } from '@/lib/client';
import { bpsToPercent, dateTime, humanize, money } from '@/lib/format';
import { rolesFor } from '@/lib/roles';
import type { PaymentDetail } from '@/lib/types';

export default function PaymentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, loading, reload } = useApi<PaymentDetail>(`payments/${id}`);
  return (
    <>
      <div className="crumb"><Link href="/transactions">← Transactions</Link></div>
      {loading ? <div className="card"><Skeleton rows={10} /></div> : null}
      {error ? <div className="card"><ErrorState error={error} onRetry={reload} /></div> : null}
      {data ? <Detail d={data} reload={reload} /> : null}
    </>
  );
}

function Detail({ d, reload }: { d: PaymentDetail; reload: () => void }) {
  const p = d.payment;
  const canInquire = useCan('payment.statusInquiry');
  const canRefund = useCan('payment.refund');
  const [inquiryOpen, setInquiryOpen] = useState(false);
  const [refundOpen, setRefundOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const refundable = p.status === 'succeeded';

  async function inquire() {
    setBusy(true); setMsg(null);
    try {
      const r = await api<{ payment: { status: string; state: string } }>(`payments/${p.id}/status-inquiry`, { method: 'POST' });
      setMsg({ tone: 'ok', text: `Provider status inquiry completed. The payment is ${humanize(r.payment.status).toLowerCase()} (state: ${r.payment.state}).` });
      reload();
    } catch (e) {
      setMsg({ tone: 'error', text: e instanceof Error ? e.message : 'Status inquiry failed.' });
    } finally { setBusy(false); setInquiryOpen(false); }
  }

  // Ledger: group rows by entry group and check that each group balances per currency.
  const groups: { id: string; rows: PaymentDetail['ledger']; debit: number; credit: number; currency: string }[] = [];
  for (const l of d.ledger) {
    let g = groups.find((x) => x.id === l.group);
    if (!g) { g = { id: l.group, rows: [], debit: 0, credit: 0, currency: l.currency }; groups.push(g); }
    g.rows.push(l);
    if (l.direction === 'debit') g.debit += Number(l.amountMinor); else g.credit += Number(l.amountMinor);
  }
  const refs = Object.entries(p.providerRefs) as [string, string | null][];

  return (
    <>
      <header className="page-header">
        <div>
          <div className="row gap-s">
            <h1 className="mono" style={{ fontSize: 20 }} data-testid="payment-reference">{p.reference}</h1>
            <StatusBadge status={p.status} />
            {p.simulated ? <SimTag /> : null}
          </div>
          <p className="muted">Created {dateTime(p.createdAt)} · state <span className="mono">{p.state}</span> · environment <span className="mono">{p.environment}</span></p>
        </div>
        <div className="page-actions" data-testid="payment-actions">
          <button className="btn" disabled={!canInquire || busy} title={canInquire ? 'Ask the provider for the true status' : `Requires ${rolesFor('payment.statusInquiry')} role`} onClick={() => setInquiryOpen(true)} data-testid="action-status-inquiry">Status inquiry</button>
          <button className="btn btn-danger" disabled={!canRefund || !refundable || busy} title={!canRefund ? 'Requires admin role' : refundable ? 'Refund the full charge to the card' : 'Only succeeded payments can be refunded'} onClick={() => setRefundOpen(true)} data-testid="action-refund">Refund</button>
        </div>
      </header>

      {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
      {!canInquire || !canRefund ? <p className="muted small">Some actions are unavailable for your role (status inquiry: {rolesFor('payment.statusInquiry')}; refund: admin).</p> : null}
      {p.declineReason || p.failureCode ? (
        <Notice tone="warn">{p.declineReason ? <>Declined: <strong>{humanize(p.declineReason)}</strong>. </> : null}{p.failureCode ? <>Failure <span className="mono">{p.failureCode}</span>{p.failureMessage ? ` — ${p.failureMessage}` : ''}</> : null}</Notice>
      ) : null}

      <div className="grid grid-3">
        <Card title="Summary" testId="payment-summary">
          <KV rows={[
            ['Merchant amount', <strong key="a" data-testid="amount-readonly">{money(p.transactionAmountMinor, p.transactionCurrency)}</strong>],
            ['Customer charged', p.charged ? money(p.totalChargeMinor, p.homeCurrency) : `Not charged (quoted ${money(p.totalChargeMinor, p.homeCurrency)})`],
            ['Merchant', p.recipient.name],
            ['City', p.recipient.city],
            ['Bakong account', <span key="b" className="mono">{p.recipient.bakongAccountId ?? '—'}</span>],
            ['Institution', p.recipient.institution],
            ['Recipient check', humanize(p.recipient.verification)],
            ['Category', humanize(p.category)],
            ['Bill number', p.billNumber],
            ['Completed', dateTime(p.completedAt)],
          ]} />
        </Card>
        <Card title="Customer">
          <KV rows={[
            ['Name', d.user.fullName],
            ['Nationality', d.user.nationality],
            ['Identity verification', <StatusBadge key="k" status={d.user.kycStatus} />],
            ['Card', p.card.last4 ? `${humanize(p.card.network)} ${humanize(p.card.funding).toLowerCase()} ···· ${p.card.last4}` : '—'],
            ['Authentication', humanize(p.authMethod)],
            ['User ID', <span key="u" className="mono">{d.user.id}</span>],
          ]} />
          {p.scenario ? <p className="muted small" style={{ marginTop: 10 }}>Test-lab scenario: <span className="mono">{p.scenario}</span></p> : null}
        </Card>
        <Card title="FX & fee breakdown" testId="fx-breakdown">
          <KV rows={[
            ['Merchant amount', money(p.transactionAmountMinor, p.transactionCurrency)],
            ['Mid-market rate', <span key="m" className="mono">1 {p.transactionCurrency} = {p.midRate} {p.homeCurrency}</span>],
            ['Customer rate', <span key="c" className="mono">1 {p.transactionCurrency} = {p.customerRate} {p.homeCurrency}</span>],
            [`FX markup (${bpsToPercent(p.fxMarkupBps)})`, money(p.fxMarkupMinor, p.homeCurrency)],
            ['Converted amount', money(p.convertedAmountMinor, p.homeCurrency)],
            [`Service fee (${bpsToPercent(p.serviceFeeBps)})`, money(p.serviceFeeMinor, p.homeCurrency)],
          ]} />
          <dl className="kv"><div className="kv-row total"><dt>Total charge</dt><dd>{money(p.totalChargeMinor, p.homeCurrency)}</dd></div></dl>
          <p className="muted small" style={{ marginTop: 10 }}>Rate source: {p.rateSource ?? '—'} · as of {dateTime(p.rateTimestamp)}. The converted amount includes the FX markup.</p>
        </Card>
      </div>

        <Card title="Ledger entries" aside={<span className="tag-lock" data-testid="ledger-append-only">🔒 Append-only — cannot be edited</span>} flush testId="ledger">
          {d.ledger.length === 0 ? <div className="state"><p className="muted">No ledger entries: no money movement was recorded for this payment.</p></div> : (
            <div className="table-wrap">
              <table className="table" data-testid="ledger-table">
                <thead><tr><th>#</th><th>Kind</th><th>Account</th><th className="right">Debit</th><th className="right">Credit</th><th>Memo</th><th>Recorded</th></tr></thead>
                <tbody>
                  {groups.map((g) => [
                    ...g.rows.map((l, i) => (
                      <tr key={String(l.id)} className={i === 0 ? 'group-start' : undefined} data-testid="ledger-row">
                        <td className="num sub">{String(l.id)}</td>
                        <td>{humanize(l.kind)}</td>
                        <td className="mono">{l.account}</td>
                        <td className="right num">{l.direction === 'debit' ? money(l.amountMinor, l.currency) : ''}</td>
                        <td className="right num">{l.direction === 'credit' ? money(l.amountMinor, l.currency) : ''}</td>
                        <td className="sub">{l.memo ?? ''}</td>
                        <td className="num sub">{dateTime(l.at)}</td>
                      </tr>
                    )),
                    <tr key={`${g.id}-total`} className="total">
                      <td colSpan={3}>Group <span className="mono">{g.id.slice(0, 8)}</span> · {g.debit === g.credit ? <span style={{ color: 'var(--green-fg)' }}>balanced</span> : <span style={{ color: 'var(--danger)' }}>NOT balanced</span>}</td>
                      <td className="right num">{money(g.debit, g.currency)}</td>
                      <td className="right num">{money(g.credit, g.currency)}</td>
                      <td colSpan={2} />
                    </tr>,
                  ])}
                </tbody>
              </table>
            </div>
          )}
        </Card>

      <div className="grid grid-2" style={{ alignItems: 'start' }}>
          <Card title="State timeline" aside={`${d.events.length} events`} testId="timeline">
            {d.events.length === 0 ? <p className="muted">No events recorded.</p> : (
              <ol className="timeline">
                {d.events.map((e) => {
                  const detail = e.detail && typeof e.detail === 'object' && Object.keys(e.detail as object).length > 0 ? JSON.stringify(e.detail, null, 1) : null;
                  return (
                    <li key={String(e.id)} data-testid="timeline-event">
                      <div className="tl-head"><span className="mono">{e.from ?? '∅'}</span><span className="tl-arrow" aria-label="to">→</span><span className="mono">{e.to}</span></div>
                      <div className="tl-meta">by <span className="mono">{e.actor}</span> · {dateTime(e.at)}</div>
                      {detail ? <pre className="code-block">{detail}</pre> : null}
                    </li>
                  );
                })}
              </ol>
            )}
          </Card>
          <Card title="Provider references" testId="provider-refs">
            <KV rows={refs.map(([k, v]) => [humanize(k), v ? <span key={k} className="mono">{v}</span> : '—'])} />
            {p.simulated ? <p className="muted small" style={{ marginTop: 10 }}>References are generated by the simulator; no card issuer or bank was contacted.</p> : null}
          </Card>
      </div>

      <Dialog open={inquiryOpen} title="Run a status inquiry?" onClose={() => { if (!busy) setInquiryOpen(false); }}
        footer={<><button className="btn" onClick={() => setInquiryOpen(false)} disabled={busy}>Cancel</button><button className="btn btn-primary" onClick={inquire} disabled={busy} data-testid="confirm-inquiry">{busy ? 'Asking provider…' : 'Ask provider'}</button></>}>
        <p className="dialog-desc">The payment engine will ask the provider for the true status of <span className="mono">{p.reference}</span> and apply whatever the provider reports. You cannot choose the outcome. The inquiry is recorded in the audit log.</p>
      </Dialog>
      <ReasonDialog open={refundOpen} danger title={`Refund ${money(p.totalChargeMinor, p.homeCurrency)}?`} confirmLabel="Refund payment" label="Reason for refund"
        description={<>This refunds the full charge for <span className="mono">{p.reference}</span> through the payment engine and appends reversing ledger entries. It cannot be undone.{p.simulated ? ' (Simulated: no real money moves.)' : ''}</>}
        onClose={() => setRefundOpen(false)}
        onConfirm={async (reason) => { await api(`payments/${p.id}/refund`, { method: 'POST', body: { reason } }); setMsg({ tone: 'ok', text: 'Refund submitted.' }); reload(); }} />
    </>
  );
}
