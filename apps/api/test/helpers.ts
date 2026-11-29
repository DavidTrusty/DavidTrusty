import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { buildDemoKhqrCodes } from '@khgopay/core';
import pg from 'pg';
import { buildApp } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import type { Ctx } from '../src/context';
import { hashSecret } from '../src/lib/crypto';
import { createPool, migrate } from '../src/lib/db';
import { seedBase } from '../src/modules/seed';

export const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgres://khgopay:khgopay_dev@127.0.0.1:5432/khgopay_test';
export const WEBHOOK_SECRET = 'test-webhook-secret-0123456789';
export const PASSCODE = '482913';
export const CODES = Object.fromEntries(buildDemoKhqrCodes().map((c) => [c.id, c.payload])) as Record<string, string>;

export interface Harness {
  app: FastifyInstance;
  ctx: Ctx;
  config: Config;
  close: () => Promise<void>;
  api: (method: string, url: string, opts?: { token?: string; body?: unknown; headers?: Record<string, string> }) => Promise<{ status: number; body: any; headers: Record<string, any> }>;
}

export async function resetDatabase(env = 'demo') {
  const admin = new pg.Client({ connectionString: TEST_DB });
  await admin.connect();
  await admin.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await admin.end();
  const db = createPool(TEST_DB);
  await migrate(db, env);
  await db.end();
}

export async function harness(overrides: Record<string, string> = {}): Promise<Harness> {
  const env = overrides.APP_ENV ?? 'demo';
  await resetDatabase(env);
  const config = loadConfig({ APP_ENV: env, DATABASE_URL: TEST_DB, DEMO_WEBHOOK_SECRET: WEBHOOK_SECRET, RUN_SCHEDULER: 'false', RATE_LIMIT_MAX: '100000', STRICT_RATE_LIMIT_MAX: '100000', SEED_ADMIN_EMAIL: 'owner@test.local', SEED_ADMIN_PASSWORD: 'Owner-Pass-123', ...overrides });
  const { app, ctx, close } = await buildApp(config, { logger: false });
  await seedBase(ctx);
  const api: Harness['api'] = async (method, url, opts = {}) => {
    const res = await app.inject({
      method: method as any,
      url,
      headers: { ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}), ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}), ...opts.headers },
      payload: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    let body: any = null;
    try { body = res.json(); } catch { body = res.body; }
    return { status: res.statusCode, body, headers: res.headers };
  };
  return { app, ctx, config, close, api };
}

let seq = 0;
export interface TestUser { id: string; token: string; refreshToken: string; email: string; deviceId: string; sessionId: string }

export async function registerUser(h: Harness, o: { homeCurrency?: string; email?: string; approveKyc?: boolean } = {}): Promise<TestUser> {
  const email = o.email ?? `user${++seq}-${randomUUID().slice(0, 6)}@example.com`;
  const deviceId = `device-${randomUUID()}`;
  const start = await h.api('POST', '/v1/auth/register/start', { body: { identifier: email } });
  const verify = await h.api('POST', '/v1/auth/register/verify', { body: { challengeId: start.body.challengeId, code: start.body.sandboxOtp } });
  const done = await h.api('POST', '/v1/auth/register/complete', { body: { registrationToken: verify.body.registrationToken, fullName: 'Test Traveller', nationality: 'AU', language: 'en', homeCurrency: o.homeCurrency ?? 'AUD', passcode: PASSCODE, device: { deviceId, deviceName: 'Vitest', platform: 'ios' } } });
  if (done.status !== 200) throw new Error(`register failed: ${JSON.stringify(done.body)}`);
  if (o.approveKyc !== false) await h.ctx.db.query("UPDATE users SET kyc_status = 'approved' WHERE id = $1", [done.body.user.id]);
  return { id: done.body.user.id, token: done.body.accessToken, refreshToken: done.body.refreshToken, email, deviceId, sessionId: done.body.sessionId };
}

export async function linkCard(h: Harness, u: TestUser, token = 'tok_demo_visa_debit'): Promise<string> {
  const r = await h.api('POST', '/v1/cards', { token: u.token, body: { token } });
  if (r.status !== 200) throw new Error(`link card failed: ${JSON.stringify(r.body)}`);
  return r.body.card.id;
}

export async function stepUp(h: Harness, u: TestUser): Promise<string> {
  const r = await h.api('POST', '/v1/auth/step-up', { token: u.token, body: { method: 'passcode', passcode: PASSCODE } });
  if (r.status !== 200) throw new Error(`step-up failed: ${JSON.stringify(r.body)}`);
  return r.body.stepUpToken;
}

export async function quote(h: Harness, u: TestUser, cardId: string, code = 'static-usd-cafe', amountMinor?: number) {
  const r = await h.api('POST', '/v1/quotes', { token: u.token, body: { qrPayload: CODES[code] ?? code, cardId, ...(amountMinor ? { amountMinor } : {}) } });
  if (r.status !== 200) throw new Error(`quote failed: ${JSON.stringify(r.body)}`);
  return r.body.quote;
}

export const idem = () => `idem-${randomUUID()}`;

export async function pay(h: Harness, u: TestUser, cardId: string, o: { code?: string; amountMinor?: number; key?: string; confirmDuplicate?: boolean } = {}) {
  const q = await quote(h, u, cardId, o.code ?? 'static-usd-cafe', o.amountMinor ?? (o.code && o.code.startsWith('dynamic') ? undefined : 1000));
  const r = await h.api('POST', '/v1/payments', { token: u.token, headers: { 'idempotency-key': o.key ?? idem() }, body: { quoteId: q.id, stepUpToken: await stepUp(h, u), confirmDuplicate: o.confirmDuplicate ?? true } });
  return { quote: q, res: r, payment: r.body.payment };
}

export async function setScenario(h: Harness, u: TestUser, scenario: string | null) {
  const r = await h.api('PUT', '/v1/lab/scenario', { token: u.token, body: { scenario } });
  if (r.status !== 200) throw new Error(JSON.stringify(r.body));
}

export async function adminLogin(h: Harness, role: 'viewer' | 'support' | 'compliance' | 'admin' = 'admin'): Promise<string> {
  const email = `${role}-${randomUUID().slice(0, 6)}@test.local`;
  await h.ctx.db.query('INSERT INTO admin_users (email, name, role, password_hash) VALUES ($1,$2,$3,$4)', [email, role, role, await hashSecret('Admin-Pass-123')]);
  const r = await h.api('POST', '/admin/v1/auth/login', { body: { email, password: 'Admin-Pass-123' } });
  return r.body.token;
}

export function deviceKey() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const publicKeyHex = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex');
  return { publicKeyHex, sign: (msg: string) => sign(null, Buffer.from(msg), privateKey).toString('hex') };
}

export async function ledgerOf(h: Harness, paymentId: string) {
  return (await h.ctx.db.query('SELECT kind, account, direction, amount_minor, currency FROM ledger_entries WHERE payment_id = $1 ORDER BY id', [paymentId])).rows;
}
