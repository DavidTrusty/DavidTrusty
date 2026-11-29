import { encodeKhqr } from '@khgopay/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CODES, harness, linkCard, quote, registerUser, type Harness } from './helpers';

let h: Harness;
beforeAll(async () => { h = await harness(); });
afterAll(async () => { await h.close(); });

describe('card management', () => {
  it('links test cards by token and exposes only display data', async () => {
    const u = await registerUser(h);
    const r = await h.api('POST', '/v1/cards', { token: u.token, body: { token: 'tok_demo_mc_credit' } });
    expect(r.body.card).toMatchObject({ network: 'mastercard', funding: 'credit', last4: '4444', isDefault: true, verificationStatus: 'verified' });
    expect(JSON.stringify(r.body)).not.toContain('tok_demo');
    expect(JSON.stringify(r.body)).not.toContain('5555555555554444');
  });
  it('refuses raw card data, unknown tokens and duplicates', async () => {
    const u = await registerUser(h);
    for (const body of [{ token: 'tok_demo_visa_debit', pan: '4242424242424242' }, { token: 'tok_demo_visa_debit', cvv: '123' }, { cardNumber: '4242424242424242', expiry: '12/30', cvv: '123' }, { token: '4242 4242 4242 4242' }]) {
      expect((await h.api('POST', '/v1/cards', { token: u.token, body })).status, JSON.stringify(body)).toBe(400);
    }
    expect((await h.api('POST', '/v1/cards', { token: u.token, body: { token: 'tok_live_realcard' } })).body.error.code).toBe('CARD_TOKEN_INVALID');
    await linkCard(h, u);
    expect((await h.api('POST', '/v1/cards', { token: u.token, body: { token: 'tok_demo_visa_debit' } })).body.error.code).toBe('CARD_ALREADY_LINKED');
    // The database has no column that could hold a PAN or CVV.
    const cols = (await h.ctx.db.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'cards'")).rows.map((r) => r.column_name);
    expect(cols.some((c) => /pan|cvv|cvc|pin|number/.test(c))).toBe(false);
  });
  it('switches the default card and promotes another when the default is removed', async () => {
    const u = await registerUser(h);
    const a = await linkCard(h, u, 'tok_demo_visa_debit');
    const b = await linkCard(h, u, 'tok_demo_mc_debit');
    await h.api('POST', `/v1/cards/${b}/default`, { token: u.token });
    let cards = (await h.api('GET', '/v1/cards', { token: u.token })).body.cards;
    expect(cards.filter((c: any) => c.isDefault).map((c: any) => c.id)).toEqual([b]);
    await h.api('DELETE', `/v1/cards/${b}`, { token: u.token });
    cards = (await h.api('GET', '/v1/cards', { token: u.token })).body.cards;
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ id: a, isDefault: true });
  });
  it("cannot touch another user's cards", async () => {
    const u = await registerUser(h);
    const v = await registerUser(h);
    const card = await linkCard(h, u);
    expect((await h.api('DELETE', `/v1/cards/${card}`, { token: v.token })).status).toBe(404);
    expect((await h.api('POST', `/v1/cards/${card}/default`, { token: v.token })).status).toBe(404);
    expect((await h.api('POST', '/v1/quotes', { token: v.token, body: { qrPayload: CODES['static-usd-cafe'], amountMinor: 500, cardId: card } })).status).toBe(404);
  });
});

describe('KHQR decoding endpoint', () => {
  it('decodes and labels verification honestly', async () => {
    const u = await registerUser(h);
    const demo = await h.api('POST', '/v1/khqr/decode', { token: u.token, body: { payload: CODES['dynamic-usd-hotel'] } });
    expect(demo.body.decoded).toMatchObject({ merchantName: 'DEMO Angkor Hotel', currency: 'USD', amountMinor: 4850, pointOfInitiation: 'dynamic', billNumber: 'INV-2048', category: 'accommodation' });
    expect(demo.body.recipientVerification.status).toBe('demo_recipient');
    // A code that looks like a real bank's is NEVER reported as verified in demo mode.
    const real = encodeKhqr({ accountType: 'merchant', bakongAccountId: 'some_shop@abaa', merchantId: '998877', acquiringBank: 'ABA Bank', merchantName: 'Some Shop', currency: 'USD' });
    const r = await h.api('POST', '/v1/khqr/decode', { token: u.token, body: { payload: real } });
    expect(r.body.recipientVerification.status).toBe('unverified');
    expect(r.body.decoded.institution).toBe('ABA Bank');
  });
  it('rejects invalid QR content with specific codes', async () => {
    const u = await registerUser(h);
    const bad = async (payload: string) => (await h.api('POST', '/v1/khqr/decode', { token: u.token, body: { payload } })).body.error?.code;
    expect(await bad('https://example.com')).toBe('QR_NOT_EMV_QR');
    expect(await bad(CODES['static-usd-cafe']!.slice(0, -1) + (CODES['static-usd-cafe']!.endsWith('0') ? '1' : '0'))).toBe('QR_CRC_MISMATCH');
    const expired = encodeKhqr({ accountType: 'individual', bakongAccountId: 'x@demo', merchantName: 'DEMO X', currency: 'USD', amountMinor: 100, createdAt: 1, expiresAt: 2 });
    expect(await bad(expired)).toBe('QR_EXPIRED');
  });
});

describe('quotes: currency conversion, fees and precision', () => {
  it('prices USD → AUD with disclosed markup and fee', async () => {
    const u = await registerUser(h, { homeCurrency: 'AUD' });
    const q = await quote(h, u, await linkCard(h, u), 'static-usd-cafe', 1000);
    // mid 1.52; customer rate 1.52 × 1.005 = 1.5276; 10.00 USD → 15.276 → 15.28 AUD
    expect(q).toMatchObject({ transactionCurrency: 'USD', transactionAmountMinor: 1000, homeCurrency: 'AUD', midRate: '1.52', customerRate: '1.5276', fxMarkupBps: 50, convertedAmountMinor: 1528, fxMarkupMinor: 8, serviceFeeBps: 150, serviceFeeMinor: 23, totalChargeMinor: 1551, simulated: true });
    expect(q.totalChargeMinor).toBe(q.convertedAmountMinor + q.serviceFeeMinor);
    expect(new Date(q.rateTimestamp).getTime()).toBeLessThanOrEqual(Date.now());
  });
  it('prices KHR → JPY across zero-decimal currencies', async () => {
    const u = await registerUser(h, { homeCurrency: 'JPY' });
    const q = await quote(h, u, await linkCard(h, u), 'dynamic-khr-tuktuk');
    // 12,000 KHR × (151.4 / 4100) × 1.005 = 445.33 → 445 JPY; fee 1.5% = 6.675 → 7
    expect(q).toMatchObject({ transactionCurrency: 'KHR', transactionAmountMinor: 12000, convertedAmountMinor: 445, serviceFeeMinor: 7, totalChargeMinor: 452 });
  });
  it('applies no FX markup when the home currency equals the transaction currency', async () => {
    const u = await registerUser(h, { homeCurrency: 'USD' });
    const q = await quote(h, u, await linkCard(h, u), 'dynamic-usd-hotel');
    expect(q).toMatchObject({ midRate: '1', customerRate: '1', fxMarkupBps: 0, fxMarkupMinor: 0, convertedAmountMinor: 4850, serviceFeeMinor: 73, totalChargeMinor: 4923 });
  });
  it('never under- or over-charges across many amounts (total = converted + fee, monotonic)', async () => {
    const u = await registerUser(h, { homeCurrency: 'EUR' });
    const card = await linkCard(h, u);
    let prev = 0;
    for (const amt of [1, 2, 3, 7, 33, 99, 100, 101, 999, 1001, 3333, 9999]) {
      const q = await quote(h, u, card, 'static-usd-cafe', amt);
      expect(q.totalChargeMinor).toBe(q.convertedAmountMinor + q.serviceFeeMinor);
      expect(Number.isInteger(q.totalChargeMinor)).toBe(true);
      expect(q.totalChargeMinor).toBeGreaterThanOrEqual(prev);
      prev = q.totalChargeMinor;
    }
  });
  it('ignores client attempts to dictate price, fee, rate or a fixed amount', async () => {
    const u = await registerUser(h);
    const card = await linkCard(h, u);
    for (const extra of [{ serviceFeeMinor: 0 }, { customerRate: '0.01' }, { totalChargeMinor: 1 }, { recipientName: 'Me' }]) {
      const r = await h.api('POST', '/v1/quotes', { token: u.token, body: { qrPayload: CODES['static-usd-cafe'], amountMinor: 1000, cardId: card, ...extra } });
      expect(r.status, JSON.stringify(extra)).toBe(400);
    }
    const fixed = await h.api('POST', '/v1/quotes', { token: u.token, body: { qrPayload: CODES['dynamic-usd-hotel'], amountMinor: 1, cardId: card } });
    expect(fixed.body.error.code).toBe('AMOUNT_FIXED_BY_QR');
    expect((await h.api('POST', '/v1/quotes', { token: u.token, body: { qrPayload: CODES['static-usd-cafe'], cardId: card } })).body.error.code).toBe('AMOUNT_REQUIRED');
    for (const amountMinor of [0, -5, 1.5, '1000']) expect((await h.api('POST', '/v1/quotes', { token: u.token, body: { qrPayload: CODES['static-usd-cafe'], amountMinor, cardId: card } })).status).toBe(400);
  });
  it('rejects unsupported recipients and expired cards', async () => {
    const u = await registerUser(h);
    const card = await linkCard(h, u);
    const unsupported = encodeKhqr({ accountType: 'individual', bakongAccountId: 'unsupported_x@demo', merchantName: 'DEMO Closed', currency: 'USD' });
    expect((await h.api('POST', '/v1/quotes', { token: u.token, body: { qrPayload: unsupported, amountMinor: 500, cardId: card } })).body.error.code).toBe('UNSUPPORTED_RECIPIENT');
    await h.ctx.db.query('UPDATE cards SET exp_year = 2020 WHERE id = $1', [card]);
    expect((await h.api('POST', '/v1/quotes', { token: u.token, body: { qrPayload: CODES['static-usd-cafe'], amountMinor: 500, cardId: card } })).body.error.code).toBe('CARD_EXPIRED');
  });
  it('returns indicative rates for the home currency', async () => {
    const u = await registerUser(h, { homeCurrency: 'GBP' });
    const r = await h.api('GET', '/v1/rates', { token: u.token });
    expect(r.body.pairs.map((p: any) => `${p.from}${p.to}`)).toEqual(['USDGBP', 'KHRGBP']);
    expect(r.body.pairs[0].rate).toBe('0.79');
    expect(r.body.indicative).toBe(true);
  });
});
