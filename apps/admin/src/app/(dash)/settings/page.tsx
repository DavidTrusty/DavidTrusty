'use client';
import { useState } from 'react';
import { useCan } from '@/components/me';
import { Card, ErrorState, Notice, PageHeader, RoleHint, Skeleton } from '@/components/ui';
import { ApiError, api, useApi } from '@/lib/client';
import { bpsToPercent, duration, money, validateInt } from '@/lib/format';
import { rolesFor } from '@/lib/roles';
import type { Settings } from '@/lib/types';

type Unit = 'bps' | 'usd' | 'count' | 'minutes' | 'seconds';
interface FieldDef { key: string; label: string; help: string; unit: Unit; min: number; max: number }

// Ranges mirror FeeSettings / LimitSettings in apps/api/src/lib/settings.ts; the API validates again.
const FEE_FIELDS: FieldDef[] = [
  { key: 'serviceFeeBps', label: 'Service fee', help: 'Basis points of the converted amount (100 bps = 1%).', unit: 'bps', min: 0, max: 1000 },
  { key: 'serviceFeeFixedUsdMinor', label: 'Fixed service fee', help: 'US cents per payment, converted to the customer’s currency at the mid rate.', unit: 'usd', min: 0, max: 1000 },
  { key: 'fxMarkupBps', label: 'FX markup', help: 'Basis points added over the mid-market reference rate.', unit: 'bps', min: 0, max: 1000 },
];
const LIMIT_FIELDS: FieldDef[] = [
  { key: 'perTransactionMaxUsdMinor', label: 'Per-transaction maximum (verified)', help: 'US cents, USD-equivalent.', unit: 'usd', min: 100, max: 1_000_000 },
  { key: 'dailyMaxUsdMinor', label: 'Daily maximum (verified)', help: 'US cents, USD-equivalent per customer per day.', unit: 'usd', min: 100, max: 5_000_000 },
  { key: 'unverifiedPerTransactionMaxUsdMinor', label: 'Per-transaction maximum (unverified)', help: 'US cents. Applies until identity verification is approved.', unit: 'usd', min: 100, max: 1_000_000 },
  { key: 'unverifiedDailyMaxUsdMinor', label: 'Daily maximum (unverified)', help: 'US cents per customer per day.', unit: 'usd', min: 100, max: 5_000_000 },
  { key: 'velocityMaxPayments', label: 'Velocity: maximum payments', help: 'Payments allowed within the velocity window.', unit: 'count', min: 1, max: 100 },
  { key: 'velocityWindowMinutes', label: 'Velocity window', help: 'Minutes.', unit: 'minutes', min: 1, max: 1440 },
  { key: 'duplicateWindowSeconds', label: 'Duplicate-payment window', help: 'Seconds during which an identical payment is flagged. 0 disables the check.', unit: 'seconds', min: 0, max: 3600 },
];

function human(text: string, f: FieldDef): string {
  if (validateInt(text, f.min, f.max)) return '—';
  const n = Number(text);
  switch (f.unit) {
    case 'bps': return bpsToPercent(n);
    case 'usd': return money(n, 'USD');
    case 'count': return `${n} payment${n === 1 ? '' : 's'}`;
    case 'minutes': return n >= 60 ? duration(n * 60) : `${n} min`;
    case 'seconds': return n === 0 ? 'Disabled' : n % 60 === 0 ? `${n / 60} min` : duration(n);
  }
}

function SettingsForm({ title, settingKey, fields, initial, canEdit, onSaved }: { title: string; settingKey: 'fees' | 'limits'; fields: FieldDef[]; initial: Record<string, number>; canEdit: boolean; onSaved: () => void }) {
  const toText = (v: Record<string, number>) => Object.fromEntries(fields.map((f) => [f.key, String(v[f.key] ?? '')]));
  const [values, setValues] = useState<Record<string, string>>(() => toText(initial));
  const [saved, setSaved] = useState<Record<string, number>>(initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const errors = Object.fromEntries(fields.map((f) => [f.key, validateInt(values[f.key] ?? '', f.min, f.max)]));
  const cross: string[] = [];
  if (settingKey === 'limits' && !Object.values(errors).some(Boolean)) {
    const n = (k: string) => Number(values[k]);
    if (n('perTransactionMaxUsdMinor') > n('dailyMaxUsdMinor')) cross.push('The verified per-transaction maximum is higher than the verified daily maximum.');
    if (n('unverifiedPerTransactionMaxUsdMinor') > n('unverifiedDailyMaxUsdMinor')) cross.push('The unverified per-transaction maximum is higher than the unverified daily maximum.');
    if (n('unverifiedPerTransactionMaxUsdMinor') > n('perTransactionMaxUsdMinor') || n('unverifiedDailyMaxUsdMinor') > n('dailyMaxUsdMinor')) cross.push('Unverified customers would have higher limits than verified customers.');
  }
  const invalid = Object.values(errors).some(Boolean) || cross.length > 0;
  const dirty = fields.some((f) => values[f.key] !== String(saved[f.key]));

  async function save() {
    if (invalid || busy) return;
    setBusy(true); setMsg(null);
    const body = Object.fromEntries(fields.map((f) => [f.key, Number(values[f.key])]));
    try {
      await api(`settings/${settingKey}`, { method: 'PUT', body });
      setSaved(body);
      setMsg({ tone: 'ok', text: 'Saved. The change applies to new quotes and payments and is recorded in the audit log.' });
      onSaved();
    } catch (e) { setMsg({ tone: 'error', text: e instanceof ApiError ? e.message : 'Save failed.' }); }
    finally { setBusy(false); }
  }

  return (
    <Card title={title} testId={`settings-${settingKey}`}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }} noValidate>
        {fields.map((f) => {
          const id = `${settingKey}-${f.key}`;
          return (
            <div className="field-row" key={f.key}>
              <label htmlFor={id}><span className="field-label">{f.label}</span><br /><span className="field-help">{f.help}</span></label>
              <input id={id} type="text" inputMode="numeric" value={values[f.key] ?? ''} disabled={!canEdit} aria-invalid={!!errors[f.key]} aria-describedby={`${id}-h`}
                onChange={(e) => { setValues({ ...values, [f.key]: e.target.value }); setMsg(null); }} />
              <span className="human" id={`${id}-h`} data-testid={`human-${f.key}`}>= {human(values[f.key] ?? '', f)}</span>
              {errors[f.key] ? <span className="field-error" role="alert">{errors[f.key]}</span> : null}
            </div>
          );
        })}
        {cross.map((c) => <div key={c} style={{ marginTop: 8 }}><Notice tone="error">{c}</Notice></div>)}
        {msg ? <div style={{ marginTop: 8 }}><Notice tone={msg.tone}>{msg.text}</Notice></div> : null}
        <div className="form-foot">
          <button type="submit" className="btn btn-primary" disabled={!canEdit || !dirty || invalid || busy} data-testid={`save-${settingKey}`}>{busy ? 'Saving…' : 'Save changes'}</button>
          <button type="button" className="btn" disabled={!dirty || busy} onClick={() => { setValues(toText(saved)); setMsg(null); }}>Reset</button>
          {!canEdit ? <span className="muted small">Read-only for your role.</span> : null}
        </div>
      </form>
    </Card>
  );
}

export default function SettingsPage() {
  const canEdit = useCan('settings.edit');
  const { data, error, loading, reload } = useApi<Settings>('settings');
  return (
    <>
      <PageHeader title="Fees & limits" subtitle="Pricing and risk limits applied to new quotes and payments. Existing payments are never repriced." actions={<RoleHint allowed={canEdit} needs={rolesFor('settings.edit')} />} />
      {loading ? <div className="card"><Skeleton rows={8} /></div> : null}
      {error ? <div className="card"><ErrorState error={error} onRetry={reload} /></div> : null}
      {data ? (
        <div className="grid grid-2" style={{ alignItems: 'start' }}>
          <SettingsForm title="Fees" settingKey="fees" fields={FEE_FIELDS} initial={data.fees as unknown as Record<string, number>} canEdit={canEdit} onSaved={() => undefined} />
          <SettingsForm title="Limits" settingKey="limits" fields={LIMIT_FIELDS} initial={data.limits as unknown as Record<string, number>} canEdit={canEdit} onSaved={() => undefined} />
        </div>
      ) : null}
    </>
  );
}
