/**
 * Provider adapter contracts. The payment engine depends ONLY on these interfaces; demo, bank
 * sandbox and (future) production implementations are interchangeable behind them.
 *
 * Idempotency contract every implementation must honour:
 *  - `reference` uniquely identifies the operation. Re-sending the same reference must never move
 *    money twice. The engine nevertheless NEVER re-sends authorise/initiate after an uncertain
 *    result — it only performs status inquiries.
 */
import type { CardFunding, CardNetwork, DecodedKhqr, DeclineReason, LabScenario, RecipientVerificationStatus } from '@khgopay/core';

export interface TokenisedCard {
  network: CardNetwork;
  funding: CardFunding;
  last4: string;
  expMonth: number;
  expYear: number;
  issuerCountry: string | null;
}

export interface CardTokenisationProvider {
  readonly name: string;
  /** Resolve display metadata for a token produced on-device by the provider's SDK / hosted fields. */
  describeToken(token: string): Promise<TokenisedCard | null>;
}

export type AuthoriseResult =
  | { outcome: 'approved'; providerRef: string }
  | { outcome: 'declined'; reason: DeclineReason; providerRef?: string }
  | { outcome: 'unknown'; note: string };

export type AuthorisationStatus = { status: 'approved'; providerRef: string } | { status: 'declined'; reason: DeclineReason } | { status: 'not_found' } | { status: 'unknown' };

export interface CardOperation {
  reference: string;
  cardToken: string;
  amountMinor: number;
  currency: string;
  /** DEMO MODE only: which outcome the simulator should produce. Ignored by real adapters. */
  simulation?: LabScenario | null;
}

export interface CardProcessingProvider {
  readonly name: string;
  authorise(op: CardOperation): Promise<AuthoriseResult>;
  getAuthorisation(reference: string): Promise<AuthorisationStatus>;
  /** Must be idempotent per authorisation. */
  capture(op: { reference: string; authRef: string; amountMinor: number; currency: string; simulation?: LabScenario | null }): Promise<{ outcome: 'captured'; providerRef: string } | { outcome: 'pending'; note: string }>;
  /** Release an uncaptured authorisation. Must be idempotent. */
  voidAuthorisation(op: { reference: string; authRef: string }): Promise<{ providerRef: string }>;
  refund(op: { reference: string; captureRef: string; amountMinor: number; currency: string }): Promise<{ providerRef: string }>;
}

export interface RecipientVerificationProvider {
  readonly name: string;
  verify(qr: DecodedKhqr): Promise<{ status: RecipientVerificationStatus; note: string }>;
}

export type SettlementResult = { outcome: 'settled'; providerRef: string } | { outcome: 'rejected'; code: string; message: string } | { outcome: 'unknown'; note: string };
export type SettlementStatus = { status: 'settled'; providerRef: string } | { status: 'failed'; code: string } | { status: 'pending' } | { status: 'not_found' };

export interface KhqrPaymentProvider {
  readonly name: string;
  /**
   * Initiate settlement to the KHQR recipient. NOTE: no publicly documented Bakong or acquirer API
   * is known to permit arbitrary outgoing KHQR payments; this capability needs explicit approval.
   */
  initiate(op: { reference: string; qr: DecodedKhqr; amountMinor: number; currency: 'USD' | 'KHR'; simulation?: LabScenario | null }): Promise<SettlementResult>;
  getStatus(reference: string): Promise<SettlementStatus>;
}

export interface ProviderEvent {
  id: string;
  type: 'khqr.transfer.succeeded' | 'khqr.transfer.failed' | 'card.capture.succeeded';
  /** Our payment id. */
  reference: string;
  providerRef?: string;
  code?: string;
}

export interface WebhookVerifier {
  readonly provider: string;
  verify(rawBody: string, headers: Record<string, string | string[] | undefined>): boolean;
  parse(body: unknown): ProviderEvent | null;
}

/**
 * Exchange-rate source. Demo uses fixed, clearly labelled reference rates kept in `fx_rates`.
 * A banking partner's official transaction-rate feed will implement `fetchLatest` and be stored the
 * same way (append-only), so pricing code does not change.
 */
export interface RateProvider {
  readonly name: string;
  readonly kind: 'fixed' | 'live';
  /** Units of each currency per 1 USD. Fixed providers return nothing (rates are seeded). */
  fetchLatest(): Promise<{ currency: string; rate: string; asOf: Date }[]>;
}

export interface ProviderHealth {
  capability: string;
  provider: string;
  mode: 'simulated' | 'sandbox' | 'production';
  status: 'operational' | 'not_configured' | 'degraded';
  note: string;
}

export interface ProviderRegistry {
  tokenisation: CardTokenisationProvider;
  cards: CardProcessingProvider;
  recipients: RecipientVerificationProvider;
  khqr: KhqrPaymentProvider;
  webhooks: Map<string, WebhookVerifier>;
  rates: RateProvider;
  health(): ProviderHealth[];
}

export class ProviderNotConfiguredError extends Error {
  constructor(capability: string) {
    super(`${capability} provider is not configured. Banking credentials and written authorisation are required.`);
    this.name = 'ProviderNotConfiguredError';
  }
}
