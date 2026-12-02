# CLAUDE.md — working rules for KH GoPay

Read `PROJECT_HANDOVER.md` first for current state. This file holds the rules that must not be broken.

## Non-negotiable rules
1. **Never initiate real financial transactions.** Demo adapters only. Do not add code that calls a bank/card API unless the owner has supplied provider-issued sandbox credentials AND the endpoint was verified against official docs. Never invent endpoints.
2. **Never store or transmit PAN, CVV or PIN** to our API/database. The API accepts provider tokens only (`POST /v1/cards` is `.strict()`); demo mode accepts only the published test cards in `packages/core/src/demo-cards.ts`.
3. **Production stays off.** `APP_ENV=production` needs four explicit gates (`apps/api/src/config.ts`) and `providers/registry.ts` still throws because no production adapters exist. Do not weaken either.
4. **Simulated must look simulated.** Env banner, "SIMULATED" tags and receipt watermarks must remain wherever `simulated`/`environment !== production`.
5. **Server is authoritative.** Clients send a QR payload, an amount (static QR only) and a card id. Prices, fees, rates, recipients and statuses are computed and stored server-side. Payment requests carry only `quoteId`.
6. **Ledger, payment events and audit logs are append-only** (DB triggers). Never add update/delete paths or admin endpoints that set payment status or edit amounts.
7. **Never re-send an uncertain money movement.** Authorise/initiate are sent at most once; uncertain outcomes are resolved by status inquiry or signed webhook only (`modules/engine.ts`).
8. **Money is integer minor units**; rates are decimal strings scaled with BigInt (`packages/core/src/money`). No floats. KHR has 0 decimals.
9. **Do not claim compliance or verification that has not happened.** A decoded QR is "unverified" unless a real provider confirmed the recipient. Do not report tests as passed unless they ran.
10. No secrets or real personal data in the repo or docs. Demo users use `example.com`.

## Commands
```bash
npm install                         # root (npm workspaces)
npm run demo                        # one command: DB + API + Expo (see START_HERE.md)
npm run api:migrate && npm run api:seed && npm run api:dev
npm run mobile:start                # Expo
npm run admin:dev
npm test                            # core + api + mobile unit
npm run typecheck                   # all workspaces
```
API tests need PostgreSQL with database `khgopay_test` (`TEST_DATABASE_URL` overrides). They drop and recreate the `public` schema of that database.

## Conventions
- Expo SDK 58: APIs change every release. Check `node_modules/<pkg>/build/*.d.ts` or the versioned docs before using an Expo API; install Expo packages at the versions in `node_modules/expo/bundledNativeModules.json`.
- `react`/`react-dom` are pinned to the same version across mobile and admin.
- Design system "Atelier" (0.3.0): pearl/obsidian/lime/midnight. Lime only as a fill behind obsidian. Respect `useReducedMotion()`. Section titles use the `overline` variant (rendered uppercase). Hero screens use the black canopy band (`Screen canopy`); style band content from `useTheme()` inside the band, not the page theme.
- Receipts are built by the API (`modules/receipts.ts`, one `ReceiptModel` for the PDF HTML and the JPG); the app may only lay out the server's model (`features/ReceiptImage.tsx`) and must not build receipt content from client values.
- Mobile: all UI through `src/ui` primitives and `src/theme` tokens; every user-facing string goes in `src/i18n/en.ts` **and** `km.ts` + `zh.ts` (typecheck enforces parity). Give interactive elements a `testID`.
- API: validate every input with zod via `parse()`; every state change through `PaymentEngine.transition`; audit sensitive actions with `audit()`.
- The database must be UTF-8 (Khmer, Chinese, "៛"). Never work around an encoding error by stripping characters; fix the database (`assertUtf8`, launcher `initdbFlags`).
- New provider = implement the interfaces in `apps/api/src/providers/types.ts`; do not put provider logic in the engine.
- iPhone preview (EAS Update): `runtimeVersion` in `apps/mobile/app.json` must be raised (preview-1 → preview-2 …) whenever a change needs a new native build (native module added or upgraded, permissions, icon, splash, plugins, SDK); the CHANGELOG entry must then say "new iPhone build required". JS-only changes keep the runtime.
- Keep the docs listed in `README.md` current in the same change; add a `CHANGELOG.md` entry.

## Other projects in this repository
`khmer-live/` is a separate project with its own `CLAUDE.md` and `PROJECT_HANDOVER.md`. The rules above apply to KH GoPay only; when working under `khmer-live/`, follow `khmer-live/CLAUDE.md`. Neither project imports from the other.
