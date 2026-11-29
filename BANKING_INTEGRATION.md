# Banking integration requirements

Purpose: state exactly which APIs, permissions and commercial arrangements KH GoPay needs before a single real payment is possible, and what we could and could not verify from public sources.

## How to read this document

Research was done on 2026-11-29 from a restricted network. **Only package registries were directly readable** (npm, Maven Central, NuGet), including the source of the National Bank of Cambodia's `bakong-khqr` SDK. Official developer portals (Bakong Open API, ABA PayWay, Visa, Mastercard, NBC) **could not be opened**; statements about them come from search-result summaries and third parties.

- ✅ **Verified** — read directly in the NBC SDK source or an official registry.
- ⚠️ **Unverified** — secondary source only. **Confirm with the provider before relying on it.**

Nothing below is legal advice. No integration code has been written against any real banking API.

## 1. The central question for every meeting

> **Who is permitted to send money to an arbitrary KHQR recipient on behalf of a foreign cardholder, and through which API?**

What we found:
- ⚠️ The public **Bakong Open API** appears to offer token management, account lookup, deeplink generation and transaction-status checks. **No payment-initiation endpoint was found** in the SDK source, third-party copies of the document, or three independent client libraries. (Absence of evidence — the official document was not readable.)
- ⚠️ **ABA PayWay** documents merchant *acquiring* (purchase, KHQR generation, pre-auth, refund, credentials-on-file) and a **Payout** API whose beneficiaries reportedly must be pre-whitelisted **ABA** account holders/merchants. Nothing was found that pays an arbitrary third-party KHQR or another bank's Bakong account.
- ⚠️ **No public Visa or Mastercard rail settles to a KHQR code.** Visa Direct / Mastercard Send push to *card* accounts.
- ⚠️ **Precedent — NBC's own "Bakong Tourists" app** (launched Aug 2024; Mastercard card top-up Nov 2024; Visa Jan 2025): tourists fund a **stored-value Bakong wallet** by card, then pay KHQR from the wallet. Reported limits ≈ USD 500/day without KYC, USD 2,000–3,000 with passport + selfie (sources differ).

**Implication:** card-funded KHQR settlement is not something a merchant-acquiring API gives us. It requires a **Bakong member institution** (bank or licensed payment institution) to originate the KHQR transfer for us, or KH GoPay obtaining its own licence and Bakong membership. The app's architecture treats this as a separate, unconfirmed capability (`KhqrPaymentProvider`).

It also means our **"no wallet top-up"** model differs from the only live precedent. Regulators or partners may require a wallet/e-money structure, or may ask why KH GoPay is needed alongside Bakong Tourists. Be ready with a clear answer (one-step pay vs. top-up; transparent FX; merchant acceptance unchanged).

## 2. What we need, by capability

| # | Capability (adapter) | Needed from | Specific asks |
|---|---|---|---|
| 1 | **KHQR payment initiation** (`KhqrPaymentProvider.initiate/getStatus`) | A Bakong member bank / NBC | API to send USD and KHR to a Bakong account ID decoded from any participant's KHQR (static and dynamic), with our idempotency reference; synchronous result or signed webhook; status inquiry by reference; error taxonomy; cut-off times, limits, fees; sandbox access. Whether the bill number / dynamic-QR reference is passed through so the merchant's bank auto-reconciles and the merchant gets their normal notification. |
| 2 | **Recipient verification** (`RecipientVerificationProvider`) | Same bank / Bakong Open API | Account existence and **registered name** lookup for a Bakong account ID, so we can show "verified" and compare with the QR name. ✅ SDK shows `POST /v1/check_account_exist` (exists / not found only). ⚠️ Name lookup unconfirmed. Token issuance terms; ⚠️ whether calls must originate from Cambodian IPs. |
| 3 | **Card acquiring: authorise, capture, void, refund** (`CardProcessingProvider`) | Acquirer / PSP (e.g. ABA PayWay or an international PSP) | E-commerce (card-not-present) acquiring for **foreign-issued** Visa/Mastercard; **pre-authorisation + capture** (or confirmation that only single-message purchase exists); idempotency; status inquiry; partial/full refund; settlement currency options (USD, KHR); MCC assigned to us; chargeback process; sandbox credentials and official test cards. |
| 4 | **Card tokenisation** (`CardTokenisationProvider` + mobile `CardTokeniser`) | Same PSP | Hosted fields / mobile SDK for iOS and Android so card data never touches our app code or servers; reusable customer token (credentials on file); token metadata (brand, funding, last4, expiry, issuer country); network tokens (VTS/MDES) if offered. |
| 5 | **3-D Secure / SCA** | PSP | EMV 3DS2 in-app flow; which transactions are challenged; liability shift for foreign cards. |
| 6 | **Webhooks** (`WebhookVerifier`) | Both | Signature scheme, retry policy, event catalogue, IP ranges. ⚠️ PayWay reportedly signs requests with Base64(HMAC-SHA512(fields, API key)); exact field order per endpoint must come from the live docs. |
| 7 | **FX** | Bank / treasury partner | Who converts cardholder currency → USD/KHR, at what rate source and spread; whether we can present a **guaranteed** final amount (otherwise we must keep saying "estimated"); DCC rules. |
| 8 | **Settlement & reconciliation** | Both | Daily settlement files/reports for card captures and KHQR transfers; safeguarding/settlement account structure; how pre-funding of KHQR payouts works; reference fields available for matching. |
| 9 | **Apple Pay / Google Pay** | PSP + wallets | Merchant IDs, PSP support for wallet tokens. Later phase. |

## 3. Commercial and regulatory arrangements

| Item | Notes |
|---|---|
| Licensing position | ⚠️ NBC *Prakas on the Management of Payment Service Institutions* (14 Jun 2017) reportedly lists payment initiation, remittance, e-money issuance and acquiring as licensable services. Decide with Cambodian counsel: operate under a partner bank's licence (agent / technical service provider) or apply for a PSI licence. |
| Sponsor bank agreement | Roles, liability for failed/disputed payments, who holds customer funds between card capture and KHQR payout, pre-funding. |
| Acquiring agreement | Pricing (interchange++ for foreign cards will likely exceed our 1.5 % fee — unit economics must be modelled), rolling reserve, chargeback liability. |
| Card scheme registration | Merchant/PayFac/marketplace classification with Visa and Mastercard via the acquirer; ⚠️ token-requestor registration for VTS/MDES. |
| KYC / AML / sanctions | NBC KYC tiers and transaction limits (⚠️ 2021 circular); screening provider; STR reporting line; record retention. Our current limits (USD 100 / 300 unverified; 500 / 2,000 verified) are placeholders. |
| PCI DSS | Scope and SAQ type with the acquirer/QSA. |
| Data protection | Cross-border transfer of passport/KYC data; hosting location requirements. |
| Consumer terms | Fee disclosure, refund/dispute policy, complaint handling (the merchant side has no relationship with us). |
| Bakong / KHQR brand use | Permission to describe the app as KHQR-compatible and to use the KHQR mark. |

## 4. KHQR facts verified from the NBC SDK (basis of our decoder)

✅ Tags: 00 format; 01 `11` static / `12` dynamic; 29 individual (00 Bakong ID, 01 account info, 02 acquiring bank); 30 merchant (00 Bakong ID, 01 merchant ID, 02 acquiring bank); 52 MCC; 53 currency (`116` KHR, `840` USD only); 54 amount; 58 country; 59 name (≤25); 60 city (≤15); 62 additional data (01 bill no., 02 mobile, 03 store, 07 terminal, 08 purpose); 64 alternate language; 99 timestamps (00 created, 01 expires, ms epoch); 63 CRC; optional 15 UnionPay merchant account.
✅ CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF), 4 upper-case hex. ✅ KHR amounts are whole numbers; USD ≤ 2 decimals. ✅ Dynamic codes require an expiry timestamp.
⚠️ The normative NBC KHQR specification PDF was not obtained; ask NBC/partner for the current version. Our bank-code → name table (`institutions.ts`) is indicative, not an official registry.

## 5. Questions to ask in the first meeting

1. Can you originate a transfer to any Bakong participant's KHQR on our instruction, via API? In USD and KHR? What does the merchant see?
2. Will the transfer carry the dynamic QR's bill number so merchant POS systems mark the bill paid?
3. Can funds from a foreign card capture be used for same-moment KHQR payout, or must we pre-fund an account with you?
4. Do you support pre-auth/capture for foreign cards? Typical approval rates and 3DS behaviour for tourist cards?
5. Under whose licence would this operate? Is NBC approval needed for the product itself?
6. How does this relate to Bakong Tourists — complementary, competing, or could KH GoPay sit on top of it?
7. Sandbox: when can we get credentials, test cards and a test Bakong environment (⚠️ SIT host `sit-api-bakong.nbc.gov.kh` appears in the SDK tests)?
8. Fees per leg, FX spread, settlement timing, limits.

## 6. Integration plan once credentials exist (Phase 10/13)

1. Owner supplies sandbox credentials via environment variables (never in git).
2. Read the provider's official docs; implement the adapter in `apps/api/src/providers/sandbox/` against the existing interfaces; add contract tests that hit the provider sandbox.
3. Replace the mobile `demoTokeniser` with the provider SDK behind `CardTokeniser`.
4. Run the existing engine test-suite against the sandbox adapters (declines, timeouts, reversals, webhooks).
5. Security review + regulatory sign-off → only then write production adapters and arm the four production gates.

## 7. Items to re-verify (hosts were unreachable)
`api-bakong.nbc.gov.kh`, `bakong.nbc.gov.kh`, `www.nbc.gov.kh`, `developer.payway.com.kh`, `developer.visa.com`, `developer.mastercard.com`: Open API endpoint list and token rules; every PayWay path and hash order; payout beneficiary rule; Visa Direct / Mastercard Send coverage for Cambodia; Prakas numbers and articles; Bakong Tourists processor and limits.
