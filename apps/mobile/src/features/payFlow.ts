import type { QuoteDto } from '@khgopay/core';
import { createStore } from '@/lib/store';

export interface DecodedSummary {
  decoded: {
    merchantName: string; merchantCity: string | null; bakongAccountId: string; institution: string | null; institutionSource: string | null; accountType: 'individual' | 'merchant';
    pointOfInitiation: 'static' | 'dynamic'; currency: 'USD' | 'KHR'; amountMinor: number | null; category: string; billNumber: string | null; storeLabel: string | null; terminalLabel: string | null;
    purposeOfTransaction: string | null; alternateLanguage: { merchantName: string | null } | null; warnings: string[];
  };
  recipientVerification: { status: 'verified' | 'unverified' | 'demo_recipient' | 'not_found'; note: string };
}
interface PayFlow {
  payload: string | null;
  summary: DecodedSummary | null;
  quote: QuoteDto | null;
  /** One key per confirmed attempt; reused on retry so a lost response can never double-charge. */
  idempotencyKey: string | null;
}
export const payFlow = createStore<PayFlow>({ payload: null, summary: null, quote: null, idempotencyKey: null });
export const resetPayFlow = () => payFlow.set({ payload: null, summary: null, quote: null, idempotencyKey: null });
