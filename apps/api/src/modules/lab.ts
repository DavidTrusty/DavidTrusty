/** Developer testing laboratory + webhook ingestion. Lab routes exist ONLY in demo mode. */
import type { FastifyInstance } from 'fastify';
import { LAB_SCENARIOS, buildDemoKhqrCodes } from '@khgopay/core';
import { z } from 'zod';
import { parse, requireDemo, requireUser, type Ctx } from '../context';
import { audit, raiseAlert } from '../lib/audit';
import { one, tx } from '../lib/db';
import { AppError, unauthorized } from '../lib/errors';
import { takeDueSimWebhooks } from '../providers/demo';
import { DEMO_ACCOUNTS, DEMO_PASSCODE } from './seed';
import { loadPayment, paymentDto } from './payments';

/** Deliver due simulated webhooks through the REAL webhook endpoint (signature check included). */
export async function deliverSimWebhooks(app: FastifyInstance, ctx: Ctx, all = false): Promise<number> {
  if (ctx.config.env !== 'demo') return 0;
  const due = await takeDueSimWebhooks(ctx.db, ctx.config.demoWebhookSecret, all);
  for (const w of due) {
    await app.inject({ method: 'POST', url: '/v1/webhooks/demo', headers: { 'content-type': 'application/json', 'x-khgopay-signature': w.signature }, payload: w.rawBody });
  }
  return due.length;
}

export function labRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db, engine, providers } = ctx;

  // ---------------------------------------------------------------- webhooks
  app.post('/v1/webhooks/:provider', { config: { rawBody: true } }, async (req, reply) => {
    const { provider } = parse(z.object({ provider: z.string().regex(/^[a-z0-9_-]{1,40}$/) }), req.params);
    const verifier = providers.webhooks.get(provider);
    const raw = (req as any).rawBody as string | undefined;
    if (!verifier || !raw || !verifier.verify(raw, req.headers)) {
      await audit(db, { actorType: 'provider', actorId: provider, action: 'webhook.rejected', ip: req.ip, detail: { reason: !verifier ? 'unknown_provider' : 'bad_signature' } });
      if (verifier) await raiseAlert(db, { type: 'webhook_signature_invalid', severity: 'high', detail: { provider, ip: req.ip } });
      throw unauthorized('WEBHOOK_SIGNATURE_INVALID', 'Signature verification failed.');
    }
    const evt = verifier.parse(req.body);
    if (!evt) throw new AppError(400, 'WEBHOOK_MALFORMED', 'Unrecognised event.');
    const fresh = await one(db, 'INSERT INTO webhook_events (provider, event_id, event_type, payload) VALUES ($1,$2,$3,$4) ON CONFLICT (provider, event_id) DO NOTHING RETURNING id', [provider, evt.id, evt.type, JSON.stringify(evt)]);
    if (!fresh) return reply.send({ received: true, duplicate: true });
    const result = await engine.applyProviderEvent(evt);
    await db.query('UPDATE webhook_events SET processed_at = now(), result = $3 WHERE provider = $1 AND event_id = $2', [provider, evt.id, result]);
    return { received: true, result };
  });

  // --------------------------------------------------------------------- lab
  app.get('/v1/lab/demo-accounts', async () => {
    requireDemo(ctx);
    return { passcode: DEMO_PASSCODE, accounts: DEMO_ACCOUNTS.map((a) => ({ email: a.email, fullName: a.fullName, nationality: a.nationality, homeCurrency: a.homeCurrency, language: a.language })), note: 'Fictional demonstration customers. Available in demo mode only.' };
  });

  app.get('/v1/lab', async (req) => {
    requireDemo(ctx);
    const user = await requireUser(ctx, req);
    const o = await one<{ scenario: string }>(db, 'SELECT scenario FROM lab_overrides WHERE user_id = $1', [user.id]);
    return { scenarios: LAB_SCENARIOS, activeScenario: o?.scenario ?? null, demoKhqr: buildDemoKhqrCodes().map((d) => ({ id: d.id, label: d.label, description: d.description, payload: d.payload })) };
  });

  app.put('/v1/lab/scenario', async (req) => {
    requireDemo(ctx);
    const user = await requireUser(ctx, req);
    const body = parse(z.object({ scenario: z.enum(LAB_SCENARIOS.map((s) => s.id) as [string, ...string[]]).nullable() }), req.body);
    if (body.scenario === null || body.scenario === 'success') await db.query('DELETE FROM lab_overrides WHERE user_id = $1', [user.id]);
    else await db.query('INSERT INTO lab_overrides (user_id, scenario) VALUES ($1,$2) ON CONFLICT (user_id) DO UPDATE SET scenario = EXCLUDED.scenario, updated_at = now()', [user.id, body.scenario]);
    return { activeScenario: body.scenario === 'success' ? null : body.scenario };
  });

  /** Ask the simulated bank for the final outcome of a pending payment (status inquiry). */
  app.post('/v1/lab/payments/:id/resolve', async (req) => {
    requireDemo(ctx);
    const user = await requireUser(ctx, req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    await loadPayment(db, id, user.id);
    await deliverSimWebhooks(app, ctx);
    await engine.resolve(id, 'lab');
    return { payment: paymentDto(await loadPayment(db, id, user.id)) };
  });

  app.post('/v1/lab/payments/:id/refund', async (req) => {
    requireDemo(ctx);
    const user = await requireUser(ctx, req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    await loadPayment(db, id, user.id);
    await engine.refund(id, { type: 'user', id: user.id }, 'Simulated refund from testing laboratory');
    return { payment: paymentDto(await loadPayment(db, id, user.id)) };
  });

  app.post('/v1/lab/kyc/approve', async (req) => {
    requireDemo(ctx);
    const user = await requireUser(ctx, req);
    await tx(db, async (c) => {
      await c.query("UPDATE kyc_submissions SET status = 'approved', reviewed_at = now(), review_note = 'Auto-approved in testing laboratory (simulated)' WHERE user_id = $1 AND status IN ('in_progress','pending_review')", [user.id]);
      await c.query("UPDATE users SET kyc_status = 'approved' WHERE id = $1", [user.id]);
    });
    return { kycStatus: 'approved' };
  });
}
