# KH GoPay

International KHQR payment app for visitors to Cambodia: link a Visa/Mastercard, scan a Cambodian KHQR code, see the exchange rate and every fee, confirm with biometrics, get a receipt.

> **Status: sandbox build.** Everything runs in **DEMO MODE** — real KHQR codes are genuinely scanned and decoded, but card authorisation and merchant settlement are **simulated**. No money moves and merchants receive nothing. Real payments need banking partnerships and approvals that do not exist yet (see `BANKING_INTEGRATION.md`). Production mode is disabled and cannot be switched on in this build.

## What is in the repository

| Path | What | Stack |
|---|---|---|
| `apps/mobile` | iOS + Android app | Expo SDK 58, React Native 0.88, Expo Router, TypeScript |
| `apps/api` | REST API, payment engine, ledger | Node 22, Fastify 5, PostgreSQL 16, TypeScript |
| `apps/admin` | Administration dashboard | Next.js 16 |
| `packages/core` | Shared KHQR codec, money maths, contracts | TypeScript (no dependencies) |

## Quick start

Requirements: Node 20.19+ (22 recommended). Nothing else — the launcher runs its own private PostgreSQL.

```bash
npm install
npm run demo                 # database + API + Expo; scan the QR with your phone
npm run demo -- --admin      # also start the admin dashboard at http://127.0.0.1:3000
npm run demo -- --docker     # use Docker for PostgreSQL instead of the built-in one
npm run demo -- --reset      # fresh demo database (old one kept as a backup folder)
```

**Want KH GoPay as a real app icon on your iPhone (no Expo Go)? Read `IPHONE_PREVIEW.md`.**

**Testing on a phone? Read `START_HERE.md`** (it also explains how to update without losing your demo data) — it is the step-by-step guide.
Demo traveller: *I already have an account → Explore with a demo account → Alex Morgan* (simulated Visa + Mastercard linked).
Manual start (developers): `npm run api:migrate && npm run api:seed && npm run api:dev`, `npm run mobile:start`, `npm run admin:dev` with your own PostgreSQL and `apps/api/.env`.

## Tests

```bash
npm test                                  # core (31) + API (99, needs a UTF-8 PostgreSQL) + mobile unit (9)
npm test -w @khgopay/admin                # admin unit (23)
npm run export:web -w @khgopay/mobile && node apps/mobile/e2e/serve.mjs &   # then:
npm run e2e -w @khgopay/mobile            # 91 browser end-to-end checks (API must be running)
npm run e2e -w @khgopay/admin             # 100 browser checks (API + admin must be running)
```

What was and was not actually executed is recorded honestly in `TEST_REPORT.md`.

## Documentation map

`START_HERE.md` (run it on your phone) · `IPHONE_PREVIEW.md` (install as a private standalone iPhone app + over-the-air updates) · `CLAUDE.md` (working rules) · `PROJECT_HANDOVER.md` (state, decisions, next steps) · `ARCHITECTURE.md` · `BANKING_INTEGRATION.md` (what we need from banks) · `SECURITY.md` · `API_DOCUMENTATION.md` · `TEST_REPORT.md` · `DEVICE_TESTING_GUIDE.md` · `CHANGELOG.md` · `docs/BANKING_MEETING_DEMO.md` (demo script).

## Also in this repository: Khmer Live

`khmer-live/` is a separate, self-contained project (a real-time speech-to-Khmer translation PWA with a PHP backend). It shares nothing with KH GoPay: its own dependencies, tests and rules (`khmer-live/README.md`, `khmer-live/CLAUDE.md`).
