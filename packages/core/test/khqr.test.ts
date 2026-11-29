import { describe, expect, it } from 'vitest';
// The official NBC/Bakong SDK is used purely as a reference oracle for our independent implementation.
import { BakongKHQR, IndividualInfo, MerchantInfo, khqrData } from 'bakong-khqr';
import { DEMO_KHQR_CODES, crc16ccitt, decodeKhqr, encodeKhqr, encodeTlv as t, isDemoAccount, parseTlv, verifyCrc } from '../src';

const FUTURE = Date.now() + 5 * 60_000;

function officialIndividual(opts: Record<string, unknown>, id = 'jonhsmith@nbcq', name = 'Jonh Smith', city = 'Phnom Penh') {
  const info = new IndividualInfo(id, name, city, opts);
  const res = new BakongKHQR().generateIndividual(info);
  if (!res.data) throw new Error(JSON.stringify(res.status));
  return (res.data as { qr: string; md5: string }).qr;
}
function officialMerchant(opts: Record<string, unknown>) {
  const info = new MerchantInfo('coffee_shop@abaa', 'Coffee Klang', 'Siem Reap', '123456', 'ABA Bank', opts);
  const res = new BakongKHQR().generateMerchant(info);
  if (!res.data) throw new Error(JSON.stringify(res.status));
  return (res.data as { qr: string; md5: string }).qr;
}

describe('CRC-16/CCITT-FALSE', () => {
  it('matches the standard check value', () => {
    expect(crc16ccitt('123456789')).toBe('29B1');
  });
  it('agrees with the official SDK on generated codes', () => {
    const qr = officialMerchant({ currency: khqrData.currency.usd, amount: 1.5, expirationTimestamp: FUTURE });
    expect(verifyCrc(qr).valid).toBe(true);
    expect(BakongKHQR.verify(qr).isValid).toBe(true);
  });
});

describe('decoding codes produced by the official Bakong SDK', () => {
  it('decodes a static individual KHR code', () => {
    const qr = officialIndividual({ currency: khqrData.currency.khr, accountInformation: '85512345678', acquiringBank: 'Dev Bank', mobileNumber: '85512345678' });
    const r = decodeKhqr(qr);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toMatchObject({
      pointOfInitiation: 'static', accountType: 'individual', bakongAccountId: 'jonhsmith@nbcq', currency: 'KHR',
      amountMinor: null, merchantName: 'Jonh Smith', merchantCity: 'Phnom Penh', accountInformation: '85512345678',
      acquiringBank: 'Dev Bank', mobileNumber: '85512345678', countryCode: 'KH',
    });
  });

  it('decodes a dynamic merchant USD code with metadata', () => {
    const qr = officialMerchant({ currency: khqrData.currency.usd, amount: 12.35, billNumber: 'INV-77', storeLabel: 'Pub Street', terminalLabel: 'T01', purposeOfTransaction: 'Coffee', expirationTimestamp: FUTURE });
    const r = decodeKhqr(qr);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toMatchObject({
      pointOfInitiation: 'dynamic', accountType: 'merchant', bakongAccountId: 'coffee_shop@abaa', institutionCode: 'abaa',
      institutionName: 'ABA Bank', acquiringBank: 'ABA Bank', merchantId: '123456', currency: 'USD', amountMinor: 1235,
      billNumber: 'INV-77', storeLabel: 'Pub Street', terminalLabel: 'T01', purposeOfTransaction: 'Coffee', expiresAt: FUTURE,
    });
  });

  it('decodes a dynamic KHR amount as whole riel', () => {
    const qr = officialIndividual({ currency: khqrData.currency.khr, amount: 50000, expirationTimestamp: FUTURE });
    const r = decodeKhqr(qr);
    expect(r.ok && r.data.amountMinor).toBe(50000);
  });

  it('agrees field-by-field with the official decoder', () => {
    const qr = officialMerchant({ currency: khqrData.currency.usd, amount: 3, billNumber: 'B1', expirationTimestamp: FUTURE });
    const official = BakongKHQR.decode(qr).data as Record<string, unknown>;
    const ours = decodeKhqr(qr);
    expect(ours.ok).toBe(true);
    if (!ours.ok) return;
    expect(ours.data.bakongAccountId).toBe(official.bakongAccountID);
    expect(ours.data.merchantName).toBe(official.merchantName);
    expect(ours.data.merchantCity).toBe(official.merchantCity);
    expect(ours.data.merchantId).toBe(official.merchantID);
    expect(ours.data.billNumber).toBe(official.billNumber);
    expect(ours.data.merchantCategoryCode).toBe(official.merchantCategoryCode);
    expect(ours.data.crc).toBe(official.crc);
    expect(String(ours.data.amountMinor! / 100)).toBe(String(Number(official.transactionAmount)));
  });

  it('handles Khmer-script recipient names', () => {
    const qr = officialIndividual({ currency: khqrData.currency.khr }, 'sokha@aclb', 'សុខា', 'ភ្នំពេញ');
    const r = decodeKhqr(qr);
    expect(r.ok && r.data.merchantName).toBe('សុខា');
    expect(r.ok && r.data.institutionName).toBe('ACLEDA Bank');
  });
});

describe('our generator', () => {
  it('produces codes the official SDK accepts as valid KHQR', () => {
    for (const demo of DEMO_KHQR_CODES) {
      expect(BakongKHQR.verify(demo.payload).isValid, demo.id).toBe(true);
      const r = decodeKhqr(demo.payload);
      expect(r.ok, demo.id).toBe(true);
      if (r.ok) {
        expect(isDemoAccount(r.data.bakongAccountId)).toBe(true);
        expect(r.data.merchantName.startsWith('DEMO')).toBe(true);
        expect(r.data.amountMinor).toBe(demo.input.amountMinor ?? null);
      }
    }
  });
  it('round-trips amounts', () => {
    for (const [amountMinor, currency] of [[1, 'USD'], [10, 'USD'], [100, 'USD'], [123456, 'USD'], [100, 'KHR'], [4000000, 'KHR']] as const) {
      const qr = encodeKhqr({ accountType: 'individual', bakongAccountId: 'a@demo', merchantName: 'DEMO A', currency, amountMinor });
      const r = decodeKhqr(qr);
      expect(r.ok && r.data.amountMinor, `${amountMinor} ${currency}`).toBe(amountMinor);
    }
  });
});

describe('invalid QR rejection', () => {
  const good = DEMO_KHQR_CODES[0]!.payload;
  const code = (s: string) => {
    const r = decodeKhqr(s);
    return r.ok ? 'OK' : r.error.code;
  };
  const reseal = (body: string) => body + crc16ccitt(body);

  it('rejects empty and non-payment content', () => {
    expect(code('')).toBe('EMPTY');
    expect(code('https://example.com/menu')).toBe('NOT_EMV_QR');
    expect(code('WIFI:S:cafe;T:WPA;P:secret;;')).toBe('NOT_EMV_QR');
  });
  it('rejects a tampered payload (checksum mismatch)', () => {
    expect(code(good.replace('DEMO Riverside Cafe', 'DEMO Riverside Cafq'))).toBe('CRC_MISMATCH');
    expect(code(good.slice(0, -4) + '0000')).toBe('CRC_MISMATCH');
  });
  it('rejects a payload without checksum', () => {
    expect(code(good.slice(0, -8))).toBe('CRC_MISSING');
  });
  it('rejects EMV QR codes that are not KHQR', () => {
    // A syntactically valid EMV merchant QR using a different scheme (tag 26) and no Bakong account.
    const body = '000201010211' + t('26', t('00', 'com.other.pay')) + '52045999' + '5303840' + '5802SG' + t('59', 'Some Shop') + t('60', 'Singapore') + '6304';
    expect(code(reseal(body))).toBe('NOT_KHQR');
  });
  it('rejects unsupported currencies', () => {
    const body = good.slice(0, -4).replace('5303840', '5303764');
    expect(code(reseal(body))).toBe('UNSUPPORTED_CURRENCY');
  });
  it('rejects an invalid account ID', () => {
    const body = '000201010211' + t('29', t('00', 'no-at-sign')) + '52045999' + '5303840' + '5802KH' + '5904DEMO' + '6304';
    expect(code(reseal(body))).toBe('INVALID_ACCOUNT_ID');
  });
  it('rejects fractional riel and malformed amounts', () => {
    const base = (amt: string, cur: string) => reseal('000201010212' + t('29', t('00', 'a@demo')) + '52045999' + `5303${cur}` + t('54', amt) + '5802KH' + '5904DEMO' + '6304');
    expect(code(base('100.50', '116'))).toBe('INVALID_AMOUNT');
    expect(code(base('1.234', '840'))).toBe('INVALID_AMOUNT');
    expect(code(base('-5', '840'))).toBe('INVALID_AMOUNT');
    expect(code(base('1e3', '840'))).toBe('INVALID_AMOUNT');
    expect(code(base('100.00', '116'))).toBe('OK');
  });
  it('rejects truncated TLV even when the checksum is recomputed', () => {
    expect(code(reseal('00020101021129990006a@demo6304'))).toBe('MALFORMED_TLV');
  });
  it('rejects expired dynamic codes and accepts them when asked not to', () => {
    const qr = encodeKhqr({ accountType: 'individual', bakongAccountId: 'a@demo', merchantName: 'DEMO A', currency: 'USD', amountMinor: 100, createdAt: 1700000000000, expiresAt: 1700000060000 });
    expect(code(qr)).toBe('EXPIRED');
    expect(decodeKhqr(qr, { rejectExpired: false }).ok).toBe(true);
    expect(decodeKhqr(qr, { now: 1700000030000 }).ok).toBe(true);
  });
  it('never throws on arbitrary input', () => {
    for (const s of ['0002', '000201', '00020163', '0002016304ABCD', '000201'.repeat(50), '\u0000\u0001', '0002๑๒', 'null']) {
      expect(() => decodeKhqr(s)).not.toThrow();
      expect(decodeKhqr(s).ok).toBe(false);
    }
  });
});

describe('tolerance for real-world generator differences', () => {
  const reseal = (body: string) => body + crc16ccitt(body);
  const byteLen = (v: string) => String(new TextEncoder().encode(v).length).padStart(2, '0');
  it('decodes codes whose Khmer name length is counted in UTF-8 bytes', () => {
    const name = 'ហាងកាហ្វេ សុខា';
    const city = 'ភ្នំពេញ';
    const body = '000201010211' + t('29', t('00', 'sokha_cafe@aclb') + t('01', '000123456')) + '52045814' + '5303116' + '5802KH' + `59${byteLen(name)}${name}` + `60${byteLen(city)}${city}` + '6304';
    const r = decodeKhqr(reseal(body));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data).toMatchObject({ merchantName: name, merchantCity: city, currency: 'KHR', bakongAccountId: 'sokha_cafe@aclb', institutionName: 'ACLEDA Bank' });
  });
  it('still decodes the same name when lengths are counted in characters (NBC SDK behaviour)', () => {
    const r = decodeKhqr(encodeKhqr({ accountType: 'individual', bakongAccountId: 'sokha_cafe@aclb', merchantName: 'ហាងកាហ្វេ សុខា', merchantCity: 'ភ្នំពេញ', currency: 'KHR' }));
    expect(r.ok && r.data.merchantName).toBe('ហាងកាហ្វេ សុខា');
  });
  it('accepts unknown extra tags, a missing point-of-initiation tag and tags out of order', () => {
    const body = '000201' + t('30', t('00', 'shop@wing') + t('01', '778899') + t('02', 'Wing Bank')) + '5303840' + '52045999' + t('59', 'Wing Shop') + '5802KH' + t('60', 'Battambang') + t('88', 'vendor-specific') + t('99', t('00', '1700000000000')) + '6304';
    const r = decodeKhqr(reseal(body));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data).toMatchObject({ pointOfInitiation: 'static', institutionName: 'Wing Bank', acquiringBank: 'Wing Bank', merchantId: '778899', expiresAt: null });
      expect(r.data.unrecognisedTags).toEqual([{ tag: '88', value: 'vendor-specific' }]);
    }
  });
  it('accepts common amount spellings and surrounding whitespace', () => {
    const make = (amt: string, cur: string) => reseal('000201010212' + t('29', t('00', 'a@abaa')) + '52045999' + `5303${cur}` + t('54', amt) + '5802KH' + t('59', 'Shop') + '6304');
    expect((decodeKhqr(make('1.5', '840')) as any).data.amountMinor).toBe(150);
    expect((decodeKhqr(make('12.500', '840')) as any).data.amountMinor).toBe(1250);
    expect((decodeKhqr(make('10000.00', '116')) as any).data.amountMinor).toBe(10000);
    expect((decodeKhqr(make('0.00', '840')) as any).data.amountMinor).toBeNull();
    expect((decodeKhqr(`\uFEFF ${make('3', '840')}\n`) as any).data.amountMinor).toBe(300);
    expect(decodeKhqr(make('3', '840').toLowerCase().replace('shop', 'Shop')).ok).toBe(false); // body changed → checksum must fail
  });
  it('accepts a lower-case checksum', () => {
    const qr = DEMO_KHQR_CODES[0]!.payload;
    expect(decodeKhqr(qr.slice(0, -4) + qr.slice(-4).toLowerCase()).ok).toBe(true);
  });
});

describe('TLV', () => {
  it('parses nested structures', () => {
    const f = parseTlv('000201' + t('29', t('00', 'a@demo')));
    expect(f.map((x) => x.tag)).toEqual(['00', '29']);
  });
});
