/**
 * Administration API. Read access to everything; write access is limited to operational actions.
 * There is deliberately NO endpoint that edits ledger rows, payment amounts, or sets a payment's
 * status directly — refunds and status inquiries go through the payment engine like any other flow.
 */
import type { FastifyInstance } from 'fastify';
import { CURRENCIES, isCurrency } from '@khgopay/core';
import { z } from 'zod';
import { parse, requireAdmin, type AdminRole, type Ctx } from '../context';
import { audit, notify } from '../lib/audit';
import { newToken, sha256, verifySecret, hashSecret } from '../lib/crypto';
import { many, one, tx } from '../lib/db';
import { AppError, badRequest, notFound, unauthorized } from '../lib/errors';
import { maskEmail, maskPhone } from '../lib/redact';
import { FeeSettings, LimitSettings, RateSettings, getFees, getLimits, getRateSettings, putSetting } from '../lib/settings';
import { PAYMENT_SELECT, loadPayment, paymentDto } from './payments';
import { latestRates } from './rates';

const ALL: AdminRole[] = ['viewer', 'support', 'compliance', 'admin'];
const startedAt = Date.now();

export function adminRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db, config, engine, providers } = ctx;
  const page = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).default(0) });

  app.post('/admin/v1/auth/login', { config: { rateLimit: { max: config.strictRateLimitMax, timeWindow: '1 minute' } } }, async (req) => {
    const body = parse(z.object({ email: z.string().email().toLowerCase(), password: z.string().min(1).max(200) }), req.body);
    const a = await one<any>(db, 'SELECT * FROM admin_users WHERE email = $1', [body.email]);
    if (!a) {
      await hashSecret(body.password);
      throw unauthorized('INVALID_CREDENTIALS', 'Incorrect email or password.');
    }
    if (a.locked_until && new Date(a.locked_until) > new Date()) throw new AppError(423, 'ACCOUNT_LOCKED', 'Too many attempts. Try again later.');
    if (!(await verifySecret(body.password, a.password_hash))) {
      await db.query("UPDATE admin_users SET failed_attempts = failed_attempts + 1, locked_until = CASE WHEN failed_attempts + 1 >= 5 THEN now() + interval '15 minutes' ELSE locked_until END WHERE id = $1", [a.id]);
      await audit(db, { actorType: 'admin', actorId: a.id, action: 'admin.login_failed', ip: req.ip });
      throw unauthorized('INVALID_CREDENTIALS', 'Incorrect email or password.');
    }
    const token = newToken('kgadm');
    await db.query("UPDATE admin_users SET failed_attempts = 0, locked_until = NULL WHERE id = $1", [a.id]);
    const s = await one<any>(db, "INSERT INTO admin_sessions (admin_id, token_hash, expires_at) VALUES ($1,$2, now() + interval '8 hours') RETURNING expires_at", [a.id, sha256(token)]);
    await audit(db, { actorType: 'admin', actorId: a.id, action: 'admin.login', ip: req.ip });
    return { token, expiresAt: s.expires_at, admin: { id: a.id, email: a.email, name: a.name, role: a.role }, environment: config.env };
  });
  app.post('/admin/v1/auth/logout', async (req) => {
    await requireAdmin(ctx, req, ALL);
    await db.query('UPDATE admin_sessions SET revoked_at = now() WHERE token_hash = $1', [sha256(req.headers.authorization!.slice(7))]);
    return { ok: true };
  });
  app.get('/admin/v1/me', async (req) => ({ admin: await requireAdmin(ctx, req, ALL), environment: config.env, simulated: config.simulated }));

  app.get('/admin/v1/overview', async (req) => {
    await requireAdmin(ctx, req, ALL);
    const users = await one<any>(db, "SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE last_active_at > now() - interval '30 days' OR EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = users.id AND s.last_seen_at > now() - interval '30 days'))::int AS active_30d, COUNT(*) FILTER (WHERE created_at > now() - interval '7 days')::int AS new_7d FROM users");
    const byStatus = await many<any>(db, 'SELECT status, COUNT(*)::int AS count FROM payments GROUP BY status');
    const volume = await many<any>(db, "SELECT q.txn_currency AS currency, SUM(q.txn_amount_minor)::bigint AS amount_minor, SUM(q.usd_equivalent_minor)::bigint AS usd_minor, COUNT(*)::int AS count FROM payments p JOIN quotes q ON q.id = p.quote_id WHERE p.status = 'succeeded' GROUP BY 1");
    // Revenue is read from the ledger, the single source of financial truth, net of refunds.
    const revenue = await many<any>(db, "SELECT account, currency, SUM(CASE direction WHEN 'credit' THEN amount_minor ELSE -amount_minor END)::bigint AS amount_minor FROM ledger_entries WHERE account IN ('service_fee_revenue','fx_markup_revenue') GROUP BY 1,2 ORDER BY 1,2");
    const revenueUsd = await one<any>(db, "SELECT COALESCE(SUM(ROUND(q.fee_minor::numeric / NULLIF(q.total_minor,0) * q.usd_equivalent_minor)),0)::bigint AS fee_usd_minor FROM payments p JOIN quotes q ON q.id = p.quote_id WHERE p.status = 'succeeded'");
    const daily = await many<any>(db, "SELECT date_trunc('day', p.created_at) AS day, COUNT(*)::int AS count, COUNT(*) FILTER (WHERE p.status = 'succeeded')::int AS succeeded, COALESCE(SUM(q.usd_equivalent_minor) FILTER (WHERE p.status = 'succeeded'),0)::bigint AS usd_minor FROM payments p JOIN quotes q ON q.id = p.quote_id WHERE p.created_at > now() - interval '14 days' GROUP BY 1 ORDER BY 1");
    const kyc = await many<any>(db, 'SELECT kyc_status AS status, COUNT(*)::int AS count FROM users GROUP BY 1');
    const open = await one<any>(db, "SELECT (SELECT COUNT(*)::int FROM risk_alerts WHERE status IN ('open','reviewing')) AS alerts, (SELECT COUNT(*)::int FROM support_tickets WHERE status IN ('open','in_progress')) AS tickets");
    const counts: Record<string, number> = { pending: 0, succeeded: 0, failed: 0, declined: 0, reversed: 0, refunded: 0 };
    for (const r of byStatus) counts[r.status] = r.count;
    return {
      environment: config.env, simulated: config.simulated,
      users: { total: users.total, active30d: users.active_30d, new7d: users.new_7d },
      payments: counts,
      volume: volume.map((v) => ({ currency: v.currency, amountMinor: v.amount_minor, usdEquivalentMinor: v.usd_minor, count: v.count })),
      totalVolumeUsdMinor: volume.reduce((s, v) => s + v.usd_minor, 0),
      revenue: revenue.map((r) => ({ account: r.account, currency: r.currency, amountMinor: r.amount_minor })),
      grossServiceFeeUsdEquivalentMinor: revenueUsd.fee_usd_minor,
      daily: daily.map((d) => ({ day: d.day, count: d.count, succeeded: d.succeeded, usdMinor: d.usd_minor })),
      kyc: Object.fromEntries(kyc.map((k) => [k.status, k.count])),
      openAlerts: open.alerts, openTickets: open.tickets,
    };
  });

  // --------------------------------------------------------------- payments
  app.get('/admin/v1/payments', async (req) => {
    await requireAdmin(ctx, req, ALL);
    const f = parse(page.extend({ status: z.string().optional(), q: z.string().max(80).optional(), userId: z.string().uuid().optional() }), req.query);
    const where = ['true'];
    const params: unknown[] = [];
    if (f.status) { params.push(f.status); where.push(`p.status = $${params.length}`); }
    if (f.userId) { params.push(f.userId); where.push(`p.user_id = $${params.length}`); }
    if (f.q) { params.push(f.q); where.push(`(q.recipient_name ILIKE '%' || $${params.length} || '%' OR p.reference ILIKE '%' || $${params.length} || '%' OR u.full_name ILIKE '%' || $${params.length} || '%')`); }
    const total = await one<any>(db, `SELECT COUNT(*)::int AS n FROM payments p JOIN quotes q ON q.id = p.quote_id JOIN users u ON u.id = p.user_id WHERE ${where.join(' AND ')}`, params);
    params.push(f.limit, f.offset);
    const rows = await many<any>(db, `${PAYMENT_SELECT.replace('FROM payments p', ', u.full_name AS user_name FROM payments p JOIN users u ON u.id = p.user_id')} WHERE ${where.join(' AND ')} ORDER BY p.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
    return { total: total.n, payments: rows.map((r) => ({ ...paymentDto(r), userId: r.user_id, userName: r.user_name, scenario: r.scenario })) };
  });

  app.get('/admin/v1/payments/:id', async (req) => {
    await requireAdmin(ctx, req, ALL);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const r = await loadPayment(db, id);
    const u = await one<any>(db, 'SELECT id, full_name, nationality, kyc_status FROM users WHERE id = $1', [r.user_id]);
    const events = await many<any>(db, 'SELECT id, from_state, to_state, actor, detail, created_at FROM payment_events WHERE payment_id = $1 ORDER BY id', [id]);
    const ledger = await many<any>(db, 'SELECT id, entry_group, kind, account, direction, amount_minor, currency, memo, created_at FROM ledger_entries WHERE payment_id = $1 ORDER BY id', [id]);
    return {
      payment: { ...paymentDto(r), scenario: r.scenario, providerRefs: { authorisation: r.auth_ref, settlement: r.settlement_ref, capture: r.capture_ref, reversal: r.reversal_ref, refund: r.refund_ref } },
      user: { id: u.id, fullName: u.full_name, nationality: u.nationality, kycStatus: u.kyc_status },
      events: events.map((e) => ({ id: e.id, from: e.from_state, to: e.to_state, actor: e.actor, detail: e.detail, at: e.created_at })),
      ledger: ledger.map((l) => ({ id: l.id, group: l.entry_group, kind: l.kind, account: l.account, direction: l.direction, amountMinor: l.amount_minor, currency: l.currency, memo: l.memo, at: l.created_at })),
    };
  });

  app.post('/admin/v1/payments/:id/refund', async (req) => {
    const admin = await requireAdmin(ctx, req, ['admin']);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const { reason } = parse(z.object({ reason: z.string().trim().min(5).max(300) }), req.body);
    await engine.refund(id, { type: 'admin', id: admin.id }, reason);
    return { payment: paymentDto(await loadPayment(db, id)) };
  });
  /** Ask the provider for the true status. The admin cannot choose the outcome. */
  app.post('/admin/v1/payments/:id/status-inquiry', async (req) => {
    const admin = await requireAdmin(ctx, req, ['support', 'compliance', 'admin']);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    await engine.resolve(id, `admin:${admin.id}`);
    await audit(db, { actorType: 'admin', actorId: admin.id, action: 'payment.status_inquiry', targetType: 'payment', targetId: id, ip: req.ip });
    return { payment: paymentDto(await loadPayment(db, id)) };
  });

  // ------------------------------------------------------------------ users
  app.get('/admin/v1/users', async (req) => {
    await requireAdmin(ctx, req, ALL);
    const f = parse(page.extend({ q: z.string().max(80).optional(), kyc: z.string().optional() }), req.query);
    const where = ['true'];
    const params: unknown[] = [];
    if (f.q) { params.push(f.q); where.push(`(full_name ILIKE '%' || $${params.length} || '%' OR email ILIKE '%' || $${params.length} || '%')`); }
    if (f.kyc) { params.push(f.kyc); where.push(`kyc_status = $${params.length}`); }
    const total = await one<any>(db, `SELECT COUNT(*)::int AS n FROM users WHERE ${where.join(' AND ')}`, params);
    params.push(f.limit, f.offset);
    const rows = await many<any>(db, `SELECT u.*, (SELECT COUNT(*)::int FROM payments p WHERE p.user_id = u.id) AS payments, (SELECT COUNT(*)::int FROM cards c WHERE c.user_id = u.id AND c.removed_at IS NULL) AS cards FROM users u WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
    // Contact details are masked in list views (sensitive-data minimisation).
    return { total: total.n, users: rows.map((u) => ({ id: u.id, fullName: u.full_name, email: u.email ? maskEmail(u.email) : null, phone: u.phone ? maskPhone(u.phone) : null, nationality: u.nationality, homeCurrency: u.home_currency, language: u.language, kycStatus: u.kyc_status, status: u.status, locked: !!u.locked_until && new Date(u.locked_until) > new Date(), isDemoAccount: u.is_demo_account, payments: u.payments, cards: u.cards, createdAt: u.created_at, lastActiveAt: u.last_active_at })) };
  });
  app.post('/admin/v1/users/:id/status', async (req) => {
    const admin = await requireAdmin(ctx, req, ['compliance', 'admin']);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const body = parse(z.object({ status: z.enum(['active', 'suspended']), reason: z.string().trim().min(5).max(300) }), req.body);
    const r = await db.query('UPDATE users SET status = $2 WHERE id = $1', [id, body.status]);
    if (!r.rowCount) throw notFound('User');
    if (body.status === 'suspended') await db.query("UPDATE sessions SET revoked_at = now(), revoked_reason = 'account_suspended' WHERE user_id = $1 AND revoked_at IS NULL", [id]);
    await audit(db, { actorType: 'admin', actorId: admin.id, action: `user.${body.status}`, targetType: 'user', targetId: id, ip: req.ip, detail: { reason: body.reason } });
    return { ok: true };
  });

  // -------------------------------------------------------------------- KYC
  app.get('/admin/v1/kyc', async (req) => {
    await requireAdmin(ctx, req, ALL);
    const rows = await many<any>(db, "SELECT k.*, u.full_name, u.nationality FROM kyc_submissions k JOIN users u ON u.id = k.user_id ORDER BY (k.status = 'pending_review') DESC, k.created_at DESC LIMIT 200");
    return { submissions: rows.map((k) => ({ id: k.id, userId: k.user_id, userName: k.full_name, nationality: k.nationality, status: k.status, passportCaptured: k.passport_captured, selfieCaptured: k.selfie_captured, simulated: k.simulated, reviewNote: k.review_note, createdAt: k.created_at, submittedAt: k.submitted_at, reviewedAt: k.reviewed_at })) };
  });
  app.post('/admin/v1/kyc/:id/review', async (req) => {
    const admin = await requireAdmin(ctx, req, ['compliance', 'admin']);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const body = parse(z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().trim().min(3).max(300) }), req.body);
    await tx(db, async (c) => {
      const k = await one<any>(c, "UPDATE kyc_submissions SET status = $2, review_note = $3, reviewed_by = $4, reviewed_at = now() WHERE id = $1 AND status = 'pending_review' RETURNING user_id", [id, body.decision, body.note, admin.id]);
      if (!k) throw badRequest('NOT_REVIEWABLE', 'Only submissions pending review can be reviewed.');
      await c.query('UPDATE users SET kyc_status = $2 WHERE id = $1', [k.user_id, body.decision]);
      await notify(c, k.user_id, `kyc.${body.decision}`, body.decision === 'approved' ? 'Identity verified' : 'Identity verification unsuccessful', body.decision === 'approved' ? 'Your higher payment limits are now active.' : 'Please try again or contact support.');
      await audit(c, { actorType: 'admin', actorId: admin.id, action: `kyc.${body.decision}`, targetType: 'kyc', targetId: id, ip: req.ip, detail: { note: body.note } });
    });
    return { ok: true };
  });

  // ----------------------------------------------------------------- alerts
  app.get('/admin/v1/alerts', async (req) => {
    await requireAdmin(ctx, req, ALL);
    const rows = await many<any>(db, "SELECT a.*, u.full_name FROM risk_alerts a LEFT JOIN users u ON u.id = a.user_id ORDER BY (a.status IN ('open','reviewing')) DESC, a.created_at DESC LIMIT 200");
    return { alerts: rows.map((a) => ({ id: a.id, type: a.type, severity: a.severity, status: a.status, userId: a.user_id, userName: a.full_name, paymentId: a.payment_id, detail: a.detail, resolutionNote: a.resolution_note, createdAt: a.created_at, updatedAt: a.updated_at })) };
  });
  app.patch('/admin/v1/alerts/:id', async (req) => {
    const admin = await requireAdmin(ctx, req, ['compliance', 'admin']);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const body = parse(z.object({ status: z.enum(['reviewing', 'resolved', 'dismissed']), note: z.string().trim().max(300).optional() }), req.body);
    const r = await db.query('UPDATE risk_alerts SET status = $2, resolution_note = COALESCE($3, resolution_note), resolved_by = $4, updated_at = now() WHERE id = $1', [id, body.status, body.note ?? null, admin.id]);
    if (!r.rowCount) throw notFound('Alert');
    await audit(db, { actorType: 'admin', actorId: admin.id, action: `alert.${body.status}`, targetType: 'alert', targetId: id, ip: req.ip, detail: { note: body.note } });
    return { ok: true };
  });

  // ---------------------------------------------------------------- support
  app.get('/admin/v1/tickets', async (req) => {
    await requireAdmin(ctx, req, ALL);
    const rows = await many<any>(db, `SELECT t.*, u.full_name, p.reference AS payment_reference,
        (SELECT json_agg(json_build_object('authorType', m.author_type, 'body', m.body, 'createdAt', m.created_at) ORDER BY m.id) FROM support_messages m WHERE m.ticket_id = t.id) AS messages
        FROM support_tickets t JOIN users u ON u.id = t.user_id LEFT JOIN payments p ON p.id = t.payment_id ORDER BY (t.status IN ('open','in_progress')) DESC, t.updated_at DESC LIMIT 200`);
    return { tickets: rows.map((t) => ({ id: t.id, userId: t.user_id, userName: t.full_name, paymentId: t.payment_id, paymentReference: t.payment_reference, category: t.category, subject: t.subject, status: t.status, createdAt: t.created_at, updatedAt: t.updated_at, messages: t.messages ?? [] })) };
  });
  app.post('/admin/v1/tickets/:id/reply', async (req) => {
    const admin = await requireAdmin(ctx, req, ['support', 'admin']);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const body = parse(z.object({ message: z.string().trim().min(1).max(2000), status: z.enum(['open', 'in_progress', 'resolved', 'closed']).optional() }), req.body);
    await tx(db, async (c) => {
      const t = await one<any>(c, 'UPDATE support_tickets SET status = COALESCE($2, status), updated_at = now() WHERE id = $1 RETURNING user_id, subject', [id, body.status ?? 'in_progress']);
      if (!t) throw notFound('Ticket');
      await c.query("INSERT INTO support_messages (ticket_id, author_type, author_id, body) VALUES ($1,'admin',$2,$3)", [id, admin.id, body.message]);
      await notify(c, t.user_id, 'support.reply', 'Support replied', `New reply on “${t.subject}”.`, { ticketId: id });
      await audit(c, { actorType: 'admin', actorId: admin.id, action: 'ticket.reply', targetType: 'ticket', targetId: id, ip: req.ip });
    });
    return { ok: true };
  });

  // ------------------------------------------------- system, providers, FX
  app.get('/admin/v1/system', async (req) => {
    await requireAdmin(ctx, req, ALL);
    const t0 = Date.now();
    let dbOk = true;
    try { await db.query('SELECT 1'); } catch { dbOk = false; }
    const pending = await one<any>(db, "SELECT COUNT(*)::int AS n, MIN(created_at) AS oldest FROM payments WHERE status = 'pending'");
    const hooks = await one<any>(db, "SELECT COUNT(*)::int AS received_24h FROM webhook_events WHERE received_at > now() - interval '24 hours'");
    const lastRecon = await one<any>(db, 'SELECT * FROM reconciliation_runs ORDER BY id DESC LIMIT 1');
    return {
      environment: config.env, simulated: config.simulated, uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
      database: { status: dbOk ? 'operational' : 'down', latencyMs: Date.now() - t0 },
      pendingPayments: { count: pending.n, oldest: pending.oldest },
      webhooks: { received24h: hooks.received_24h },
      lastReconciliation: lastRecon ? { id: lastRecon.id, startedAt: lastRecon.started_at, finishedAt: lastRecon.finished_at, triggeredBy: lastRecon.triggered_by, summary: lastRecon.summary } : null,
      providers: providers.health(),
      productionEnabled: false,
    };
  });
  app.post('/admin/v1/reconciliation/run', async (req) => {
    const admin = await requireAdmin(ctx, req, ['compliance', 'admin']);
    const result = await engine.reconcile(`admin:${admin.id}`, 0);
    await audit(db, { actorType: 'admin', actorId: admin.id, action: 'reconciliation.run', ip: req.ip, detail: result });
    return result;
  });
  app.get('/admin/v1/reconciliation', async (req) => {
    await requireAdmin(ctx, req, ALL);
    const rows = await many<any>(db, 'SELECT * FROM reconciliation_runs ORDER BY id DESC LIMIT 30');
    return { runs: rows.map((r) => ({ id: r.id, startedAt: r.started_at, finishedAt: r.finished_at, triggeredBy: r.triggered_by, summary: r.summary })) };
  });

  app.get('/admin/v1/rates', async (req) => {
    await requireAdmin(ctx, req, ALL);
    const rates = await latestRates(db);
    return { base: 'USD', rates: [...rates.values()].map((r) => ({ currency: r.currency, name: isCurrency(r.currency) ? CURRENCIES[r.currency].name : r.currency, rate: r.rate.replace(/\.?0+$/, ''), source: r.source, asOf: r.asOf })) };
  });
  app.put('/admin/v1/rates/:currency', async (req) => {
    const admin = await requireAdmin(ctx, req, ['admin']);
    const { currency } = parse(z.object({ currency: z.string().refine((c) => isCurrency(c) && c !== 'USD', 'Unsupported currency') }), req.params);
    const body = parse(z.object({ rate: z.string().regex(/^\d{1,10}(\.\d{1,10})?$/).refine((r) => Number(r) > 0, 'Rate must be positive') }), req.body);
    // Rates are append-only: a new row supersedes the old one, preserving history.
    await db.query('INSERT INTO fx_rates (currency, rate, source, created_by) VALUES ($1,$2,$3,$4)', [currency, body.rate, 'Manual (admin dashboard)', admin.email]);
    await audit(db, { actorType: 'admin', actorId: admin.id, action: 'rates.updated', targetType: 'fx_rate', targetId: currency, ip: req.ip, detail: { rate: body.rate } });
    return { ok: true };
  });

  app.get('/admin/v1/settings', async (req) => {
    await requireAdmin(ctx, req, ALL);
    return { fees: await getFees(db), limits: await getLimits(db), rates: await getRateSettings(db) };
  });
  app.put('/admin/v1/settings/:key', async (req) => {
    const admin = await requireAdmin(ctx, req, ['admin']);
    const { key } = parse(z.object({ key: z.enum(['fees', 'limits', 'rates']) }), req.params);
    const value = parse(key === 'fees' ? FeeSettings.strict() : key === 'limits' ? LimitSettings.strict() : RateSettings.strict(), req.body);
    const before = key === 'fees' ? await getFees(db) : key === 'limits' ? await getLimits(db) : await getRateSettings(db);
    await putSetting(db, key, value, admin.email);
    await audit(db, { actorType: 'admin', actorId: admin.id, action: `settings.${key}.updated`, targetType: 'settings', targetId: key, ip: req.ip, detail: { before, after: value } });
    return { [key]: value };
  });

  app.get('/admin/v1/audit-logs', async (req) => {
    await requireAdmin(ctx, req, ['compliance', 'admin']);
    const f = parse(page.extend({ action: z.string().max(60).optional() }), req.query);
    const params: unknown[] = [];
    let where = 'true';
    if (f.action) { params.push(f.action); where = `action ILIKE '%' || $1 || '%'`; }
    params.push(f.limit, f.offset);
    const rows = await many<any>(db, `SELECT * FROM audit_logs WHERE ${where} ORDER BY id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
    return { logs: rows.map((l) => ({ id: l.id, actorType: l.actor_type, actorId: l.actor_id, action: l.action, targetType: l.target_type, targetId: l.target_id, ip: l.ip, detail: l.detail, at: l.created_at })) };
  });
}
