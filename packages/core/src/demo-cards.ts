import type { CardFunding, CardNetwork, DeclineReason } from './contracts';

/**
 * Sandbox test cards. These PANs are publicly documented payment-processor TEST numbers: they pass
 * the Luhn check but can never be issued as real cards. In DEMO MODE the app accepts ONLY these
 * numbers, so nobody can type a real card into a simulated system. The PAN is exchanged for the
 * token on the device (standing in for a provider SDK); the token is all our API ever receives.
 */
export interface DemoTestCard {
  token: string;
  pan: string;
  network: CardNetwork;
  funding: CardFunding;
  label: string;
  issuerCountry: string;
  behaviour: 'approve' | DeclineReason;
}

export const DEMO_TEST_CARDS: DemoTestCard[] = [
  { token: 'tok_demo_visa_debit', pan: '4242424242424242', network: 'visa', funding: 'debit', label: 'Visa debit — approves', issuerCountry: 'AU', behaviour: 'approve' },
  { token: 'tok_demo_visa_credit', pan: '4012888888881881', network: 'visa', funding: 'credit', label: 'Visa credit — approves', issuerCountry: 'US', behaviour: 'approve' },
  { token: 'tok_demo_mc_debit', pan: '5200828282828210', network: 'mastercard', funding: 'debit', label: 'Mastercard debit — approves', issuerCountry: 'SG', behaviour: 'approve' },
  { token: 'tok_demo_mc_credit', pan: '5555555555554444', network: 'mastercard', funding: 'credit', label: 'Mastercard credit — approves', issuerCountry: 'GB', behaviour: 'approve' },
  { token: 'tok_demo_visa_insufficient', pan: '4000000000009995', network: 'visa', funding: 'debit', label: 'Visa — insufficient funds', issuerCountry: 'US', behaviour: 'insufficient_funds' },
  { token: 'tok_demo_visa_declined', pan: '4000000000000002', network: 'visa', funding: 'credit', label: 'Visa — generic decline', issuerCountry: 'US', behaviour: 'card_declined' },
  { token: 'tok_demo_visa_expired', pan: '4000000000000069', network: 'visa', funding: 'credit', label: 'Visa — expired card decline', issuerCountry: 'US', behaviour: 'expired_card' },
  { token: 'tok_demo_mc_auth_failed', pan: '5105105105105100', network: 'mastercard', funding: 'credit', label: 'Mastercard — authentication fails', issuerCountry: 'FR', behaviour: 'authentication_failed' },
];

export function luhnValid(pan: string): boolean {
  const digits = pan.replace(/\D/g, '');
  if (digits.length < 12 || digits.length > 19) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

export function detectNetwork(pan: string): CardNetwork | null {
  const d = pan.replace(/\D/g, '');
  if (/^4/.test(d)) return 'visa';
  if (/^(5[1-5]|2[2-7])/.test(d)) return 'mastercard';
  return null;
}

export const findDemoCardByPan = (pan: string) => DEMO_TEST_CARDS.find((c) => c.pan === pan.replace(/\D/g, '')) ?? null;
export const findDemoCardByToken = (token: string) => DEMO_TEST_CARDS.find((c) => c.token === token) ?? null;
