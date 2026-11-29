/**
 * Card tokenisation adapter (device side).
 *
 * PRODUCTION: card entry must be rendered by an approved payment provider's SDK or hosted fields so
 * that card data never touches our code. That implementation will replace `demoTokeniser` behind
 * this same interface.
 *
 * DEMO: we accept ONLY the published sandbox test numbers and map them to fixed test tokens locally.
 * Anything else — including any real card — is refused before leaving the form, and nothing typed
 * here is ever sent to the KH GoPay API or written to storage.
 */
import { detectNetwork, findDemoCardByPan, luhnValid } from '@khgopay/core';

export type TokeniseResult = { ok: true; token: string } | { ok: false; reason: 'invalidNumber' | 'notTestCard' | 'invalidExpiry' | 'invalidCvc' };
export interface CardTokeniser {
  readonly mode: 'demo' | 'provider';
  tokenise(input: { pan: string; expiry: string; cvc: string }): Promise<TokeniseResult>;
}

export function validExpiry(expiry: string, now = new Date()): boolean {
  const m = /^(\d{2})\s*\/\s*(\d{2})$/.exec(expiry.trim());
  if (!m) return false;
  const month = Number(m[1]);
  const year = 2000 + Number(m[2]);
  if (month < 1 || month > 12) return false;
  return year > now.getFullYear() || (year === now.getFullYear() && month >= now.getMonth() + 1);
}

export const demoTokeniser: CardTokeniser = {
  mode: 'demo',
  async tokenise({ pan, expiry, cvc }) {
    const digits = pan.replace(/\D/g, '');
    if (!luhnValid(digits) || !detectNetwork(digits)) return { ok: false, reason: 'invalidNumber' };
    const test = findDemoCardByPan(digits);
    if (!test) return { ok: false, reason: 'notTestCard' };
    if (!validExpiry(expiry)) return { ok: false, reason: 'invalidExpiry' };
    if (!/^\d{3}$/.test(cvc)) return { ok: false, reason: 'invalidCvc' };
    return { ok: true, token: test.token };
  },
};

export const formatPan = (raw: string) => raw.replace(/\D/g, '').slice(0, 16).replace(/(\d{4})(?=\d)/g, '$1 ');
export const formatExpiry = (raw: string) => {
  const d = raw.replace(/\D/g, '').slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d;
};
