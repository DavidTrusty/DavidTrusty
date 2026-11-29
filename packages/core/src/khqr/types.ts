export type KhqrCurrency = 'USD' | 'KHR';
export type KhqrPointOfInitiation = 'static' | 'dynamic';
export type KhqrAccountType = 'individual' | 'merchant';

export type KhqrErrorCode =
  | 'EMPTY'
  | 'NOT_EMV_QR'
  | 'MALFORMED_TLV'
  | 'CRC_MISSING'
  | 'CRC_MISMATCH'
  | 'NOT_KHQR'
  | 'MISSING_ACCOUNT'
  | 'INVALID_ACCOUNT_ID'
  | 'UNSUPPORTED_CURRENCY'
  | 'INVALID_AMOUNT'
  | 'MISSING_MERCHANT_NAME'
  | 'EXPIRED';

export interface KhqrError {
  code: KhqrErrorCode;
  message: string;
}

/**
 * Everything in this structure is DECODED FROM THE QR PAYLOAD ONLY.
 * A valid checksum proves the payload was not corrupted in transit; it does not prove that the
 * recipient exists, that the name matches the account holder, or that the code was issued by the
 * named bank. Independent verification is a separate step (see RecipientVerification adapter).
 */
export interface DecodedKhqr {
  raw: string;
  payloadFormatIndicator: string;
  pointOfInitiation: KhqrPointOfInitiation;
  accountType: KhqrAccountType;
  bakongAccountId: string;
  institutionCode: string;
  /** Indicative participant name derived from the account ID suffix; null when unknown. */
  institutionName: string | null;
  /** Acquiring bank name as written in the QR (sub-tag 02), when present. */
  acquiringBank: string | null;
  merchantId: string | null;
  accountInformation: string | null;
  merchantName: string;
  merchantCity: string | null;
  countryCode: string | null;
  merchantCategoryCode: string | null;
  currency: KhqrCurrency;
  /** Amount in minor units (USD cents / whole KHR). null when the payer must enter the amount. */
  amountMinor: number | null;
  billNumber: string | null;
  mobileNumber: string | null;
  storeLabel: string | null;
  terminalLabel: string | null;
  purposeOfTransaction: string | null;
  alternateLanguage: { language: string | null; merchantName: string | null; merchantCity: string | null } | null;
  upiMerchantAccount: string | null;
  createdAt: number | null;
  expiresAt: number | null;
  crc: string;
  /** Top-level tags we do not interpret, kept for transparency. */
  unrecognisedTags: { tag: string; value: string }[];
  /** Non-fatal deviations from the specification. */
  warnings: string[];
}

export type KhqrDecodeResult = { ok: true; data: DecodedKhqr } | { ok: false; error: KhqrError };
