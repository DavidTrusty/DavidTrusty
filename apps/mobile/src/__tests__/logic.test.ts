import { DEMO_TEST_CARDS } from '@khgopay/core';
import { bpsToPercent, initials } from '@/features/format';
import { convertText, prettyRate, type RatesTableDto } from '@/features/ratesCache';
import { demoTokeniser, formatExpiry, formatPan, validExpiry } from '@/features/tokenizer';
import { en } from '@/i18n/en';
import { km } from '@/i18n/km';
import { zh } from '@/i18n/zh';

const keysOf = (o: any, prefix = ''): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keysOf(v, `${prefix}${k}.`) : [`${prefix}${k}`]));
const placeholders = (s: string) => (s.match(/{{\w+}}/g) ?? []).sort().join(',');
const at = (o: any, path: string) => path.split('.').reduce((x, k) => x[k], o) as string;

describe('translations', () => {
  it('Khmer and Chinese define exactly the same keys as English', () => {
    expect(keysOf(km).sort()).toEqual(keysOf(en).sort());
    expect(keysOf(zh).sort()).toEqual(keysOf(en).sort());
  });
  it('keep interpolation placeholders intact in every language', () => {
    for (const key of keysOf(en)) {
      expect([key, placeholders(at(km, key))]).toEqual([key, placeholders(at(en, key))]);
      expect([key, placeholders(at(zh, key))]).toEqual([key, placeholders(at(en, key))]);
    }
  });
  it('Khmer strings contain Khmer script and no replacement characters', () => {
    const values = keysOf(km).map((k) => at(km, k)).filter(Boolean);
    expect(values.filter((v) => /[ក-៿]/.test(v)).length / values.length).toBeGreaterThan(0.95);
    expect(values.some((v) => v.includes('�'))).toBe(false);
    // No stray spaces before Khmer sentence terminators, a common rendering complaint.
    expect(values.some((v) => / ។/.test(v))).toBe(false);
  });
});

describe('demo card tokeniser', () => {
  const ok = { expiry: '12/99', cvc: '123' };
  it('maps every published test card to its token', async () => {
    for (const c of DEMO_TEST_CARDS) expect(await demoTokeniser.tokenise({ pan: formatPan(c.pan), ...ok })).toEqual({ ok: true, token: c.token });
  });
  it('refuses real-looking cards and malformed input before anything leaves the device', async () => {
    expect(await demoTokeniser.tokenise({ pan: '4539 5787 6362 1486', ...ok })).toEqual({ ok: false, reason: 'notTestCard' });
    expect(await demoTokeniser.tokenise({ pan: '4242 4242 4242 4241', ...ok })).toEqual({ ok: false, reason: 'invalidNumber' });
    expect(await demoTokeniser.tokenise({ pan: '4242424242424242', expiry: '01/20', cvc: '123' })).toEqual({ ok: false, reason: 'invalidExpiry' });
    expect(await demoTokeniser.tokenise({ pan: '4242424242424242', expiry: '12/99', cvc: '12' })).toEqual({ ok: false, reason: 'invalidCvc' });
  });
  it('formats and validates input', () => {
    expect(formatPan('4242424242424242')).toBe('4242 4242 4242 4242');
    expect(formatExpiry('1230')).toBe('12/30');
    expect(validExpiry('13/30')).toBe(false);
    expect(validExpiry('06/26', new Date(2026, 5, 15))).toBe(true);
    expect(validExpiry('05/26', new Date(2026, 5, 15))).toBe(false);
  });
});

describe('rates calculator', () => {
  const row = (code: string, rate: string, decimals: number) => ({ code, name: code, symbol: '', flag: '', decimals, rate, inverse: '1', asOf: '', source: 'x', fixed: true, stale: false });
  const table = { base: 'USD', asOf: '', maxAgeHours: 24, featured: [], fixed: true, stale: false, note: '', currencies: [row('KHR', '4100', 0), row('AUD', '1.52', 2), row('JPY', '151.4', 0), row('VND', '25350', 0)] } as unknown as RatesTableDto;
  it('converts through the base with exact minor units', () => {
    expect(convertText(table, '10', 'USD', 'AUD')).toBe(1520);
    expect(convertText(table, '20000', 'KHR', 'AUD')).toBe(741); // 20000 / 4100 × 1.52 = 7.4146 → A$7.41
    expect(convertText(table, '1', 'AUD', 'KHR')).toBe(2697);
    expect(convertText(table, '1000', 'JPY', 'VND')).toBe(167437);
    expect(convertText(table, '1.5', 'KHR', 'USD')).toBeNull(); // riel has no decimals
    expect(convertText(table, '5', 'USD', 'EUR' as any)).toBeNull(); // unknown currency
  });
  it('formats rates for reading', () => {
    expect(prettyRate('25350')).toBe('25,350');
    expect(prettyRate('151.4')).toBe('151.4');
    expect(prettyRate('1.5276')).toBe('1.5276');
    expect(prettyRate('0.0002439024')).toBe('0.0002439');
  });
});

describe('formatting helpers', () => {
  it('formats basis points and initials', () => {
    expect(bpsToPercent(150)).toBe('1.5');
    expect(bpsToPercent(50)).toBe('0.5');
    expect(bpsToPercent(100)).toBe('1');
    expect(initials('Tan Wei Ling')).toBe('TW');
  });
});
