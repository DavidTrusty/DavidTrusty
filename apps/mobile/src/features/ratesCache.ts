import AsyncStorage from '@react-native-async-storage/async-storage';
import { RATE_SCALE, convertMinor, parseRate, toMinor, type CurrencyCode } from '@khgopay/core';

export interface RateRowDto { code: CurrencyCode; name: string; symbol: string; flag: string; decimals: number; rate: string; inverse: string; asOf: string; source: string; fixed: boolean; stale: boolean }
export interface RatesTableDto { base: 'USD' | 'KHR'; asOf: string; maxAgeHours: number; featured: CurrencyCode[]; fixed: boolean; stale: boolean; note: string; currencies: RateRowDto[] }

/** Last successful table per base, kept on the phone for offline reference only (never for payments). */
const key = (base: string) => `khgopay.rates.${base}`;
export async function saveRates(t: RatesTableDto): Promise<void> {
  try { await AsyncStorage.setItem(key(t.base), JSON.stringify({ savedAt: new Date().toISOString(), table: t })); } catch { /* best effort */ }
}
export async function loadRates(base: string): Promise<{ savedAt: string; table: RatesTableDto } | null> {
  try {
    const raw = await AsyncStorage.getItem(key(base));
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

const FAV = 'khgopay.rates.favourites';
export async function loadFavourites(): Promise<string[]> {
  try { return JSON.parse((await AsyncStorage.getItem(FAV)) ?? '[]'); } catch { return []; }
}
export async function saveFavourites(list: string[]): Promise<void> {
  try { await AsyncStorage.setItem(FAV, JSON.stringify(list)); } catch { /* best effort */ }
}

/** Units of `code` per 1 base unit (base itself = 1), scaled. */
export function scaledRate(t: RatesTableDto, code: string): bigint | null {
  if (code === t.base) return RATE_SCALE;
  const r = t.currencies.find((c) => c.code === code);
  return r ? parseRate(r.rate) : null;
}

/** Exact minor-unit conversion with BigInt maths. Returns null for invalid input or unknown currency. */
export function convertText(t: RatesTableDto, amountText: string, from: CurrencyCode, to: CurrencyCode): number | null {
  const minor = toMinor(amountText || '0', from);
  const f = scaledRate(t, from);
  const g = scaledRate(t, to);
  if (minor === null || f === null || g === null || f === 0n) return null;
  return convertMinor(minor, from, to, (g * RATE_SCALE) / f);
}

/** Human-friendly rate: grouped for big numbers, more decimals for small ones. */
export function prettyRate(rate: string): string {
  const n = Number(rate);
  if (!Number.isFinite(n)) return rate;
  if (n >= 1000) return n.toLocaleString('en-US', { maximumFractionDigits: 0 });
  if (n >= 10) return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (n >= 0.01) return n.toLocaleString('en-US', { maximumFractionDigits: 4 });
  return n.toPrecision(4);
}
