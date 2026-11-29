import { describe, expect, it } from 'vitest';
import { bpsToPercent, dateOnly, dateTime, duration, fillDaily, humanize, isIndicativeSource, money, niceMax, statusTone, validateInt, validateRate } from './format';

describe('money', () => {
  it('formats minor units via @khgopay/core without dividing by 100 for zero-decimal currencies', () => {
    expect(money(2375, 'USD')).toContain('23.75');
    expect(money(2375, 'USD')).toContain('USD');
    expect(money(202500, 'KHR')).toMatch(/202,500/);
    expect(money(202500, 'KHR')).not.toMatch(/2,025(\.|$)/);
    expect(money(87, 'JPY')).toMatch(/87/);
    expect(money(87, 'JPY')).not.toMatch(/0\.87/);
    expect(money('17666', 'USD')).toContain('176.66');
  });
  it('handles missing values and unknown currencies safely', () => {
    expect(money(null, 'USD')).toBe('—');
    expect(money(undefined, 'USD')).toBe('—');
    expect(money('abc', 'USD')).toBe('—');
    expect(money(100, 'XXX')).toBe('100 XXX (minor units)');
  });
});

describe('bpsToPercent', () => {
  it('converts basis points exactly', () => {
    expect(bpsToPercent(150)).toBe('1.50%');
    expect(bpsToPercent(50)).toBe('0.50%');
    expect(bpsToPercent(0)).toBe('0.00%');
    expect(bpsToPercent(1000)).toBe('10.00%');
    expect(bpsToPercent(7)).toBe('0.07%');
    expect(bpsToPercent(1.5)).toBe('—');
  });
});

describe('dates and durations', () => {
  it('renders UTC timestamps', () => {
    expect(dateTime('2026-11-29T13:35:22.115Z')).toBe('2026-11-29 13:35:22 UTC');
    expect(dateOnly('2026-11-29T13:35:22.115Z')).toBe('2026-11-29');
    expect(dateTime(null)).toBe('—');
    expect(dateTime('nonsense')).toBe('—');
  });
  it('renders durations', () => {
    expect(duration(42)).toBe('42s');
    expect(duration(391)).toBe('6m 31s');
    expect(duration(3 * 3600 + 120)).toBe('3h 2m');
    expect(duration(2 * 86400 + 3600)).toBe('2d 1h');
    expect(duration(-1)).toBe('—');
  });
});

describe('labels and tones', () => {
  it('humanizes identifiers', () => {
    expect(humanize('pending_review')).toBe('Pending review');
    expect(humanize('food_drink')).toBe('Food drink');
    expect(humanize(null)).toBe('—');
  });
  it('maps payment statuses to the specified colours', () => {
    expect(statusTone('succeeded')).toBe('green');
    expect(statusTone('pending')).toBe('amber');
    expect(statusTone('failed')).toBe('red');
    expect(statusTone('declined')).toBe('red');
    expect(statusTone('reversed')).toBe('slate');
    expect(statusTone('refunded')).toBe('violet');
    expect(statusTone('something_else')).toBe('slate');
  });
  it('detects sandbox / indicative rate sources', () => {
    expect(isIndicativeSource('KH GoPay deterministic sandbox rates')).toBe(true);
    expect(isIndicativeSource('Manual (admin dashboard)')).toBe(true);
    expect(isIndicativeSource('Licensed market data feed')).toBe(false);
    expect(isIndicativeSource(null)).toBe(false);
  });
});

describe('chart helpers', () => {
  it('fills missing days with zeroes and keeps order', () => {
    const out = fillDaily([{ day: '2026-11-29T00:00:00.000Z', count: 24, succeeded: 22, usdMinor: '17666' }], 14, new Date('2026-11-29T18:00:00Z'));
    expect(out).toHaveLength(14);
    expect(out[0]!.day).toBe('2026-11-16');
    expect(out[13]).toEqual({ day: '2026-11-29', count: 24, succeeded: 22, usdMinor: 17666 });
    expect(out.slice(0, 13).every((d) => d.count === 0 && d.usdMinor === 0)).toBe(true);
  });
  it('picks a nice axis maximum', () => {
    expect(niceMax(0)).toBe(1);
    expect(niceMax(24)).toBe(50);
    expect(niceMax(17666)).toBe(20000);
    expect(niceMax(100)).toBe(100);
    expect(niceMax(101)).toBe(200);
  });
});

describe('validation', () => {
  it('validates exchange rates like the API', () => {
    expect(validateRate('4100')).toBeNull();
    expect(validateRate('0.0001926829')).toBeNull();
    expect(validateRate(' 1.52 ')).toBeNull();
    expect(validateRate('0')).not.toBeNull();
    expect(validateRate('-1')).not.toBeNull();
    expect(validateRate('1,5')).not.toBeNull();
    expect(validateRate('1e3')).not.toBeNull();
    expect(validateRate('')).not.toBeNull();
    expect(validateRate('1.12345678901')).not.toBeNull();
  });
  it('validates integer settings within range', () => {
    expect(validateInt('150', 0, 1000)).toBeNull();
    expect(validateInt('0', 0, 1000)).toBeNull();
    expect(validateInt('1001', 0, 1000)).toMatch(/between/);
    expect(validateInt('99', 100, 1000000)).toMatch(/between/);
    expect(validateInt('1.5', 0, 1000)).toMatch(/whole/);
    expect(validateInt('-5', 0, 1000)).toMatch(/whole/);
    expect(validateInt('', 0, 1000)).toMatch(/whole/);
  });
});
