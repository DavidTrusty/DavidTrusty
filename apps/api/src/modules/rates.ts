import { CURRENCIES, HOME_CURRENCIES, RATE_SCALE, formatRate, isCurrency, parseRate, type CurrencyCode } from '@khgopay/core';
import { AppError } from '../lib/errors';
import { getRateSettings } from '../lib/settings';
import { many, type Queryable } from '../lib/db';

/**
 * Deterministic sandbox reference rates (units per 1 USD). These are static illustrative values,
 * NOT live market data. They are seeded into fx_rates and can be edited from the admin dashboard.
 * A live rate provider is a production integration item (see BANKING_INTEGRATION.md).
 */
export const SANDBOX_RATES: Record<string, string> = {
  USD: '1', KHR: '4100', AUD: '1.52', NZD: '1.68', SGD: '1.34', EUR: '0.92', GBP: '0.79', JPY: '151.4', KRW: '1385', CNY: '7.24', CAD: '1.37', THB: '35.6', MYR: '4.45', VND: '25350',
  IDR: '16250', LAK: '21900', HKD: '7.8', TWD: '32.4', INR: '84.2',
};
export const SANDBOX_RATE_SOURCE = 'KH GoPay deterministic sandbox rates';

export interface RateRow {
  currency: string;
  rate: string;
  source: string;
  asOf: Date;
}

export async function latestRates(q: Queryable): Promise<Map<string, RateRow>> {
  const rows = await many<any>(q, 'SELECT DISTINCT ON (currency) currency, rate::text AS rate, source, as_of FROM fx_rates ORDER BY currency, as_of DESC, id DESC');
  const map = new Map<string, RateRow>();
  for (const r of rows) map.set(r.currency, { currency: r.currency, rate: r.rate, source: r.source, asOf: r.as_of });
  return map;
}

export async function seedRates(q: Queryable): Promise<void> {
  const existing = await latestRates(q);
  for (const [currency, rate] of Object.entries(SANDBOX_RATES)) {
    if (!existing.has(currency)) await q.query('INSERT INTO fx_rates (currency, rate, source, created_by) VALUES ($1,$2,$3,$4)', [currency, rate, SANDBOX_RATE_SOURCE, 'seed']);
  }
}

/** Mid rate: units of `to` per one unit of `from`, scaled. Both legs go through USD. */
export function crossRate(rates: Map<string, RateRow>, from: CurrencyCode, to: CurrencyCode): { scaled: bigint; asOf: Date; source: string } {
  const f = rates.get(from);
  const t = rates.get(to);
  if (!f || !t) throw new Error(`No exchange rate for ${from}/${to}`);
  const scaled = from === to ? RATE_SCALE : (parseRate(t.rate) * RATE_SCALE) / parseRate(f.rate);
  return { scaled, asOf: f.asOf < t.asOf ? f.asOf : t.asOf, source: t.source };
}

/**
 * Deterministic demo rates are fixed reference values: they never "go stale" because they never
 * claimed to be live, and every screen labels them as demo rates. Any other source (manual admin
 * entry today, a banking partner's feed later) must be fresher than `maxAgeHours` to price a payment.
 */
export const isFixedSource = (source: string) => source === SANDBOX_RATE_SOURCE;
export function isStale(row: { source: string; asOf: Date }, maxAgeHours: number, now = Date.now()): boolean {
  return !isFixedSource(row.source) && now - new Date(row.asOf).getTime() > maxAgeHours * 3600_000;
}

/** Rates used to price a payment. Refuses to price with a stale non-fixed rate. */
export async function ratesForPricing(q: Queryable, needed: CurrencyCode[]): Promise<Map<string, RateRow>> {
  const [rates, settings] = await Promise.all([latestRates(q), getRateSettings(q)]);
  for (const c of new Set(needed)) {
    const r = rates.get(c);
    if (!r) throw new AppError(503, 'RATES_UNAVAILABLE', `No exchange rate is available for ${c}. Payments in this currency are paused.`);
    if (isStale(r, settings.maxAgeHours)) throw new AppError(503, 'RATES_STALE', 'Exchange rates are out of date, so we cannot price this payment safely. Please try again shortly.');
  }
  return rates;
}

/** Full table for the Rates screen: units of each currency per 1 unit of the base (USD or KHR). */
export async function ratesTable(q: Queryable, base: 'USD' | 'KHR') {
  const [rates, settings] = await Promise.all([latestRates(q), getRateSettings(q)]);
  const rows = [...rates.values()].filter((r) => isCurrency(r.currency) && r.currency !== base);
  const baseRow = rates.get(base);
  if (!baseRow) throw new AppError(503, 'RATES_UNAVAILABLE', 'Exchange rates are not available right now.');
  const currencies = rows.map((r) => {
    const code = r.currency as CurrencyCode;
    const x = crossRate(rates, base, code);
    const info = CURRENCIES[code];
    return { code, name: info.name, symbol: info.symbol, flag: info.flag, decimals: info.decimals, rate: formatRate(x.scaled, 8), inverse: formatRate(crossRate(rates, code, base).scaled, 8), asOf: x.asOf, source: r.source, fixed: isFixedSource(r.source) && isFixedSource(baseRow.source), stale: isStale(r, settings.maxAgeHours) || isStale(baseRow, settings.maxAgeHours) };
  }).sort((a, b) => a.code.localeCompare(b.code));
  const asOf = currencies.reduce<Date | null>((m, c) => (!m || c.asOf < m ? c.asOf : m), null);
  return {
    base, asOf, maxAgeHours: settings.maxAgeHours, featured: settings.featured.filter((c) => c !== base),
    fixed: currencies.every((c) => c.fixed), stale: currencies.some((c) => c.stale),
    kind: 'indicative_mid_market' as const,
    note: currencies.every((c) => c.fixed) ? 'Fixed demonstration rates. Not live market data.' : 'Indicative mid-market rates. Your payment shows the exact rate and fee before you confirm.',
    currencies,
  };
}

export async function indicativeRates(q: Queryable, home: CurrencyCode) {
  const rates = await latestRates(q);
  const pairs = (['USD', 'KHR'] as const).map((txn) => {
    const r = crossRate(rates, txn, home);
    const inverse = crossRate(rates, home, txn);
    return { from: txn, to: home, rate: formatRate(r.scaled), inverseRate: formatRate(inverse.scaled), asOf: r.asOf, source: r.source };
  });
  return { home, pairs, supportedHomeCurrencies: HOME_CURRENCIES.map((c) => CURRENCIES[c]), indicative: true };
}
