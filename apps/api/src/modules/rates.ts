import { CURRENCIES, HOME_CURRENCIES, RATE_SCALE, formatRate, parseRate, type CurrencyCode } from '@khgopay/core';
import { many, type Queryable } from '../lib/db';

/**
 * Deterministic sandbox reference rates (units per 1 USD). These are static illustrative values,
 * NOT live market data. They are seeded into fx_rates and can be edited from the admin dashboard.
 * A live rate provider is a production integration item (see BANKING_INTEGRATION.md).
 */
export const SANDBOX_RATES: Record<string, string> = {
  USD: '1', KHR: '4100', AUD: '1.52', NZD: '1.68', SGD: '1.34', EUR: '0.92', GBP: '0.79', JPY: '151.4', KRW: '1385', CNY: '7.24', CAD: '1.37', THB: '35.6', MYR: '4.45', VND: '25350',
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

export async function indicativeRates(q: Queryable, home: CurrencyCode) {
  const rates = await latestRates(q);
  const pairs = (['USD', 'KHR'] as const).map((txn) => {
    const r = crossRate(rates, txn, home);
    const inverse = crossRate(rates, home, txn);
    return { from: txn, to: home, rate: formatRate(r.scaled), inverseRate: formatRate(inverse.scaled), asOf: r.asOf, source: r.source };
  });
  return { home, pairs, supportedHomeCurrencies: HOME_CURRENCIES.map((c) => CURRENCIES[c]), indicative: true };
}
