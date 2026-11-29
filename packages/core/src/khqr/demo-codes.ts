import { encodeKhqr, type KhqrEncodeInput } from './encode';

/**
 * Demonstration KHQR codes. Every recipient uses the reserved "@demo" suffix, which is not a Bakong
 * participant, and a name prefixed with "DEMO" so a printed code can never be mistaken for — or
 * accidentally paid as — a real merchant code by another banking app.
 */
export interface DemoKhqr {
  id: string;
  label: string;
  description: string;
  category: string;
  input: KhqrEncodeInput;
}

export const DEMO_KHQR_INPUTS: DemoKhqr[] = [
  {
    id: 'static-usd-cafe',
    label: 'Static · USD · Café',
    description: 'Merchant static KHQR in USD. The payer enters the amount.',
    category: 'food_drink',
    input: { accountType: 'merchant', bakongAccountId: 'demo_cafe@demo', merchantId: 'DEMO0001', acquiringBank: 'Demo Bank', merchantName: 'DEMO Riverside Cafe', merchantCity: 'Phnom Penh', currency: 'USD', merchantCategoryCode: '5814' },
  },
  {
    id: 'static-khr-market',
    label: 'Static · KHR · Market stall',
    description: 'Individual static KHQR in Khmer riel. The payer enters the amount.',
    category: 'shopping',
    input: { accountType: 'individual', bakongAccountId: 'demo_market@demo', accountInformation: '000111222', acquiringBank: 'Demo Bank', merchantName: 'DEMO Central Market', merchantCity: 'Phnom Penh', currency: 'KHR', merchantCategoryCode: '5411' },
  },
  {
    id: 'dynamic-usd-hotel',
    label: 'Dynamic · USD 48.50 · Hotel',
    description: 'Merchant dynamic KHQR with a fixed USD amount and bill number.',
    category: 'accommodation',
    input: { accountType: 'merchant', bakongAccountId: 'demo_hotel@demo', merchantId: 'DEMO0002', acquiringBank: 'Demo Bank', merchantName: 'DEMO Angkor Hotel', merchantCity: 'Siem Reap', currency: 'USD', amountMinor: 4850, merchantCategoryCode: '7011', billNumber: 'INV-2048', storeLabel: 'Front Desk' },
  },
  {
    id: 'dynamic-khr-tuktuk',
    label: 'Dynamic · KHR 12,000 · Tuk-tuk',
    description: 'Individual dynamic KHQR with a fixed riel amount.',
    category: 'transport',
    input: { accountType: 'individual', bakongAccountId: 'demo_tuktuk@demo', accountInformation: '012345678', merchantName: 'DEMO Tuk Tuk Sokha', merchantCity: 'Siem Reap', currency: 'KHR', amountMinor: 12000, merchantCategoryCode: '4121', purposeOfTransaction: 'Ride' },
  },
  {
    id: 'dynamic-usd-restaurant',
    label: 'Dynamic · USD 23.75 · Restaurant',
    description: 'Merchant dynamic KHQR with terminal label.',
    category: 'food_drink',
    input: { accountType: 'merchant', bakongAccountId: 'demo_restaurant@demo', merchantId: 'DEMO0003', acquiringBank: 'Demo Bank', merchantName: 'DEMO Kampot Kitchen', merchantCity: 'Kampot', currency: 'USD', amountMinor: 2375, merchantCategoryCode: '5812', terminalLabel: 'POS-02' },
  },
];

/**
 * The official Bakong SDK requires dynamic KHQR to carry creation/expiration timestamps (tag 99).
 * Demo dynamic codes are stamped when built and stay valid for one year so printed sheets keep working.
 */
export const DEMO_KHQR_VALIDITY_MS = 365 * 24 * 60 * 60 * 1000;
export function buildDemoKhqrCodes(now: number = Date.now()) {
  return DEMO_KHQR_INPUTS.map((d) => {
    const dynamic = (d.input.amountMinor ?? 0) > 0;
    const input = dynamic ? { ...d.input, createdAt: now, expiresAt: now + DEMO_KHQR_VALIDITY_MS } : d.input;
    return { ...d, input, payload: encodeKhqr(input) };
  });
}
export const DEMO_KHQR_CODES = buildDemoKhqrCodes();

/** True when a decoded account belongs to the reserved demonstration namespace. */
export const isDemoAccount = (bakongAccountId: string): boolean => bakongAccountId.toLowerCase().endsWith('@demo');
