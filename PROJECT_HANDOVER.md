# Project handover

For the next Claude session or development team. Read with `CLAUDE.md` (rules) and `ARCHITECTURE.md`.

## State on 2026-11-29

| Phase | Status |
|---|---|
| 1 Architecture, branding, design system | Done |
| 2 Mobile foundation and navigation | Done |
| 3 Registration, authentication, onboarding | Done (OTP delivery and real KYC are simulated) |
| 4 Home and card management | Done (demo tokeniser) |
| 5 KHQR camera scanner | Built; verified with official-SDK codes and a simulated camera feed. **Not yet verified on a phone or with physical codes.** |
| 6 Confirmation and currency conversion | Done (deterministic sandbox rates) |
| 7 Simulated payment engine and ledger | Done |
| 8 History and receipts | Done (PDF export untested on devices) |
| 9 Admin dashboard | Done |
| 10 Provider adapters / sandbox integration | Interfaces + demo adapters done. **No real sandbox integration** — blocked on credentials. |
| 11 Security testing and failure recovery | Automated tests done; no independent review |
| 12 Device testing and meeting package | Launcher (`npm run demo`), `START_HERE.md`, checklist, demo traveller and demo script ready; **device testing not yet performed — waiting on the owner's first run** |
| 13 Official banking integration | Not started — blocked on authorisation |

Test totals and the list of what was not executed: `TEST_REPORT.md`.

## Blocked on the owner
1. **Run the app on your iPhone** (`START_HERE.md`, then the checklist in `DEVICE_TESTING_GUIDE.md`) and report scanner results for real KHQR codes — highest-value next step.
2. **Expo account** (`eas init`), **Apple Developer** and **Google Play** accounts for builds.
3. **Banking partners**: answers to `BANKING_INTEGRATION.md` §5; sandbox credentials and official docs.
4. **Decisions**: final product name/brand and bundle ID (`com.khgopay.app` is a placeholder); fee and FX markup; licensing route; hosting region; SMS/e-mail provider for OTP; live FX rate source.
5. **Khmer copy review** by a native-speaking financial copywriter (and Chinese review).
6. **GitHub**: pushing from the build environment failed because the Claude GitHub App has no access to the repository — install it or reconnect GitHub, then push branch `claude/kh-gopay-payment-app-tgq8ci`.

## Decisions made (and why)
See the table in `ARCHITECTURE.md`. Additional ones:
- **Placeholders**: fees 1.5 % + 0.5 % FX markup; limits USD 100/300 (unverified) and 500/2,000 (verified); 6 payments per 10 min; quote lifetime 180 s; step-up 120 s. All admin-configurable except lifetimes.
- **Demo recipients** use the reserved `@demo` account suffix and names starting "DEMO" so printed test codes cannot be paid by real banking apps.
- **Real KHQR codes in demo mode** are always shown as *unverified* and paid only in simulation.
- **Auth-then-settle-then-capture** flow; may need to change to purchase-then-refund depending on the acquirer.
- **Home shows no balance** — card-funded model.
- **Web build** is a dev/test artefact only (insecure storage).

## 0.3.3 (2026-12-02)
Receipt redesign "B" (board: `docs/design/receipt-design-b.jpg`): black top band, one lime card-total box, three rows. Share as image (phone JPG, 1170 px) or PDF (A4, one page). Runtime raised to `preview-2` (react-native-view-shot added), so the first iPhone build should be made from this version or later. Not yet seen on a phone.

## 0.3.2 (2026-12-01)
Private standalone iPhone preview prepared: EAS `preview` profile (internal distribution, channel `preview`), EAS Update (runtime `preview-1`), in-app server address, App updates panel, `npm run server`, `npm run preview:check`, guide `IPHONE_PREVIEW.md`. Waiting on the owner to run `eas init`, `eas update:configure`, `eas device:create` and the first build; nothing has been built or installed yet. **Raise `runtimeVersion` whenever a change needs a new native build** (new native module, icon, splash, permissions, SDK) and say "new iPhone build required" in the CHANGELOG.

## 0.3.1 (2026-11-30)
Background option 5 "Obsidian with lime horizon" applied to the hero screens (see CHANGELOG). Not yet seen on a phone.

## 0.3.0 summary (2026-11-30)
Approved design concept A ("Atelier") implemented across the whole mobile app together with the simplified flow (Scan → one pay screen → result), the Rates tab, server-rendered PDF receipts and per-card billing currency. Restore point before it: commit `9f939c7`. Concept boards: `docs/design/concept-*.png`.

## Known issues and rough edges
- 0.3.0 has not been run on a phone yet (0.2.x ran on the owner's iPhone).
- Notifications created before 0.3.0 stay in English; new payment notifications are shown in the app's language.
- Shared-element transitions not implemented (Expo Go reliability); native stack transitions used.
- No live exchange-rate provider is connected; fixed demo rates only (clearly labelled). Admin-entered manual rates expire after `maxAgeHours`.
- The tourism-market ranking used for the featured currency list came from the owner's brief and was not independently verified.
- A git tag for the checkpoint could not be pushed (GitHub proxy refuses tag pushes from this environment); use commit `9f939c7`.
- Unknown whether the App Store version of Expo Go supports Expo SDK 58 at the time of testing; if not, a development build is required first.
- `embedded-postgres` (built-in database) is a beta package. Run on Linux by the developer; on Windows 11 the owner's run reached migration before an encoding fault (fixed in 0.2.1, fix not yet re-run on Windows). macOS not run. Docker is the fallback.
- Demo database files live outside the repo (`%LOCALAPPDATA%\kh-gopay`, `~/Library/Application Support/kh-gopay`, `~/.local/share/kh-gopay`); override with `KHGOPAY_DATA_DIR`.
- Any PostgreSQL used must be UTF-8; `assertUtf8` in `apps/api/src/lib/db.ts` enforces it.
- Byte-length TLV fallback relies on `TextDecoder` being present in the JS runtime; if absent it is skipped silently.
- KHQR decoder is tolerant of tag order and unknown tags; real bank codes may reveal variants (e.g. extra tags, missing tag 99 on dynamic codes) — adjust `packages/core/src/khqr/decode.ts` and add each real sample (anonymised) as a test fixture.
- `institutions.ts` bank-code table is small and indicative.
- Payment timeline on the receipt shows internal state names in English.
- A few admin/lab strings are English-only by design; the "Planned" badge on the cards screen and one hint on the review screen are not translated.
- No passcode reset / account recovery, no account deletion, no push notifications (in-app only).
- Quote expiry countdown relies on device clock.
- FX exposure between capture currency and settlement currency is not modelled in the ledger.
- Rate limiter is per-process memory.
- `npm audit` advisories in dev tooling not triaged; `expo-doctor` not run (network-restricted build machine).
- Admin: KYC/alerts/support action dialogs were not exercised in the browser test.

## Suggested next steps (in order)
1. Device testing round; fix what it finds (scanner edge cases, safe areas, Khmer line heights, haptics).
2. Collect ~20 real KHQR samples across banks → decoder fixtures.
3. After the first bank meeting: update `BANKING_INTEGRATION.md` with confirmed facts; choose the flow variant.
4. With sandbox credentials: implement `providers/sandbox` adapters and the provider card SDK; run the engine suite against them.
5. OTP gateway, passcode recovery, push notifications, real KYC vendor.
6. Infrastructure: TLS, secret store, least-privilege DB role, shared rate limiter, monitoring, backups.
7. Independent security review and regulatory sign-off before any production adapter is written.

## Where things are
- KHQR codec: `packages/core/src/khqr/` · money: `packages/core/src/money/`
- Payment engine: `apps/api/src/modules/engine.ts` · pricing: `modules/quotes.ts` · schema + integrity triggers: `apps/api/migrations/001_init.sql`
- Adapters: `apps/api/src/providers/` · production gates: `apps/api/src/config.ts`
- Scanner: `apps/mobile/src/app/scanner.tsx` · pay flow: `apps/mobile/src/app/pay/` · design system: `apps/mobile/src/theme`, `src/ui`
- Translations: `apps/mobile/src/i18n/` · tests: `packages/core/test`, `apps/api/test`, `apps/mobile/src/__tests__`, `apps/mobile/e2e`, `apps/admin/e2e`
