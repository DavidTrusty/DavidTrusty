/** Response shapes of the admin API (apps/api/src/modules/admin.ts). Read-only views of server data. */
import type { AdminRole } from './roles';

export interface Payment {
  id: string; reference: string; status: string; state: string; simulated: boolean; environment: string;
  createdAt: string; updatedAt: string; completedAt: string | null;
  recipient: { name: string | null; city: string | null; bakongAccountId: string | null; institution: string | null; verification: string | null };
  category: string | null;
  transactionCurrency: string; transactionAmountMinor: number;
  homeCurrency: string; midRate: string; customerRate: string; fxMarkupBps: number; fxMarkupMinor: number;
  rateTimestamp: string | null; rateSource: string | null;
  convertedAmountMinor: number; serviceFeeMinor: number; serviceFeeBps: number; totalChargeMinor: number; charged: boolean;
  card: { id: string | null; network: string | null; funding: string | null; last4: string | null };
  declineReason: string | null; failureCode: string | null; failureMessage: string | null; authMethod: string | null;
  billNumber: string | null; storeLabel: string | null; purpose: string | null;
  userId?: string; userName?: string; scenario?: string | null;
}
export interface PaymentList { total: number; payments: Payment[] }
export interface PaymentDetail {
  payment: Payment & { providerRefs: Record<'authorisation' | 'settlement' | 'capture' | 'reversal' | 'refund', string | null> };
  user: { id: string; fullName: string; nationality: string | null; kycStatus: string };
  events: { id: number | string; from: string | null; to: string; actor: string; detail: unknown; at: string }[];
  ledger: { id: number | string; group: string; kind: string; account: string; direction: 'debit' | 'credit'; amountMinor: number; currency: string; memo: string | null; at: string }[];
}
export interface Overview {
  environment: string; simulated: boolean;
  users: { total: number; active30d: number; new7d: number };
  payments: Record<string, number>;
  volume: { currency: string; amountMinor: number; usdEquivalentMinor: number; count: number }[];
  totalVolumeUsdMinor: number | string;
  revenue: { account: string; currency: string; amountMinor: number }[];
  grossServiceFeeUsdEquivalentMinor: number;
  daily: { day: string; count: number; succeeded: number; usdMinor: number }[];
  kyc: Record<string, number>;
  openAlerts: number; openTickets: number;
}
export interface UserRow {
  id: string; fullName: string; email: string | null; phone: string | null; nationality: string | null; homeCurrency: string; language: string;
  kycStatus: string; status: string; locked: boolean; isDemoAccount: boolean; payments: number; cards: number; createdAt: string; lastActiveAt: string | null;
}
export interface KycSubmission {
  id: string; userId: string; userName: string; nationality: string | null; status: string; passportCaptured: boolean; selfieCaptured: boolean; simulated: boolean;
  reviewNote: string | null; createdAt: string; submittedAt: string | null; reviewedAt: string | null;
}
export interface Alert {
  id: string; type: string; severity: string; status: string; userId: string | null; userName: string | null; paymentId: string | null; detail: unknown;
  resolutionNote: string | null; createdAt: string; updatedAt: string;
}
export interface Ticket {
  id: string; userId: string; userName: string; paymentId: string | null; paymentReference: string | null; category: string; subject: string; status: string;
  createdAt: string; updatedAt: string; messages: { authorType: string; body: string; createdAt: string }[];
}
export interface ReconRun {
  id: number; startedAt: string; finishedAt: string | null; triggeredBy: string;
  summary: { errors?: unknown[]; examined?: number; resolved?: number; stillPending?: number; unbalancedLedgerGroups?: number; paymentsWithLedgerMismatch?: unknown[] } | null;
}
export interface SystemInfo {
  environment: string; simulated: boolean; uptimeSeconds: number;
  database: { status: string; latencyMs: number };
  pendingPayments: { count: number; oldest: string | null };
  webhooks: { received24h: number };
  lastReconciliation: ReconRun | null;
  providers: { capability: string; provider: string; mode: string; status: string; note: string | null }[];
  productionEnabled: boolean;
}
export interface Rates { base: string; rates: { currency: string; name: string; rate: string; source: string; asOf: string }[] }
export interface Fees { serviceFeeBps: number; serviceFeeFixedUsdMinor: number; fxMarkupBps: number }
export interface Limits {
  perTransactionMaxUsdMinor: number; dailyMaxUsdMinor: number; unverifiedPerTransactionMaxUsdMinor: number; unverifiedDailyMaxUsdMinor: number;
  velocityMaxPayments: number; velocityWindowMinutes: number; duplicateWindowSeconds: number;
}
export interface Settings { fees: Fees; limits: Limits }
export interface AuditLog { id: number; actorType: string; actorId: string | null; action: string; targetType: string | null; targetId: string | null; ip: string | null; detail: unknown; at: string }
export type { AdminRole };
