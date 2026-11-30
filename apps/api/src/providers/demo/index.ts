/**
 * DEMO MODE adapters. Nothing here contacts a bank and no money moves. The simulator keeps its own
 * "provider-side" records (sim_provider_ops) so that idempotency, status inquiry and delayed, signed
 * webhooks behave like a real integration and exercise the same engine code paths.
 */
import { randomUUID } from 'node:crypto';
import { findDemoCardByToken, isDemoAccount } from '@khgopay/core';
import { z } from 'zod';
import { signWebhook, verifyWebhookSignature } from '../../lib/crypto';
import { many, one, type Db } from '../../lib/db';
import type { CardProcessingProvider, CardTokenisationProvider, KhqrPaymentProvider, ProviderEvent, ProviderRegistry, RecipientVerificationProvider, WebhookVerifier } from '../types';

const ref = (p: string) => `${p}_sim_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
export const DEMO_WEBHOOK_DELAY_MS = 6000;

async function recordOp(db: Db, kind: string, reference: string, status: string, detail: object = {}): Promise<{ provider_ref: string; status: string; detail: any; existed: boolean }> {
  const providerRef = ref(kind.split('_').pop()!);
  const ins = await one<{ provider_ref: string; status: string; detail: any }>(
    db,
    'INSERT INTO sim_provider_ops (kind, reference, provider_ref, status, detail) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (kind, reference) DO NOTHING RETURNING provider_ref, status, detail',
    [kind, reference, providerRef, status, JSON.stringify(detail)],
  );
  if (ins) return { ...ins, existed: false };
  const existing = await one<{ provider_ref: string; status: string; detail: any }>(db, 'SELECT provider_ref, status, detail FROM sim_provider_ops WHERE kind=$1 AND reference=$2', [kind, reference]);
  return { ...existing!, existed: true };
}
async function schedule(db: Db, type: ProviderEvent['type'], reference: string, extra: object = {}, delayMs = DEMO_WEBHOOK_DELAY_MS) {
  const payload = { id: `evt_sim_${randomUUID()}`, type, reference, ...extra };
  await db.query("INSERT INTO sim_scheduled_webhooks (due_at, event_type, payload) VALUES (now() + ($1 || ' milliseconds')::interval, $2, $3)", [String(delayMs), type, JSON.stringify(payload)]);
}

export function demoTokenisation(): CardTokenisationProvider {
  return {
    name: 'demo-tokeniser',
    async describeToken(token) {
      const card = findDemoCardByToken(token);
      if (!card) return null;
      return { network: card.network, funding: card.funding, last4: card.pan.slice(-4), expMonth: 12, expYear: new Date().getUTCFullYear() + 3, issuerCountry: card.issuerCountry };
    },
  };
}

export function demoCards(db: Db): CardProcessingProvider {
  return {
    name: 'demo-card-processor',
    async authorise(op) {
      const card = findDemoCardByToken(op.cardToken);
      if (!card) return { outcome: 'declined', reason: 'card_declined' };
      if (op.simulation === 'bank_timeout') return { outcome: 'unknown', note: 'Simulated issuer timeout: no response within the deadline.' };
      let reason = card.behaviour === 'approve' ? null : card.behaviour;
      if (op.simulation === 'insufficient_funds') reason = 'insufficient_funds';
      if (op.simulation === 'card_declined') reason = 'card_declined';
      const rec = await recordOp(db, 'card_auth', op.reference, reason ? 'declined' : 'approved', { reason, amountMinor: op.amountMinor, currency: op.currency });
      return rec.status === 'approved' ? { outcome: 'approved', providerRef: rec.provider_ref } : { outcome: 'declined', reason: rec.detail.reason, providerRef: rec.provider_ref };
    },
    async getAuthorisation(reference) {
      const rec = await one<{ provider_ref: string; status: string; detail: any }>(db, "SELECT provider_ref, status, detail FROM sim_provider_ops WHERE kind='card_auth' AND reference=$1", [reference]);
      if (!rec) return { status: 'not_found' };
      return rec.status === 'approved' ? { status: 'approved', providerRef: rec.provider_ref } : { status: 'declined', reason: rec.detail.reason };
    },
    async capture(op) {
      const delayed = op.simulation === 'delayed_card_capture';
      const rec = await recordOp(db, 'card_capture', op.reference, delayed ? 'pending' : 'captured', { authRef: op.authRef });
      if (rec.status === 'captured') return { outcome: 'captured', providerRef: rec.provider_ref };
      if (!rec.existed) await schedule(db, 'card.capture.succeeded', op.reference, { providerRef: rec.provider_ref });
      return { outcome: 'pending', note: 'Simulated: capture confirmation will arrive by webhook.' };
    },
    async voidAuthorisation(op) {
      const rec = await recordOp(db, 'card_void', op.reference, 'voided', { authRef: op.authRef });
      return { providerRef: rec.provider_ref };
    },
    async refund(op) {
      const rec = await recordOp(db, 'card_refund', op.reference, 'refunded', { captureRef: op.captureRef, amountMinor: op.amountMinor });
      return { providerRef: rec.provider_ref };
    },
  };
}

export function demoRecipients(): RecipientVerificationProvider {
  return {
    name: 'demo-recipient-check',
    async verify(qr) {
      if (qr.bakongAccountId.toLowerCase().startsWith('unsupported')) {
        return { status: 'not_found', note: 'Simulated: the recipient cannot receive payments.' };
      }
      if (isDemoAccount(qr.bakongAccountId)) return { status: 'demo_recipient', note: 'Built-in demonstration recipient. No real account exists.' };
      return {
        status: 'unverified',
        note: 'Details are decoded from the QR code only. The recipient has not been independently verified because no banking integration is active.',
      };
    },
  };
}

export function demoKhqr(db: Db): KhqrPaymentProvider {
  return {
    name: 'demo-khqr-settlement',
    async initiate(op) {
      if (op.simulation === 'khqr_transfer_failed') {
        await recordOp(db, 'khqr_transfer', op.reference, 'failed', { code: 'RECIPIENT_BANK_REJECTED' });
        return { outcome: 'rejected', code: 'RECIPIENT_BANK_REJECTED', message: 'Simulated: the recipient bank rejected the transfer.' };
      }
      if (op.simulation === 'delayed_confirmation' || op.simulation === 'automatic_reversal') {
        const rec = await recordOp(db, 'khqr_transfer', op.reference, 'pending', { final: op.simulation === 'delayed_confirmation' ? 'settled' : 'failed' });
        if (!rec.existed) {
          if (op.simulation === 'delayed_confirmation') await schedule(db, 'khqr.transfer.succeeded', op.reference, { providerRef: rec.provider_ref });
          else await schedule(db, 'khqr.transfer.failed', op.reference, { code: 'SETTLEMENT_TIMEOUT' });
        }
        return { outcome: 'unknown', note: 'Simulated: settlement confirmation delayed.' };
      }
      const rec = await recordOp(db, 'khqr_transfer', op.reference, 'settled', { amountMinor: op.amountMinor, currency: op.currency, simulated: true });
      return rec.status === 'settled' ? { outcome: 'settled', providerRef: rec.provider_ref } : { outcome: 'unknown', note: 'Simulated: transfer already in progress.' };
    },
    async getStatus(reference) {
      const rec = await one<{ provider_ref: string; status: string; detail: any; created_at: Date }>(db, "SELECT provider_ref, status, detail, created_at FROM sim_provider_ops WHERE kind='khqr_transfer' AND reference=$1", [reference]);
      if (!rec) return { status: 'not_found' };
      if (rec.status === 'settled') return { status: 'settled', providerRef: rec.provider_ref };
      if (rec.status === 'failed') return { status: 'failed', code: rec.detail.code ?? 'FAILED' };
      // Pending: the simulated bank reaches its final answer once the webhook delay has elapsed.
      if (Date.now() - new Date(rec.created_at).getTime() < DEMO_WEBHOOK_DELAY_MS) return { status: 'pending' };
      return rec.detail.final === 'settled' ? { status: 'settled', providerRef: rec.provider_ref } : { status: 'failed', code: 'SETTLEMENT_TIMEOUT' };
    },
  };
}

const EventSchema = z.object({
  id: z.string().min(1),
  type: z.enum(['khqr.transfer.succeeded', 'khqr.transfer.failed', 'card.capture.succeeded']),
  reference: z.string().uuid(),
  providerRef: z.string().optional(),
  code: z.string().optional(),
});

export function demoWebhookVerifier(secret: string): WebhookVerifier {
  return {
    provider: 'demo',
    verify: (rawBody, headers) => verifyWebhookSignature(secret, rawBody, String(headers['x-khgopay-signature'] ?? '')),
    parse: (body) => {
      const r = EventSchema.safeParse(body);
      return r.success ? r.data : null;
    },
  };
}

/** Signed simulated webhooks that are due. The scheduler POSTs them to the real webhook endpoint. */
export async function takeDueSimWebhooks(db: Db, secret: string, all = false): Promise<{ rawBody: string; signature: string }[]> {
  const rows = await many<{ id: number; payload: unknown }>(
    db,
    `UPDATE sim_scheduled_webhooks SET delivered_at = now() WHERE id IN (SELECT id FROM sim_scheduled_webhooks WHERE delivered_at IS NULL ${all ? '' : 'AND due_at <= now()'} ORDER BY id FOR UPDATE SKIP LOCKED) RETURNING id, payload`,
  );
  return rows.sort((a, b) => a.id - b.id).map((r) => {
    const rawBody = JSON.stringify(r.payload);
    return { rawBody, signature: signWebhook(secret, rawBody) };
  });
}

export function demoRegistry(db: Db, webhookSecret: string): ProviderRegistry {
  const verifier = demoWebhookVerifier(webhookSecret);
  return {
    tokenisation: demoTokenisation(),
    cards: demoCards(db),
    recipients: demoRecipients(),
    khqr: demoKhqr(db),
    webhooks: new Map([[verifier.provider, verifier]]),
    rates: { name: 'demo-fixed-rates', kind: 'fixed', fetchLatest: async () => [] },
    health: () => [
      { capability: 'Card tokenisation', provider: 'demo-tokeniser', mode: 'simulated', status: 'operational', note: 'Accepts published test cards only.' },
      { capability: 'Card authorisation & capture', provider: 'demo-card-processor', mode: 'simulated', status: 'operational', note: 'No issuer is contacted.' },
      { capability: 'Recipient verification', provider: 'demo-recipient-check', mode: 'simulated', status: 'operational', note: 'Real KHQR recipients are always reported as unverified.' },
      { capability: 'KHQR payment initiation', provider: 'demo-khqr-settlement', mode: 'simulated', status: 'operational', note: 'No transfer is sent. Merchants receive no money.' },
      { capability: 'Webhooks', provider: 'demo', mode: 'simulated', status: 'operational', note: 'HMAC-SHA256 signed, replay-protected.' },
      { capability: 'Exchange rates', provider: 'demo-fixed-rates', mode: 'simulated', status: 'operational', note: 'Fixed reference rates, labelled as demo. Not live.' },
    ],
  };
}
