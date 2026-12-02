# Changelog

## Repository — 2026-12-02

Added `khmer-live/`, a separate project (speech-to-Khmer translation PWA). KH GoPay is unchanged. See `khmer-live/CHANGELOG.md`.

## 0.3.3 — 2026-12-02 (receipt redesign "B", share as JPG or PDF)

**New iPhone build required.** Runtime version raised to `preview-2` (new native module). Expo Go is unaffected (the module is included in Expo Go). If you have not built the iPhone preview yet, simply build from this version.
- New receipt design "B" (approved): black top band with a lime edge holding the amount and merchant, one lime "card total" box (fee and rate in one line under it), then only card, reference and merchant bank. A4 keeps the full detail rows and fits on one page. Manrope is now embedded in the PDF so it matches the app.
- **Share receipt** (result screen and receipt screen) now opens a sheet with **Share as image (JPG)**, phone size at 1170 px (best for Telegram/WhatsApp/Photos), and **Share as PDF**, with a live preview of the image.
- One server-side `ReceiptModel` feeds both: `GET /v1/payments/:id/receipt?format=model` returns it, and the app lays it out (`ReceiptImage`) and captures it with `react-native-view-shot` 6.1.1. Receipt content is still never computed on the phone.
- Demo marking on both formats: "Payment simulated" chip, DEMO stamp, DEMONSTRATION watermark, and "The merchant has NOT been paid. Not proof of payment."
- iOS: added the photo-library "add" text so "Save Image" from the share sheet works.
- Web build: `html2canvas-pro` for the image capture, so the browser tests can download and check the JPG.

## 0.3.2 — 2026-12-01 (private standalone iPhone preview)

**New iPhone build required** for the standalone app (first build). Runtime version: `preview-1`. Expo Go keeps working unchanged. No API or database change.
- EAS internal distribution: the `preview` profile builds an ad hoc iOS app for registered iPhones (`autoIncrement`, channel `preview`). The `development` profile uses channel `development`.
- EAS Update: `expo-updates` 58.0.23, `runtimeVersion: "preview-1"`, checks at launch and applies on the next launch. `eas update:configure` adds the project URL after `eas init` (the owner's Expo account).
- In-app **Server address** (Profile → App, and on the connection screen). It accepts `192.168.1.20`, `192.168.1.20:4000` or a full URL, normalises it to `http://host:4000`, tests it against `/v1/config` before saving, offers "Save without testing" and "Use the automatic address", and is stored on the phone only. Changing it while signed in no longer locks the app.
- **App updates** panel (Profile → App): version, channel, runtime, running update, Check for updates → Restart to update. It only appears as active in the installed app, not in Expo Go or on the web.
- `npm run server`: database + API without Expo, for the installed app. The launcher prints the server address to type in the app.
- `npm run preview:check`: local preflight for the iPhone build (Node, git, expo-updates, EAS link, update URL, runtime, bundle ID, `eas.json`). It contacts nothing.
- Native permissions: removed the unused microphone permission (camera plugin). Camera, Face ID, photo library and local-network texts are unchanged; local-network ATS only.
- New guide `IPHONE_PREVIEW.md`, with exact Windows CMD steps for registering, building, installing, running and updating.
- Fixed the root `npm test` script, which named a workspace that does not exist (`@khgopay/khqr` → `@khgopay/core`).

## 0.3.1 — 2026-11-30 (background colour: "Obsidian with lime horizon")

Approved background option 5 (board: `docs/design/background-option-5.png`). Mobile app only; no API or database change.
- Hero screens (Home, Rates, Activity, Profile, Pay, Payment result) now open with a near-black band (`#0E1117`) that runs behind the status bar and environment pill, with rounded bottom corners, a thin lime edge and a soft lime glow. Everything below the band stays pearl.
- Content inside the band uses a dark sub-theme (`canopyTheme`, `ThemeScope`, `ui/Canopy.tsx`; `Screen` takes `canopy` and `canopyOverlap`). The Visa card face becomes graphite on the band, avatars and recipient initials become lime discs, and the first card under the band on Pay and Result straddles its edge.
- In dark mode the band is one step lighter (`#161B26`) than the page.
- The status bar switches to light icons while a band screen is focused.
- The DEMO stamp uses a lighter red at higher opacity on dark backgrounds so it stays clearly visible. The demo pill, "Payment simulated" badge and demo notice are unchanged.
- Other stack screens (cards, receipt, notifications, settings pages) keep the plain pearl background.

## 0.3.0 — 2026-11-30 ("Atelier" redesign + simplified payments)

Restore point before this release: commit `9f939c7` (GitHub branch `claude/kh-gopay-payment-app-tgq8ci`).

### Design
- New design system "Atelier" (approved concept A): pearl white, obsidian ink, one electric-lime accent, midnight-blue secondary; Manrope typography with Noto Sans Khmer and the system CJK font; light and dark themes with a short cross-fade when switching.
- Every mobile screen restyled through shared tokens and components (`src/theme`, `src/ui`): new Button/Badge/Notice/Row/Toggle/Segmented/AnimatedValue/Initials components, Wallet-style card stack, swipeable card carousel, boarding-pass receipt, new app icon and splash.
- Motion: springy press feedback, card carousel scale/fade, rolling totals, interactive sheets, success animation (lime disc, ripple, tick). Every animation respects the OS "Reduce motion" setting.

### Simpler payments
- Five tabs: Home · Rates · Scan (largest) · Activity · Profile. Cards moved to Home ("Manage") and Profile.
- Home: greeting, swipeable cards (the card you settle on becomes your preferred card, remembered on the server), Scan to Pay, two quick rates, recent payments. Tips, identity check and developer tools moved to Profile.
- **Scan → Amount + Confirm (one screen) → Face ID / passcode → Result.** The amount is priced live by the server as you type; the button shows the real total ("Pay A$75.20"); rate, fee and card total are always visible, technical details are behind "Details". Quote expiry is handled silently (re-priced; if the total changed you are asked to check it again).
- Result: animated check, amount, merchant, date and time, "Payment simulated" in demo, Share receipt · Save PDF · Done.

### Rates tab (new)
- USD / KHR base switch, calculator with swap, search, favourites, featured markets (Cambodia's top-10 visitor markets for Jan–Sep 2026 as given by the owner — admin-configurable), home currency first, update time, pull to refresh, offline copy with a warning, stale-rate warnings.
- New currencies: IDR, LAK, HKD, TWD, INR (ISO 4217 precision), with fixed demo rates.
- Payments refuse to use a non-demo rate older than `maxAgeHours` (default 24) — `RATES_STALE`. Fixed, labelled demo rates are exempt because they never claim to be live.
- `RateProvider` interface added so a banking partner's official rates can plug in later.

### Receipts (PDF)
- Receipt documents are rendered **by the server** from the payment record (`GET /v1/payments/:id/receipt`) in English, Khmer or Chinese, A4 or compact (80 mm). The app turns them into a real PDF file named `KH-GoPay-DEMO-<ref>.pdf` and shares the file through the system share sheet (Telegram, WhatsApp, Messenger, Mail, AirDrop, Files), saves it (Android folder picker / iOS "Save to Files") or prints it.
- Demonstration receipts carry a rotated DEMONSTRATION watermark on every page and state that the merchant has not been paid. No customer name, contact or identity data; card shown as network + last four only.

### Other
- Card billing currency (optional, per card): if set, the card is charged in it; otherwise the display currency is assumed and the app says so.
- Payment notifications include structured data and are shown in the app's language.
- Database migration `002_cards_billing_currency.sql` (additive only — no reset, existing accounts kept).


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
