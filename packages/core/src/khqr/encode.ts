import { crc16ccitt } from './crc16';
import { encodeTlv } from './tlv';
import type { KhqrAccountType, KhqrCurrency } from './types';

/**
 * KHQR generator used ONLY to produce clearly-labelled demonstration codes for the testing
 * laboratory and automated tests. KH GoPay never issues KHQR codes to real merchants.
 */
export interface KhqrEncodeInput {
  accountType: KhqrAccountType;
  bakongAccountId: string;
  merchantName: string;
  merchantCity?: string;
  currency: KhqrCurrency;
  amountMinor?: number;
  merchantId?: string;
  accountInformation?: string;
  acquiringBank?: string;
  merchantCategoryCode?: string;
  billNumber?: string;
  mobileNumber?: string;
  storeLabel?: string;
  terminalLabel?: string;
  purposeOfTransaction?: string;
  createdAt?: number;
  expiresAt?: number;
}

export function formatKhqrAmount(amountMinor: number, currency: KhqrCurrency): string {
  if (currency === 'KHR') return String(amountMinor);
  const s = String(amountMinor).padStart(3, '0');
  const whole = s.slice(0, -2);
  const frac = s.slice(-2);
  return frac === '00' ? whole : `${whole}.${frac}`.replace(/0$/, '');
}

export function encodeKhqr(input: KhqrEncodeInput): string {
  const dynamic = input.amountMinor !== undefined && input.amountMinor > 0;
  let account = encodeTlv('00', input.bakongAccountId);
  if (input.accountType === 'merchant') {
    account += encodeTlv('01', input.merchantId ?? '000000');
    account += encodeTlv('02', input.acquiringBank ?? 'Demo Bank');
  } else {
    if (input.accountInformation) account += encodeTlv('01', input.accountInformation);
    if (input.acquiringBank) account += encodeTlv('02', input.acquiringBank);
  }
  let out = encodeTlv('00', '01') + encodeTlv('01', dynamic ? '12' : '11');
  out += encodeTlv(input.accountType === 'merchant' ? '30' : '29', account);
  out += encodeTlv('52', input.merchantCategoryCode ?? '5999');
  out += encodeTlv('53', input.currency === 'USD' ? '840' : '116');
  if (dynamic) out += encodeTlv('54', formatKhqrAmount(input.amountMinor!, input.currency));
  out += encodeTlv('58', 'KH');
  out += encodeTlv('59', input.merchantName);
  out += encodeTlv('60', input.merchantCity ?? 'Phnom Penh');
  let additional = '';
  if (input.billNumber) additional += encodeTlv('01', input.billNumber);
  if (input.mobileNumber) additional += encodeTlv('02', input.mobileNumber);
  if (input.storeLabel) additional += encodeTlv('03', input.storeLabel);
  if (input.terminalLabel) additional += encodeTlv('07', input.terminalLabel);
  if (input.purposeOfTransaction) additional += encodeTlv('08', input.purposeOfTransaction);
  if (additional) out += encodeTlv('62', additional);
  if (input.createdAt || input.expiresAt) {
    let ts = '';
    if (input.createdAt) ts += encodeTlv('00', String(input.createdAt));
    if (input.expiresAt) ts += encodeTlv('01', String(input.expiresAt));
    out += encodeTlv('99', ts);
  }
  out += '6304';
  return out + crc16ccitt(out);
}
