/** Cards, identity verification, support, notifications, rates and public configuration. */
import type { FastifyInstance } from 'fastify';
import { DEMO_TEST_CARDS, HOME_CURRENCIES, isHomeCurrency, type CurrencyCode } from '@khgopay/core';
import { z } from 'zod';
import { parse, requireUser, type Ctx } from '../context';
import { audit, notify } from '../lib/audit';
import { many, one, tx } from '../lib/db';
import { badRequest, conflict, notFound, unprocessable } from '../lib/errors';
import { getFees, getLimits } from '../lib/settings';
import { indicativeRates, ratesTable } from './rates';

const MAX_CARDS = 5;
export const cardDto = (c: any) => ({
  id: c.id, network: c.network, funding: c.funding, last4: c.last4, expMonth: c.exp_month, expYear: c.exp_year, issuerCountry: c.issuer_country,
  nickname: c.nickname, billingCurrency: c.billing_currency ?? null, verificationStatus: c.verification_status, isDefault: c.is_default, createdAt: c.created_at,
});

export function accountRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db, config, providers } = ctx;

  app.get('/v1/config', async () => {
    const [fees, limits] = await Promise.all([getFees(db), getLimits(db)]);
    return {
      environment: config.env,
      simulated: config.simulated,
      banner: config.env === 'demo' ? 'DEMO MODE — no real money moves. Merchants are not paid.' : config.env === 'sandbox' ? 'BANK SANDBOX — test credentials only. No real money moves.' : null,
      fees,
      limits,
      walletProvisioning: { applePay: 'planned_subject_to_provider_approval', googlePay: 'planned_subject_to_provider_approval' },
      languages: ['en', 'km', 'zh'],
    };
  });

  app.get('/v1/rates', async (req) => {
    const user = await requireUser(ctx, req);
    const { home } = parse(z.object({ home: z.string().optional() }), req.query);
    const h = home && isHomeCurrency(home) ? home : (user.homeCurrency as CurrencyCode);
    return indicativeRates(db, h);
  });

  app.get('/v1/rates/table', async (req) => {
    await requireUser(ctx, req);
    const { base } = parse(z.object({ base: z.enum(['USD', 'KHR']).default('USD') }), req.query);
    return ratesTable(db, base);
  });

  // ------------------------------------------------------------------ cards
  app.get('/v1/cards', async (req) => {
    const user = await requireUser(ctx, req);
    const rows = await many(db, 'SELECT * FROM cards WHERE user_id = $1 AND removed_at IS NULL ORDER BY is_default DESC, created_at', [user.id]);
    return { cards: rows.map(cardDto) };
  });

  /**
   * Link a card. The API accepts ONLY a provider token. `.strict()` rejects any attempt to send a
   * card number, CVV or PIN — those must never reach our servers.
   */
  app.post('/v1/cards', async (req) => {
    const user = await requireUser(ctx, req);
    const body = parse(z.object({ token: z.string().min(8).max(200).regex(/^[A-Za-z0-9_.-]+$/), nickname: z.string().trim().max(30).optional() }).strict(), req.body);
    const described = await providers.tokenisation.describeToken(body.token);
    if (!described) throw unprocessable('CARD_TOKEN_INVALID', config.env === 'demo' ? 'Only the published sandbox test cards can be linked in demo mode.' : 'This card could not be verified.');
    return tx(db, async (c) => {
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`cards:${user.id}`]);
      const existing = await many<any>(c, 'SELECT id, provider_token FROM cards WHERE user_id = $1 AND removed_at IS NULL', [user.id]);
      if (existing.some((e) => e.provider_token === body.token)) throw conflict('CARD_ALREADY_LINKED', 'This card is already linked.');
      if (existing.length >= MAX_CARDS) throw unprocessable('CARD_LIMIT', `You can link up to ${MAX_CARDS} cards.`);
      const row = await one(c, `INSERT INTO cards (user_id, provider, provider_token, network, funding, last4, exp_month, exp_year, issuer_country, nickname, is_default)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
        [user.id, providers.tokenisation.name, body.token, described.network, described.funding, described.last4, described.expMonth, described.expYear, described.issuerCountry, body.nickname ?? null, existing.length === 0]);
      await audit(c, { actorType: 'user', actorId: user.id, action: 'card.linked', targetType: 'card', targetId: (row as any).id, ip: req.ip, detail: { network: described.network, last4: described.last4 } });
      return { card: cardDto(row) };
    });
  });

  app.post('/v1/cards/:id/default', async (req) => {
    const user = await requireUser(ctx, req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    return tx(db, async (c) => {
      const card = await one(c, 'SELECT id FROM cards WHERE id = $1 AND user_id = $2 AND removed_at IS NULL FOR UPDATE', [id, user.id]);
      if (!card) throw notFound('Card');
      await c.query('UPDATE cards SET is_default = false WHERE user_id = $1 AND is_default', [user.id]);
      const row = await one(c, 'UPDATE cards SET is_default = true WHERE id = $1 RETURNING *', [id]);
      return { card: cardDto(row) };
    });
  });

  /** Non-sensitive card preferences only. Card data itself can never be changed here. */
  app.patch('/v1/cards/:id', async (req) => {
    const user = await requireUser(ctx, req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const body = parse(z.object({ billingCurrency: z.enum(HOME_CURRENCIES).nullable().optional(), nickname: z.string().trim().max(30).nullable().optional() }).strict(), req.body);
    const sets: string[] = [];
    const vals: unknown[] = [id, user.id];
    if (body.billingCurrency !== undefined) { vals.push(body.billingCurrency); sets.push(`billing_currency = $${vals.length}`); }
    if (body.nickname !== undefined) { vals.push(body.nickname || null); sets.push(`nickname = $${vals.length}`); }
    if (!sets.length) throw badRequest('NOTHING_TO_UPDATE', 'Nothing to update.');
    const row = await one(db, `UPDATE cards SET ${sets.join(', ')} WHERE id = $1 AND user_id = $2 AND removed_at IS NULL RETURNING *`, vals);
    if (!row) throw notFound('Card');
    return { card: cardDto(row) };
  });

  app.delete('/v1/cards/:id', async (req) => {
    const user = await requireUser(ctx, req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    return tx(db, async (c) => {
      const card = await one<any>(c, 'UPDATE cards SET removed_at = now(), is_default = false WHERE id = $1 AND user_id = $2 AND removed_at IS NULL RETURNING is_default, id', [id, user.id]);
      if (!card) throw notFound('Card');
      // Promote the oldest remaining card so there is always a default while cards exist.
      const hasDefault = await one(c, 'SELECT 1 FROM cards WHERE user_id = $1 AND removed_at IS NULL AND is_default', [user.id]);
      if (!hasDefault) await c.query('UPDATE cards SET is_default = true WHERE id = (SELECT id FROM cards WHERE user_id = $1 AND removed_at IS NULL ORDER BY created_at LIMIT 1)', [user.id]);
      await audit(c, { actorType: 'user', actorId: user.id, action: 'card.removed', targetType: 'card', targetId: id, ip: req.ip });
      return { ok: true };
    });
  });

  app.get('/v1/cards/test-cards', async () => {
    if (config.env !== 'demo') throw notFound('Resource');
    return { cards: DEMO_TEST_CARDS.map((c) => ({ pan: c.pan, token: c.token, network: c.network, funding: c.funding, label: c.label, behaviour: c.behaviour })), note: 'Publicly documented processor test numbers. They are not real cards.' };
  });

  // ---------------------------------------------- identity verification (KYC)
  // Images are captured on the device for the user to see the flow, then discarded. The API never
  // receives passport or selfie images in this build: it only records that each step was done.
  const kycDto = (k: any) => (k ? { id: k.id, status: k.status, passportCaptured: k.passport_captured, selfieCaptured: k.selfie_captured, simulated: k.simulated, reviewNote: k.review_note, submittedAt: k.submitted_at, reviewedAt: k.reviewed_at } : null);
  const currentKyc = (userId: string) => one<any>(db, 'SELECT * FROM kyc_submissions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1', [userId]);

  app.get('/v1/kyc', async (req) => {
    const user = await requireUser(ctx, req);
    return { kycStatus: user.kycStatus, submission: kycDto(await currentKyc(user.id)), simulated: config.simulated };
  });
  app.post('/v1/kyc/start', async (req) => {
    const user = await requireUser(ctx, req);
    const cur = await currentKyc(user.id);
    if (cur && ['in_progress', 'pending_review', 'approved'].includes(cur.status)) return { submission: kycDto(cur) };
    const row = await one(db, 'INSERT INTO kyc_submissions (user_id, simulated) VALUES ($1,$2) RETURNING *', [user.id, config.simulated]);
    await db.query("UPDATE users SET kyc_status = 'in_progress' WHERE id = $1", [user.id]);
    return { submission: kycDto(row) };
  });
  app.post('/v1/kyc/steps', async (req) => {
    const user = await requireUser(ctx, req);
    const body = parse(z.object({ step: z.enum(['passport', 'selfie']) }).strict(), req.body);
    const cur = await currentKyc(user.id);
    if (!cur || cur.status !== 'in_progress') throw badRequest('KYC_NOT_IN_PROGRESS', 'Start identity verification first.');
    const col = body.step === 'passport' ? 'passport_captured' : 'selfie_captured';
    const row = await one(db, `UPDATE kyc_submissions SET ${col} = true WHERE id = $1 RETURNING *`, [cur.id]);
    return { submission: kycDto(row) };
  });
  app.post('/v1/kyc/submit', async (req) => {
    const user = await requireUser(ctx, req);
    const cur = await currentKyc(user.id);
    if (!cur || cur.status !== 'in_progress') throw badRequest('KYC_NOT_IN_PROGRESS', 'Start identity verification first.');
    if (!cur.passport_captured || !cur.selfie_captured) throw badRequest('KYC_INCOMPLETE', 'Complete the passport and selfie steps first.');
    const row = await one(db, "UPDATE kyc_submissions SET status = 'pending_review', submitted_at = now() WHERE id = $1 RETURNING *", [cur.id]);
    await db.query("UPDATE users SET kyc_status = 'pending_review' WHERE id = $1", [user.id]);
    await audit(db, { actorType: 'user', actorId: user.id, action: 'kyc.submitted', targetType: 'kyc', targetId: cur.id, ip: req.ip });
    return { submission: kycDto(row) };
  });

  // ---------------------------------------------------------------- support
  app.post('/v1/support/tickets', async (req) => {
    const user = await requireUser(ctx, req);
    const body = parse(z.object({ category: z.enum(['payment_problem', 'not_received', 'charged_incorrectly', 'refund_request', 'card', 'account', 'other']), subject: z.string().trim().min(3).max(120), message: z.string().trim().min(5).max(2000), paymentId: z.string().uuid().optional() }).strict(), req.body);
    if (body.paymentId && !(await one(db, 'SELECT 1 FROM payments WHERE id = $1 AND user_id = $2', [body.paymentId, user.id]))) throw notFound('Payment');
    return tx(db, async (c) => {
      const t = await one<any>(c, 'INSERT INTO support_tickets (user_id, payment_id, category, subject) VALUES ($1,$2,$3,$4) RETURNING *', [user.id, body.paymentId ?? null, body.category, body.subject]);
      await c.query("INSERT INTO support_messages (ticket_id, author_type, author_id, body) VALUES ($1,'user',$2,$3)", [t.id, user.id, body.message]);
      await notify(c, user.id, 'support.created', 'We received your request', `Ticket “${body.subject}” is open. Our team will reply here.`, { ticketId: t.id });
      return { ticket: { id: t.id, status: t.status, category: t.category, subject: t.subject, paymentId: t.payment_id, createdAt: t.created_at } };
    });
  });
  app.get('/v1/support/tickets', async (req) => {
    const user = await requireUser(ctx, req);
    const rows = await many<any>(db, `SELECT t.*, (SELECT json_agg(json_build_object('authorType', m.author_type, 'body', m.body, 'createdAt', m.created_at) ORDER BY m.id) FROM support_messages m WHERE m.ticket_id = t.id) AS messages
       FROM support_tickets t WHERE t.user_id = $1 ORDER BY t.updated_at DESC LIMIT 50`, [user.id]);
    return { tickets: rows.map((t) => ({ id: t.id, status: t.status, category: t.category, subject: t.subject, paymentId: t.payment_id, createdAt: t.created_at, updatedAt: t.updated_at, messages: t.messages ?? [] })) };
  });

  // ---------------------------------------------------------- notifications
  app.get('/v1/notifications', async (req) => {
    const user = await requireUser(ctx, req);
    const rows = await many<any>(db, 'SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50', [user.id]);
    return { unread: rows.filter((r) => !r.read_at).length, notifications: rows.map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, data: n.data, read: !!n.read_at, createdAt: n.created_at })) };
  });
  app.post('/v1/notifications/read', async (req) => {
    const user = await requireUser(ctx, req);
    await db.query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [user.id]);
    return { ok: true };
  });
}
