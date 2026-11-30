import { RATE_SCALE, bps, convertMinor, decodeKhqr, divRoundHalfUp, formatRate, isHomeCurrency, type DecodedKhqr, type QuoteDto } from '@khgopay/core';
import type { Ctx } from '../context';
import { sha256 } from '../lib/crypto';
import { one, type Queryable } from '../lib/db';
import { badRequest, notFound, unprocessable } from '../lib/errors';
import { getFees } from '../lib/settings';
import { crossRate, ratesForPricing } from './rates';

export const QUOTE_TTL_SECONDS = 180;

const MCC_CATEGORIES: [RegExp, string][] = [
  [/^58/, 'food_drink'],
  [/^(5411|5499|5462|5451)$/, 'groceries'],
  [/^(7011|3\d{3})$/, 'accommodation'],
  [/^(4121|4111|4131|4789|4112|5541|5542)$/, 'transport'],
  [/^(7991|7996|7832|7922|7999|4722)$/, 'entertainment'],
  [/^(8062|8011|5912|8099)$/, 'health'],
  [/^(5[2-7]\d{2}|59\d{2})$/, 'shopping'],
];
export const categoryForMcc = (mcc: string | null): string => {
  if (!mcc || mcc === '5999' || mcc === '0000') return 'general';
  for (const [re, cat] of MCC_CATEGORIES) if (re.test(mcc)) return cat;
  return 'general';
};

export async function decodeAndVerify(ctx: Ctx, payload: string) {
  const decoded = decodeKhqr(payload);
  if (!decoded.ok) throw unprocessable(`QR_${decoded.error.code}`, decoded.error.message);
  const verification = await ctx.providers.recipients.verify(decoded.data);
  return { qr: decoded.data, verification };
}

export function qrSummary(qr: DecodedKhqr, verification: { status: string; note: string }) {
  return {
    decoded: {
      merchantName: qr.merchantName,
      merchantCity: qr.merchantCity,
      bakongAccountId: qr.bakongAccountId,
      institutionCode: qr.institutionCode,
      institution: qr.acquiringBank ?? qr.institutionName,
      institutionSource: qr.acquiringBank ? 'qr_payload' : qr.institutionName ? 'indicative_lookup' : null,
      merchantId: qr.merchantId,
      accountInformation: qr.accountInformation,
      accountType: qr.accountType,
      pointOfInitiation: qr.pointOfInitiation,
      currency: qr.currency,
      amountMinor: qr.amountMinor,
      merchantCategoryCode: qr.merchantCategoryCode,
      category: categoryForMcc(qr.merchantCategoryCode),
      billNumber: qr.billNumber,
      mobileNumber: qr.mobileNumber,
      storeLabel: qr.storeLabel,
      terminalLabel: qr.terminalLabel,
      purposeOfTransaction: qr.purposeOfTransaction,
      alternateLanguage: qr.alternateLanguage,
      expiresAt: qr.expiresAt ? new Date(qr.expiresAt).toISOString() : null,
      warnings: qr.warnings,
    },
    checksumValid: true,
    recipientVerification: verification,
  };
}

/** Server-authoritative pricing. The client can only choose the card and (for static QR) the amount. */
export async function createQuote(ctx: Ctx, user: { id: string; homeCurrency: string }, input: { qrPayload: string; amountMinor?: number; cardId: string }): Promise<QuoteDto> {
  const { qr, verification } = await decodeAndVerify(ctx, input.qrPayload);
  if (verification.status === 'not_found') throw unprocessable('UNSUPPORTED_RECIPIENT', 'This recipient cannot receive payments from KH GoPay.');

  let amountMinor: number;
  if (qr.amountMinor !== null) {
    if (input.amountMinor !== undefined && input.amountMinor !== qr.amountMinor) throw badRequest('AMOUNT_FIXED_BY_QR', 'This QR code has a fixed amount that cannot be changed.');
    amountMinor = qr.amountMinor;
  } else {
    if (!input.amountMinor || input.amountMinor <= 0) throw badRequest('AMOUNT_REQUIRED', 'Enter the amount to pay.');
    amountMinor = input.amountMinor;
  }
  if (qr.currency === 'KHR' && amountMinor < 100) throw badRequest('AMOUNT_TOO_SMALL', 'The minimum payment is ៛100.');

  const card = await one<any>(ctx.db, 'SELECT * FROM cards WHERE id = $1 AND user_id = $2 AND removed_at IS NULL', [input.cardId, user.id]);
  if (!card) throw notFound('Card');
  if (card.verification_status !== 'verified') throw unprocessable('CARD_NOT_VERIFIED', 'This card has not been verified yet.');
  const now = new Date();
  if (card.exp_year < now.getUTCFullYear() || (card.exp_year === now.getUTCFullYear() && card.exp_month < now.getUTCMonth() + 1)) throw unprocessable('CARD_EXPIRED', 'This card has expired. Please use another card.');

  // The card is charged in its billing currency when the customer has told us what it is;
  // otherwise in their chosen display currency (and the UI says that this is an assumption).
  const home = card.billing_currency ?? user.homeCurrency;
  if (!isHomeCurrency(home)) throw badRequest('UNSUPPORTED_HOME_CURRENCY', 'Unsupported home currency.');
  const fees = await getFees(ctx.db);
  const rates = await ratesForPricing(ctx.db, [qr.currency, home, 'USD']);
  const mid = crossRate(rates, qr.currency, home);
  const sameCurrency = qr.currency === home;
  const markupBps = sameCurrency ? 0 : fees.fxMarkupBps;
  const customerRate = divRoundHalfUp(mid.scaled * BigInt(10000 + markupBps), 10000n);
  const convertedMid = convertMinor(amountMinor, qr.currency, home, mid.scaled);
  const converted = convertMinor(amountMinor, qr.currency, home, customerRate);
  const fixedFee = fees.serviceFeeFixedUsdMinor ? convertMinor(fees.serviceFeeFixedUsdMinor, 'USD', home, crossRate(rates, 'USD', home).scaled) : 0;
  const fee = bps(converted, fees.serviceFeeBps) + fixedFee;
  const total = converted + fee;
  if (total <= 0) throw badRequest('AMOUNT_TOO_SMALL', 'The amount is too small to process.');
  const usdEquivalent = convertMinor(amountMinor, qr.currency, 'USD', crossRate(rates, qr.currency, 'USD').scaled);
  const institution = qr.acquiringBank ?? qr.institutionName;

  const row = await one<{ id: string; expires_at: Date }>(
    ctx.db,
    `INSERT INTO quotes (user_id, card_id, qr_payload, qr_sha256, decoded, recipient_name, recipient_city, recipient_account, recipient_institution, recipient_verification, category,
        txn_currency, txn_amount_minor, usd_equivalent_minor, home_currency, mid_rate, customer_rate, fx_markup_bps, fx_markup_minor, converted_minor, fee_bps, fee_fixed_minor, fee_minor, total_minor,
        rate_as_of, rate_source, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26, now() + interval '${QUOTE_TTL_SECONDS} seconds') RETURNING id, expires_at`,
    [user.id, card.id, qr.raw, sha256(qr.raw), JSON.stringify(qr), qr.merchantName, qr.merchantCity, qr.bakongAccountId, institution, verification.status, categoryForMcc(qr.merchantCategoryCode),
      qr.currency, amountMinor, usdEquivalent, home, formatRate(mid.scaled, 8), formatRate(customerRate, 8), markupBps, converted - convertedMid, converted, fees.serviceFeeBps, fixedFee, fee, total, mid.asOf, mid.source],
  );
  return {
    id: row!.id,
    expiresAt: row!.expires_at.toISOString(),
    recipient: { name: qr.merchantName, city: qr.merchantCity, bakongAccountId: qr.bakongAccountId, institution, verification: verification.status, verificationNote: verification.note },
    qr: { pointOfInitiation: qr.pointOfInitiation, accountType: qr.accountType, billNumber: qr.billNumber, storeLabel: qr.storeLabel, terminalLabel: qr.terminalLabel, purposeOfTransaction: qr.purposeOfTransaction, merchantCategoryCode: qr.merchantCategoryCode },
    transactionCurrency: qr.currency,
    transactionAmountMinor: amountMinor,
    homeCurrency: home,
    midRate: formatRate(mid.scaled, 8),
    customerRate: formatRate(customerRate, 8),
    fxMarkupBps: markupBps,
    fxMarkupMinor: converted - convertedMid,
    rateTimestamp: mid.asOf.toISOString(),
    rateSource: mid.source,
    convertedAmountMinor: converted,
    serviceFeeMinor: fee,
    serviceFeeBps: fees.serviceFeeBps,
    serviceFeeFixedMinor: fixedFee,
    totalChargeMinor: total,
    card: { id: card.id, network: card.network, funding: card.funding, last4: card.last4 },
    simulated: ctx.config.simulated,
  };
}
void RATE_SCALE;
export type { Queryable };
