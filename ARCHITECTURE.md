# Architecture

## System overview

```
┌────────────────┐  HTTPS/JSON   ┌──────────────────────────────┐        ┌─────────────────────┐
│ Mobile app     │──────────────▶│ API (Fastify)                │───────▶│ PostgreSQL          │
│ Expo / RN      │               │  auth · cards · quotes       │        │ one DB per env      │
└────────────────┘               │  PaymentEngine (state machine│        └─────────────────────┘
┌────────────────┐  cookie+proxy │  + append-only ledger)       │        ┌─────────────────────┐
│ Admin (Next.js)│──────────────▶│  provider adapters ──────────┼───────▶│ Banking providers   │
└────────────────┘               │  webhooks · reconciliation   │◀───────│ (demo simulators    │
                                 └──────────────────────────────┘ signed │  today)             │
        packages/core: KHQR codec · money maths · shared contracts webhooks└─────────────────────┘
```

## Key decisions

| Decision | Why |
|---|---|
| npm-workspaces monorepo, shared `@khgopay/core` consumed as TypeScript source | One KHQR decoder and one money library for app, API and dashboard; no build step. |
| Own KHQR codec, cross-tested against the official NBC `bakong-khqr` SDK | Platform-neutral (runs in Hermes and Node), never throws, returns typed errors; the official SDK is used as a test oracle only. |
| Opaque, hashed session tokens (15-min access, rotating 30-day refresh with reuse detection) instead of JWTs | Instantly revocable per device; nothing sensitive in the token. |
| Biometric confirmation = Ed25519 signature of a server challenge by a device key | Server verifies proof from the enrolled device rather than trusting the client. |
| Quote → payment split | Pricing is computed and frozen server-side; the payment request cannot carry an amount, fee or recipient. |
| One API process = one environment = one database, stamped in `meta` | Demo, sandbox and production data cannot mix; the API refuses to start against the wrong database. |
| Plain SQL migrations + DB triggers for immutability and legal state transitions | Integrity holds even against bugs or direct SQL. |
| Card-funded model, no stored balance | Matches the product brief; avoids e-money issuance in the app's own design (regulatory position still to be confirmed — see BANKING_INTEGRATION.md). |

## Payment lifecycle

```
created → authorizing → authorized → settling → capturing → succeeded → refunded
              │  └→ declined             │           └→ capture_pending → succeeded
              └→ authorization_unknown   ├→ settlement_unknown → capturing | reversing
                   → authorized|declined|failed          └→ reversing → reversed
```
Customer-facing statuses: pending, succeeded, failed, declined, reversed, refunded (`STATE_TO_STATUS` in core).

1. `POST /v1/quotes` — server decodes the QR, checks the recipient adapter, prices FX + fee, stores an immutable quote (180 s).
2. `POST /v1/auth/step-up` — passcode or biometric signature → single-use, session-bound token (120 s).
3. `POST /v1/payments` with `Idempotency-Key` — risk checks under a per-user lock, payment row created, engine runs:
   card **authorise** (hold) → KHQR **initiate** → on confirmed settlement, card **capture** → `succeeded`.
4. Settlement rejected → authorisation **voided** → `reversed`. Unknown outcomes park in `*_unknown` (customer sees *pending*) until a status inquiry or signed webhook resolves them. Nothing is re-sent.
5. Reconciliation (every 60 s and on demand) resolves stale payments by inquiry, and checks every ledger group balances and matches payment state.

**Open design point for banks:** authorise-then-settle-then-capture assumes the card processor supports pre-authorisation and the KHQR leg confirms quickly. If the partner only supports single-message purchase, the flow becomes purchase → settle → refund-on-failure; the adapters and state machine allow this but it changes customer experience and must be agreed.

## Pricing, rates and receipts (0.3.0)
- **One-screen payment:** the app re-requests `POST /v1/quotes` (debounced) as the amount changes; only the latest response is shown; `Pay` sends only `quoteId`. If a quote is about to expire it is re-priced before Face ID / passcode, and if the total changed the customer is asked to look again.
- **Charge currency:** `card.billing_currency` if the customer set it, else their display currency.
- **Rates:** `fx_rates` (append-only by convention) holds units per 1 USD. `ratesForPricing` refuses non-fixed rates older than `settings.rates.maxAgeHours`; fixed demo rates (`source = "KH GoPay deterministic sandbox rates"`) are exempt and always labelled. `RateProvider` (providers/types.ts) is the plug-in point for an official feed. The Rates tab uses `GET /v1/rates/table` (mid-market, indicative) and caches the last table on the phone for offline reference only.
- **Receipts (design B, 0.3.3):** `modules/receipts.ts` builds one `ReceiptModel` from the joined payment/quote/card row: translated labels, formatted money, Cambodia time. `renderReceiptHtml` turns it into the A4 or compact document (Manrope and Noto Sans Khmer embedded, CJK from the OS), which the app prints to PDF with expo-print. `GET …/receipt?format=model` returns the model itself, which `features/ReceiptImage.tsx` lays out natively; `react-native-view-shot` then captures it as a 1170 px JPG for the share sheet (`features/ShareReceipt.tsx`). The app never computes receipt content. Receipts never include customer identity data.

## iPhone preview, updates and server address (0.3.2)
- **Distribution:** EAS Build `preview` profile = ad hoc internal distribution (registered devices only), channel `preview`. Not published to any store.
- **Updates:** `expo-updates` with a fixed `runtimeVersion` (`preview-2` since 0.3.3). A build only accepts updates with the same runtime, so the runtime is raised whenever native code, permissions, icon or splash change. Checks on launch; `features/AppUpdates.tsx` adds a manual check, enabled only in the standalone app (`otaEnabled`).
- **Server address:** `apiBaseUrl()` order: saved address (`settings.apiUrlOverride`, normalised by `lib/serverUrl.ts`) → `EXPO_PUBLIC_API_URL` → Metro host (Expo Go) → localhost. The standalone app has no Metro host, so the first launch shows the connection screen, where the address is typed and tested (`checkServer` → `GET /v1/config`).
- **Backend:** unchanged and local (`npm run server` = database + API without Expo).

## Mobile design system ("Atelier")
Tokens in `apps/mobile/src/theme/tokens.ts` (colours for light/dark, spacing, radii, type scale, motion); components in `apps/mobile/src/ui`. Lime is a fill colour only (behind obsidian text). `useReducedMotion()` gates every animation. Hero screens put their top content in a black "canopy" band (`Screen canopy={…}`, `ui/Canopy.tsx`) rendered with `canopyTheme()` through `ThemeScope`. Navigation: five tabs (Home, Rates, Scan, Activity, Profile) with a custom tab bar; Cards, KYC, Insights, Support, Lab are stack screens.

## Ledger
Double-entry, append-only, per currency. Capture: DR `card_scheme_receivable`; CR `customer_funds_clearing`, `fx_markup_revenue`, `service_fee_revenue` (home currency). Settlement: DR `merchant_settlement_clearing`, CR `khqr_settlement_payable` (transaction currency). Refund posts reversing entries plus `merchant_refund_receivable`. FX position between the two currencies is not yet modelled — it depends on who performs conversion (partner decision).

## Provider adapters (`apps/api/src/providers`)
`types.ts` defines: card tokenisation, card processing (authorise / status / capture / void / refund), recipient verification, KHQR payment (initiate / status), webhook verifier. `demo/` simulates all of them with its own "bank-side" tables; `sandbox/` fails closed with *not configured*; production has none. FX rates are an admin-managed table seeded with deterministic sandbox values.

## Mobile app (`apps/mobile/src`)
`app/` routes (Expo Router) · `ui/` design-system components · `theme/` tokens (light/dark) · `lib/` API client, secure storage, biometrics, tiny store · `features/` pay flow, receipts, tokeniser adapter · `i18n/` en / km / zh.
Scanner: `expo-camera` live QR detection + gallery import → local `decodeKhqr` (instant checksum feedback) → server decode (authoritative).

## Environments
| | DEMO | BANK SANDBOX | PRODUCTION |
|---|---|---|---|
| Adapters | simulators | none yet (fails closed) | none (start-up throws) |
| OTP | shown in app | no gateway configured | — |
| Lab / test cards / demo users | yes | no (404) | no |
| Money | none | none | disabled |
