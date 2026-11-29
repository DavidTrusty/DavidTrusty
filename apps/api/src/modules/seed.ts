import { buildDemoKhqrCodes, type LabScenario } from '@khgopay/core';
import type { Ctx } from '../context';
import { hashSecret } from '../lib/crypto';
import { one } from '../lib/db';
import { DEFAULT_FEES, DEFAULT_LIMITS } from '../lib/settings';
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
  await db.query("INSERT INTO settings (key, value, updated_by) VALUES ('fees', $1, 'seed'), ('limits', $2, 'seed') ON CONFLICT (key) DO NOTHING", [JSON.stringify(DEFAULT_FEES), JSON.stringify(DEFAULT_LIMITS)]);
  if (config.seedAdmin.password && !(await one(db, 'SELECT 1 FROM admin_users WHERE email = $1', [config.seedAdmin.email]))) {
    await db.query("INSERT INTO admin_users (email, name, role, password_hash) VALUES ($1, 'Owner', 'admin', $2)", [config.seedAdmin.email, await hashSecret(config.seedAdmin.password)]);
  }
}

/** Demo customers with linked test cards and a short simulated history. Demo mode only. */
export async function seedDemo(ctx: Ctx): Promise<{ created: number }> {
  if (ctx.config.env !== 'demo') throw new Error('Demo data can only be seeded in demo mode');
  const { db, engine, providers } = ctx;
  const codes = buildDemoKhqrCodes();
  const passcodeHash = await hashSecret(DEMO_PASSCODE);
  let created = 0;
  for (const [i, a] of DEMO_ACCOUNTS.entries()) {
    if (await one(db, 'SELECT 1 FROM users WHERE email = $1', [a.email])) continue;
    const u = await one<{ id: string }>(db, "INSERT INTO users (email, full_name, nationality, language, home_currency, passcode_hash, kyc_status, is_demo_account) VALUES ($1,$2,$3,$4,$5,$6,$7,true) RETURNING id", [a.email, a.fullName, a.nationality, a.language, a.homeCurrency, passcodeHash, i === 3 ? 'not_started' : 'approved']);
    const d = (await providers.tokenisation.describeToken(a.card))!;
    const card = await one<{ id: string }>(db, "INSERT INTO cards (user_id, provider, provider_token, network, funding, last4, exp_month, exp_year, issuer_country, is_default) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,true) RETURNING id", [u!.id, providers.tokenisation.name, a.card, d.network, d.funding, d.last4, d.expMonth, d.expYear, d.issuerCountry]);
    for (const token of a.extraCards ?? []) {
      const x = (await providers.tokenisation.describeToken(token))!;
      await db.query("INSERT INTO cards (user_id, provider, provider_token, network, funding, last4, exp_month, exp_year, issuer_country) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)", [u!.id, providers.tokenisation.name, token, x.network, x.funding, x.last4, x.expMonth, x.expYear, x.issuerCountry]);
    }
    const plan: { code: number; amount?: number; scenario?: LabScenario }[] = [
      { code: 0, amount: 450 + i * 35 },
      { code: 3 },
      { code: 1, amount: 18000 + i * 1500 },
      { code: 4, scenario: i === 2 ? 'insufficient_funds' : i === 4 ? 'khqr_transfer_failed' : undefined },
    ];
    for (const [n, step] of plan.entries()) {
      if (step.scenario) await db.query('INSERT INTO lab_overrides (user_id, scenario) VALUES ($1,$2) ON CONFLICT (user_id) DO UPDATE SET scenario = EXCLUDED.scenario', [u!.id, step.scenario]);
      const quote = await createQuote(ctx, { id: u!.id, homeCurrency: a.homeCurrency }, { qrPayload: codes[step.code]!.payload, amountMinor: step.amount, cardId: card!.id });
      const { payment } = await engine.create({ userId: u!.id, kycStatus: 'approved', quoteId: quote.id, idempotencyKey: `seed-${u!.id}-${n}`, authMethod: 'seed', confirmDuplicate: true });
      await engine.advance(payment.id, 'seed');
      await db.query('DELETE FROM lab_overrides WHERE user_id = $1', [u!.id]);
    }
    created++;
  }
  void createSession;
  return { created };
}
