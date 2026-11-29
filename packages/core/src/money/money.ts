import { CURRENCIES, type CurrencyCode } from './currencies';

/**
 * All monetary values are integers in minor units. Floating point is never used for arithmetic.
 * Rates are decimal strings and are scaled to 10 decimal places for exact BigInt maths.
 */
export const RATE_SCALE = 10n ** 10n;

export function parseRate(rate: string): bigint {
  if (!/^\d+(\.\d+)?$/.test(rate)) throw new Error(`Invalid rate "${rate}"`);
  const [whole = '0', frac = ''] = rate.split('.');
  return BigInt(whole) * RATE_SCALE + BigInt(frac.slice(0, 10).padEnd(10, '0'));
}

export function formatRate(scaled: bigint, significant = 6): string {
  const whole = scaled / RATE_SCALE;
  const frac = (scaled % RATE_SCALE).toString().padStart(10, '0');
  const wholeDigits = whole === 0n ? 0 : whole.toString().length;
  let keep = Math.max(2, significant - wholeDigits);
  if (whole === 0n) keep = Math.min(10, frac.search(/[1-9]/) + significant);
  const trimmed = frac.slice(0, Math.max(keep, 0)).replace(/0+$/, '');
  return trimmed ? `${whole}.${trimmed}` : `${whole}`;
}

/** Integer division rounding half away from zero (operands must be non-negative). */
export function divRoundHalfUp(n: bigint, d: bigint): bigint {
  return (n + d / 2n) / d;
}
export function divCeil(n: bigint, d: bigint): bigint {
  return (n + d - 1n) / d;
}

/**
 * Convert `amountMinor` of `from` into minor units of `to`, where `rate` is the number of whole
 * `to` units per one whole `from` unit, scaled by RATE_SCALE. Rounds half-up.
 */
export function convertMinor(amountMinor: number, from: CurrencyCode, to: CurrencyCode, rateScaled: bigint): number {
  const fromDec = BigInt(CURRENCIES[from].decimals);
  const toDec = BigInt(CURRENCIES[to].decimals);
  const numerator = BigInt(amountMinor) * rateScaled * 10n ** toDec;
  const denominator = RATE_SCALE * 10n ** fromDec;
  return Number(divRoundHalfUp(numerator, denominator));
}

/** Apply basis points (1 bp = 0.01%) to a minor amount, rounding half-up. */
export function bps(amountMinor: number, basisPoints: number): number {
  return Number(divRoundHalfUp(BigInt(amountMinor) * BigInt(basisPoints), 10000n));
}

/** Parse user-entered decimal text into minor units. Returns null for invalid input. */
export function toMinor(text: string, currency: CurrencyCode): number | null {
  const decimals = CURRENCIES[currency].decimals;
  const clean = text.replace(/,/g, '').trim();
  if (!/^\d*(\.\d*)?$/.test(clean) || clean === '' || clean === '.') return null;
  const [whole = '', frac = ''] = clean.split('.');
  if (frac.length > decimals) return null;
  const n = Number((whole || '0') + frac.padEnd(decimals, '0'));
  return Number.isSafeInteger(n) ? n : null;
}

export function fromMinor(amountMinor: number, currency: CurrencyCode): string {
  const decimals = CURRENCIES[currency].decimals;
  const neg = amountMinor < 0;
  const s = String(Math.abs(amountMinor)).padStart(decimals + 1, '0');
  const body = decimals === 0 ? s : `${s.slice(0, -decimals)}.${s.slice(-decimals)}`;
  return neg ? `-${body}` : body;
}

/** Locale-independent display formatting with thousands separators, e.g. "$1,234.50", "៛12,000". */
export function formatMoney(amountMinor: number, currency: CurrencyCode, opts: { code?: boolean; symbol?: boolean } = {}): string {
  const info = CURRENCIES[currency];
  const plain = fromMinor(Math.abs(amountMinor), currency);
  const [whole = '0', frac] = plain.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (frac !== undefined ? `.${frac}` : '');
  const sign = amountMinor < 0 ? '-' : '';
  const sym = opts.symbol === false ? '' : info.symbol;
  return `${sign}${sym}${grouped}${opts.code ? ` ${currency}` : ''}`;
}
