import { DEMO_TEST_CARDS } from '@khgopay/core';
import { bpsToPercent, initials } from '@/features/format';
import { receiptHtml, type ReceiptLabels } from '@/features/receipt';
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

describe('receipts', () => {
  const labels: ReceiptLabels = { title: 'Receipt', watermark: 'DEMONSTRATION RECEIPT — NOT A REAL PAYMENT', reference: 'Reference', dateTime: 'Date', paidTo: 'Paid to', account: 'Account', bank: 'Bank', amount: 'Amount', rate: 'Rate', converted: 'Estimated', fee: 'Fee', total: 'Total', card: 'Card', status: 'Status', statusValue: 'Successful', footer: 'Indicative.', notCharged: 'Not charged' };
  const payment = { reference: 'KHG-AAAAA-BBBBB', createdAt: '2026-11-29T10:00:00Z', recipient: { name: '<script>alert(1)</script> សុខា', city: 'Phnom Penh', bakongAccountId: 'x@demo', institution: 'Demo Bank' }, transactionAmountMinor: 4850, transactionCurrency: 'USD', homeCurrency: 'AUD', customerRate: '1.5276', rateTimestamp: '2026-11-29T09:00:00Z', convertedAmountMinor: 7409, serviceFeeMinor: 111, totalChargeMinor: 7520, charged: true, card: { network: 'visa', last4: '4242' } };
  it('watermarks simulated receipts and shows every fee', () => {
    const html = receiptHtml(payment, labels);
    expect(html.match(/DEMONSTRATION RECEIPT/g)!.length).toBeGreaterThanOrEqual(2);
    for (const s of ['KHG-AAAAA-BBBBB', '$48.50 USD', 'A$74.09 AUD', 'A$1.11 AUD', 'A$75.20 AUD', 'Visa •••• 4242', 'សុខា']) expect(html).toContain(s);
  });
  it('escapes merchant-controlled text from the QR code', () => {
    const html = receiptHtml(payment, labels);
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });
  it('never shows a charge for unsuccessful payments', () => {
    const html = receiptHtml({ ...payment, charged: false }, { ...labels, statusValue: 'Declined' });
    expect(html).toContain('Not charged');
    expect(html).not.toContain('A$75.20');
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
