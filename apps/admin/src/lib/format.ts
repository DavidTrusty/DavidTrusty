import { CURRENCIES, formatMoney, isCurrency, type CurrencyCode } from '@khgopay/core';

/** Money is always integer minor units; formatting is delegated to @khgopay/core. */
export function money(amountMinor: number | string | null | undefined, currency: string, code = true): string {
  if (amountMinor === null || amountMinor === undefined || amountMinor === '') return '—';
  const n = Number(amountMinor);
  if (!Number.isFinite(n)) return '—';
  if (!isCurrency(currency)) return `${n} ${currency} (minor units)`;
  return formatMoney(n, currency as CurrencyCode, { code });
}

export const currencyName = (c: string): string => (isCurrency(c) ? CURRENCIES[c].name : c);

/** Basis points → percentage text, without floating point: 150 → "1.50%". */
export function bpsToPercent(bps: number): string {
  if (!Number.isInteger(bps)) return '—';
  const sign = bps < 0 ? '-' : '';
  const abs = Math.abs(bps);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}%`;
}

export function compactNumber(n: number): string {
  return new Intl.NumberFormat('en-US').format(n);
}

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  // Fixed UTC rendering: unambiguous for operators in different time zones and stable between server and browser.
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} UTC`;
}

export function dateOnly(iso: string | null | undefined): string {
  const s = dateTime(iso);
  return s === '—' ? s : s.slice(0, 10);
}

export function duration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${s}s`;
  return `${s}s`;
}

/** "food_drink" → "Food drink", "pending_review" → "Pending review". */
export function humanize(s: string | null | undefined): string {
  if (!s) return '—';
  const t = s.replace(/[_.-]+/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export type Tone = 'green' | 'amber' | 'red' | 'slate' | 'violet' | 'blue';

/** Payment status → badge tone (succeeded green, pending amber, failed/declined red, reversed slate, refunded violet). */
export function statusTone(status: string): Tone {
  switch (status) {
    case 'succeeded': case 'approved': case 'operational': case 'active': case 'resolved': case 'verified':
      return 'green';
    case 'pending': case 'pending_review': case 'reviewing': case 'in_progress': case 'degraded': case 'medium':
      return 'amber';
    case 'failed': case 'declined': case 'rejected': case 'down': case 'suspended': case 'high': case 'critical':
      return 'red';
    case 'refunded':
      return 'violet';
    case 'open': case 'low': case 'simulated':
      return 'blue';
    default:
      return 'slate';
  }
}

/** Fills a continuous run of `days` UTC days ending at `end`, with zeroes for days the API did not return. */
export interface DailyPoint { day: string; count: number; succeeded: number; usdMinor: number }
export function fillDaily(daily: readonly { day: string; count: number; succeeded: number; usdMinor: number | string }[], days: number, end: Date): DailyPoint[] {
  const byDay = new Map(daily.map((d) => [new Date(d.day).toISOString().slice(0, 10), d]));
  const endUtc = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
  const out: DailyPoint[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const key = new Date(endUtc - i * 86_400_000).toISOString().slice(0, 10);
    const d = byDay.get(key);
    out.push({ day: key, count: d?.count ?? 0, succeeded: d?.succeeded ?? 0, usdMinor: Number(d?.usdMinor ?? 0) });
  }
  return out;
}

/** A "nice" axis maximum ≥ value (1/2/5 × 10^n), at least 1. */
export function niceMax(value: number): number {
  if (!(value > 0)) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(value)));
  for (const m of [1, 2, 5, 10]) if (m * exp >= value) return m * exp;
  return 10 * exp;
}

/** Validation for the exchange-rate editor; mirrors the API's rule. */
export function validateRate(text: string): string | null {
  const t = text.trim();
  if (!/^\d{1,10}(\.\d{1,10})?$/.test(t)) return 'Enter a positive number with up to 10 decimal places.';
  if (!(Number(t) > 0)) return 'Rate must be greater than zero.';
  return null;
}

/** Integer field validation used by the fee/limit forms. Returns an error message or null. */
export function validateInt(text: string, min: number, max: number): string | null {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return 'Enter a whole number.';
  const n = Number(t);
  if (n < min || n > max) return `Must be between ${compactNumber(min)} and ${compactNumber(max)}.`;
  return null;
}

/** Is the rate source a sandbox/indicative one (i.e. not a market feed)? */
export function isIndicativeSource(source: string | null | undefined): boolean {
  return /sandbox|demo|simulat|indicative|manual|deterministic/i.test(source ?? '');
}
