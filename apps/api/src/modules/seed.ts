import { buildDemoKhqrCodes, type LabScenario } from '@khgopay/core';
import type { Ctx } from '../context';
import { hashSecret } from '../lib/crypto';
import { one } from '../lib/db';
import { DEFAULT_FEES, DEFAULT_LIMITS, DEFAULT_RATE_SETTINGS } from '../lib/settings';
import { createSession } from './auth';
import { createQuote } from './quotes';
import { seedRates } from './rates';

export const DEMO_PASSCODE = '246810';
/** Fictional customers. Addresses use the reserved example.com domain. */
export const DEMO_ACCOUNTS: readonly { email: string; fullName: string; nationality: string; homeCurrency: string; language: string; card: string; extraCards?: readonly string[] }[] = [
  // The main demonstration traveller: one Visa and one Mastercard linked, identity verified.
  { email: 'demo.tourist@example.com', fullName: 'Alex Morgan', nationality: 'AU', homeCurrency: 'AUD', language: 'en', card: 'tok_demo_visa_debit', extraCards: ['tok_demo_mc_credit'] },
  { email: 'olivia.au@example.com', fullName: 'Olivia Bennett', nationality: 'AU', homeCurrency: 'AUD', language: 'en', card: 'tok_demo_visa_debit' },
  { email: 'wei.sg@example.com', fullName: 'Tan Wei Ling', nationality: 'SG', homeCurrency: 'SGD', language: 'zh', card: 'tok_demo_mc_debit' },
  { email: 'james.us@example.com', fullName: 'James Carter', nationality: 'US', homeCurrency: 'USD', language: 'en', card: 'tok_demo_visa_credit' },
  { email: 'claire.fr@example.com', fullName: 'Claire Dubois', nationality: 'FR', homeCurrency: 'EUR', language: 'en', card: 'tok_demo_mc_credit' },
  { email: 'haruto.jp@example.com', fullName: 'Haruto Sato', nationality: 'JP', homeCurrency: 'JPY', language: 'en', card: 'tok_demo_visa_debit' },
  { email: 'emma.gb@example.com', fullName: 'Emma Clarke', nationality: 'GB', homeCurrency: 'GBP', language: 'en', card: 'tok_demo_mc_credit' },
];

export async function seedBase(ctx: Ctx): Promise<void> {
  const { db, config } = ctx;
  await seedRates(db);
  await db.query("INSERT INTO settings (key, value, updated_by) VALUES ('fees', $1, 'seed'), ('limits', $2, 'seed'), ('rates', $3, 'seed') ON CONFLICT (key) DO NOTHING", [JSON.stringify(DEFAULT_FEES), JSON.stringify(DEFAULT_LIMITS), JSON.stringify(DEFAULT_RATE_SETTINGS)]);
  if (config.seedAdmin.password && !(await one(db, 'SELECT 1 FROM admin_users WHERE email = $1', [config.seedAdmin.email]))) {
    await db.query("INSERT INTO admin_users (email, name, role, password_hash) VALUES ($1, 'Owner', 'admin', $2)", [config.seedAdmin.email, await hashSecret(config.seedAdmin.password)]);
  }
}

/**
 * Demo customers with linked test cards and a short simulated history. Demo mode only.
 *
 * Restartable: every step first checks what already exists, so if a run is interrupted (power loss,
 * Ctrl+C, an error) the next run continues from where it stopped and never creates duplicates.
 */
export async function seedDemo(ctx: Ctx): Promise<{ created: number; completed: number }> {
  if (ctx.config.env !== 'demo') throw new Error('Demo data can only be seeded in demo mode');
  const { db, engine, providers } = ctx;
  const codes = buildDemoKhqrCodes();
  let passcodeHash: string | null = null;
  let created = 0;
  let completed = 0;
  const addCard = async (userId: string, token: string) => {
    const existing = await one<{ id: string }>(db, 'SELECT id FROM cards WHERE user_id = $1 AND provider_token = $2 AND removed_at IS NULL', [userId, token]);
    if (existing) return existing.id;
    const d = (await providers.tokenisation.describeToken(token))!;
    const hasDefault = await one(db, 'SELECT 1 FROM cards WHERE user_id = $1 AND is_default AND removed_at IS NULL', [userId]);
    const row = await one<{ id: string }>(db, 'INSERT INTO cards (user_id, provider, provider_token, network, funding, last4, exp_month, exp_year, issuer_country, is_default) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id', [userId, providers.tokenisation.name, token, d.network, d.funding, d.last4, d.expMonth, d.expYear, d.issuerCountry, !hasDefault]);
    return row!.id;
  };
  for (const [i, a] of DEMO_ACCOUNTS.entries()) {
    let u = await one<{ id: string }>(db, 'SELECT id FROM users WHERE email = $1', [a.email]);
    if (!u) {
      passcodeHash ??= await hashSecret(DEMO_PASSCODE);
      u = await one<{ id: string }>(db, "INSERT INTO users (email, full_name, nationality, language, home_currency, passcode_hash, kyc_status, is_demo_account) VALUES ($1,$2,$3,$4,$5,$6,$7,true) ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email RETURNING id", [a.email, a.fullName, a.nationality, a.language, a.homeCurrency, passcodeHash, i === 3 ? 'not_started' : 'approved']);
      created++;
    }
    const cardId = await addCard(u!.id, a.card);
    for (const token of a.extraCards ?? []) await addCard(u!.id, token);
    const plan: { code: number; amount?: number; scenario?: LabScenario }[] = [
      { code: 0, amount: 450 + i * 35 },
      { code: 3 },
      { code: 1, amount: 18000 + i * 1500 },
      { code: 4, scenario: i === 2 ? 'insufficient_funds' : i === 4 ? 'khqr_transfer_failed' : undefined },
    ];
    let didWork = false;
    for (const [n, step] of plan.entries()) {
      const key = `seed-${u!.id}-${n}`;
      const existing = await one<{ id: string; status: string }>(db, 'SELECT id, status FROM payments WHERE user_id = $1 AND idempotency_key = $2', [u!.id, key]);
      if (existing) {
        // A payment left mid-flight by an interrupted run is driven to its end state; finished ones are left alone.
        if (existing.status === 'pending') {
          await engine.advance(existing.id, 'seed');
          didWork = true;
        }
        continue;
      }
      didWork = true;
      try {
        if (step.scenario) await db.query('INSERT INTO lab_overrides (user_id, scenario) VALUES ($1,$2) ON CONFLICT (user_id) DO UPDATE SET scenario = EXCLUDED.scenario', [u!.id, step.scenario]);
        const quote = await createQuote(ctx, { id: u!.id, homeCurrency: a.homeCurrency }, { qrPayload: codes[step.code]!.payload, amountMinor: step.amount, cardId });
        const { payment } = await engine.create({ userId: u!.id, kycStatus: 'approved', quoteId: quote.id, idempotencyKey: key, authMethod: 'seed', confirmDuplicate: true });
        await engine.advance(payment.id, 'seed');
      } finally {
        await db.query('DELETE FROM lab_overrides WHERE user_id = $1', [u!.id]);
      }
    }
    if (didWork) completed++;
  }
  void createSession;
  return { created, completed };
}
