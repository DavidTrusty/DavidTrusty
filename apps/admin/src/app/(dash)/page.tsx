'use client';
import Link from 'next/link';
import { BarChart } from '@/components/BarChart';
import { Card, ErrorState, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { useApi } from '@/lib/client';
import { compactNumber, currencyName, fillDaily, humanize, money } from '@/lib/format';
import type { Overview } from '@/lib/types';

const STATUSES = ['succeeded', 'pending', 'failed', 'declined', 'reversed', 'refunded'] as const;

function Kpi({ label, value, sub, testId }: { label: string; value: string; sub?: React.ReactNode; testId: string }) {
  return (
    <div className="card kpi" data-testid={testId}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value" data-testid="kpi-value">{value}</div>
      {sub ? <div className="kpi-sub">{sub}</div> : null}
    </div>
  );
}

export default function OverviewPage() {
  const { data, error, loading, reload } = useApi<Overview>('overview');
  return (
    <>
      <PageHeader title="Overview" subtitle="Platform activity for this environment. Money figures come from quotes and the ledger; nothing here is editable." actions={<button className="btn" onClick={reload}>Refresh</button>} />
      {loading ? <div className="card"><Skeleton rows={8} /></div> : null}
      {error ? <div className="card"><ErrorState error={error} onRetry={reload} /></div> : null}
      {data ? <OverviewBody o={data} /> : null}
    </>
  );
}

function OverviewBody({ o }: { o: Overview }) {
  const daily = fillDaily(o.daily, 14, new Date());
  const totalPayments = STATUSES.reduce((s, k) => s + (o.payments[k] ?? 0), 0);
  const currencies = [...new Set(o.revenue.map((r) => r.currency))].sort();
  const rev = (account: string, currency: string) => o.revenue.find((r) => r.account === account && r.currency === currency)?.amountMinor ?? 0;
  const kycEntries = Object.entries(o.kyc).sort((a, b) => b[1] - a[1]);
  const kycTotal = kycEntries.reduce((s, [, n]) => s + n, 0);
  return (
    <>
      <div className="grid grid-kpi">
        <Kpi testId="kpi-users" label="Registered users" value={compactNumber(o.users.total)} sub={`${compactNumber(o.users.new7d)} new in the last 7 days`} />
        <Kpi testId="kpi-active" label="Active users (30 days)" value={compactNumber(o.users.active30d)} sub={o.users.total ? `${Math.round((o.users.active30d / o.users.total) * 100)}% of registered` : '—'} />
        <Kpi testId="kpi-volume" label="Transaction volume" value={money(o.totalVolumeUsdMinor, 'USD')} sub={`USD-equivalent · ${compactNumber(o.payments.succeeded ?? 0)} successful payments`} />
        <Kpi testId="kpi-revenue" label="Gross service-fee revenue" value={money(o.grossServiceFeeUsdEquivalentMinor, 'USD')} sub="USD-equivalent estimate · ledger detail below" />
        <Kpi testId="kpi-alerts" label="Open alerts" value={compactNumber(o.openAlerts)} sub={<Link href="/alerts">Review alerts</Link>} />
        <Kpi testId="kpi-tickets" label="Open tickets" value={compactNumber(o.openTickets)} sub={<Link href="/support">Open support</Link>} />
      </div>

      <Card title="Payment outcomes" aside={`${compactNumber(totalPayments)} payments in total`} flush testId="payment-outcomes">
        <div className="stat-row">
          {STATUSES.map((s) => (
            <Link key={s} href={`/transactions?status=${s}`} className="stat" style={{ color: 'inherit', textDecoration: 'none' }} data-testid={`count-${s}`}>
              <StatusBadge status={s} />
              <div className="stat-value">{compactNumber(o.payments[s] ?? 0)}</div>
            </Link>
          ))}
        </div>
      </Card>

      <div className="grid grid-2">
        <Card title="Successful volume per day" aside="USD-equivalent · last 14 days (UTC)" testId="chart-volume">
          <BarChart title="Successful payment volume per day, USD-equivalent, last 14 days" data={daily.map((d) => ({ key: d.day, label: d.day.slice(5), value: d.usdMinor, display: money(d.usdMinor, 'USD') }))} formatTick={(v) => money(Math.round(v), 'USD', false)} />
        </Card>
        <Card title="Payments created per day" aside="All outcomes · last 14 days (UTC)" testId="chart-count">
          <BarChart title="Payments created per day, last 14 days" data={daily.map((d) => ({ key: d.day, label: d.day.slice(5), value: d.count, display: `${d.count} payments · ${d.succeeded} succeeded` }))} formatTick={(v) => (Number.isInteger(v) ? compactNumber(v) : '')} />
        </Card>
      </div>

      <div className="grid grid-wide-3">
        <Card title="Volume by transaction currency" flush>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Currency</th><th className="right">Payments</th><th className="right">Amount</th><th className="right">In USD</th></tr></thead>
              <tbody>
                {o.volume.length === 0 ? <tr><td colSpan={4} className="muted">No successful payments yet.</td></tr> : null}
                {o.volume.map((v) => (
                  <tr key={v.currency}>
                    <td><span className="cell-main" title={currencyName(v.currency)}>{v.currency}</span></td>
                    <td className="right num">{compactNumber(v.count)}</td>
                    <td className="right num">{money(v.amountMinor, v.currency, false)}</td>
                    <td className="right num">{money(v.usdEquivalentMinor, 'USD', false)}</td>
                  </tr>
                ))}
                {o.volume.length > 0 ? <tr className="total"><td>Total</td><td className="right num">{compactNumber(o.volume.reduce((s, v) => s + v.count, 0))}</td><td /><td className="right num">{money(o.totalVolumeUsdMinor, 'USD', false)}</td></tr> : null}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Revenue by charge currency" aside="From the ledger, net of refunds" flush testId="revenue-ledger">
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Currency</th><th className="right">Service fees</th><th className="right">FX markup</th></tr></thead>
              <tbody>
                {currencies.length === 0 ? <tr><td colSpan={3} className="muted">No revenue recorded yet.</td></tr> : null}
                {currencies.map((c) => (
                  <tr key={c}>
                    <td><span className="cell-main">{c}</span></td>
                    <td className="right num">{money(rev('service_fee_revenue', c), c, false)}</td>
                    <td className="right num">{money(rev('fx_markup_revenue', c), c, false)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Identity verification status" aside={<Link href="/kyc">Open queue</Link>} testId="kyc-breakdown">
          {kycEntries.length === 0 ? <p className="muted">No users yet.</p> : null}
          {kycEntries.map(([status, n]) => (
            <div className="meter-row" key={status}>
              <span>{humanize(status)}</span>
              <span className="num"><strong>{compactNumber(n)}</strong> <span className="muted">· {kycTotal ? Math.round((n / kycTotal) * 100) : 0}%</span></span>
              <div className="meter" aria-hidden="true"><span style={{ width: `${kycTotal ? (n / kycTotal) * 100 : 0}%` }} /></div>
            </div>
          ))}
        </Card>
      </div>
    </>
  );
}
