'use client';
import { useState } from 'react';
import { useCan } from '@/components/me';
import { Badge, Card, ErrorState, Notice, PageHeader, RoleHint, Skeleton } from '@/components/ui';
import { ApiError, api, useApi } from '@/lib/client';
import { dateTime, isIndicativeSource, validateRate } from '@/lib/format';
import { rolesFor } from '@/lib/roles';
import type { Rates } from '@/lib/types';

export default function RatesPage() {
  const canEdit = useCan('rates.edit');
  const { data, error, loading, reload } = useApi<Rates>('rates');
  const [editing, setEditing] = useState<string | null>(null);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const anyIndicative = data?.rates.some((r) => isIndicativeSource(r.source)) ?? false;

  async function save(currency: string) {
    const v = validateRate(value);
    if (v) { setErr(v); return; }
    setBusy(true); setErr(null);
    try {
      await api(`rates/${currency}`, { method: 'PUT', body: { rate: value.trim() } });
      setDone(`${currency} rate updated to ${value.trim()} per 1 USD. Applies to new quotes only.`);
      setEditing(null);
      reload();
    } catch (e) { setErr(e instanceof ApiError ? e.message : 'Update failed.'); }
    finally { setBusy(false); }
  }

  return (
    <>
      <PageHeader title="Exchange rates" subtitle="Mid-market reference rates, quoted as units of each currency per 1 USD. Customer rates add the FX markup from Fees & limits." actions={<RoleHint allowed={canEdit} needs={rolesFor('rates.edit')} />} />
      {anyIndicative ? <Notice tone="warn"><strong>Sandbox / indicative rates.</strong> Rates marked “Indicative” are fixed sandbox values or manual entries, not a live market feed. They must not be used to price real payments.</Notice> : null}
      {done ? <Notice tone="ok">{done}</Notice> : null}
      <Card title={`Rates per 1 ${data?.base ?? 'USD'}`} aside="History is append-only: saving adds a new rate row" flush>
        {loading ? <Skeleton rows={8} /> : null}
        {error ? <ErrorState error={error} onRetry={reload} /> : null}
        {data ? (
          <div className="table-wrap">
            <table className="table" data-testid="rates-table">
              <thead><tr><th>Currency</th><th className="right">Rate per 1 USD</th><th>Source</th><th>As of</th><th /></tr></thead>
              <tbody>
                {data.rates.map((r) => {
                  const isBase = r.currency === data.base;
                  const isEditing = editing === r.currency;
                  return (
                    <tr key={r.currency}>
                      <td><span className="cell-main">{r.currency}</span><div className="sub">{r.name}</div></td>
                      <td className="right num">
                        {isEditing ? (
                          <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                            <input type="text" inputMode="decimal" aria-label={`New ${r.currency} rate per 1 USD`} aria-invalid={!!err} value={value} autoFocus style={{ width: 140, textAlign: 'right' }}
                              onChange={(e) => { setValue(e.target.value); setErr(null); }} onKeyDown={(e) => { if (e.key === 'Enter') void save(r.currency); if (e.key === 'Escape') setEditing(null); }} />
                            {err ? <span className="field-error">{err}</span> : null}
                          </span>
                        ) : <span className="mono">{r.rate}</span>}
                      </td>
                      <td>{r.source} {isIndicativeSource(r.source) ? <Badge tone="amber">Indicative</Badge> : null}</td>
                      <td className="num sub">{dateTime(r.asOf)}</td>
                      <td className="right nowrap">
                        {isBase ? <span className="muted small">Base currency</span> : isEditing ? (
                          <span className="row gap-s" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                            <button className="btn btn-s btn-primary" disabled={busy} onClick={() => save(r.currency)}>{busy ? 'Saving…' : 'Save'}</button>
                            <button className="btn btn-s" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
                          </span>
                        ) : <button className="btn btn-s" disabled={!canEdit} onClick={() => { setEditing(r.currency); setValue(r.rate); setErr(null); setDone(null); }}>Edit</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </Card>
    </>
  );
}
