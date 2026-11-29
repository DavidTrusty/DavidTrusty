import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signWebhook } from '../src/lib/crypto';
import { deliverSimWebhooks } from '../src/modules/lab';
import { WEBHOOK_SECRET, harness, idem, ledgerOf, linkCard, pay, quote, registerUser, setScenario, stepUp, type Harness } from './helpers';

let h: Harness;
beforeAll(async () => { h = await harness(); });
afterAll(async () => { await h.close(); });

const states = async (id: string) => (await h.ctx.db.query('SELECT to_state FROM payment_events WHERE payment_id = $1 ORDER BY id', [id])).rows.map((r) => r.to_state);
const balanced = (rows: any[]) => {
  const t = new Map<string, number>();
  for (const r of rows) t.set(`${r.kind}:${r.currency}`, (t.get(`${r.kind}:${r.currency}`) ?? 0) + (r.direction === 'debit' ? r.amount_minor : -r.amount_minor));
  return [...t.values()].every((v) => v === 0);
};
const getPayment = async (u: any, id: string) => (await h.api('GET', `/v1/payments/${id}`, { token: u.token })).body.payment;

describe('successful payment', () => {
  it('authorises, settles, captures and writes a balanced ledger', async () => {
    const u = await registerUser(h, { homeCurrency: 'AUD' });
    const { res, payment, quote: q } = await pay(h, u, await linkCard(h, u), { amountMinor: 1000 });
    expect(res.status).toBe(201);
    expect(payment).toMatchObject({ status: 'succeeded', state: 'succeeded', simulated: true, environment: 'demo', charged: true, totalChargeMinor: q.totalChargeMinor, authMethod: 'passcode' });
    expect(payment.reference).toMatch(/^KHG-[A-Z2-9]{5}-[A-Z2-9]{5}$/);
    expect(await states(payment.id)).toEqual(['created', 'authorizing', 'authorized', 'settling', 'capturing', 'succeeded']);
    const ledger = await ledgerOf(h, payment.id);
    expect(balanced(ledger)).toBe(true);
    expect(ledger.find((l) => l.account === 'card_scheme_receivable')).toMatchObject({ direction: 'debit', amount_minor: 1551, currency: 'AUD' });
    expect(ledger.find((l) => l.account === 'service_fee_revenue')).toMatchObject({ direction: 'credit', amount_minor: 23 });
    expect(ledger.find((l) => l.account === 'fx_markup_revenue')).toMatchObject({ direction: 'credit', amount_minor: 8 });
    expect(ledger.find((l) => l.account === 'khqr_settlement_payable')).toMatchObject({ direction: 'credit', amount_minor: 1000, currency: 'USD' });
    const n = (await h.api('GET', '/v1/notifications', { token: u.token })).body;
    expect(n.notifications[0].title).toContain('simulated');
    // Provider references are internal and not exposed to the customer.
    expect(JSON.stringify(payment)).not.toContain('_sim_');
  });
});

describe('payment authentication', () => {
  it('requires a valid, unused, session-bound step-up token', async () => {
    const u = await registerUser(h);
    const other = await registerUser(h);
    const card = await linkCard(h, u);
    const q = await quote(h, u, card, 'static-usd-cafe', 700);
    const post = (body: any, key = idem()) => h.api('POST', '/v1/payments', { token: u.token, headers: { 'idempotency-key': key }, body });
    expect((await post({ quoteId: q.id })).body.error.code).toBe('STEP_UP_REQUIRED');
    expect((await post({ quoteId: q.id, stepUpToken: 'kgsu_forged_token_value' })).body.error.code).toBe('STEP_UP_REQUIRED');
    expect((await post({ quoteId: q.id, stepUpToken: await stepUp(h, other) })).body.error.code).toBe('STEP_UP_REQUIRED');
    const token = await stepUp(h, u);
    expect((await post({ quoteId: q.id, stepUpToken: token })).status).toBe(201);
    const q2 = await quote(h, u, card, 'static-usd-cafe', 800);
    expect((await post({ quoteId: q2.id, stepUpToken: token })).body.error.code).toBe('STEP_UP_REQUIRED'); // single use
    expect((await h.ctx.db.query('SELECT COUNT(*)::int AS n FROM payments WHERE user_id = $1', [u.id])).rows[0].n).toBe(1);
  });
  it('rejects client-supplied amounts, statuses and recipients on the payment request', async () => {
    const u = await registerUser(h);
    const q = await quote(h, u, await linkCard(h, u), 'static-usd-cafe', 700);
    for (const extra of [{ amountMinor: 1 }, { totalChargeMinor: 1 }, { status: 'succeeded' }, { serviceFeeMinor: 0 }, { recipient: { name: 'x' } }]) {
      const r = await h.api('POST', '/v1/payments', { token: u.token, headers: { 'idempotency-key': idem() }, body: { quoteId: q.id, stepUpToken: await stepUp(h, u), ...extra } });
      expect(r.status, JSON.stringify(extra)).toBe(400);
    }
    // There is no API to modify a payment after creation.
    const { payment } = await pay(h, u, (await h.api('GET', '/v1/cards', { token: u.token })).body.cards[0].id, { amountMinor: 300 });
    for (const m of ['PUT', 'PATCH', 'DELETE']) expect((await h.api(m, `/v1/payments/${payment.id}`, { token: u.token, body: { status: 'refunded' } })).status).toBe(404);
  });
  it("cannot use another user's quote or read another user's payment", async () => {
    const u = await registerUser(h);
    const v = await registerUser(h);
    const { payment } = await pay(h, u, await linkCard(h, u));
    expect((await h.api('GET', `/v1/payments/${payment.id}`, { token: v.token })).status).toBe(404);
    const q = await quote(h, u, (await h.api('GET', '/v1/cards', { token: u.token })).body.cards[0].id, 'static-usd-cafe', 900);
    const r = await h.api('POST', '/v1/payments', { token: v.token, headers: { 'idempotency-key': idem() }, body: { quoteId: q.id, stepUpToken: await stepUp(h, v) } });
    expect(r.status).toBe(404);
  });
  it('rejects expired quotes', async () => {
    const u = await registerUser(h);
    const q = await quote(h, u, await linkCard(h, u), 'static-usd-cafe', 700);
    await h.ctx.db.query('ALTER TABLE quotes DISABLE TRIGGER quotes_guard');
    await h.ctx.db.query("UPDATE quotes SET expires_at = now() - interval '1 second' WHERE id = $1", [q.id]);
    await h.ctx.db.query('ALTER TABLE quotes ENABLE TRIGGER quotes_guard');
    const r = await h.api('POST', '/v1/payments', { token: u.token, headers: { 'idempotency-key': idem() }, body: { quoteId: q.id, stepUpToken: await stepUp(h, u) } });
    expect(r.body.error.code).toBe('QUOTE_EXPIRED');
  });
});

describe('duplicate-payment prevention', () => {
  it('replays the original result for a repeated idempotency key', async () => {
    const u = await registerUser(h);
    const card = await linkCard(h, u);
    const key = idem();
    const first = await pay(h, u, card, { key, amountMinor: 1200 });
    const again = await h.api('POST', '/v1/payments', { token: u.token, headers: { 'idempotency-key': key }, body: { quoteId: first.quote.id } });
    expect(again.status).toBe(200);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body.payment.id).toBe(first.payment.id);
    const rows = await h.ctx.db.query('SELECT COUNT(*)::int AS n FROM payments WHERE user_id = $1', [u.id]);
    expect(rows.rows[0].n).toBe(1);
    expect((await h.ctx.db.query("SELECT COUNT(*)::int AS n FROM sim_provider_ops WHERE reference = $1 AND kind = 'card_auth'", [first.payment.id])).rows[0].n).toBe(1);
  });
  it('creates exactly one payment and one authorisation under concurrent identical requests', async () => {
    const u = await registerUser(h);
    const q = await quote(h, u, await linkCard(h, u), 'static-usd-cafe', 1300);
    const key = idem();
    const tokens = await Promise.all([1, 2, 3, 4, 5].map(() => stepUp(h, u)));
    const results = await Promise.all(tokens.map((t) => h.api('POST', '/v1/payments', { token: u.token, headers: { 'idempotency-key': key }, body: { quoteId: q.id, stepUpToken: t } })));
    const ids = new Set(results.filter((r) => r.status < 300).map((r) => r.body.payment.id));
    expect(ids.size).toBe(1);
    expect(results.every((r) => r.status === 200 || r.status === 201)).toBe(true);
    const id = [...ids][0]!;
    expect((await h.ctx.db.query('SELECT COUNT(*)::int AS n FROM payments WHERE quote_id = $1', [q.id])).rows[0].n).toBe(1);
    expect((await h.ctx.db.query("SELECT COUNT(*)::int AS n FROM sim_provider_ops WHERE reference = $1", [id])).rows[0].n).toBe(3); // auth, transfer, capture — once each
    expect((await ledgerOf(h, id)).filter((l) => l.account === 'card_scheme_receivable')).toHaveLength(1);
  });
  it('refuses a second payment for the same quote under a different key, and key reuse for another quote', async () => {
    const u = await registerUser(h);
    const card = await linkCard(h, u);
    const first = await pay(h, u, card, { amountMinor: 1400 });
    const second = await h.api('POST', '/v1/payments', { token: u.token, headers: { 'idempotency-key': idem() }, body: { quoteId: first.quote.id, stepUpToken: await stepUp(h, u), confirmDuplicate: true } });
    expect(second.body.error.code).toBe('QUOTE_ALREADY_USED');
    const key = idem();
    await pay(h, u, card, { key, amountMinor: 1500 });
    const q2 = await quote(h, u, card, 'static-usd-cafe', 1600);
    expect((await h.api('POST', '/v1/payments', { token: u.token, headers: { 'idempotency-key': key }, body: { quoteId: q2.id, stepUpToken: await stepUp(h, u) } })).body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect((await h.api('POST', '/v1/payments', { token: u.token, body: { quoteId: q2.id, stepUpToken: await stepUp(h, u) } })).body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
  });
  it('warns before paying the same recipient the same amount twice in a row', async () => {
    const u = await registerUser(h);
    const card = await linkCard(h, u);
    await pay(h, u, card, { code: 'dynamic-usd-restaurant' });
    const again = await pay(h, u, card, { code: 'dynamic-usd-restaurant', confirmDuplicate: false });
    expect(again.res.status).toBe(409);
    expect(again.res.body.error.code).toBe('DUPLICATE_SUSPECTED');
    // The quote is NOT consumed by the warning, so the user can confirm and proceed.
    const confirmed = await h.api('POST', '/v1/payments', { token: u.token, headers: { 'idempotency-key': idem() }, body: { quoteId: again.quote.id, stepUpToken: await stepUp(h, u), confirmDuplicate: true } });
    expect(confirmed.body.payment.status).toBe('succeeded');
  });
});

describe('declines', () => {
  it.each([
    ['tok_demo_visa_insufficient', 'insufficient_funds'],
    ['tok_demo_visa_declined', 'card_declined'],
    ['tok_demo_visa_expired', 'expired_card'],
    ['tok_demo_mc_auth_failed', 'authentication_failed'],
  ])('test card %s → declined (%s), nothing settled, no ledger entries', async (token, reason) => {
    const u = await registerUser(h);
    const { payment } = await pay(h, u, await linkCard(h, u, token));
    expect(payment).toMatchObject({ status: 'declined', declineReason: reason, charged: false });
    expect(await states(payment.id)).toEqual(['created', 'authorizing', 'declined']);
    expect(await ledgerOf(h, payment.id)).toHaveLength(0);
    expect((await h.ctx.db.query("SELECT 1 FROM sim_provider_ops WHERE reference = $1 AND kind = 'khqr_transfer'", [payment.id])).rowCount).toBe(0);
  });
  it('raises a risk alert after repeated declines', async () => {
    const u = await registerUser(h);
    const card = await linkCard(h, u, 'tok_demo_visa_declined');
    for (let i = 0; i < 3; i++) await pay(h, u, card, { amountMinor: 500 + i });
    expect((await h.ctx.db.query("SELECT 1 FROM risk_alerts WHERE user_id = $1 AND type = 'repeated_declines'", [u.id])).rowCount).toBeGreaterThan(0);
  });
});

describe('failure recovery scenarios', () => {
  it('bank timeout: stays pending, is NOT re-sent, and resolves to failed/not charged by status inquiry', async () => {
    const u = await registerUser(h);
    const card = await linkCard(h, u);
    await setScenario(h, u, 'bank_timeout');
    const { payment } = await pay(h, u, card);
    expect(payment).toMatchObject({ status: 'pending', state: 'authorization_unknown', charged: false });
    // Advancing again must not send a second authorisation.
    await h.ctx.engine.advance(payment.id);
    expect((await getPayment(u, payment.id)).state).toBe('authorization_unknown');
    const resolved = await h.api('POST', `/v1/lab/payments/${payment.id}/resolve`, { token: u.token });
    expect(resolved.body.payment).toMatchObject({ status: 'failed', failureCode: 'AUTHORISATION_TIMEOUT', charged: false });
    expect(await ledgerOf(h, payment.id)).toHaveLength(0);
  });
  it('failed KHQR transfer after authorisation: the card hold is released automatically', async () => {
    const u = await registerUser(h);
    const card = await linkCard(h, u);
    await setScenario(h, u, 'khqr_transfer_failed');
    const { payment } = await pay(h, u, card);
    expect(payment).toMatchObject({ status: 'reversed', charged: false, failureCode: 'RECIPIENT_BANK_REJECTED' });
    expect(await states(payment.id)).toEqual(['created', 'authorizing', 'authorized', 'settling', 'reversing', 'reversed']);
    expect((await h.ctx.db.query("SELECT status FROM sim_provider_ops WHERE reference = $1 AND kind = 'card_void'", [payment.id])).rows[0].status).toBe('voided');
    expect((await h.ctx.db.query("SELECT 1 FROM sim_provider_ops WHERE reference = $1 AND kind = 'card_capture'", [payment.id])).rowCount).toBe(0);
    expect(await ledgerOf(h, payment.id)).toHaveLength(0);
  });
  it('delayed confirmation: success is shown only after the signed webhook arrives', async () => {
    const u = await registerUser(h);
    const card = await linkCard(h, u);
    await setScenario(h, u, 'delayed_confirmation');
    const { payment } = await pay(h, u, card);
    expect(payment).toMatchObject({ status: 'pending', state: 'settlement_unknown', charged: false });
    expect(await ledgerOf(h, payment.id)).toHaveLength(0);
    expect(await deliverSimWebhooks(h.app, h.ctx, true)).toBe(1);
    const after = await getPayment(u, payment.id);
    expect(after).toMatchObject({ status: 'succeeded', charged: true });
    expect(balanced(await ledgerOf(h, payment.id))).toBe(true);
  });
  it('merchant settled but card confirmation delayed: pending until capture is confirmed', async () => {
    const u = await registerUser(h);
    const card = await linkCard(h, u);
    await setScenario(h, u, 'delayed_card_capture');
    const { payment } = await pay(h, u, card);
    expect(payment).toMatchObject({ status: 'pending', state: 'capture_pending' });
    expect((await ledgerOf(h, payment.id)).map((l) => l.kind)).toEqual(['settlement', 'settlement']);
    await deliverSimWebhooks(h.app, h.ctx, true);
    expect((await getPayment(u, payment.id)).status).toBe('succeeded');
  });
  it('automatic reversal: settlement times out, later fails, authorisation is voided', async () => {
    const u = await registerUser(h);
    const card = await linkCard(h, u);
    await setScenario(h, u, 'automatic_reversal');
    const { payment } = await pay(h, u, card);
    expect(payment.status).toBe('pending');
    await deliverSimWebhooks(h.app, h.ctx, true);
    const after = await getPayment(u, payment.id);
    expect(after).toMatchObject({ status: 'reversed', charged: false, failureCode: 'SETTLEMENT_TIMEOUT' });
    expect(await ledgerOf(h, payment.id)).toHaveLength(0);
  });
  it('recovers a payment whose process crashed mid-flight, without double charging', async () => {
    const u = await registerUser(h);
    const card = await linkCard(h, u);
    const q = await quote(h, u, card, 'static-usd-cafe', 2100);
    const { payment } = await h.ctx.engine.create({ userId: u.id, kycStatus: 'approved', quoteId: q.id, idempotencyKey: idem(), authMethod: 'passcode' });
    // Simulate a crash after the provider approved but before we recorded it.
    await h.ctx.db.query("UPDATE payments SET state = 'authorizing' WHERE id = $1", [payment.id]);
    await h.ctx.providers.cards.authorise({ reference: payment.id, cardToken: 'tok_demo_visa_debit', amountMinor: q.totalChargeMinor, currency: 'AUD' });
    const summary: any = await h.ctx.engine.reconcile('test', 0);
    expect(summary.resolved).toBeGreaterThanOrEqual(1);
    expect((await getPayment(u, payment.id)).status).toBe('succeeded');
    expect((await h.ctx.db.query("SELECT COUNT(*)::int AS n FROM sim_provider_ops WHERE reference = $1 AND kind = 'card_auth'", [payment.id])).rows[0].n).toBe(1);
    expect(summary.unbalancedLedgerGroups).toBe(0);
    expect(summary.paymentsWithLedgerMismatch).toEqual([]);
  });
});

describe('refunds', () => {
  it('refunds a successful payment with reversing ledger entries; cannot refund twice or refund non-successes', async () => {
    const u = await registerUser(h);
    const card = await linkCard(h, u);
    const { payment } = await pay(h, u, card, { amountMinor: 2500 });
    const r = await h.api('POST', `/v1/lab/payments/${payment.id}/refund`, { token: u.token });
    expect(r.body.payment.status).toBe('refunded');
    const ledger = await ledgerOf(h, payment.id);
    expect(balanced(ledger)).toBe(true);
    const net = (acct: string) => ledger.filter((l) => l.account === acct).reduce((s, l) => s + (l.direction === 'credit' ? l.amount_minor : -l.amount_minor), 0);
    expect(net('service_fee_revenue')).toBe(0);
    expect(net('card_scheme_receivable')).toBe(0);
    expect((await h.api('POST', `/v1/lab/payments/${payment.id}/refund`, { token: u.token })).body.error.code).toBe('NOT_REFUNDABLE');
    const declined = await pay(h, u, await linkCard(h, u, 'tok_demo_visa_declined'));
    await h.api('POST', `/v1/cards/${declined.quote.card.id}/default`, { token: u.token });
    expect((await h.api('POST', `/v1/lab/payments/${declined.payment.id}/refund`, { token: u.token })).body.error.code).toBe('NOT_REFUNDABLE');
  });
});

describe('webhook security', () => {
  const send = (body: object, signature?: string) => {
    const raw = JSON.stringify(body);
    return h.app.inject({ method: 'POST', url: '/v1/webhooks/demo', headers: { 'content-type': 'application/json', ...(signature === undefined ? {} : { 'x-khgopay-signature': signature === 'valid' ? signWebhook(WEBHOOK_SECRET, raw) : signature }) }, payload: raw });
  };
  it('rejects unsigned, wrongly signed, stale and unknown-provider webhooks', async () => {
    const u = await registerUser(h);
    const card = await linkCard(h, u);
    await setScenario(h, u, 'delayed_confirmation');
    const { payment } = await pay(h, u, card);
    const evt = { id: `evt_${randomUUID()}`, type: 'khqr.transfer.succeeded', reference: payment.id, providerRef: 'forged' };
    const raw = JSON.stringify(evt);
    expect((await send(evt)).statusCode).toBe(401);
    expect((await send(evt, 't=1,v1=deadbeef')).statusCode).toBe(401);
    expect((await send(evt, signWebhook('wrong-secret-wrong-secret', raw))).statusCode).toBe(401);
    expect((await send(evt, signWebhook(WEBHOOK_SECRET, raw, Math.floor(Date.now() / 1000) - 3600))).statusCode).toBe(401); // replay of an old signature
    expect((await h.app.inject({ method: 'POST', url: '/v1/webhooks/unknownbank', headers: { 'content-type': 'application/json' }, payload: raw })).statusCode).toBe(401);
    // A forged "success" never moves the payment.
    expect((await getPayment(u, payment.id)).status).toBe('pending');
    expect((await h.ctx.db.query("SELECT 1 FROM risk_alerts WHERE type = 'webhook_signature_invalid'")).rowCount).toBeGreaterThan(0);
    // A body altered after signing fails verification.
    const tampered = await h.app.inject({ method: 'POST', url: '/v1/webhooks/demo', headers: { 'content-type': 'application/json', 'x-khgopay-signature': signWebhook(WEBHOOK_SECRET, raw) }, payload: raw.replace('forged', 'forgee') });
    expect(tampered.statusCode).toBe(401);
  });
  it('processes a valid event once and ignores duplicates and out-of-order events', async () => {
    const u = await registerUser(h);
    const card = await linkCard(h, u);
    await setScenario(h, u, 'delayed_confirmation');
    const { payment } = await pay(h, u, card);
    const evt = { id: `evt_${randomUUID()}`, type: 'khqr.transfer.succeeded', reference: payment.id, providerRef: 'kh_ok' };
    expect((await send(evt, 'valid')).json()).toMatchObject({ received: true, result: 'applied' });
    expect((await send(evt, 'valid')).json()).toMatchObject({ duplicate: true });
    // A late "failed" event for an already-succeeded payment cannot reverse it.
    expect((await send({ id: `evt_${randomUUID()}`, type: 'khqr.transfer.failed', reference: payment.id, code: 'LATE' }, 'valid')).json().result).toBe('ignored_state');
    expect((await getPayment(u, payment.id)).status).toBe('succeeded');
    expect((await ledgerOf(h, payment.id)).filter((l) => l.account === 'card_scheme_receivable')).toHaveLength(1);
    expect((await send({ id: 'x', type: 'payment.made.up', reference: payment.id }, 'valid')).statusCode).toBe(400);
  });
});

describe('database integrity', () => {
  it('forbids illegal state transitions, even with direct SQL', async () => {
    const u = await registerUser(h);
    const declined = await pay(h, u, await linkCard(h, u, 'tok_demo_visa_declined'));
    await expect(h.ctx.db.query("UPDATE payments SET state = 'succeeded', status = 'succeeded' WHERE id = $1", [declined.payment.id])).rejects.toThrow(/illegal payment state transition/);
    await expect(h.ctx.db.query("UPDATE payments SET user_id = $2 WHERE id = $1", [declined.payment.id, randomUUID()])).rejects.toThrow(/immutable/);
    await expect(h.ctx.db.query('DELETE FROM payments WHERE id = $1', [declined.payment.id])).rejects.toThrow(/append-only/);
  });
  it('keeps the ledger, payment events and audit log append-only', async () => {
    const u = await registerUser(h);
    const { payment } = await pay(h, u, await linkCard(h, u));
    await expect(h.ctx.db.query('UPDATE ledger_entries SET amount_minor = 1 WHERE payment_id = $1', [payment.id])).rejects.toThrow(/append-only/);
    await expect(h.ctx.db.query('DELETE FROM ledger_entries WHERE payment_id = $1', [payment.id])).rejects.toThrow(/append-only/);
    await expect(h.ctx.db.query('DELETE FROM payment_events WHERE payment_id = $1', [payment.id])).rejects.toThrow(/append-only/);
    await expect(h.ctx.db.query("UPDATE audit_logs SET action = 'x'")).rejects.toThrow(/append-only/);
    await expect(h.ctx.db.query('TRUNCATE ledger_entries')).rejects.toThrow(/append-only/);
  });
  it('keeps quotes immutable once issued', async () => {
    const u = await registerUser(h);
    const q = await quote(h, u, await linkCard(h, u), 'static-usd-cafe', 5000);
    await expect(h.ctx.db.query('UPDATE quotes SET total_minor = 1, fee_minor = 0 WHERE id = $1', [q.id])).rejects.toThrow(/immutable/);
    await expect(h.ctx.db.query("UPDATE quotes SET recipient_account = 'thief@demo' WHERE id = $1", [q.id])).rejects.toThrow(/immutable/);
  });
  it('cannot record the same ledger posting twice', async () => {
    const u = await registerUser(h);
    const { payment } = await pay(h, u, await linkCard(h, u));
    const row = (await h.ctx.db.query("SELECT * FROM ledger_entries WHERE payment_id = $1 AND kind = 'capture' LIMIT 1", [payment.id])).rows[0];
    await expect(h.ctx.db.query('INSERT INTO ledger_entries (entry_group, payment_id, kind, account, direction, amount_minor, currency) VALUES ($1,$2,$3,$4,$5,$6,$7)', [randomUUID(), payment.id, row.kind, row.account, row.direction, row.amount_minor, row.currency])).rejects.toThrow(/duplicate key/);
  });
});

describe('limits and velocity', () => {
  it('enforces per-transaction and daily limits, lower for unverified customers', async () => {
    const u = await registerUser(h, { homeCurrency: 'USD', approveKyc: false });
    const card = await linkCard(h, u);
    const over = await pay(h, u, card, { amountMinor: 100_01 });
    expect(over.res.status).toBe(422);
    expect(over.res.body.error.code).toBe('LIMIT_PER_TRANSACTION');
    for (const amt of [100_00, 99_00, 98_00]) expect((await pay(h, u, card, { amountMinor: amt })).payment.status).toBe('succeeded');
    expect((await pay(h, u, card, { amountMinor: 50_00 })).res.body.error.code).toBe('LIMIT_DAILY');
    // After verification the higher limits apply.
    await h.ctx.db.query("UPDATE users SET kyc_status = 'approved' WHERE id = $1", [u.id]);
    expect((await pay(h, u, card, { amountMinor: 50_00 })).payment.status).toBe('succeeded');
    expect((await pay(h, u, card, { amountMinor: 500_01 })).res.body.error.code).toBe('LIMIT_PER_TRANSACTION');
  });
  it('blocks rapid-fire payments and raises an alert', async () => {
    const u = await registerUser(h);
    const card = await linkCard(h, u);
    for (let i = 0; i < 6; i++) expect((await pay(h, u, card, { amountMinor: 100 + i })).res.status).toBe(201);
    const blocked = await pay(h, u, card, { amountMinor: 999 });
    expect(blocked.res.status).toBe(429);
    expect(blocked.res.body.error.code).toBe('VELOCITY_LIMIT');
    expect((await h.ctx.db.query("SELECT 1 FROM risk_alerts WHERE user_id = $1 AND type = 'velocity_limit'", [u.id])).rowCount).toBe(1);
  });
});

describe('history, filters, analytics and support', () => {
  it('searches and filters payment history', async () => {
    const u = await registerUser(h);
    const card = await linkCard(h, u);
    await pay(h, u, card, { code: 'dynamic-usd-hotel' });
    await pay(h, u, card, { code: 'dynamic-khr-tuktuk' });
    await setScenario(h, u, 'khqr_transfer_failed');
    await pay(h, u, card, { code: 'dynamic-usd-restaurant' });
    const list = async (qs: string) => (await h.api('GET', `/v1/payments?${qs}`, { token: u.token })).body.payments;
    expect(await list('')).toHaveLength(3);
    expect((await list('q=angkor')).map((p: any) => p.recipient.name)).toEqual(['DEMO Angkor Hotel']);
    expect((await list('currency=KHR')).map((p: any) => p.transactionCurrency)).toEqual(['KHR']);
    expect((await list('status=reversed'))[0].recipient.name).toBe('DEMO Kampot Kitchen');
    expect(await list('minUsdMinor=4000')).toHaveLength(1);
    expect(await list('maxUsdMinor=400')).toHaveLength(1);
    expect(await list(`from=${new Date(Date.now() + 60_000).toISOString()}`)).toHaveLength(0);
    expect((await h.api('GET', '/v1/payments?status=hacked', { token: u.token })).status).toBe(400);
    const summary = (await h.api('GET', '/v1/payments/summary?period=daily', { token: u.token })).body;
    expect(summary.buckets[0].count).toBe(2);
    expect(summary.categories.map((c: any) => c.category).sort()).toEqual(['accommodation', 'transport']);
  });
  it('lets a customer report a problem with their own payment only', async () => {
    const u = await registerUser(h);
    const v = await registerUser(h);
    const { payment } = await pay(h, u, await linkCard(h, u));
    const body = { category: 'payment_problem', subject: 'Merchant says not received', message: 'The cafe did not get a confirmation.', paymentId: payment.id };
    expect((await h.api('POST', '/v1/support/tickets', { token: v.token, body })).status).toBe(404);
    const t = await h.api('POST', '/v1/support/tickets', { token: u.token, body });
    expect(t.body.ticket.status).toBe('open');
    expect((await h.api('GET', '/v1/support/tickets', { token: u.token })).body.tickets[0].messages).toHaveLength(1);
    expect((await h.api('GET', '/v1/support/tickets', { token: v.token })).body.tickets).toHaveLength(0);
  });
});
