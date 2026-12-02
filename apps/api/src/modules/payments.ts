import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { parse, requireUser, type Ctx } from '../context';
import { many, one, type Queryable } from '../lib/db';
import { badRequest, notFound, unauthorized } from '../lib/errors';
import { consumeStepUp } from './auth';
import { createQuote, decodeAndVerify, qrSummary } from './quotes';
import { buildReceiptModel, renderReceiptHtml } from './receipts';

const SELECT = `
  SELECT p.*, q.recipient_name, q.recipient_city, q.recipient_account, q.recipient_institution, q.recipient_verification, q.category,
         q.txn_currency, q.txn_amount_minor, q.usd_equivalent_minor, q.home_currency, q.mid_rate, q.customer_rate, q.fx_markup_bps, q.fx_markup_minor,
         q.converted_minor, q.fee_bps, q.fee_fixed_minor, q.fee_minor, q.total_minor, q.rate_as_of, q.rate_source, q.decoded,
         c.network AS card_network, c.funding AS card_funding, c.last4 AS card_last4
    FROM payments p JOIN quotes q ON q.id = p.quote_id JOIN cards c ON c.id = p.card_id`;

/** Customer-facing representation. Internal provider references are deliberately not exposed. */
export function paymentDto(r: any) {
  const charged = ['succeeded', 'refunded'].includes(r.status);
  return {
    id: r.id,
    reference: r.reference,
    status: r.status,
    state: r.state,
    simulated: r.simulated,
    environment: r.environment,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    completedAt: r.completed_at,
    recipient: { name: r.recipient_name, city: r.recipient_city, bakongAccountId: r.recipient_account, institution: r.recipient_institution, verification: r.recipient_verification },
    category: r.category,
    transactionCurrency: r.txn_currency,
    transactionAmountMinor: r.txn_amount_minor,
    homeCurrency: r.home_currency,
    midRate: r.mid_rate,
    customerRate: r.customer_rate,
    fxMarkupBps: r.fx_markup_bps,
    fxMarkupMinor: r.fx_markup_minor,
    rateTimestamp: r.rate_as_of,
    rateSource: r.rate_source,
    convertedAmountMinor: r.converted_minor,
    serviceFeeMinor: r.fee_minor,
    serviceFeeBps: r.fee_bps,
    totalChargeMinor: r.total_minor,
    charged,
    card: { id: r.card_id, network: r.card_network, funding: r.card_funding, last4: r.card_last4 },
    declineReason: r.decline_reason,
    failureCode: r.failure_code,
    failureMessage: r.failure_message,
    authMethod: r.auth_method,
    billNumber: r.decoded?.billNumber ?? null,
    storeLabel: r.decoded?.storeLabel ?? null,
    purpose: r.decoded?.purposeOfTransaction ?? null,
  };
}

export async function loadPayment(q: Queryable, id: string, userId?: string) {
  const r = await one<any>(q, `${SELECT} WHERE p.id = $1 ${userId ? 'AND p.user_id = $2' : ''}`, userId ? [id, userId] : [id]);
  if (!r) throw notFound('Payment');
  return r;
}
export const PAYMENT_SELECT = SELECT;

export function paymentRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db, engine } = ctx;

  app.post('/v1/khqr/decode', async (req) => {
    await requireUser(ctx, req);
    const body = parse(z.object({ payload: z.string().min(1).max(1024) }), req.body);
    const { qr, verification } = await decodeAndVerify(ctx, body.payload);
    return qrSummary(qr, verification);
  });

  app.post('/v1/quotes', async (req) => {
    const user = await requireUser(ctx, req);
    const body = parse(z.object({ qrPayload: z.string().min(1).max(1024), amountMinor: z.number().int().positive().max(1_000_000_000).optional(), cardId: z.string().uuid() }).strict(), req.body);
    return { quote: await createQuote(ctx, user, body) };
  });

  /**
   * Create and process a payment. The body carries NO amounts, fees, rates or recipient details —
   * only the id of a server-priced quote — so none of them can be altered by the client.
   */
  app.post('/v1/payments', { config: { rateLimit: { max: Math.max(30, ctx.config.strictRateLimitMax), timeWindow: '1 minute' } } }, async (req, reply) => {
    const user = await requireUser(ctx, req);
    const key = req.headers['idempotency-key'];
    if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(key)) throw badRequest('IDEMPOTENCY_KEY_REQUIRED', 'An Idempotency-Key header (16–128 URL-safe characters) is required.');
    const body = parse(z.object({ quoteId: z.string().uuid(), stepUpToken: z.string().min(10).optional(), confirmDuplicate: z.boolean().optional() }).strict(), req.body);

    // Replays of an already-accepted request return the original payment without re-authenticating.
    const existing = await one<{ id: string; quote_id: string }>(db, 'SELECT id, quote_id FROM payments WHERE user_id = $1 AND idempotency_key = $2', [user.id, key]);
    let paymentId: string;
    let replayed = false;
    if (existing) {
      const r = await engine.create({ userId: user.id, kycStatus: user.kycStatus, quoteId: body.quoteId, idempotencyKey: key, authMethod: 'replay' });
      paymentId = r.payment.id;
      replayed = true;
    } else {
      if (!body.stepUpToken) throw unauthorized('STEP_UP_REQUIRED', 'Confirm this payment with biometrics or your passcode.');
      const method = await consumeStepUp(db, user.id, user.sessionId, body.stepUpToken);
      if (!method) throw unauthorized('STEP_UP_REQUIRED', 'Your confirmation expired. Please confirm the payment again.');
      const r = await engine.create({ userId: user.id, kycStatus: user.kycStatus, quoteId: body.quoteId, idempotencyKey: key, authMethod: method, confirmDuplicate: body.confirmDuplicate });
      paymentId = r.payment.id;
      replayed = r.replayed;
    }
    if (!replayed) await engine.advance(paymentId, 'engine');
    reply.header('Idempotent-Replayed', String(replayed));
    return reply.code(replayed ? 200 : 201).send({ payment: paymentDto(await loadPayment(db, paymentId, user.id)), replayed });
  });

  app.get('/v1/payments', async (req) => {
    const user = await requireUser(ctx, req);
    const f = parse(
      z.object({
        status: z.enum(['pending', 'succeeded', 'failed', 'declined', 'reversed', 'refunded']).optional(),
        currency: z.enum(['USD', 'KHR']).optional(),
        q: z.string().max(60).optional(),
        from: z.coerce.date().optional(),
        to: z.coerce.date().optional(),
        minUsdMinor: z.coerce.number().int().min(0).optional(),
        maxUsdMinor: z.coerce.number().int().min(0).optional(),
        limit: z.coerce.number().int().min(1).max(100).default(50),
        before: z.coerce.date().optional(),
      }),
      req.query,
    );
    const where = ['p.user_id = $1'];
    const params: unknown[] = [user.id];
    const add = (sql: string, v: unknown) => {
      params.push(v);
      where.push(sql.replace('?', `$${params.length}`));
    };
    if (f.status) add('p.status = ?', f.status);
    if (f.currency) add('q.txn_currency = ?', f.currency);
    if (f.q) {
      params.push(f.q);
      where.push(`(q.recipient_name ILIKE '%' || $${params.length} || '%' OR p.reference ILIKE '%' || $${params.length} || '%')`);
    }
    if (f.from) add('p.created_at >= ?', f.from);
    if (f.to) add('p.created_at <= ?', f.to);
    if (f.minUsdMinor !== undefined) add('q.usd_equivalent_minor >= ?', f.minUsdMinor);
    if (f.maxUsdMinor !== undefined) add('q.usd_equivalent_minor <= ?', f.maxUsdMinor);
    if (f.before) add('p.created_at < ?', f.before);
    params.push(f.limit);
    const rows = await many(db, `${SELECT} WHERE ${where.join(' AND ')} ORDER BY p.created_at DESC LIMIT $${params.length}`, params);
    return { payments: rows.map(paymentDto) };
  });

  app.get('/v1/payments/summary', async (req) => {
    const user = await requireUser(ctx, req);
    const { period } = parse(z.object({ period: z.enum(['daily', 'weekly', 'monthly']).default('daily') }), req.query);
    const cfg = { daily: ['day', '14 days'], weekly: ['week', '12 weeks'], monthly: ['month', '12 months'] }[period] as [string, string];
    const base = "p.user_id = $1 AND p.status = 'succeeded'";
    const buckets = await many(db, `SELECT date_trunc('${cfg[0]}', p.created_at) AS bucket, q.home_currency AS currency, SUM(q.total_minor)::bigint AS total_minor, SUM(q.fee_minor)::bigint AS fee_minor, COUNT(*)::int AS count
        FROM payments p JOIN quotes q ON q.id = p.quote_id WHERE ${base} AND p.created_at > now() - interval '${cfg[1]}' GROUP BY 1,2 ORDER BY 1`, [user.id]);
    const categories = await many(db, `SELECT q.category, q.home_currency AS currency, SUM(q.total_minor)::bigint AS total_minor, COUNT(*)::int AS count
        FROM payments p JOIN quotes q ON q.id = p.quote_id WHERE ${base} AND p.created_at > now() - interval '${cfg[1]}' GROUP BY 1,2 ORDER BY 3 DESC`, [user.id]);
    return {
      period,
      buckets: buckets.map((b: any) => ({ bucket: b.bucket, currency: b.currency, totalMinor: b.total_minor, feeMinor: b.fee_minor, count: b.count })),
      categories: categories.map((c: any) => ({ category: c.category, currency: c.currency, totalMinor: c.total_minor, count: c.count })),
      note: 'Only successful payments are included. Amounts are grouped by the currency charged at the time.',
    };
  });

  /**
   * Receipt built from authoritative records. `format=html` (default): document the app prints to a
   * PDF. `format=model`: the same content as data, which the app lays out as the phone-size JPG.
   */
  app.get('/v1/payments/:id/receipt', async (req) => {
    const user = await requireUser(ctx, req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const q = parse(z.object({ lang: z.enum(['en', 'km', 'zh']).default('en'), layout: z.enum(['a4', 'compact']).default('a4'), format: z.enum(['html', 'model']).default('html') }), req.query);
    const row = await loadPayment(db, id, user.id);
    if (q.format === 'model') return { model: buildReceiptModel(row, { lang: q.lang }) };
    return renderReceiptHtml(row, { lang: q.lang, layout: q.layout });
  });

  app.get('/v1/payments/:id', async (req) => {
    const user = await requireUser(ctx, req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const row = await loadPayment(db, id, user.id);
    const events = await many<any>(db, 'SELECT to_state, created_at FROM payment_events WHERE payment_id = $1 ORDER BY id', [id]);
    return { payment: paymentDto(row), timeline: events.map((e) => ({ state: e.to_state, at: e.created_at })) };
  });
}
