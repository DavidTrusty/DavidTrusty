/** Shared vocabulary between the API, the mobile app and the admin dashboard. */
import type { DecodedKhqr } from './khqr/types';
import type { HomeCurrency, TransactionCurrency } from './money/currencies';

export type AppEnvironment = 'demo' | 'sandbox' | 'production';

/**
 * Internal payment states (server-authoritative state machine).
 *
 *  created → authorizing → authorized → settling → capturing → succeeded → refunded
 *                │   └→ declined            │          └→ capture_pending → succeeded
 *                └→ authorization_unknown   ├→ settlement_unknown → (succeeded | reversing)
 *                                           └→ reversing → reversed
 *  any pre-authorised state → failed
 */
export const PAYMENT_STATES = [
  'created',
  'authorizing',
  'authorization_unknown',
  'authorized',
  'settling',
  'settlement_unknown',
  'capturing',
  'capture_pending',
  'succeeded',
  'declined',
  'failed',
  'reversing',
  'reversed',
  'refunded',
] as const;
export type PaymentState = (typeof PAYMENT_STATES)[number];

/** The six customer-facing statuses required by the product specification. */
export type PaymentStatus = 'pending' | 'succeeded' | 'failed' | 'declined' | 'reversed' | 'refunded';

export const STATE_TO_STATUS: Record<PaymentState, PaymentStatus> = {
  created: 'pending',
  authorizing: 'pending',
  authorization_unknown: 'pending',
  authorized: 'pending',
  settling: 'pending',
  settlement_unknown: 'pending',
  capturing: 'pending',
  capture_pending: 'pending',
  reversing: 'pending',
  succeeded: 'succeeded',
  declined: 'declined',
  failed: 'failed',
  reversed: 'reversed',
  refunded: 'refunded',
};

export const PAYMENT_TRANSITIONS: Record<PaymentState, readonly PaymentState[]> = {
  created: ['authorizing', 'failed'],
  authorizing: ['authorized', 'declined', 'authorization_unknown', 'failed'],
  authorization_unknown: ['authorized', 'declined', 'failed'],
  authorized: ['settling', 'reversing'],
  settling: ['capturing', 'settlement_unknown', 'reversing'],
  settlement_unknown: ['capturing', 'reversing'],
  capturing: ['succeeded', 'capture_pending'],
  capture_pending: ['succeeded'],
  reversing: ['reversed'],
  succeeded: ['refunded'],
  declined: [],
  failed: [],
  reversed: [],
  refunded: [],
};

export const TERMINAL_STATES: readonly PaymentState[] = ['succeeded', 'declined', 'failed', 'reversed', 'refunded'];
export const canTransition = (from: PaymentState, to: PaymentState): boolean => PAYMENT_TRANSITIONS[from].includes(to);

export type CardNetwork = 'visa' | 'mastercard';
export type CardFunding = 'debit' | 'credit';
export type CardVerificationStatus = 'verified' | 'pending' | 'failed';

export type RecipientVerificationStatus =
  /** Confirmed by an authorised banking provider. Never produced in demo mode for real codes. */
  | 'verified'
  /** Decoded and checksum-valid, but nobody has confirmed the recipient independently. */
  | 'unverified'
  /** A built-in demonstration recipient. */
  | 'demo_recipient'
  /** The provider could not find or refused the recipient. */
  | 'not_found';

export type DeclineReason =
  | 'insufficient_funds'
  | 'card_declined'
  | 'expired_card'
  | 'authentication_failed'
  | 'issuer_unavailable'
  | 'limit_exceeded'
  | 'suspected_fraud';

export type LabScenario =
  | 'success'
  | 'insufficient_funds'
  | 'card_declined'
  | 'bank_timeout'
  | 'khqr_transfer_failed'
  | 'delayed_confirmation'
  | 'delayed_card_capture'
  | 'automatic_reversal';

export const LAB_SCENARIOS: { id: LabScenario; title: string; description: string }[] = [
  { id: 'success', title: 'Successful payment', description: 'Card authorised, KHQR settled, card captured.' },
  { id: 'insufficient_funds', title: 'Insufficient funds', description: 'Issuer declines: not enough available balance.' },
  { id: 'card_declined', title: 'Declined card', description: 'Issuer declines without a specific reason.' },
  { id: 'bank_timeout', title: 'Bank timeout', description: 'Card authorisation times out; outcome unknown until status inquiry.' },
  { id: 'khqr_transfer_failed', title: 'Failed KHQR transfer', description: 'Card authorised but merchant settlement is rejected; the hold is released.' },
  { id: 'delayed_confirmation', title: 'Delayed payment confirmation', description: 'Settlement outcome arrives later by signed webhook.' },
  { id: 'delayed_card_capture', title: 'Delayed card confirmation', description: 'Merchant settled; card capture confirmation arrives later.' },
  { id: 'automatic_reversal', title: 'Automatic reversal', description: 'Settlement times out and is later confirmed failed; authorisation is reversed automatically.' },
];

export interface QuoteDto {
  id: string;
  expiresAt: string;
  recipient: {
    name: string;
    city: string | null;
    bakongAccountId: string;
    institution: string | null;
    verification: RecipientVerificationStatus;
    verificationNote: string;
  };
  qr: Pick<DecodedKhqr, 'pointOfInitiation' | 'accountType' | 'billNumber' | 'storeLabel' | 'terminalLabel' | 'purposeOfTransaction' | 'merchantCategoryCode'>;
  transactionCurrency: TransactionCurrency;
  transactionAmountMinor: number;
  homeCurrency: HomeCurrency;
  /** Mid-market reference: home units per 1 transaction-currency unit. */
  midRate: string;
  /** Rate applied to the customer, including the disclosed markup. */
  customerRate: string;
  fxMarkupBps: number;
  fxMarkupMinor: number;
  rateTimestamp: string;
  rateSource: string;
  convertedAmountMinor: number;
  serviceFeeMinor: number;
  serviceFeeBps: number;
  serviceFeeFixedMinor: number;
  totalChargeMinor: number;
  card: { id: string; network: CardNetwork; funding: CardFunding; last4: string };
  simulated: boolean;
}
