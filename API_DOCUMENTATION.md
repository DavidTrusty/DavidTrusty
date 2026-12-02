# API documentation

Base URL (dev): `http://localhost:4000`. JSON only. Every response carries `x-khgopay-environment` and `cache-control: no-store`.

- **Auth:** `Authorization: Bearer <accessToken>` (customers) or admin token (admin routes). Tokens are opaque.
- **Errors:** `{ "error": { "code": "STRING_CODE", "message": "human text", "details": …, "requestId": "…" } }` with 400 validation, 401 auth, 403 role, 404, 409 conflict, 413, 422 business rule, 423 locked, 429 rate limit, 503 provider not configured.
- **Currencies:** transactions in USD and KHR; display/billing currencies AUD NZD SGD EUR GBP USD JPY KRW CNY CAD THB MYR VND IDR LAK HKD TWD INR.
- **Rate errors:** `RATES_STALE` (503) when a non-demo rate is older than `maxAgeHours`; `RATES_UNAVAILABLE` (503) when a currency has no rate.
- **Money:** integer minor units (`…Minor`). USD/AUD/EUR… have 2 decimals; KHR/JPY/KRW/VND have 0. Rates are decimal strings.
- **Unknown fields are rejected** on money-related endpoints (`.strict()`).
- Source of truth: `apps/api/src/modules/*.ts` (zod schemas). `(demo)` = exists only when `APP_ENV=demo`.

## Public
| Method | Path | Notes |
|---|---|---|
| GET | `/health` | `{status, environment, simulated}` |
| GET | `/v1/config` | environment banner, fees, limits, languages |

## Authentication
| Method | Path | Body → Result |
|---|---|---|
| POST | `/v1/auth/register/start` | `{identifier}` (email or `+countrycode…`) → `{challengeId, channel, expiresAt, sandboxOtp? (demo)}` |
| POST | `/v1/auth/register/verify` | `{challengeId, code}` → `{registrationToken}` (5 attempts) |
| POST | `/v1/auth/register/complete` | `{registrationToken, fullName, nationality (ISO-2), language (en\|km\|zh), homeCurrency, passcode (6 digits), device{deviceId, deviceName?, platform?}}` → session + user |
| POST | `/v1/auth/login` | `{identifier, passcode, device}` → `{sessionId, accessToken, refreshToken, accessExpiresAt, user}` |
| POST | `/v1/auth/refresh` | `{refreshToken}` → new pair (old refresh token becomes invalid; replay revokes session) |
| POST | `/v1/auth/logout` | revokes current session |
| GET / DELETE | `/v1/auth/sessions`, `/v1/auth/sessions/:id` | list / revoke devices |
| POST | `/v1/auth/step-up/challenge` | → `{challengeId, nonce}` (for biometrics) |
| POST | `/v1/auth/step-up` | `{method:"passcode", passcode}` or `{method:"biometric", challengeId, signature}` (Ed25519 over `"<challengeId>.<nonce>"`, hex) → `{stepUpToken, expiresInSeconds}` single use |
| POST / DELETE | `/v1/auth/biometric/enrol`, `/v1/auth/biometric` | `{publicKey (32-byte hex), stepUpToken (passcode)}` |
| GET / PATCH | `/v1/me` | profile; patch `fullName, language, homeCurrency, nationality` |

## Cards, rates, identity
| Method | Path | Notes |
|---|---|---|
| GET | `/v1/cards` | linked cards (network, funding, last4, expiry, verificationStatus, isDefault) |
| POST | `/v1/cards` | `{token, nickname?}` — **token only**; any other field → 400 |
| POST | `/v1/cards/:id/default` · DELETE `/v1/cards/:id` | |
| GET | `/v1/cards/test-cards` (demo) | published sandbox test cards |
| GET | `/v1/rates?home=AUD` | indicative USD and KHR pairs with source and timestamp |
| GET | `/v1/rates/table?base=USD\|KHR` | every supported currency per 1 base unit: `{base, asOf, maxAgeHours, featured[], fixed, stale, note, currencies[{code,name,symbol,flag,decimals,rate,inverse,asOf,source,fixed,stale}]}` |
| PATCH | `/v1/cards/:id` | `{billingCurrency?: <home currency>\|null, nickname?: string\|null}` — preferences only; anything else → 400 |
| GET | `/v1/kyc` · POST `/v1/kyc/start` · `/v1/kyc/steps {step: passport\|selfie}` · `/v1/kyc/submit` | simulated; no images accepted |

## KHQR and payments
| Method | Path | Notes |
|---|---|---|
| POST | `/v1/khqr/decode` | `{payload}` → `{decoded{…}, checksumValid, recipientVerification{status, note}}`; errors `QR_*` (422) |
| POST | `/v1/quotes` | `{qrPayload, cardId, amountMinor?}` (amount only for static QR) → `quote` with `midRate, customerRate, fxMarkupBps/Minor, convertedAmountMinor, serviceFeeMinor, totalChargeMinor, rateTimestamp, rateSource, expiresAt, recipient{…verification}` |
| POST | `/v1/payments` | Header **`Idempotency-Key`** (16–128 URL-safe chars). Body `{quoteId, stepUpToken, confirmDuplicate?}` → 201 `{payment, replayed:false}`; replay of same key → 200 `replayed:true`. Errors: `STEP_UP_REQUIRED`, `QUOTE_EXPIRED`, `QUOTE_ALREADY_USED`, `IDEMPOTENCY_KEY_REUSED`, `DUPLICATE_SUSPECTED` (409, resend with `confirmDuplicate`), `LIMIT_PER_TRANSACTION`, `LIMIT_DAILY`, `VELOCITY_LIMIT` |
| GET | `/v1/payments` | filters `status, currency, q, from, to, minUsdMinor, maxUsdMinor, limit, before` |
| GET | `/v1/payments/:id` | `{payment, timeline[]}` — poll while `status = pending` |
| GET | `/v1/payments/summary?period=daily\|weekly\|monthly` | spending analytics |
| GET | `/v1/payments/:id/receipt?lang=en\|km\|zh&layout=a4\|compact&format=html\|model` | `format=html` (default): `{html, filename}`, the receipt document the app prints to PDF. `format=model`: `{model}`, the same receipt as data (`chip`, `amount`, `merchant`, `when`, `total{label,value,currency,note,charged}`, `rows[]`, `notice`, `watermark`, `stamp`, `imageFilename`…), which the app lays out as the phone-size JPG. Built on the server from the payment record. Payer only (others → 404). |

`payment.status`: `pending | succeeded | failed | declined | reversed | refunded`. `payment.charged` is true only for succeeded/refunded. `payment.simulated` is true in demo.

## Support and notifications
`POST /v1/support/tickets {category, subject, message, paymentId?}` · `GET /v1/support/tickets` · `GET /v1/notifications` · `POST /v1/notifications/read`

## Webhooks (providers → us)
`POST /v1/webhooks/:provider` — raw JSON body signed with header `x-khgopay-signature: t=<unix>,v1=<hex HMAC-SHA256(secret, "<t>.<rawBody>")>`; ±5 min tolerance; `{id, type, reference, providerRef?, code?}` with `type ∈ khqr.transfer.succeeded | khqr.transfer.failed | card.capture.succeeded`. Duplicate `id` → `{duplicate:true}`. (This is the demo simulator's format; real providers will get their own verifier.)

## Testing laboratory (demo)
`GET /v1/lab/demo-accounts` · `GET /v1/lab` (scenarios, active scenario, demo KHQR payloads) · `PUT /v1/lab/scenario {scenario|null}` · `POST /v1/lab/payments/:id/resolve` (status inquiry) · `POST /v1/lab/payments/:id/refund` · `POST /v1/lab/kyc/approve`

Scenarios: `success, insufficient_funds, card_declined, bank_timeout, khqr_transfer_failed, delayed_confirmation, delayed_card_capture, automatic_reversal`.

## Administration (`/admin/v1`, admin token)
| Method | Path | Roles |
|---|---|---|
| POST | `/auth/login {email,password}` · `/auth/logout` · GET `/me` | — |
| GET | `/overview` | all |
| GET | `/payments?status&q&userId&limit&offset` · `/payments/:id` (events, ledger, provider refs) | all |
| POST | `/payments/:id/status-inquiry` | support, compliance, admin |
| POST | `/payments/:id/refund {reason}` | admin |
| GET | `/users?q&kyc` · POST `/users/:id/status {status, reason}` | all · compliance, admin |
| GET | `/kyc` · POST `/kyc/:id/review {decision, note}` | all · compliance, admin |
| GET | `/alerts` · PATCH `/alerts/:id {status, note?}` | all · compliance, admin |
| GET | `/tickets` · POST `/tickets/:id/reply {message, status?}` | all · support, admin |
| GET | `/system` · `/reconciliation` · POST `/reconciliation/run` | all · all · compliance, admin |
| GET | `/rates` · PUT `/rates/:currency {rate}` | all · admin |
| GET | `/settings` · PUT `/settings/fees` · `/settings/limits` · `/settings/rates` (`{featured: string[], maxAgeHours}`) | all · admin |
| GET | `/audit-logs?action` | compliance, admin |

There is intentionally no endpoint to edit ledger entries, change amounts, or set a payment's status.
