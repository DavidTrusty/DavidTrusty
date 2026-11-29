import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Config } from './config';
import type { Ctx } from './context';
import { assertEnvironment, createPool, type Db } from './lib/db';
import { AppError } from './lib/errors';
import { redact } from './lib/redact';
import { accountRoutes } from './modules/account';
import { adminRoutes } from './modules/admin';
import { authRoutes } from './modules/auth';
import { PaymentEngine } from './modules/engine';
import { deliverSimWebhooks, labRoutes } from './modules/lab';
import { paymentRoutes } from './modules/payments';
import { buildProviders } from './providers/registry';
import { ProviderNotConfiguredError } from './providers/types';

export async function buildApp(config: Config, opts: { db?: Db; logger?: boolean } = {}): Promise<{ app: FastifyInstance; ctx: Ctx; close: () => Promise<void> }> {
  const db = opts.db ?? createPool(config.databaseUrl);
  await assertEnvironment(db, config.env);
  const providers = buildProviders(config, db);
  const engine = new PaymentEngine(db, providers, config);
  const ctx: Ctx = { config, db, providers, engine };

  const app = Fastify({
    logger: opts.logger === false ? false : { level: 'info', redact: { paths: ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-khgopay-signature"]'], censor: '[REDACTED]' } },
    trustProxy: config.trustProxy,
    bodyLimit: 64 * 1024,
    genReqId: () => crypto.randomUUID(),
  });

  // Keep the raw body so webhook signatures are verified over the exact bytes received.
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    (req as any).rawBody = body;
    if (!body) return done(null, {});
    try {
      done(null, JSON.parse(body as string));
    } catch {
      done(new AppError(400, 'INVALID_JSON', 'Request body is not valid JSON.'), undefined);
    }
  });

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, { origin: config.corsOrigins.length ? config.corsOrigins : config.env === 'demo', allowedHeaders: ['content-type', 'authorization', 'idempotency-key'], exposedHeaders: ['idempotent-replayed', 'x-khgopay-environment'], methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] });
  await app.register(rateLimit, { max: config.rateLimitMax, timeWindow: '1 minute', errorResponseBuilder: (_req, c) => ({ statusCode: 429, error: { code: 'RATE_LIMITED', message: `Too many requests. Try again in ${Math.ceil(c.ttl / 1000)}s.` } }) });

  app.addHook('onSend', async (_req, reply) => {
    reply.header('x-khgopay-environment', config.env);
    reply.header('cache-control', 'no-store');
  });

  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof AppError) return reply.code(err.status).send({ error: { code: err.code, message: err.message, details: err.details, requestId: req.id } });
    if (err instanceof ProviderNotConfiguredError) return reply.code(503).send({ error: { code: 'PROVIDER_NOT_CONFIGURED', message: err.message, requestId: req.id } });
    if (err?.statusCode === 429) return reply.code(429).send({ error: err.error ?? { code: 'RATE_LIMITED', message: 'Too many requests.' } });
    if (err?.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: { code: err.code ?? 'BAD_REQUEST', message: err.message, requestId: req.id } });
    req.log.error({ err: redact({ message: err?.message, stack: err?.stack, code: err?.code }) }, 'unhandled error');
    // Internal details are never returned to clients.
    return reply.code(500).send({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.', requestId: req.id } });
  });
  app.setNotFoundHandler((req, reply) => reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Not found.', requestId: req.id } }));

  // Device-testing safety: keep the administration API off the local network entirely.
  if (config.adminApiLocalOnly) {
    app.addHook('onRequest', async (req) => {
      if (req.url.startsWith('/admin/') && !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.ip)) throw new AppError(404, 'NOT_FOUND', 'Not found.');
    });
  }

  app.get('/health', async () => ({ status: 'ok', environment: config.env, simulated: config.simulated, time: new Date().toISOString() }));

  authRoutes(app, ctx);
  accountRoutes(app, ctx);
  paymentRoutes(app, ctx);
  labRoutes(app, ctx);
  adminRoutes(app, ctx);

  // Background work: deliver simulated webhooks (demo) and reconcile uncertain payments.
  const timers: NodeJS.Timeout[] = [];
  if (config.runScheduler) {
    if (config.env === 'demo') timers.push(setInterval(() => void deliverSimWebhooks(app, ctx).catch((e) => app.log.error(e)), 1000));
    timers.push(setInterval(() => void engine.reconcile('scheduler', 45).catch((e) => app.log.error(e)), 60_000));
  }
  const close = async () => {
    timers.forEach(clearInterval);
    await app.close();
    if (!opts.db) await db.end();
  };
  return { app, ctx, close };
}
