# Changelog

## 0.1.0 — 2026-11-29 (sandbox build, Phases 1–9 and 11; 10 and 12 partially)

### Added
- **Core**: KHQR decoder/encoder (EMV TLV, CRC-16/CCITT-FALSE) cross-tested against the official NBC SDK; demo KHQR codes; BigInt money and FX maths; shared contracts and payment state machine; sandbox test-card catalogue.
- **API**: registration with OTP (sandbox inline), passcode auth with lockout, rotating sessions, step-up tokens (passcode / Ed25519 biometrics), card linking by token, simulated KYC, server-priced quotes, payment engine with idempotency, risk limits, append-only double-entry ledger, signed webhooks, reconciliation, support tickets, notifications, testing laboratory, admin API with RBAC, demo seed data, environment isolation and production gates.
- **Provider adapters**: interfaces for tokenisation, card processing, recipient verification, KHQR payment, webhooks; full demo simulators; fail-closed sandbox placeholders.
- **Mobile**: design system (light/dark), onboarding, registration, sign-in, app lock, home, KHQR camera scanner with torch and gallery import, pay flow with transparent FX/fees, animated result, receipts with PDF export, activity search/filters, spending insights, cards, profile, KYC, notifications, support, device sessions, testing laboratory; English, Khmer, Simplified Chinese.
- **Admin**: Next.js dashboard — overview, transactions with timeline and ledger, users, KYC queue, alerts, support, system/provider status, exchange rates, fees and limits, audit log.
- **Tooling/docs**: Docker Compose, EAS profiles, Maestro flow (not executed), icon generator, full documentation set.

### Not done
- No real banking integration (no credentials; endpoints unverified). No iOS/Android device, emulator or EAS build has been run.
