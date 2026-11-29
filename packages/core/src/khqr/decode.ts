import { crc16ccitt } from './crc16';
import { institutionFromAccountId } from './institutions';
import { parseTlv, parseTlvBytes, toMap, TlvError, type TlvField } from './tlv';
import type { DecodedKhqr, KhqrDecodeResult, KhqrError, KhqrErrorCode } from './types';

const fail = (code: KhqrErrorCode, message: string): { ok: false; error: KhqrError } => ({
  ok: false,
  error: { code, message },
});

const KNOWN_TOP_LEVEL = new Set(['00', '01', '15', '29', '30', '52', '53', '54', '58', '59', '60', '62', '63', '64', '99']);

export interface DecodeOptions {
  /** Epoch milliseconds used for expiry checks. Defaults to Date.now(). */
  now?: number;
  /** When true (default) an expired dynamic KHQR is rejected. */
  rejectExpired?: boolean;
}

/** Validates only the trailing CRC of an EMV QR string. */
export function verifyCrc(payload: string): { valid: boolean; expected: string | null; actual: string | null } {
  const m = /6304([0-9A-Fa-f]{4})$/.exec(payload);
  if (!m) return { valid: false, expected: null, actual: null };
  const actual = m[1]!.toUpperCase();
  const expected = crc16ccitt(payload.slice(0, payload.length - 4));
  return { valid: actual === expected, expected, actual };
}

const NON_ASCII = /[^\x00-\x7F]/;
/** A top-level parse is plausible when it ends with the CRC tag and has the mandatory currency tag. */
const plausible = (fields: TlvField[]) => fields.at(-1)?.tag === '63' && fields.some((f) => f.tag === '53');

/** Parse with character lengths (NBC SDK behaviour); fall back to byte lengths for non-ASCII payloads. */
function parseEither(value: string, check?: (f: TlvField[]) => boolean): TlvField[] {
  let first: TlvField[] | null = null;
  let error: unknown = null;
  try {
    first = parseTlv(value);
    if (!check || check(first)) return first;
  } catch (e) {
    error = e;
  }
  if (NON_ASCII.test(value)) {
    try {
      const alt = parseTlvBytes(value);
      if (!check || check(alt)) return alt;
    } catch {
      // fall through to the original outcome
    }
  }
  if (first) return first;
  throw error;
}

function parseAmount(raw: string, currency: 'USD' | 'KHR'): number | null | 'invalid' {
  // Real-world generators emit "1.5", "1.50", "10000.00" and occasionally extra trailing zeros.
  const value = raw.trim().replace(/(\.\d{2})0+$/, '$1');
  if (!/^\d{1,13}(\.\d{1,2})?$/.test(value) && !/^\d{1,13}\.$/.test(value)) return 'invalid';
  const [whole = '0', frac = ''] = value.split('.');
  if (currency === 'KHR') {
    if (Number(frac || '0') !== 0) return 'invalid';
    const n = Number(whole);
    return n === 0 ? null : n;
  }
  const minor = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  if (!Number.isSafeInteger(minor)) return 'invalid';
  return minor === 0 ? null : minor;
}

/**
 * Decode and validate a KHQR string (National Bank of Cambodia / Bakong, EMVCo MPM compatible).
 * Never throws: every failure is returned as a typed error.
 */
export function decodeKhqr(input: string, options: DecodeOptions = {}): KhqrDecodeResult {
  // Strip whitespace, zero-width characters and a BOM that scanners or copy/paste sometimes add.
  const payload = (input ?? '').replace(/^[\s\uFEFF\u200B]+|[\s\uFEFF\u200B]+$/g, '');
  if (!payload) return fail('EMPTY', 'The QR code is empty.');
  if (!payload.startsWith('0002')) return fail('NOT_EMV_QR', 'This is not a payment QR code.');

  const crc = verifyCrc(payload);
  if (crc.actual === null) return fail('CRC_MISSING', 'The QR code has no checksum.');
  if (!crc.valid) return fail('CRC_MISMATCH', 'The QR code checksum is invalid. The code may be damaged or altered.');

  let fields: TlvField[];
  try {
    fields = parseEither(payload, plausible);
  } catch (e) {
    return fail('MALFORMED_TLV', e instanceof TlvError ? e.message : 'The QR code is malformed.');
  }
  const top = toMap(fields);
  const warnings: string[] = [];

  if (top.get('00') !== '01') return fail('NOT_EMV_QR', 'Unsupported payload format.');

  const individual = top.get('29');
  const merchant = top.get('30');
  if (!individual && !merchant) {
    return fail('NOT_KHQR', 'This payment QR is not a KHQR code (no Bakong account information).');
  }
  const accountType = merchant ? 'merchant' : 'individual';
  let account: Map<string, string>;
  try {
    account = toMap(parseEither((merchant ?? individual)!));
  } catch {
    return fail('MALFORMED_TLV', 'The account information in this QR code is malformed.');
  }
  const bakongAccountId = account.get('00') ?? '';
  if (!bakongAccountId) return fail('MISSING_ACCOUNT', 'The QR code does not contain a recipient account.');
  if (!/^[^@\s]+@[^@\s]+$/.test(bakongAccountId) || bakongAccountId.length > 32) {
    return fail('INVALID_ACCOUNT_ID', 'The recipient account in this QR code is not a valid Bakong account ID.');
  }

  const currencyCode = top.get('53');
  const currency = currencyCode === '840' ? 'USD' : currencyCode === '116' ? 'KHR' : null;
  if (!currency) return fail('UNSUPPORTED_CURRENCY', 'Only USD and KHR KHQR codes are supported.');

  let amountMinor: number | null = null;
  const amountRaw = top.get('54');
  if (amountRaw !== undefined) {
    const parsed = parseAmount(amountRaw, currency);
    if (parsed === 'invalid') return fail('INVALID_AMOUNT', 'The amount in this QR code is invalid.');
    amountMinor = parsed;
  }

  const merchantName = (top.get('59') ?? '').trim();
  if (!merchantName) return fail('MISSING_MERCHANT_NAME', 'The QR code does not contain a recipient name.');

  const poi = top.get('01');
  if (poi !== undefined && poi !== '11' && poi !== '12') warnings.push(`Unexpected point-of-initiation value "${poi}".`);
  // Per KHQR: 12 = dynamic. Codes without tag 01 are treated as static.
  const pointOfInitiation = poi === '12' ? 'dynamic' : 'static';
  if (pointOfInitiation === 'dynamic' && amountMinor === null) {
    warnings.push('Dynamic KHQR without an amount; the payer must enter the amount.');
  }

  if (top.get('58') && top.get('58') !== 'KH') warnings.push(`Country code is "${top.get('58')}", expected "KH".`);
  if (!top.get('58')) warnings.push('Country code is missing.');
  if (merchantName.length > 25) warnings.push('Recipient name is longer than the 25 characters allowed by the specification.');

  let additional = new Map<string, string>();
  if (top.get('62')) {
    try {
      additional = toMap(parseEither(top.get('62')!));
    } catch {
      warnings.push('Additional data (tag 62) is malformed and was ignored.');
    }
  }
  let alt: DecodedKhqr['alternateLanguage'] = null;
  if (top.get('64')) {
    try {
      const m = toMap(parseEither(top.get('64')!));
      alt = { language: m.get('00') ?? null, merchantName: m.get('01') ?? null, merchantCity: m.get('02') ?? null };
    } catch {
      warnings.push('Alternate-language data (tag 64) is malformed and was ignored.');
    }
  }
  let createdAt: number | null = null;
  let expiresAt: number | null = null;
  if (top.get('99')) {
    try {
      const m = toMap(parseTlv(top.get('99')!));
      const c = Number(m.get('00'));
      const x = Number(m.get('01'));
      createdAt = Number.isFinite(c) && c > 0 ? c : null;
      expiresAt = Number.isFinite(x) && x > 0 ? x : null;
    } catch {
      warnings.push('Timestamp data (tag 99) is malformed and was ignored.');
    }
  }
  const now = options.now ?? Date.now();
  if (expiresAt !== null && expiresAt < now && (options.rejectExpired ?? true)) {
    return fail('EXPIRED', 'This KHQR code has expired. Ask the merchant to generate a new one.');
  }

  const institution = institutionFromAccountId(bakongAccountId);
  const data: DecodedKhqr = {
    raw: payload,
    payloadFormatIndicator: '01',
    pointOfInitiation,
    accountType,
    bakongAccountId,
    institutionCode: institution.code,
    institutionName: institution.name,
    acquiringBank: account.get('02') ?? null,
    merchantId: accountType === 'merchant' ? account.get('01') ?? null : null,
    accountInformation: accountType === 'individual' ? account.get('01') ?? null : null,
    merchantName,
    merchantCity: top.get('60')?.trim() || null,
    countryCode: top.get('58') ?? null,
    merchantCategoryCode: top.get('52') ?? null,
    currency,
    amountMinor,
    billNumber: additional.get('01') ?? null,
    mobileNumber: additional.get('02') ?? null,
    storeLabel: additional.get('03') ?? null,
    terminalLabel: additional.get('07') ?? null,
    purposeOfTransaction: additional.get('08') ?? null,
    alternateLanguage: alt,
    upiMerchantAccount: top.get('15') ?? null,
    createdAt,
    expiresAt,
    crc: crc.actual,
    unrecognisedTags: fields.filter((f) => !KNOWN_TOP_LEVEL.has(f.tag)).map((f) => ({ tag: f.tag, value: f.value })),
    warnings,
  };
  return { ok: true, data };
}
