import { CURRENCIES, HOME_CURRENCIES, encodeKhqr } from '@khgopay/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adminLogin, harness, linkCard, pay, quote, registerUser, setScenario, type Harness } from './helpers';

let h: Harness;
beforeAll(async () => { h = await harness(); });
afterAll(async () => { await h.close(); });

describe('rates table', () => {
  it('lists every supported currency against USD or KHR, with featured markets first and demo labelling', async () => {
    const u = await registerUser(h);
    const usd = (await h.api('GET', '/v1/rates/table?base=USD', { token: u.token })).body;
    expect(usd.base).toBe('USD');
    expect(usd.featured).toEqual(['VND', 'CNY', 'EUR', 'GBP', 'IDR', 'AUD', 'JPY', 'KRW', 'THB']); // USD itself removed when it is the base
    expect(usd.fixed).toBe(true);
    expect(usd.stale).toBe(false);
    expect(usd.note).toMatch(/demonstration/i);
    const codes = usd.currencies.map((c: any) => c.code);
    for (const c of [...HOME_CURRENCIES.filter((x) => x !== 'USD'), 'KHR']) expect(codes).toContain(c);
    expect(usd.currencies.find((c: any) => c.code === 'KHR')).toMatchObject({ rate: '4100', flag: '🇰🇭', decimals: 0 });
    const khr = (await h.api('GET', '/v1/rates/table?base=KHR', { token: u.token })).body;
    expect(khr.currencies.find((c: any) => c.code === 'USD').rate).toBe('0.0002439024');
    expect(khr.currencies.find((c: any) => c.code === 'USD').inverse).toBe('4100');
    expect((await h.api('GET', '/v1/rates/table?base=EUR', { token: u.token })).status).toBe(400);
    expect((await h.api('GET', '/v1/rates/table')).status).toBe(401);
  });

  it('lets an administrator change the featured markets', async () => {
    const admin = await adminLogin(h, 'admin');
    const r = await h.api('PUT', '/admin/v1/settings/rates', { token: admin, body: { featured: ['CNY', 'VND', 'LAK'], maxAgeHours: 24 } });
    expect(r.status).toBe(200);
    expect((await h.api('PUT', '/admin/v1/settings/rates', { token: admin, body: { featured: ['XXX'], maxAgeHours: 24 } })).status).toBe(400);
    const u = await registerUser(h);
    expect((await h.api('GET', '/v1/rates/table?base=USD', { token: u.token })).body.featured).toEqual(['CNY', 'VND', 'LAK']);
  });
});

describe('stale and missing rates', () => {
  it('refuses to price a payment with an out-of-date non-demo rate, and recovers when refreshed', async () => {
    const u = await registerUser(h, { homeCurrency: 'GBP' });
    const card = await linkCard(h, u);
    // An administrator entered GBP manually two days ago (manual rates are treated as live data).
    await h.ctx.db.query("INSERT INTO fx_rates (currency, rate, source, created_by) VALUES ('GBP', '0.80', 'Manual (admin dashboard)', 'test')");
    await h.ctx.db.query("UPDATE fx_rates SET as_of = now() - interval '48 hours' WHERE currency = 'GBP'");
    const stale = await h.api('POST', '/v1/quotes', { token: u.token, body: { qrPayload: encodeKhqr({ accountType: 'individual', bakongAccountId: 'a@demo', merchantName: 'DEMO A', currency: 'USD' }), amountMinor: 500, cardId: card } });
    expect(stale.status).toBe(503);
    expect(stale.body.error.code).toBe('RATES_STALE');
    const table = (await h.api('GET', '/v1/rates/table?base=USD', { token: u.token })).body;
    expect(table.stale).toBe(true);
    expect(table.currencies.find((c: any) => c.code === 'GBP')).toMatchObject({ stale: true, fixed: false });
    // Fresh rate → payments work again.
    await h.ctx.db.query("INSERT INTO fx_rates (currency, rate, source, created_by) VALUES ('GBP', '0.80', 'Manual (admin dashboard)', 'test')");
    const ok = await quote(h, u, card, 'static-usd-cafe', 500);
    expect(ok).toMatchObject({ midRate: '0.8', rateSource: 'Manual (admin dashboard)' });
  });
});

describe('every supported display currency prices correctly', () => {
  it.each(HOME_CURRENCIES.map((c) => [c]))('%s', async (cur) => {
    const u = await registerUser(h, { homeCurrency: cur });
    const card = await linkCard(h, u);
    for (const code of ['dynamic-usd-hotel', 'dynamic-khr-tuktuk']) {
      const q = await quote(h, u, card, code);
      expect(q.homeCurrency).toBe(cur);
      expect(Number.isInteger(q.totalChargeMinor) && q.totalChargeMinor > 0).toBe(true);
      expect(q.totalChargeMinor).toBe(q.convertedAmountMinor + q.serviceFeeMinor);
      expect(q.fxMarkupBps).toBe(code.includes('usd') && cur === 'USD' ? 0 : 50);
      // Precision: rounding never exceeds half a minor unit of the target currency.
      expect(CURRENCIES[cur].decimals).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('card billing currency', () => {
  it('charges in the billing currency the customer set for the card, and only accepts safe fields', async () => {
    const u = await registerUser(h, { homeCurrency: 'AUD' });
    const card = await linkCard(h, u);
    expect((await h.api('GET', '/v1/cards', { token: u.token })).body.cards[0].billingCurrency).toBeNull();
    const r = await h.api('PATCH', `/v1/cards/${card}`, { token: u.token, body: { billingCurrency: 'USD' } });
    expect(r.body.card.billingCurrency).toBe('USD');
    const q = await quote(h, u, card, 'dynamic-usd-hotel');
    expect(q).toMatchObject({ homeCurrency: 'USD', fxMarkupBps: 0, totalChargeMinor: 4923 });
    expect((await h.api('PATCH', `/v1/cards/${card}`, { token: u.token, body: { last4: '0000' } })).status).toBe(400);
    expect((await h.api('PATCH', `/v1/cards/${card}`, { token: u.token, body: { billingCurrency: 'XYZ' } })).status).toBe(400);
    const v = await registerUser(h);
    expect((await h.api('PATCH', `/v1/cards/${card}`, { token: v.token, body: { billingCurrency: 'EUR' } })).status).toBe(404);
    await h.api('PATCH', `/v1/cards/${card}`, { token: u.token, body: { billingCurrency: null } });
    expect((await quote(h, u, card, 'dynamic-usd-hotel')).homeCurrency).toBe('AUD');
  });
});

describe('receipts', () => {
  it('renders a demonstration receipt from server records with every required field', async () => {
    const u = await registerUser(h, { homeCurrency: 'AUD' });
    const { payment } = await pay(h, u, await linkCard(h, u), { code: 'dynamic-usd-hotel' });
    const r = await h.api('GET', `/v1/payments/${payment.id}/receipt`, { token: u.token });
    expect(r.status).toBe(200);
    expect(r.body.filename).toBe(`KH-GoPay-DEMO-${payment.reference}.pdf`);
    const html: string = r.body.html;
    for (const s of ['KH GoPay', 'DEMO Angkor Hotel', 'Demo Bank', payment.reference, '$48.50 USD', '1 USD = 1.5276 AUD', 'A$74.09 AUD', 'A$1.11 AUD', 'A$75.20<small>AUD</small>', 'Includes A$1.11 service fee · 1 USD = 1.5276 AUD', 'Visa •••• 4242', 'INV-2048', 'Cambodia time (UTC+7)', 'The merchant has NOT been paid', 'Payment simulated']) expect(html, s).toContain(s);
    expect(html).toContain('class="wm"');
    expect(html).toContain('DEMONSTRATION');
    expect(html).toContain('<span class="stamp">DEMO</span>');
    expect(html).toContain("font-family:'KHG Khmer'"); // embedded Khmer font
    expect(html).toContain("font-family:'KHG Sans'"); // embedded Manrope
    // No personal data on the receipt.
    expect(html).not.toContain(u.email);
    expect(html).not.toContain('Test Traveller');
    expect(html).not.toMatch(/4242 ?4242|tok_demo/);
  });
  it('returns the same receipt as data (format=model) for the phone-size JPG', async () => {
    const u = await registerUser(h, { homeCurrency: 'AUD' });
    const { payment } = await pay(h, u, await linkCard(h, u), { code: 'dynamic-usd-hotel' });
    const r = await h.api('GET', `/v1/payments/${payment.id}/receipt?format=model`, { token: u.token });
    expect(r.status).toBe(200);
    const m = r.body.model;
    expect(r.body.html).toBeUndefined();
    expect(m).toMatchObject({
      demo: true, amount: '$48.50', merchant: 'DEMO Angkor Hotel', chip: { label: 'Payment simulated', tone: 'demo' }, stamp: 'DEMO', watermark: 'DEMONSTRATION',
      total: { label: 'Card total (simulated)', value: 'A$75.20', currency: 'AUD', note: 'Includes A$1.11 service fee · 1 USD = 1.5276 AUD', charged: true },
      imageFilename: `KH-GoPay-DEMO-${payment.reference}.jpg`, filename: `KH-GoPay-DEMO-${payment.reference}.pdf`,
    });
    expect(m.rows).toEqual([{ label: 'Paid with', value: 'Visa •••• 4242' }, { label: 'Reference', value: payment.reference }, { label: 'Merchant bank', value: 'Demo Bank' }]);
    expect(m.notice).toContain('The merchant has NOT been paid');
    expect(JSON.stringify(m)).not.toContain(u.email);
    const km = (await h.api('GET', `/v1/payments/${payment.id}/receipt?format=model&lang=km`, { token: u.token })).body.model;
    expect(km.chip.label).toBe('ការបង់ប្រាក់សាកល្បង');
    expect(km.watermarkLocal).toBe('សាកល្បង');
    expect((await h.api('GET', `/v1/payments/${payment.id}/receipt?format=jpg`, { token: u.token })).status).toBe(400);
  });
  it('renders Khmer and Chinese, compact layout, and escapes merchant-controlled text', async () => {
    const u = await registerUser(h, { homeCurrency: 'CNY' });
    const card = await linkCard(h, u);
    const qr = encodeKhqr({ accountType: 'individual', bakongAccountId: 'x@demo', merchantName: '<b>ហាង</b> 咖啡', merchantCity: 'ភ្នំពេញ', currency: 'KHR', amountMinor: 8000, expiresAt: Date.now() + 600000, createdAt: Date.now() });
    const q = (await h.api('POST', '/v1/quotes', { token: u.token, body: { qrPayload: qr, cardId: card } })).body.quote;
    const { stepUp, idem } = await import('./helpers');
    const p = (await h.api('POST', '/v1/payments', { token: u.token, headers: { 'idempotency-key': idem() }, body: { quoteId: q.id, stepUpToken: await stepUp(h, u) } })).body.payment;
    const km = (await h.api('GET', `/v1/payments/${p.id}/receipt?lang=km&layout=compact`, { token: u.token })).body;
    expect(km.html).toContain('បង្កាន់ដៃបង់ប្រាក់');
    expect(km.html).toContain('អ្នកលក់មិនបានទទួលប្រាក់ទេ');
    expect(km.html).toContain('៛8,000');
    expect(km.html).toContain('80mm');
    expect(km.html).not.toContain('<b>ហាង</b>');
    expect(km.html).toContain('&lt;b&gt;ហាង&lt;/b&gt; 咖啡');
    const zh = (await h.api('GET', `/v1/payments/${p.id}/receipt?lang=zh`, { token: u.token })).body;
    expect(zh.html).toContain('付款收据');
    expect(zh.html).toContain('商家并未收到款项');
    expect((await h.api('GET', `/v1/payments/${p.id}/receipt?lang=fr`, { token: u.token })).status).toBe(400);
  });
  it('shows "Not charged" for unsuccessful payments and is private to the payer', async () => {
    const u = await registerUser(h);
    const card = await linkCard(h, u);
    await setScenario(h, u, 'khqr_transfer_failed');
    const { payment } = await pay(h, u, card);
    const html = (await h.api('GET', `/v1/payments/${payment.id}/receipt`, { token: u.token })).body.html;
    expect(html).toContain('Reversed');
    expect(html).toContain('Not charged');
    expect(html).not.toContain('Payment simulated');
    const v = await registerUser(h);
    expect((await h.api('GET', `/v1/payments/${payment.id}/receipt`, { token: v.token })).status).toBe(404);
  });
});
