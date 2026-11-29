import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PRODUCTION_APPROVAL_PHRASE, loadConfig } from '../src/config';
import { buildApp } from '../src/app';
import { redact } from '../src/lib/redact';
import { createPool } from '../src/lib/db';
import { CODES, TEST_DB, WEBHOOK_SECRET, adminLogin, harness, linkCard, pay, quote, registerUser, setScenario, type Harness } from './helpers';

describe('administration dashboard API', () => {
  let h: Harness;
  beforeAll(async () => { h = await harness(); });
  afterAll(async () => { await h.close(); });

  it('authenticates administrators and locks out brute force', async () => {
    expect((await h.api('GET', '/admin/v1/overview')).status).toBe(401);
    const ok = await h.api('POST', '/admin/v1/auth/login', { body: { email: 'owner@test.local', password: 'Owner-Pass-123' } });
    expect(ok.body.admin.role).toBe('admin');
    // A customer token is not an admin token, and vice versa.
    const u = await registerUser(h);
    expect((await h.api('GET', '/admin/v1/overview', { token: u.token })).status).toBe(401);
    expect((await h.api('GET', '/v1/me', { token: ok.body.token })).status).toBe(401);
    for (let i = 0; i < 5; i++) await h.api('POST', '/admin/v1/auth/login', { body: { email: 'owner@test.local', password: 'wrong' } });
    expect((await h.api('POST', '/admin/v1/auth/login', { body: { email: 'owner@test.local', password: 'Owner-Pass-123' } })).status).toBe(423);
  });

  it('enforces role-based access control', async () => {
    const viewer = await adminLogin(h, 'viewer');
    const support = await adminLogin(h, 'support');
    const compliance = await adminLogin(h, 'compliance');
    const admin = await adminLogin(h, 'admin');
    const u = await registerUser(h);
    const { payment } = await pay(h, u, await linkCard(h, u));
    const fees = { serviceFeeBps: 200, serviceFeeFixedUsdMinor: 0, fxMarkupBps: 40 };
    const matrix: [string, string, any, Record<string, number>][] = [
      ['GET', '/admin/v1/overview', undefined, { viewer: 200, support: 200, compliance: 200, admin: 200 }],
      ['GET', '/admin/v1/audit-logs', undefined, { viewer: 403, support: 403, compliance: 200, admin: 200 }],
      ['PUT', '/admin/v1/settings/fees', fees, { viewer: 403, support: 403, compliance: 403, admin: 200 }],
      ['PUT', '/admin/v1/rates/AUD', { rate: '1.55' }, { viewer: 403, support: 403, compliance: 403, admin: 200 }],
      ['POST', '/admin/v1/reconciliation/run', {}, { viewer: 403, support: 403, compliance: 200, admin: 200 }],
      ['POST', `/admin/v1/payments/${payment.id}/status-inquiry`, {}, { viewer: 403, support: 200, compliance: 200, admin: 200 }],
      ['POST', `/admin/v1/payments/${payment.id}/refund`, { reason: 'Customer request (test)' }, { viewer: 403, support: 403, compliance: 403, admin: 200 }],
    ];
    const tokens: Record<string, string> = { viewer, support, compliance, admin };
    for (const [method, url, body, expected] of matrix) {
      for (const role of Object.keys(expected)) {
        const r = await h.api(method, url, { token: tokens[role], body });
        expect(r.status, `${role} ${method} ${url}`).toBe(expected[role]);
      }
    }
  });

  it('offers no way to edit the ledger, change amounts or force a payment to succeed', async () => {
    const admin = await adminLogin(h, 'admin');
    const u = await registerUser(h);
    const card = await linkCard(h, u);
    await setScenario(h, u, 'bank_timeout');
    const { payment } = await pay(h, u, card);
    for (const [m, url] of [['PATCH', `/admin/v1/payments/${payment.id}`], ['PUT', `/admin/v1/payments/${payment.id}`], ['POST', `/admin/v1/payments/${payment.id}/mark-succeeded`], ['POST', `/admin/v1/payments/${payment.id}/settle`], ['PUT', `/admin/v1/payments/${payment.id}/status`], ['POST', '/admin/v1/ledger'], ['PATCH', '/admin/v1/ledger/1'], ['DELETE', '/admin/v1/ledger/1'], ['DELETE', '/admin/v1/audit-logs']] as const) {
      expect((await h.api(m, url, { token: admin, body: { status: 'succeeded', state: 'succeeded' } })).status, `${m} ${url}`).toBe(404);
    }
    // A status inquiry reports the truth from the provider; the admin cannot pick the outcome.
    const r = await h.api('POST', `/admin/v1/payments/${payment.id}/status-inquiry`, { token: admin, body: { status: 'succeeded' } });
    expect(r.body.payment.status).toBe('failed');
    // Refund of an unsuccessful payment is refused.
    expect((await h.api('POST', `/admin/v1/payments/${payment.id}/refund`, { token: admin, body: { reason: 'try to refund a failure' } })).status).toBe(422);
  });

  it('reports overview metrics from real data and shows payment detail with events and ledger', async () => {
    const admin = await adminLogin(h, 'viewer');
    const payer = await registerUser(h);
    await pay(h, payer, await linkCard(h, payer));
    const o = (await h.api('GET', '/admin/v1/overview', { token: admin })).body;
    expect(o.environment).toBe('demo');
    expect(o.simulated).toBe(true);
    const db = (await h.ctx.db.query("SELECT (SELECT COUNT(*)::int FROM users) AS users, (SELECT COUNT(*)::int FROM payments WHERE status = 'succeeded') AS ok, (SELECT COUNT(*)::int FROM payments WHERE status = 'refunded') AS refunded")).rows[0];
    expect(o.users.total).toBe(db.users);
    expect(o.payments.succeeded).toBe(db.ok);
    expect(o.payments.refunded).toBe(db.refunded);
    const list = (await h.api('GET', '/admin/v1/payments?status=succeeded&limit=1', { token: admin })).body;
    const detail = (await h.api('GET', `/admin/v1/payments/${list.payments[0].id}`, { token: admin })).body;
    expect(detail.events.at(-1).to).toBe('succeeded');
    expect(detail.ledger.length).toBeGreaterThanOrEqual(6);
    // Contact details are masked in list views.
    const users = (await h.api('GET', '/admin/v1/users', { token: admin })).body.users;
    expect(users.every((u: any) => !u.email || u.email.includes('***'))).toBe(true);
    const sys = (await h.api('GET', '/admin/v1/system', { token: admin })).body;
    expect(sys.productionEnabled).toBe(false);
    expect(sys.providers.every((p: any) => p.mode === 'simulated')).toBe(true);
  });

  it('applies configurable fees and rates to new quotes, validates them, and audits the change', async () => {
    const admin = await adminLogin(h, 'admin');
    expect((await h.api('PUT', '/admin/v1/settings/fees', { token: admin, body: { serviceFeeBps: 5000, serviceFeeFixedUsdMinor: 0, fxMarkupBps: 0 } })).status).toBe(400);
    expect((await h.api('PUT', '/admin/v1/settings/fees', { token: admin, body: { serviceFeeBps: -1, serviceFeeFixedUsdMinor: 0, fxMarkupBps: 0 } })).status).toBe(400);
    expect((await h.api('PUT', '/admin/v1/rates/AUD', { token: admin, body: { rate: '0' } })).status).toBe(400);
    expect((await h.api('PUT', '/admin/v1/rates/USD', { token: admin, body: { rate: '2' } })).status).toBe(400);
    await h.api('PUT', '/admin/v1/settings/fees', { token: admin, body: { serviceFeeBps: 100, serviceFeeFixedUsdMinor: 30, fxMarkupBps: 0 } });
    await h.api('PUT', '/admin/v1/rates/AUD', { token: admin, body: { rate: '1.6' } });
    const u = await registerUser(h, { homeCurrency: 'AUD' });
    const q = await quote(h, u, await linkCard(h, u), 'static-usd-cafe', 1000);
    // 10 USD × 1.6 = 16.00 AUD; fee 1% = 0.16 + fixed 0.30 USD × 1.6 = 0.48 → 0.64
    expect(q).toMatchObject({ convertedAmountMinor: 1600, fxMarkupMinor: 0, serviceFeeMinor: 64, totalChargeMinor: 1664 });
    const logs = (await h.api('GET', '/admin/v1/audit-logs?action=settings.fees', { token: admin })).body.logs;
    expect(logs[0].detail.after.serviceFeeBps).toBe(100);
    expect(logs[0].detail.before).toBeTruthy();
  });

  it('handles KYC review, alerts and support replies', async () => {
    const compliance = await adminLogin(h, 'compliance');
    const support = await adminLogin(h, 'support');
    const u = await registerUser(h, { approveKyc: false });
    await h.api('POST', '/v1/kyc/start', { token: u.token });
    expect((await h.api('POST', '/v1/kyc/submit', { token: u.token })).body.error.code).toBe('KYC_INCOMPLETE');
    await h.api('POST', '/v1/kyc/steps', { token: u.token, body: { step: 'passport' } });
    // The API has no field that could carry a document image.
    expect((await h.api('POST', '/v1/kyc/steps', { token: u.token, body: { step: 'selfie', image: 'data:image/png;base64,AAAA' } })).status).toBe(400);
    await h.api('POST', '/v1/kyc/steps', { token: u.token, body: { step: 'selfie' } });
    await h.api('POST', '/v1/kyc/submit', { token: u.token });
    const sub = (await h.api('GET', '/admin/v1/kyc', { token: compliance })).body.submissions.find((s: any) => s.userId === u.id);
    expect(sub).toMatchObject({ status: 'pending_review', simulated: true });
    expect((await h.api('POST', `/admin/v1/kyc/${sub.id}/review`, { token: support, body: { decision: 'approved', note: 'ok' } })).status).toBe(403);
    expect((await h.api('POST', `/admin/v1/kyc/${sub.id}/review`, { token: compliance, body: { decision: 'approved', note: 'Simulated review' } })).status).toBe(200);
    expect((await h.api('GET', '/v1/me', { token: u.token })).body.user.kycStatus).toBe('approved');
    const t = await h.api('POST', '/v1/support/tickets', { token: u.token, body: { category: 'other', subject: 'Question', message: 'How do limits work?' } });
    expect((await h.api('POST', `/admin/v1/tickets/${t.body.ticket.id}/reply`, { token: support, body: { message: 'Limits rise after verification.', status: 'resolved' } })).status).toBe(200);
    expect((await h.api('GET', '/v1/support/tickets', { token: u.token })).body.tickets[0]).toMatchObject({ status: 'resolved' });
  });

  it('suspending a customer revokes their sessions', async () => {
    const compliance = await adminLogin(h, 'compliance');
    const u = await registerUser(h);
    await h.api('POST', `/admin/v1/users/${u.id}/status`, { token: compliance, body: { status: 'suspended', reason: 'Test suspension' } });
    expect((await h.api('GET', '/v1/me', { token: u.token })).status).toBe(401);
  });
});

describe('environment isolation', () => {
  it('production mode cannot be enabled by configuration alone', () => {
    const base = { APP_ENV: 'production', DATABASE_URL: TEST_DB };
    expect(() => loadConfig(base)).toThrow(/Production mode is disabled/);
    expect(() => loadConfig({ ...base, PRODUCTION_ENABLED: 'true' })).toThrow(/OWNER_APPROVAL/);
    expect(() => loadConfig({ ...base, PRODUCTION_ENABLED: 'true', PRODUCTION_OWNER_APPROVAL: 'yes' })).toThrow(/OWNER_APPROVAL/);
    expect(() => loadConfig({ ...base, PRODUCTION_ENABLED: 'true', PRODUCTION_OWNER_APPROVAL: PRODUCTION_APPROVAL_PHRASE, PRODUCTION_SECURITY_REVIEW_REF: 'x' })).toThrow(/REGULATORY/);
  });
  it('even a fully-armed production config fails closed because no production adapters exist', async () => {
    const h = await harness({ APP_ENV: 'demo' });
    await h.close();
    const db = createPool(TEST_DB);
    await db.query("UPDATE meta SET value = 'production' WHERE key = 'environment'");
    const cfg = loadConfig({ APP_ENV: 'production', DATABASE_URL: TEST_DB, PRODUCTION_ENABLED: 'true', PRODUCTION_OWNER_APPROVAL: PRODUCTION_APPROVAL_PHRASE, PRODUCTION_SECURITY_REVIEW_REF: 'SR-1', PRODUCTION_REGULATORY_APPROVAL_REF: 'NBC-1', RUN_SCHEDULER: 'false' });
    await expect(buildApp(cfg, { db, logger: false })).rejects.toThrow(/Production provider adapters do not exist/);
    await db.end();
  });
  it('refuses to start against a database stamped for another environment', async () => {
    const h = await harness({ APP_ENV: 'demo' });
    await h.close();
    const cfg = loadConfig({ APP_ENV: 'sandbox', DATABASE_URL: TEST_DB, RUN_SCHEDULER: 'false' });
    await expect(buildApp(cfg, { logger: false })).rejects.toThrow(/stamped for "demo"/);
  });
  it('bank sandbox mode has no lab, returns no OTPs, and cannot process payments without verified adapters', async () => {
    const h = await harness({ APP_ENV: 'sandbox' });
    try {
      expect((await h.api('GET', '/v1/config')).body).toMatchObject({ environment: 'sandbox', simulated: false });
      expect((await h.api('GET', '/v1/lab/demo-accounts')).status).toBe(404);
      expect((await h.api('GET', '/v1/cards/test-cards')).status).toBe(404);
      const start = await h.api('POST', '/v1/auth/register/start', { body: { identifier: 'sb@example.com' } });
      expect(start.body.sandboxOtp).toBeUndefined();
      const admin = await h.api('POST', '/admin/v1/auth/login', { body: { email: 'owner@test.local', password: 'Owner-Pass-123' } });
      const sys = (await h.api('GET', '/admin/v1/system', { token: admin.body.token })).body;
      expect(sys.providers.every((p: any) => p.status === 'not_configured')).toBe(true);
      expect((await h.app.inject({ method: 'POST', url: '/v1/webhooks/demo', headers: { 'content-type': 'application/json' }, payload: '{}' })).statusCode).toBe(401);
    } finally {
      await h.close();
    }
  });
});

describe('API hardening', () => {
  let h: Harness;
  beforeAll(async () => { h = await harness({ RATE_LIMIT_MAX: '25' }); });
  afterAll(async () => { await h.close(); });

  it('redacts sensitive values before they reach logs or audit records', () => {
    const out = redact({ passcode: '123456', nested: { stepUpToken: 'abc', note: 'card 4242 4242 4242 4242 used', cvv: '123' }, headers: { authorization: 'Bearer x' }, safe: 'ok' });
    expect(out).toEqual({ passcode: '[REDACTED]', nested: { stepUpToken: '[REDACTED]', note: 'card [REDACTED_PAN] used', cvv: '[REDACTED]' }, headers: { authorization: '[REDACTED]' }, safe: 'ok' });
  });
  it('does not leak internals in error responses and sets security headers', async () => {
    const r = await h.app.inject({ method: 'POST', url: '/v1/auth/login', headers: { 'content-type': 'application/json' }, payload: '{not json' });
    expect(r.statusCode).toBe(400);
    expect(r.body).not.toMatch(/stack|at \w+ \(|node_modules|postgres/i);
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers['x-khgopay-environment']).toBe('demo');
    const sqli = await h.api('POST', '/v1/auth/login', { body: { identifier: "a@b.co' OR '1'='1", passcode: '482913', device: { deviceId: 'device-12345678' } } });
    expect([400, 401]).toContain(sqli.status);
    const big = await h.app.inject({ method: 'POST', url: '/v1/auth/login', headers: { 'content-type': 'application/json' }, payload: JSON.stringify({ x: 'a'.repeat(100_000) }) });
    expect(big.statusCode).toBe(413);
  });
  it('rate limits clients', async () => {
    let limited = 0;
    for (let i = 0; i < 40; i++) if ((await h.api('GET', '/v1/config')).status === 429) limited++;
    expect(limited).toBeGreaterThan(0);
  });
});
void CODES; void WEBHOOK_SECRET;

describe('device-testing exposure controls', () => {
  it('hides the admin API from other machines on the network when ADMIN_API_LOCAL_ONLY is on', async () => {
    const h = await harness({ ADMIN_API_LOCAL_ONLY: 'true' });
    try {
      const body = JSON.stringify({ email: 'owner@test.local', password: 'Owner-Pass-123' });
      const fromPhone = await h.app.inject({ method: 'POST', url: '/admin/v1/auth/login', remoteAddress: '192.168.1.50', headers: { 'content-type': 'application/json' }, payload: body });
      expect(fromPhone.statusCode).toBe(404);
      // A forged forwarding header must not help, because proxy headers are not trusted by default.
      const spoofed = await h.app.inject({ method: 'POST', url: '/admin/v1/auth/login', remoteAddress: '192.168.1.50', headers: { 'content-type': 'application/json', 'x-forwarded-for': '127.0.0.1' }, payload: body });
      expect(spoofed.statusCode).toBe(404);
      const local = await h.app.inject({ method: 'POST', url: '/admin/v1/auth/login', remoteAddress: '127.0.0.1', headers: { 'content-type': 'application/json' }, payload: body });
      expect(local.statusCode).toBe(200);
      // The customer API stays reachable for the phone.
      expect((await h.app.inject({ method: 'GET', url: '/v1/config', remoteAddress: '192.168.1.50' })).statusCode).toBe(200);
    } finally {
      await h.close();
    }
  });
  it('seeds a demo traveller with a simulated Visa and a simulated Mastercard', async () => {
    const h = await harness();
    try {
      const { seedDemo, DEMO_PASSCODE } = await import('../src/modules/seed');
      await seedDemo(h.ctx);
      const login = await h.api('POST', '/v1/auth/login', { body: { identifier: 'demo.tourist@example.com', passcode: DEMO_PASSCODE, device: { deviceId: 'device-demo-0001' } } });
      expect(login.body.user).toMatchObject({ fullName: 'Alex Morgan', kycStatus: 'approved', isDemoAccount: true });
      const cards = (await h.api('GET', '/v1/cards', { token: login.body.accessToken })).body.cards;
      expect(cards.map((c: any) => c.network).sort()).toEqual(['mastercard', 'visa']);
      expect(cards.filter((c: any) => c.isDefault)).toHaveLength(1);
      const pays = (await h.api('GET', '/v1/payments', { token: login.body.accessToken })).body.payments;
      expect(pays.length).toBeGreaterThanOrEqual(4);
      expect(pays.every((p: any) => p.simulated === true)).toBe(true);
    } finally {
      await h.close();
    }
  });
});

describe('Unicode and Windows compatibility', () => {
  it('refuses a database that is not UTF-8 with an actionable message (the Windows WIN1252 case)', async () => {
    const pg = (await import('pg')).default;
    const { migrate, createPool: pool } = await import('../src/lib/db');
    const adminClient = new pg.Client({ connectionString: TEST_DB });
    await adminClient.connect();
    await adminClient.query('DROP DATABASE IF EXISTS khgopay_test_win1252');
    await adminClient.query("CREATE DATABASE khgopay_test_win1252 ENCODING 'WIN1252' TEMPLATE template0 LC_COLLATE 'C' LC_CTYPE 'C'");
    const db = pool(TEST_DB.replace(/\/[^/]+$/, '/khgopay_test_win1252'));
    try {
      await expect(migrate(db, 'demo')).rejects.toThrow(/"WIN1252" encoding.*requires UTF8/);
      // Nothing was created in the wrong database.
      expect((await db.query("SELECT COUNT(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public'")).rows[0].n).toBe(0);
    } finally {
      await db.end();
      await adminClient.query('DROP DATABASE IF EXISTS khgopay_test_win1252');
      await adminClient.end();
    }
  });

  it('stores and returns Khmer, Chinese, emoji and the riel sign end to end', async () => {
    const { encodeKhqr } = await import('@khgopay/core');
    const h = await harness();
    try {
      const enc = (await h.ctx.db.query('SHOW server_encoding')).rows[0].server_encoding;
      const cli = (await h.ctx.db.query('SHOW client_encoding')).rows[0].client_encoding;
      expect([enc, cli]).toEqual(['UTF8', 'UTF8']);
      const u = await registerUser(h, { homeCurrency: 'CNY' });
      await h.api('PATCH', '/v1/me', { token: u.token, body: { fullName: '陈伟 សុខា 🌏', language: 'km' } });
      expect((await h.api('GET', '/v1/me', { token: u.token })).body.user.fullName).toBe('陈伟 សុខា 🌏');
      const card = await linkCard(h, u);
      const name = 'ហាងកាហ្វេ សុខា';
      const qr = encodeKhqr({ accountType: 'individual', bakongAccountId: 'sokha_cafe@demo', merchantName: name, merchantCity: 'ភ្នំពេញ', currency: 'KHR', purposeOfTransaction: '咖啡 ☕' });
      const q = await h.api('POST', '/v1/quotes', { token: u.token, body: { qrPayload: qr, amountMinor: 12000, cardId: card } });
      expect(q.body.quote.recipient).toMatchObject({ name, city: 'ភ្នំពេញ' });
      const { stepUp } = await import('./helpers');
      const pay = await h.api('POST', '/v1/payments', { token: u.token, headers: { 'idempotency-key': `unicode-${Date.now()}-abcdef` }, body: { quoteId: q.body.quote.id, stepUpToken: await stepUp(h, u) } });
      expect(pay.body.payment).toMatchObject({ status: 'succeeded', purpose: '咖啡 ☕' });
      expect(pay.body.payment.recipient.name).toBe(name);
      // This is the exact value that failed on Windows: a notification containing "៛".
      const notes = (await h.api('GET', '/v1/notifications', { token: u.token })).body.notifications;
      expect(notes[0].body).toBe(`៛12,000 paid to ${name}.`);
      expect((await h.api('GET', `/v1/payments?q=${encodeURIComponent('កាហ្វេ')}`, { token: u.token })).body.payments).toHaveLength(1);
      const t = await h.api('POST', '/v1/support/tickets', { token: u.token, body: { category: 'other', subject: '问题 សំណួរ', message: '商家没有收到款项。អ្នកលក់មិនបានទទួលប្រាក់។' } });
      expect(t.status).toBe(200);
      expect((await h.api('GET', '/v1/support/tickets', { token: u.token })).body.tickets[0].messages[0].body).toContain('អ្នកលក់មិនបានទទួលប្រាក់');
    } finally {
      await h.close();
    }
  });

  it('resumes interrupted demo seeding without duplicates', async () => {
    const h = await harness();
    try {
      const { seedDemo, DEMO_ACCOUNTS } = await import('../src/modules/seed');
      // Interrupt the first run part-way through, the way the Windows failure did.
      const original = h.ctx.engine.advance.bind(h.ctx.engine);
      let calls = 0;
      h.ctx.engine.advance = async (...a: Parameters<typeof original>) => {
        if (++calls === 6) throw new Error('simulated crash during seeding');
        return original(...a);
      };
      await expect(seedDemo(h.ctx)).rejects.toThrow('simulated crash');
      h.ctx.engine.advance = original;
      const partial = (await h.ctx.db.query('SELECT COUNT(*)::int AS n FROM payments')).rows[0].n;
      expect(partial).toBeLessThan(DEMO_ACCOUNTS.length * 4);

      const second = await seedDemo(h.ctx);
      expect(second.completed).toBeGreaterThan(0);
      const third = await seedDemo(h.ctx);
      expect(third).toEqual({ created: 0, completed: 0 });

      const c = (await h.ctx.db.query(`SELECT (SELECT COUNT(*)::int FROM users WHERE is_demo_account) AS users, (SELECT COUNT(*)::int FROM payments) AS payments,
        (SELECT COUNT(*)::int FROM payments WHERE status = 'pending') AS pending, (SELECT COUNT(*)::int FROM cards) AS cards, (SELECT COUNT(*)::int FROM lab_overrides) AS overrides,
        (SELECT COUNT(*)::int FROM (SELECT user_id FROM cards WHERE is_default GROUP BY user_id HAVING COUNT(*) = 1) x) AS users_with_one_default`)).rows[0];
      expect(c).toEqual({ users: DEMO_ACCOUNTS.length, payments: DEMO_ACCOUNTS.length * 4, pending: 0, cards: DEMO_ACCOUNTS.length + 1, overrides: 0, users_with_one_default: DEMO_ACCOUNTS.length });
      const summary: any = await h.ctx.engine.reconcile('test', 0);
      expect(summary.unbalancedLedgerGroups).toBe(0);
      expect(summary.paymentsWithLedgerMismatch).toEqual([]);
    } finally {
      await h.close();
    }
  });
});
