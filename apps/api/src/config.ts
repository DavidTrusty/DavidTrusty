import type { AppEnvironment } from '@khgopay/core';

/** Exact phrase the owner must set to arm production. Deliberately awkward to type by accident. */
export const PRODUCTION_APPROVAL_PHRASE = 'I-THE-OWNER-APPROVE-REAL-MONEY-PAYMENTS';

export interface Config {
  env: AppEnvironment;
  simulated: boolean;
  port: number;
  host: string;
  databaseUrl: string;
  corsOrigins: string[];
  demoWebhookSecret: string;
  sandbox: { cardProvider: string; cardApiKey: string; cardWebhookSecret: string; khqrProvider: string; khqrApiToken: string; khqrWebhookSecret: string };
  seedAdmin: { email: string; password: string };
  rateLimitMax: number;
  /** Per-minute cap for credential-guessing surfaces (login, OTP, step-up, admin login). */
  strictRateLimitMax: number;
  runScheduler: boolean;
  /** When true, /admin/v1 answers only callers on this machine (loopback). */
  adminApiLocalOnly: boolean;
  /** Only enable behind a reverse proxy you control; otherwise client IPs could be spoofed. */
  trustProxy: boolean;
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): Config {
  const env = (source.APP_ENV ?? 'demo') as AppEnvironment;
  if (!['demo', 'sandbox', 'production'].includes(env)) throw new Error(`APP_ENV must be demo, sandbox or production (got "${env}")`);
  const databaseUrl = source.DATABASE_URL ?? '';
  if (!databaseUrl) throw new Error('DATABASE_URL is required');

  if (env === 'production') {
    // PRODUCTION MODE is disabled by default and cannot be enabled by a single flag.
    const missing: string[] = [];
    if (source.PRODUCTION_ENABLED !== 'true') missing.push('PRODUCTION_ENABLED=true');
    if (source.PRODUCTION_OWNER_APPROVAL !== PRODUCTION_APPROVAL_PHRASE) missing.push('PRODUCTION_OWNER_APPROVAL (explicit owner approval phrase)');
    if (!source.PRODUCTION_SECURITY_REVIEW_REF) missing.push('PRODUCTION_SECURITY_REVIEW_REF');
    if (!source.PRODUCTION_REGULATORY_APPROVAL_REF) missing.push('PRODUCTION_REGULATORY_APPROVAL_REF');
    if (missing.length) throw new Error(`Production mode is disabled. Missing: ${missing.join('; ')}`);
    // Even with every gate satisfied there are no production provider adapters in this build:
    // provider registry start-up fails closed (see providers/registry.ts).
  }
  const demoWebhookSecret = source.DEMO_WEBHOOK_SECRET ?? '';
  if (env === 'demo' && demoWebhookSecret.length < 16) throw new Error('DEMO_WEBHOOK_SECRET must be at least 16 characters');

  return {
    env,
    simulated: env === 'demo',
    port: Number(source.PORT ?? 4000),
    host: source.HOST ?? '0.0.0.0',
    databaseUrl,
    corsOrigins: (source.CORS_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    demoWebhookSecret,
    sandbox: {
      cardProvider: source.SANDBOX_CARD_PROVIDER ?? '',
      cardApiKey: source.SANDBOX_CARD_API_KEY ?? '',
      cardWebhookSecret: source.SANDBOX_CARD_WEBHOOK_SECRET ?? '',
      khqrProvider: source.SANDBOX_KHQR_PROVIDER ?? '',
      khqrApiToken: source.SANDBOX_KHQR_API_TOKEN ?? '',
      khqrWebhookSecret: source.SANDBOX_KHQR_WEBHOOK_SECRET ?? '',
    },
    seedAdmin: { email: source.SEED_ADMIN_EMAIL ?? 'admin@khgopay.local', password: source.SEED_ADMIN_PASSWORD ?? '' },
    rateLimitMax: Number(source.RATE_LIMIT_MAX ?? 240),
    strictRateLimitMax: Number(source.STRICT_RATE_LIMIT_MAX ?? (env === 'demo' ? 30 : 10)),
    runScheduler: source.RUN_SCHEDULER !== 'false',
    adminApiLocalOnly: source.ADMIN_API_LOCAL_ONLY === 'true',
    trustProxy: source.TRUST_PROXY === 'true',
  };
}
