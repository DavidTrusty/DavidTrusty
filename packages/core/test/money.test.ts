import { describe, expect, it } from 'vitest';
import { bps, convertMinor, formatMoney, formatRate, fromMinor, parseRate, toMinor } from '../src';

describe('money', () => {
  it('parses user input into minor units without floating point error', () => {
    expect(toMinor('0.1', 'USD')).toBe(10);
    expect(toMinor('19.99', 'USD')).toBe(1999);
    expect(toMinor('1,250.5', 'USD')).toBe(125050);
    expect(toMinor('12000', 'KHR')).toBe(12000);
    expect(toMinor('12000.5', 'KHR')).toBeNull();
    expect(toMinor('1.999', 'USD')).toBeNull();
    expect(toMinor('abc', 'USD')).toBeNull();
    expect(toMinor('', 'USD')).toBeNull();
    expect(toMinor('-1', 'USD')).toBeNull();
  });
  it('formats', () => {
    expect(fromMinor(5, 'USD')).toBe('0.05');
    expect(formatMoney(123456, 'USD')).toBe('$1,234.56');
    expect(formatMoney(12000, 'KHR')).toBe('៛12,000');
    expect(formatMoney(1500, 'JPY', { code: true })).toBe('¥1,500 JPY');
    expect(formatMoney(-250, 'EUR')).toBe('-€2.50');
  });
  it('converts across currencies with different minor units', () => {
    // 10.00 USD at 1.52 AUD/USD = 15.20 AUD
    expect(convertMinor(1000, 'USD', 'AUD', parseRate('1.52'))).toBe(1520);
    // 10.00 USD at 151.37 JPY/USD = 1514 JPY (0 decimals, rounds half up from 1513.7)
    expect(convertMinor(1000, 'USD', 'JPY', parseRate('151.37'))).toBe(1514);
    // 12,000 KHR at 0.00024390 USD/KHR = 2.93 USD
    expect(convertMinor(12000, 'KHR', 'USD', parseRate('0.0002439'))).toBe(293);
    // 4,100 KHR → VND at 6.2 = 25,420 VND
    expect(convertMinor(4100, 'KHR', 'VND', parseRate('6.2'))).toBe(25420);
  });
  it('rounds half up exactly at the boundary', () => {
    expect(convertMinor(1, 'USD', 'USD', parseRate('0.5'))).toBe(1); // 0.5 cent → 1
    expect(convertMinor(1, 'USD', 'USD', parseRate('0.4999999999'))).toBe(0);
    expect(bps(999, 150)).toBe(15); // 14.985 → 15
    expect(bps(100, 149)).toBe(1); // 1.49 → 1
    expect(bps(100, 150)).toBe(2); // 1.50 → 2
  });
  it('does not lose precision on large amounts', () => {
    expect(convertMinor(999_999_999_99, 'USD', 'VND', parseRate('25345.1234567891'))).toBe(25345123456536);
  });
  it('formats rates', () => {
    expect(formatRate(parseRate('1.5234567'))).toBe('1.52345');
    expect(formatRate(parseRate('0.0002439024'))).toBe('0.000243902');
    expect(formatRate(parseRate('4100'))).toBe('4100');
  });
});
