import { DEFAULT_FEATURED_CURRENCIES, HOME_CURRENCIES } from '@khgopay/core';
import { z } from 'zod';
import { one, type Queryable } from './db';

export const FeeSettings = z.object({
  /** Service fee as basis points of the converted amount. */
  serviceFeeBps: z.number().int().min(0).max(1000),
  /** Fixed service fee component, in USD cents (converted to the home currency at mid rate). */
  serviceFeeFixedUsdMinor: z.number().int().min(0).max(1000),
  /** FX markup over the mid-market reference rate, in basis points. */
  fxMarkupBps: z.number().int().min(0).max(1000),
});
export const LimitSettings = z.object({
  perTransactionMaxUsdMinor: z.number().int().min(100).max(10_000_00),
  dailyMaxUsdMinor: z.number().int().min(100).max(50_000_00),
  /** Lower caps for customers whose identity has not been verified. */
  unverifiedPerTransactionMaxUsdMinor: z.number().int().min(100).max(10_000_00),
  unverifiedDailyMaxUsdMinor: z.number().int().min(100).max(50_000_00),
  velocityMaxPayments: z.number().int().min(1).max(100),
  velocityWindowMinutes: z.number().int().min(1).max(1440),
  duplicateWindowSeconds: z.number().int().min(0).max(3600),
});
export const RateSettings = z.object({
  /** Currencies shown first on the Rates screen (ordered). Configurable as tourism markets change. */
  featured: z.array(z.enum(HOME_CURRENCIES)).min(1).max(20),
  /** A non-fixed rate older than this cannot be used to price a payment. */
  maxAgeHours: z.number().int().min(1).max(168),
});
export type RateSettings = z.infer<typeof RateSettings>;
export const DEFAULT_RATE_SETTINGS: RateSettings = { featured: DEFAULT_FEATURED_CURRENCIES, maxAgeHours: 24 };
export async function getRateSettings(q: Queryable): Promise<RateSettings> {
  const row = await one<{ value: unknown }>(q, "SELECT value FROM settings WHERE key = 'rates'");
  return row ? RateSettings.parse(row.value) : DEFAULT_RATE_SETTINGS;
}
export type FeeSettings = z.infer<typeof FeeSettings>;
export type LimitSettings = z.infer<typeof LimitSettings>;

export const DEFAULT_FEES: FeeSettings = { serviceFeeBps: 150, serviceFeeFixedUsdMinor: 0, fxMarkupBps: 50 };
export const DEFAULT_LIMITS: LimitSettings = {
  perTransactionMaxUsdMinor: 500_00,
  dailyMaxUsdMinor: 2_000_00,
  unverifiedPerTransactionMaxUsdMinor: 100_00,
  unverifiedDailyMaxUsdMinor: 300_00,
  velocityMaxPayments: 6,
  velocityWindowMinutes: 10,
  duplicateWindowSeconds: 120,
};

export async function getFees(q: Queryable): Promise<FeeSettings> {
  const row = await one<{ value: unknown }>(q, "SELECT value FROM settings WHERE key = 'fees'");
  return row ? FeeSettings.parse(row.value) : DEFAULT_FEES;
}
export async function getLimits(q: Queryable): Promise<LimitSettings> {
  const row = await one<{ value: unknown }>(q, "SELECT value FROM settings WHERE key = 'limits'");
  return row ? LimitSettings.parse(row.value) : DEFAULT_LIMITS;
}
export async function putSetting(q: Queryable, key: 'fees' | 'limits' | 'rates', value: unknown, updatedBy: string): Promise<void> {
  await q.query(
    'INSERT INTO settings (key, value, updated_by) VALUES ($1,$2,$3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()',
    [key, JSON.stringify(value), updatedBy],
  );
}
