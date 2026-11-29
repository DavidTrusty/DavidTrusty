# Changelog

## 0.2.1 — 2026-11-29 (Windows compatibility)

### Fixed
- **Windows: demo data failed to load with PostgreSQL error 22P05.** The built-in database was created in the Windows code page (WIN1252), which cannot store the riel sign "៛", Khmer or Chinese. The launcher now initialises the cluster with `--encoding=UTF8 --locale=C` and creates the database with `ENCODING 'UTF8'`.
- Launcher no longer starts tools through `cmd.exe`/npx (removes Node's DEP0190 warning and quoting risks); it runs them with the current Node binary.
- Launcher stops the database cleanly before exiting on an error.

### Added
- Encoding guard: migrations and API start-up check `server_encoding` and `client_encoding` and refuse a non-UTF-8 database with an actionable message. Connections request `client_encoding=UTF8` explicitly.
- Automatic recovery: an existing non-UTF-8 demo database is moved to a `pgdata-backup-<encoding>-<time>` folder (never deleted) and a correct one is created. `--reset` now also keeps a backup.
- Demo database files moved out of the project folder (`%LOCALAPPDATA%\kh-gopay` on Windows) so OneDrive/iCloud/Dropbox cannot lock or corrupt them.
- Restartable seeding: interrupted demo-data loading resumes without duplicates.
- Tests: non-UTF-8 database refusal; Khmer/Chinese/emoji/"៛" round trip through profile, quotes, payments, notifications, search and support; interrupted-seed recovery.

## 0.2.0 — 2026-11-29 (Phase 12 preparation: physical-device testing)

### Added
- `npm run demo` one-command launcher with a built-in private PostgreSQL (Docker optional) and `START_HERE.md` step-by-step iPhone guide.
- Demo traveller "Alex Morgan" with simulated Visa debit and Mastercard credit.
- Connection-help screen when the phone cannot reach the server (shows the address tried, lets you enter one).
- "Copy scanned code" on rejected scans (demo mode) to report real KHQR formats that fail.
- Red DEMO stamp and "merchant has NOT been paid — not proof of payment" notice on every simulated result and receipt.
- `ADMIN_API_LOCAL_ONLY` (admin API answers this computer only); proxy headers no longer trusted by default; Docker ports for database and dashboard bound to 127.0.0.1.
- iOS local-network permission strings and local-only cleartext exception for development builds.

### Changed
- KHQR decoder accepts lengths counted in UTF-8 bytes (fallback), amount spellings such as `12.500`, and stray whitespace/BOM around the payload.
- Success animation reworked (native-driver transforms only; the tick previously failed to appear).
- Face ID is reported as unavailable inside Expo Go on iPhone with an explanation, instead of failing silently.
- Visual polish: review header, key/value wrapping, centred badges, shorter amounts in lists, single merged demonstration notice.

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
