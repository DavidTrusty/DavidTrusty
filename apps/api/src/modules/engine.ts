/**
 * Payment engine: server-authoritative state machine + append-only ledger.
 *
 * Safety rules (see SECURITY.md / ARCHITECTURE.md):
 *  1. Every state change happens inside a DB transaction holding a row lock, and is validated both
 *     here (canTransition) and by a database trigger.
 *  2. Card authorisation and KHQR initiation are sent AT MOST ONCE per payment. If the outcome is
 *     uncertain the payment parks in an *_unknown state and is resolved only by status inquiry or a
 *     signed webhook — never by blindly re-sending.
 *  3. "succeeded" is reached only after BOTH merchant settlement and card capture are confirmed.
 *  4. If settlement fails after the card was authorised, the authorisation is voided automatically.
 */
import { randomUUID } from 'node:crypto';
import { STATE_TO_STATUS, TERMINAL_STATES, canTransition, formatMoney, type CurrencyCode, type DecodedKhqr, type LabScenario, type PaymentState } from '@khgopay/core';
import type { Config } from '../config';
import { audit, notify, raiseAlert } from '../lib/audit';
import { newReference, sha256 } from '../lib/crypto';
import { many, one, tx, type Db, type Queryable } from '../lib/db';
import { AppError, conflict, notFound, unprocessable } from '../lib/errors';
import { getLimits } from '../lib/settings';
import type { ProviderEvent, ProviderRegistry } from '../providers/types';

export interface PaymentRow {
  id: string;
  reference: string;
  user_id: string;
  card_id: string;
  quote_id: string;
  state: PaymentState;
  status: string;
  scenario: LabScenario | null;
  auth_ref: string | null;
  capture_ref: string | null;
  simulated: boolean;
  [k: string]: any;
}
interface QuoteRow {
  id: string;
  decoded: DecodedKhqr;
  txn_currency: 'USD' | 'KHR';
  txn_amount_minor: number;
  home_currency: CurrencyCode;
  converted_minor: number;
  fx_markup_minor: number;
  fee_minor: number;
  total_minor: number;
  recipient_name: string;
  [k: string]: any;
}

const DECLINE_MESSAGES: Record<string, string> = {
  insufficient_funds: 'Your card has insufficient funds.',
  card_declined: 'Your card was declined by the issuing bank.',
  expired_card: 'Your card has expired.',
  authentication_failed: 'Card authentication failed.',
  issuer_unavailable: 'Your bank is temporarily unavailable.',
  limit_exceeded: 'This payment exceeds your card limit.',
  suspected_fraud: 'Your bank blocked this payment.',
};

export class PaymentEngine {
  constructor(private db: Db, private providers: ProviderRegistry, private config: Config) {}

  // ---------------------------------------------------------------- creation
  async create(input: { userId: string; kycStatus: string; quoteId: string; idempotencyKey: string; authMethod: string; confirmDuplicate?: boolean }): Promise<{ payment: PaymentRow; replayed: boolean }> {
    const existing = await one<PaymentRow>(this.db, 'SELECT * FROM payments WHERE user_id = $1 AND idempotency_key = $2', [input.userId, input.idempotencyKey]);
    if (existing) {
      if (existing.quote_id !== input.quoteId) throw conflict('IDEMPOTENCY_KEY_REUSED', 'This idempotency key was already used for a different payment.');
      return { payment: existing, replayed: true };
    }
    try {
      const payment = await tx(this.db, async (c): Promise<{ replay: PaymentRow } | { fresh: PaymentRow }> => {
        // Serialise limit checks per user so concurrent requests cannot jointly exceed a limit.
        await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [input.userId]);
        // A concurrent identical request may have won while we waited for the lock.
        const winner = await one<PaymentRow>(c, 'SELECT * FROM payments WHERE user_id = $1 AND idempotency_key = $2', [input.userId, input.idempotencyKey]);
        if (winner) {
          if (winner.quote_id !== input.quoteId) throw conflict('IDEMPOTENCY_KEY_REUSED', 'This idempotency key was already used for a different payment.');
          return { replay: winner };
        }
        const quote = await one<QuoteRow>(c, 'SELECT * FROM quotes WHERE id = $1 AND user_id = $2 FOR UPDATE', [input.quoteId, input.userId]);
        if (!quote) throw notFound('Quote');
        if (quote.consumed_at) throw conflict('QUOTE_ALREADY_USED', 'This quote has already been used.');
        if (new Date(quote.expires_at) < new Date()) throw unprocessable('QUOTE_EXPIRED', 'This quote has expired. Please review the payment again.');
        await this.checkRisk(c, input, quote);
        const override = this.config.env === 'demo' ? await one<{ scenario: LabScenario }>(c, 'SELECT scenario FROM lab_overrides WHERE user_id = $1', [input.userId]) : null;
        await c.query('UPDATE quotes SET consumed_at = now() WHERE id = $1', [quote.id]);
        const p = await one<PaymentRow>(
          c,
          `INSERT INTO payments (reference, environment, simulated, user_id, card_id, quote_id, idempotency_key, state, status, scenario, auth_method)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'created','pending',$8,$9) RETURNING *`,
          [newReference(), this.config.env, this.config.simulated, input.userId, quote.card_id, quote.id, input.idempotencyKey, override?.scenario ?? null, input.authMethod],
        );
        await c.query("INSERT INTO payment_events (payment_id, from_state, to_state, actor, detail) VALUES ($1, NULL, 'created', 'user', $2)", [p!.id, JSON.stringify({ authMethod: input.authMethod, scenario: override?.scenario ?? null })]);
        await audit(c, { actorType: 'user', actorId: input.userId, action: 'payment.created', targetType: 'payment', targetId: p!.id, detail: { reference: p!.reference } });
        return { fresh: p! };
      });
      if ('replay' in payment) return { payment: payment.replay, replayed: true };
      return { payment: payment.fresh, replayed: false };
    } catch (e: any) {
      if (e?.code === '23505') {
        // Lost a race against an identical request: return the winner's payment.
        const winner = await one<PaymentRow>(this.db, 'SELECT * FROM payments WHERE user_id = $1 AND idempotency_key = $2', [input.userId, input.idempotencyKey]);
        if (winner) return { payment: winner, replayed: true };
        throw conflict('QUOTE_ALREADY_USED', 'This quote has already been used.');
      }
      throw e;
    }
  }

  private async checkRisk(c: Queryable, input: { userId: string; kycStatus: string; confirmDuplicate?: boolean }, quote: QuoteRow): Promise<void> {
    const limits = await getLimits(c);
    const verified = input.kycStatus === 'approved';
    const perTxn = verified ? limits.perTransactionMaxUsdMinor : limits.unverifiedPerTransactionMaxUsdMinor;
    const daily = verified ? limits.dailyMaxUsdMinor : limits.unverifiedDailyMaxUsdMinor;
    const usd = quote.usd_equivalent_minor as number;
    const hint = verified ? '' : ' Verify your identity to raise your limits.';
    if (usd > perTxn) throw unprocessable('LIMIT_PER_TRANSACTION', `This payment is above your ${formatMoney(perTxn, 'USD')} per-payment limit.${hint}`, { limitUsdMinor: perTxn });
    const spent = await one<{ total: number; recent: number }>(
      c,
      `SELECT COALESCE(SUM(q.usd_equivalent_minor) FILTER (WHERE p.status IN ('pending','succeeded')), 0)::bigint AS total,
              COUNT(*) FILTER (WHERE p.created_at > now() - ($2 || ' minutes')::interval)::int AS recent
         FROM payments p JOIN quotes q ON q.id = p.quote_id WHERE p.user_id = $1 AND p.created_at > now() - interval '24 hours'`,
      [input.userId, String(limits.velocityWindowMinutes)],
    );
    if ((spent?.total ?? 0) + usd > daily) throw unprocessable('LIMIT_DAILY', `This payment would take you over your ${formatMoney(daily, 'USD')} daily limit.${hint}`, { limitUsdMinor: daily });
    if ((spent?.recent ?? 0) >= limits.velocityMaxPayments) {
      await raiseAlert(this.db, { userId: input.userId, type: 'velocity_limit', severity: 'medium', detail: { payments: spent?.recent, windowMinutes: limits.velocityWindowMinutes } });
      throw new AppError(429, 'VELOCITY_LIMIT', 'Too many payments in a short time. Please wait a few minutes and try again.');
    }
    if (limits.duplicateWindowSeconds > 0 && !input.confirmDuplicate) {
      const dup = await one<{ id: string; reference: string }>(
        c,
        `SELECT p.id, p.reference FROM payments p JOIN quotes q ON q.id = p.quote_id
          WHERE p.user_id = $1 AND p.status IN ('pending','succeeded') AND q.recipient_account = $2 AND q.txn_amount_minor = $3 AND q.txn_currency = $4
            AND p.created_at > now() - ($5 || ' seconds')::interval ORDER BY p.created_at DESC LIMIT 1`,
        [input.userId, quote.recipient_account, quote.txn_amount_minor, quote.txn_currency, String(limits.duplicateWindowSeconds)],
      );
      if (dup) throw conflict('DUPLICATE_SUSPECTED', 'You just paid this recipient the same amount. Pay again?', { previousPaymentId: dup.id, previousReference: dup.reference });
    }
  }

  // ------------------------------------------------------------- transitions
  /** Atomically move a payment between states. Returns null if it was not in an expected state. */
  private async transition(id: string, from: PaymentState[], to: PaymentState, actor: string, patch: Record<string, unknown> = {}, detail: Record<string, unknown> = {}, extra?: (c: Queryable, p: PaymentRow) => Promise<void>): Promise<PaymentRow | null> {
    return tx(this.db, async (c) => {
      const cur = await one<PaymentRow>(c, 'SELECT * FROM payments WHERE id = $1 FOR UPDATE', [id]);
      if (!cur) throw notFound('Payment');
      if (!from.includes(cur.state)) return null;
      if (!canTransition(cur.state, to)) throw new Error(`Illegal transition ${cur.state} -> ${to}`);
      const cols = Object.keys(patch);
      const sets = ['state = $2', 'status = $3', 'updated_at = now()', ...(TERMINAL_STATES.includes(to) ? ['completed_at = COALESCE(completed_at, now())'] : []), ...cols.map((k, i) => `${k} = $${i + 4}`)];
      const next = await one<PaymentRow>(c, `UPDATE payments SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, [id, to, STATE_TO_STATUS[to], ...cols.map((k) => patch[k])]);
      await c.query('INSERT INTO payment_events (payment_id, from_state, to_state, actor, detail) VALUES ($1,$2,$3,$4,$5)', [id, cur.state, to, actor, JSON.stringify(detail)]);
      if (extra) await extra(c, next!);
      return next;
    });
  }

  private async ledger(c: Queryable, paymentId: string, kind: string, lines: { account: string; direction: 'debit' | 'credit'; amount: number; currency: string; memo?: string }[]): Promise<void> {
    const group = randomUUID();
    const live = lines.filter((l) => l.amount > 0);
    const totals = new Map<string, number>();
    for (const l of live) totals.set(l.currency, (totals.get(l.currency) ?? 0) + (l.direction === 'debit' ? l.amount : -l.amount));
    for (const [cur, t] of totals) if (t !== 0) throw new Error(`Unbalanced ledger group (${kind}, ${cur}: ${t})`);
    for (const l of live) {
      await c.query('INSERT INTO ledger_entries (entry_group, payment_id, kind, account, direction, amount_minor, currency, memo) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [group, paymentId, kind, l.account, l.direction, l.amount, l.currency, l.memo ?? null]);
    }
  }

  private quote = (p: PaymentRow) => one<QuoteRow>(this.db, 'SELECT * FROM quotes WHERE id = $1', [p.quote_id]) as Promise<QuoteRow>;
  private cardToken = async (p: PaymentRow) => (await one<{ provider_token: string }>(this.db, 'SELECT provider_token FROM cards WHERE id = $1', [p.card_id]))!.provider_token;

  // ---------------------------------------------------------------- driving
  /** Drive a payment forward as far as it can safely go. Safe to call repeatedly and concurrently. */
  async advance(id: string, actor = 'engine'): Promise<PaymentRow> {
    for (let guard = 0; guard < 8; guard++) {
      const p = await this.get(id);
      const q = await this.quote(p);
      const sim = p.scenario;
      if (p.state === 'created') {
        if (!(await this.transition(id, ['created'], 'authorizing', actor))) continue;
        let res;
        try {
          res = await this.providers.cards.authorise({ reference: p.id, cardToken: await this.cardToken(p), amountMinor: q.total_minor, currency: q.home_currency, simulation: sim });
        } catch (e) {
          res = { outcome: 'unknown' as const, note: `Provider error: ${(e as Error).message}` };
        }
        if (res.outcome === 'approved') await this.transition(id, ['authorizing'], 'authorized', 'card_provider', { auth_ref: res.providerRef }, { providerRef: res.providerRef });
        else if (res.outcome === 'declined') {
          await this.transition(id, ['authorizing'], 'declined', 'card_provider', { decline_reason: res.reason, failure_code: 'CARD_DECLINED', failure_message: DECLINE_MESSAGES[res.reason] ?? 'Your card was declined.' }, { reason: res.reason });
          await this.afterTerminal(id);
        } else await this.transition(id, ['authorizing'], 'authorization_unknown', 'card_provider', {}, { note: res.note });
      } else if (p.state === 'authorized') {
        if (!(await this.transition(id, ['authorized'], 'settling', actor))) continue;
        let res;
        try {
          res = await this.providers.khqr.initiate({ reference: p.id, qr: q.decoded, amountMinor: q.txn_amount_minor, currency: q.txn_currency, simulation: sim });
        } catch (e) {
          res = { outcome: 'unknown' as const, note: `Provider error: ${(e as Error).message}` };
        }
        if (res.outcome === 'settled') await this.markSettled(id, res.providerRef, 'khqr_provider');
        else if (res.outcome === 'rejected') await this.transition(id, ['settling'], 'reversing', 'khqr_provider', { failure_code: res.code, failure_message: 'The merchant payment could not be completed. Your card has not been charged.' }, { code: res.code, message: res.message });
        else await this.transition(id, ['settling'], 'settlement_unknown', 'khqr_provider', {}, { note: res.note });
      } else if (p.state === 'capturing') {
        let res;
        try {
          res = await this.providers.cards.capture({ reference: p.id, authRef: p.auth_ref!, amountMinor: q.total_minor, currency: q.home_currency, simulation: sim });
        } catch (e) {
          res = { outcome: 'pending' as const, note: `Provider error: ${(e as Error).message}` };
        }
        if (res.outcome === 'captured') await this.markCaptured(id, res.providerRef, 'card_provider');
        else {
          await this.transition(id, ['capturing'], 'capture_pending', 'card_provider', {}, { note: res.note });
          return this.get(id);
        }
      } else if (p.state === 'reversing') {
        try {
          const res = await this.providers.cards.voidAuthorisation({ reference: p.id, authRef: p.auth_ref! });
          await this.transition(id, ['reversing'], 'reversed', 'card_provider', { reversal_ref: res.providerRef }, { providerRef: res.providerRef });
          await this.afterTerminal(id);
        } catch (e) {
          await raiseAlert(this.db, { userId: p.user_id, paymentId: id, type: 'reversal_failed', severity: 'high', detail: { error: (e as Error).message } });
          return this.get(id);
        }
      } else return p;
    }
    return this.get(id);
  }

  private async markSettled(id: string, providerRef: string, actor: string) {
    const p = await this.get(id);
    const q = await this.quote(p);
    return this.transition(id, ['settling', 'settlement_unknown'], 'capturing', actor, { settlement_ref: providerRef }, { providerRef }, (c) =>
      this.ledger(c, id, 'settlement', [
        { account: 'merchant_settlement_clearing', direction: 'debit', amount: q.txn_amount_minor, currency: q.txn_currency, memo: `KHQR settlement to ${q.recipient_name}` },
        { account: 'khqr_settlement_payable', direction: 'credit', amount: q.txn_amount_minor, currency: q.txn_currency },
      ]),
    );
  }

  private async markCaptured(id: string, providerRef: string, actor: string) {
    const p = await this.get(id);
    const q = await this.quote(p);
    const done = await this.transition(id, ['capturing', 'capture_pending'], 'succeeded', actor, { capture_ref: providerRef }, { providerRef }, (c) =>
      this.ledger(c, id, 'capture', [
        { account: 'card_scheme_receivable', direction: 'debit', amount: q.total_minor, currency: q.home_currency, memo: 'Card capture' },
        { account: 'customer_funds_clearing', direction: 'credit', amount: q.converted_minor - q.fx_markup_minor, currency: q.home_currency },
        { account: 'fx_markup_revenue', direction: 'credit', amount: q.fx_markup_minor, currency: q.home_currency },
        { account: 'service_fee_revenue', direction: 'credit', amount: q.fee_minor, currency: q.home_currency },
      ]),
    );
    if (done) await this.afterTerminal(id);
    return done;
  }

  private async afterTerminal(id: string): Promise<void> {
    const p = await this.get(id);
    const q = await this.quote(p);
    const amount = formatMoney(q.txn_amount_minor, q.txn_currency);
    const tag = p.simulated ? ' (simulated)' : '';
    const messages: Record<string, [string, string]> = {
      succeeded: [`Payment successful${tag}`, `${amount} paid to ${q.recipient_name}.`],
      declined: [`Payment declined${tag}`, `${amount} to ${q.recipient_name} was declined. ${p.failure_message ?? ''}`],
      failed: [`Payment failed${tag}`, `${amount} to ${q.recipient_name} did not go through. You have not been charged.`],
      reversed: [`Payment reversed${tag}`, `${amount} to ${q.recipient_name} could not be completed. The hold on your card has been released.`],
      refunded: [`Payment refunded${tag}`, `${formatMoney(q.total_minor, q.home_currency)} has been refunded to your card.`],
    };
    const m = messages[p.status];
    if (m) await notify(this.db, p.user_id, `payment.${p.status}`, m[0], m[1].trim(), { paymentId: id, status: p.status, simulated: p.simulated, amount: amount, merchant: q.recipient_name, total: formatMoney(q.total_minor, q.home_currency) });
    if (p.status === 'declined') {
      const n = await one<{ n: number }>(this.db, "SELECT COUNT(*)::int AS n FROM payments WHERE user_id = $1 AND status = 'declined' AND created_at > now() - interval '15 minutes'", [p.user_id]);
      if ((n?.n ?? 0) >= 3) await raiseAlert(this.db, { userId: p.user_id, paymentId: id, type: 'repeated_declines', severity: 'medium', detail: { declinesIn15Min: n?.n } });
    }
  }

  // --------------------------------------------- uncertain-outcome resolution
  /** Status inquiry for a payment whose outcome is uncertain. Never re-sends a money movement. */
  async resolve(id: string, actor = 'reconciliation'): Promise<PaymentRow> {
    const p = await this.get(id);
    if (p.state === 'authorization_unknown' || p.state === 'authorizing') {
      const s = await this.providers.cards.getAuthorisation(p.id);
      const from: PaymentState[] = p.state === 'authorizing' ? ['authorizing'] : ['authorization_unknown'];
      if (s.status === 'approved') {
        if (p.state === 'authorizing') await this.transition(id, ['authorizing'], 'authorized', actor, { auth_ref: s.providerRef }, { via: 'status_inquiry' });
        else await this.transition(id, ['authorization_unknown'], 'authorized', actor, { auth_ref: s.providerRef }, { via: 'status_inquiry' });
      } else if (s.status === 'declined') {
        await this.transition(id, from, 'declined', actor, { decline_reason: s.reason, failure_code: 'CARD_DECLINED', failure_message: DECLINE_MESSAGES[s.reason] ?? 'Your card was declined.' }, { via: 'status_inquiry' });
        await this.afterTerminal(id);
      } else if (s.status === 'not_found') {
        await this.transition(id, from, 'failed', actor, { failure_code: 'AUTHORISATION_TIMEOUT', failure_message: 'Your bank did not respond in time. No authorisation was recorded and you have not been charged.' }, { via: 'status_inquiry' });
        await this.afterTerminal(id);
      }
    } else if (p.state === 'settlement_unknown' || p.state === 'settling') {
      const s = await this.providers.khqr.getStatus(p.id);
      if (s.status === 'settled') await this.markSettled(id, s.providerRef, actor);
      else if (s.status === 'failed' || s.status === 'not_found') {
        await this.transition(id, [p.state], 'reversing', actor, { failure_code: s.status === 'failed' ? s.code : 'SETTLEMENT_NOT_FOUND', failure_message: 'The merchant payment could not be completed. Your card has not been charged.' }, { via: 'status_inquiry' });
      }
    } else if (p.state === 'capture_pending') {
      const q = await this.quote(p);
      // Capture is idempotent per authorisation by contract, so asking again cannot double-charge.
      const res = await this.providers.cards.capture({ reference: p.id, authRef: p.auth_ref!, amountMinor: q.total_minor, currency: q.home_currency, simulation: p.scenario });
      if (res.outcome === 'captured') await this.markCaptured(id, res.providerRef, actor);
    }
    return this.advance(id, actor);
  }

  /** Apply a verified provider webhook event. Idempotent: stale or repeated events are no-ops. */
  async applyProviderEvent(evt: ProviderEvent): Promise<string> {
    const p = await one<PaymentRow>(this.db, 'SELECT * FROM payments WHERE id = $1', [evt.reference]);
    if (!p) return 'unknown_payment';
    if (evt.type === 'khqr.transfer.succeeded') {
      if (!(await this.markSettled(p.id, evt.providerRef ?? 'unknown', 'webhook'))) return 'ignored_state';
    } else if (evt.type === 'khqr.transfer.failed') {
      const r = await this.transition(p.id, ['settling', 'settlement_unknown'], 'reversing', 'webhook', { failure_code: evt.code ?? 'SETTLEMENT_FAILED', failure_message: 'The merchant payment could not be completed. Your card has not been charged.' }, { eventId: evt.id });
      if (!r) return 'ignored_state';
    } else if (evt.type === 'card.capture.succeeded') {
      if (!(await this.markCaptured(p.id, evt.providerRef ?? 'unknown', 'webhook'))) return 'ignored_state';
      return 'applied';
    }
    await this.advance(p.id, 'webhook');
    return 'applied';
  }

  // ------------------------------------------------------------------ refund
  async refund(id: string, actor: { type: 'admin' | 'user' | 'system'; id: string }, reason: string): Promise<PaymentRow> {
    const p = await this.get(id);
    if (p.state !== 'succeeded') throw unprocessable('NOT_REFUNDABLE', 'Only successful payments can be refunded.');
    const q = await this.quote(p);
    const res = await this.providers.cards.refund({ reference: p.id, captureRef: p.capture_ref!, amountMinor: q.total_minor, currency: q.home_currency });
    const done = await this.transition(id, ['succeeded'], 'refunded', `${actor.type}:${actor.id}`, { refund_ref: res.providerRef }, { reason, providerRef: res.providerRef }, async (c) => {
      await this.ledger(c, id, 'refund', [
        { account: 'customer_funds_clearing', direction: 'debit', amount: q.converted_minor - q.fx_markup_minor, currency: q.home_currency, memo: `Refund: ${reason}` },
        { account: 'fx_markup_revenue', direction: 'debit', amount: q.fx_markup_minor, currency: q.home_currency },
        { account: 'service_fee_revenue', direction: 'debit', amount: q.fee_minor, currency: q.home_currency },
        { account: 'card_scheme_receivable', direction: 'credit', amount: q.total_minor, currency: q.home_currency },
      ]);
      // The merchant has already been paid; recovering those funds is a separate, manual process.
      await this.ledger(c, id, 'refund_merchant_recovery', [
        { account: 'merchant_refund_receivable', direction: 'debit', amount: q.txn_amount_minor, currency: q.txn_currency, memo: 'To recover from merchant' },
        { account: 'merchant_settlement_clearing', direction: 'credit', amount: q.txn_amount_minor, currency: q.txn_currency },
      ]);
      await audit(c, { actorType: actor.type, actorId: actor.id, action: 'payment.refunded', targetType: 'payment', targetId: id, detail: { reason } });
    });
    if (!done) throw conflict('STATE_CHANGED', 'The payment changed state. Please reload.');
    await this.afterTerminal(id);
    return done;
  }

  // ---------------------------------------------------------- reconciliation
  async reconcile(triggeredBy: string, staleSeconds = 30): Promise<Record<string, unknown>> {
    const run = await one<{ id: number }>(this.db, 'INSERT INTO reconciliation_runs (triggered_by) VALUES ($1) RETURNING id', [triggeredBy]);
    const stuck = await many<PaymentRow>(
      this.db,
      `SELECT * FROM payments WHERE state IN ('created','authorizing','authorization_unknown','authorized','settling','settlement_unknown','capturing','capture_pending','reversing')
          AND updated_at < now() - ($1 || ' seconds')::interval ORDER BY created_at LIMIT 200`,
      [String(staleSeconds)],
    );
    let resolved = 0;
    const errors: { id: string; error: string }[] = [];
    for (const p of stuck) {
      try {
        const after = await this.resolve(p.id, 'reconciliation');
        if (after.state !== p.state) resolved++;
      } catch (e) {
        errors.push({ id: p.id, error: (e as Error).message });
      }
    }
    const unbalanced = await many(this.db, "SELECT entry_group, currency FROM ledger_entries GROUP BY entry_group, currency HAVING SUM(CASE direction WHEN 'debit' THEN amount_minor ELSE -amount_minor END) <> 0");
    const mismatched = await many(
      this.db,
      `SELECT p.id FROM payments p WHERE
         (p.state IN ('succeeded','refunded') AND NOT EXISTS (SELECT 1 FROM ledger_entries l WHERE l.payment_id = p.id AND l.kind = 'capture'))
      OR (p.state NOT IN ('succeeded','refunded','capturing','capture_pending') AND EXISTS (SELECT 1 FROM ledger_entries l WHERE l.payment_id = p.id))
      OR (p.state = 'refunded' AND NOT EXISTS (SELECT 1 FROM ledger_entries l WHERE l.payment_id = p.id AND l.kind = 'refund'))`,
    );
    const stillOpen = await one<{ n: number }>(this.db, "SELECT COUNT(*)::int AS n FROM payments WHERE status = 'pending'");
    const summary = { examined: stuck.length, resolved, errors, unbalancedLedgerGroups: unbalanced.length, paymentsWithLedgerMismatch: mismatched.map((m: any) => m.id), stillPending: stillOpen?.n ?? 0 };
    if (unbalanced.length || mismatched.length) await raiseAlert(this.db, { type: 'reconciliation_discrepancy', severity: 'high', detail: summary });
    await this.db.query('UPDATE reconciliation_runs SET finished_at = now(), summary = $2 WHERE id = $1', [run!.id, JSON.stringify(summary)]);
    return { runId: run!.id, ...summary };
  }

  async get(id: string): Promise<PaymentRow> {
    const p = await one<PaymentRow>(this.db, 'SELECT * FROM payments WHERE id = $1', [id]);
    if (!p) throw notFound('Payment');
    return p;
  }
}
void sha256;
