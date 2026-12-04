# CLAUDE.md — working rules for Khmer Live

Read `PROJECT_HANDOVER.md` first for the current state. This file holds the rules. (The repository root also contains KH GoPay, a separate project with its own `CLAUDE.md`; nothing under `khmer-live/` may import from it or the reverse.)

## The product rule

**Open → press the one big Start button (or tap one of six translation sections).** The user is an older person: the owner's father. He wants a personal interpreter, a meeting translator and a live media translator that work by themselves. Do not add a step, a choice or a technical word to a main path. New options go in Profile → settings with a sensible default.

**Permanent direction (3.1): Khmer Live is a specialised premium AI translator, not an office-productivity app.** It listens, speaks, interprets, translates and saves translations. Document analysis, meeting management, scheduling, calendars, reminders, tasks, official reports and administrative work belong to the owner's separate **PDF Meeting Assistant**. Do not add them back (the 3.0 implementations are archived behind `app/src/features.ts`; keep them off unless the owner asks). Hand-over to the PDF Meeting Assistant is manual only (Share / Export).

The layout is fixed by the owner (3.0 structure, 3.1 sections, 3.2 Monochrome Glass):
- **Home:** minimal branding with a discreet connection dot, the **interface-language switch «ខ្មែរ | English»** and the profile button at the top right, the heading «អ្នកបកប្រែផ្ទាល់ខ្លួនរបស់អ្នក», the white-glass interpreter stage with the silver orb, the voice-command button, language indicator (auto → ខ្មែរ), headphone status where detectable, and ONE large Start button (listen and translate foreign speech into Khmer, right there). Below it exactly six translation sections: Live interpreter, Two-way conversation, Live media translation, Meeting translator, Camera and image, Voice messages and audio. Then six secondary tiles: Text, Travel, Translation history, Language assistant, Saved documents, Settings. No calendar, briefing or productivity widget.
- **AI assistant = language assistant only** (`api/assistant.php` mode `language`; words, sentences, Khmer wording, formal terms, pronunciation, alternatives, register). Its prompt is built on the server and refuses other topics.
- **Meeting translator** keeps: live interpretation, silent transcription, auto-save, original + Khmer transcript, speaker labels, timestamps, basic summaries/minutes, Word/PDF/TXT, history. Do not expand it into report or task management.
- **Floating glass navigation:** Home, Activity, Library, Profile.
- **Design (permanent since 3.2): Monochrome Glass.** Black, white and cool grey only: pearl #F6F7F9 / #EEF1F4 backgrounds, frosted white glass rgba(255,255,255,0.70) with rgba(0,0,0,0.08) borders, text #111111, black buttons with white text; dark mode #0F1113 with rgba(255,255,255,0.06) surfaces and #F5F5F5 text. The palette lives in `app/src/theme.ts` (`MONO`); `theme.test.ts` enforces that every non-semantic colour is grey and that text passes WCAG AA. Secondary text is #636A76 (the owner's #6B7280 fails AA on #EEF1F4). No pink, aurora, rainbow, pastel or teal; amber/red only for SIMULATED, warnings and recording. The pink "Aurora Glass" draft was rejected by the owner: do not bring it back. Appearances Glass Light (default), Glass Dark, System; Hybrid, Glacier and Titanium remain as optional legacy choices.
- **Interface language** (`settings.ui`, Khmer default) is independent of the translation: switching it must never change the voice, source, partner language or direction. It is on the home screen, in Profile → Language and in Profile → Settings, applies instantly, persists, and is passed to the Android shell as `uiLang`. Every string goes into both `km` and `en` in `app/src/i18n.ts`. Glass always has a solid fallback (Profile → Appearance → solid surfaces) and respects reduced motion and large text. The orb shows only real states and the real microphone level.

## Rules that must not be broken

**Cost comes first for this owner: the target is $0 a month.** Rules 9–13 and 17 exist because of that and are as binding as the others.

1. **No provider key in anything the phone downloads.** Keys live in `server-php/config.php` (or `server-node/.env`). The browser gets a device token and a 10-minute Azure authorization token, nothing else. Never add a key to `app/`, to an `EXPO_PUBLIC_*` variable, or to a response body. `EXPO_PUBLIC_ACCESS_CODE` is an access code, not a provider key.
2. **Simulated must look simulated.** If any stage uses a mock provider, `simulated` is true and the banner stays. Never present mock output as a real translation.
3. **Never claim a test that did not happen.** Reports must separate: automated tests, simulated/fake-service tests, real-service tests, physical-device tests. Do not write that something works on iPhone, Android, AirPods or with a real provider unless it was run there. Keep `docs/TESTING_REPORT.md` current.
4. **Never drop content silently.** A failed translation or voice shows the source text and a notice. Audio may be skipped only by the catch-up rule (TV mode, far behind, visible `skip`), never in meeting mode; subtitles are never skipped.
5. **No audio is stored**, on the server or the phone. No translated text is stored or logged on the server. History is opt-in, text only, on the device.
6. **Never invent an endpoint or a model name.** Provider calls go through an official SDK or an endpoint confirmed in the provider's documentation; base URLs and model names come from configuration. Mark adapters that were never run against the live service as such.
7. **The PHP package must stay self-contained and harmless to the host:** PHP 8.0+, cURL (+ PDO MySQL only when the optional database is configured), no Composer, no writes outside its own `data/` folder, relative paths only (it must work from any folder name), `config.php` never included in or overwritten by the zip. **The core app must work with no database.** The database (3.0, owner-approved) is optional and only for accounts, devices, encrypted sync and update metadata; it is a separate MySQL database or prefixed `kl_` tables created by `install.php`, never another application's database, and migrations never drop anything.
8. **Order and exactly-once.** Sentences are translated and spoken in the order heard; no duplicates, no overlaps. The segmenter and session tests guard this — extend them when touching that code.
9. **FREE is the default and paid is never automatic.** Default spending mode is `free` on the server and in the app. No code may select a provider with `tier: paid`, or Azure on plan S0, unless the server's `spending_mode` allows it — the server decides, the phone can only ask for less. When free allowances run out, stop and say so in Khmer with the reset time; do not fall through to anything paid. A test must prove this for every new engine path.
10. **Confidential stays with approved providers.** A confidential session (Meeting mode with the confidential switch on — the default) uses only providers marked `confidential_ok`, for recognition, translation and voice, and is never written to history. No approved provider → refuse and send nothing. Never mark a provider approved in sample configuration.
11. **Stay inside providers' terms.** One account/key per provider; rotate between different services only. No unofficial or scraped endpoints (e.g. browser "read aloud" or translate-site audio).
12. **Estimated is not reported.** Any allowance or usage number shown to the user is labelled as the provider's own report or as this server's estimate. Limits and model names in `config.sample.php` are examples with a date; never present them as verified.
13. **Hosting constraint.** Everything must run on shared PHP hosting: no Node process, no VPS, no Docker, no long-running request, no paid service — unless the owner approves it first. The only database is the optional isolated one of rule 7. Do not deploy to the owner's sites; deliver the ZIP. The intended address is **https://live.chandyhack.com/** (a subdomain with its own folder); deploying there still needs the owner's explicit go-ahead.
14. **Minutes never invent.** Meeting minutes come only from the transcript. The prompt is built on the server (`_minutes.php`), the model's answer is reduced to the fixed `Minutes` shape there, an empty field stays empty and is shown as "not stated", recommendations are always separated from decisions, and every exported document carries the automatic-translation disclaimer. Never add a field the model can fill freely, never default an owner, a date or a name.
15. **Saved documents stay on the device, encrypted; sync is end-to-end encrypted.** Documents and records are written only through `docs/library.ts` (AES-GCM, non-extractable device key). Cross-device sync (3.0, owner-approved, off until the user sets a passphrase) sends only ciphertext made on the phone (`src/sync`: PBKDF2 600k → AES-GCM, HMAC item ids); the server never sees titles, text, ids or the passphrase. **Confidential documents are never synced without an explicit per-document approval.** Audio is not recorded (rule 5): do not add raw-audio recording unless the owner asks again and it is off by default with a visible indicator.
16. **A website cannot hear other apps, and the app must never suggest it can.** System-wide media translation exists only in the native Android app (`android/`) and, as never-compiled source, in the iOS project (`ios/`, ScreenCaptureKit on iOS/iPadOS 27.2+ with Apple's picker every session). Never bypass DRM or an app's capture opt-out; never read notifications, messages or screen content; never claim another app can be muted.
17. **Do not buy or enable anything.** No hosting, domain, VPS, paid API credit or developer account without the owner's approval. Do not deploy to `chandyhack.com` or `live.chandyhack.com` without approval; other applications on that domain (PDF Meeting Assistant, Dneth Apartment, KH GoPay, any other site or database) must not be touched. The PDF Meeting Assistant integration is a written proposal plus a manual "Send to PDF Meeting Assistant" share button (`docs/PDF_MEETING_ASSISTANT_INTEGRATION.md`); no automatic cross-application access without approval.
18. **Native apps follow the same rules.** No permanent key in an APK or iOS app. Never commit signing keys or keystore passwords. APK updates are checked against the signed manifest (SHA-256 + signing certificate) and installed only through the system installer with the user's confirmation — never silently. System-wide media translation uses MediaProjection/AudioPlaybackCapture only, never bypasses DRM or an app's capture opt-out, and "Khmer only" is labelled as lowering (ducking) the original unless real muting happened.
19. **Privacy defaults.** The microphone is on only while the user has started something (no hidden listening, voice commands only after a tap). The clipboard is read only when the user presses Paste. Telegram or other apps' content arrives only through the user's own Share action. The app lock uses the device's own biometrics/PIN (BiometricPrompt, WebAuthn); the app never stores fingerprints or faces.

## Conventions

- Export file names are Latin-only (`DocView.fileName`): browsers turned Khmer names into "download".
- Document content goes `SavedDoc → buildBlocks → toDocx / toHtml / toPlainText` (`app/src/docs`); all printed words come from `docLabels(t)`; Khmer text passes through `breakKhmer`. Do not build document text anywhere else.
- Conversation direction is decided by language (Khmer or not) in `session.ts`; `direction` is the manual override. Two-way conversation needs a recogniser that understands Khmer — `session.php` picks Azure for `kind=conversation` when permitted.
- The Android app (`android/`) is plain Kotlin and talks to the same PHP API; keep its pipeline logic in Android-free classes with JVM tests. It must follow rules 1, 9, 11 and 16 exactly like the PWA.
- `app/src/core` is platform-neutral: no Node or DOM-only APIs, no `Buffer`, no React. It runs in the browser and in Node. Audio is `Uint8Array` (PCM16LE mono; 16 kHz in, 24 kHz out).
- New provider = implement an interface from `core/providers/types.ts` and wire it in `localLink.ts` and/or `server-node/src/providers/registry.ts`. No provider logic in `session.ts`.
- `core/prompt.ts` and `server-php/api/_prompt.php` must produce identical text; `php-backend.test.ts` enforces it. Change both together.
- `core/protocol.ts` is the contract between UI and engine. Changing it means bumping `PROTOCOL_VERSION`.
- Every user-facing string goes in `app/src/i18n.ts`, Khmer **and** English (the `Strings` type enforces parity). Self-contained modules keep their own `{km, en}` strings with the same parity type (`tools/strings.ts`, `intel/strings.ts`, `sync/strings.ts`).
- Screens are routed in `App.tsx`; tab roots are `Hub` (home), `Activity`, `LibraryScreen`, `Profile`. Use `ui/kit.tsx` (`Glass`, `Row`, `Section`, `Button`…), `ui/Orb.tsx`, `ui/Nav.tsx`; text and icon accents use `th.accentStrong`, fills `th.accent`.
- Real voice pipeline: Groq + Gemini give foreign speech → Khmer text only; Khmer recognition and the natural Khmer voice need Azure Speech F0 (`docs/VOICE_PIPELINE_KEYS.md`). Keep that table's compiled-vs-tested column honest.
- One-off speech goes through `voice/speaker.ts` (device voice first, Azure only when the server permits); short recordings through `voice/listenOnce.ts`. Khmer is the default. Use the labels the owner specified: ចាប់ផ្តើមបកប្រែ, បញ្ឈប់ការបកប្រែ, កំពុងស្តាប់, កំពុងបកប្រែ, ការកំណត់.
- All text through `Txt` (Khmer font and line height); colours from `useTheme()`; touch targets at least 56 px; give interactive elements a `testID`; respect reduced motion.
- Expo SDK 58 / React Native 0.88: APIs change every release — read `node_modules/<pkg>/build/*.d.ts` before using one, and install Expo packages at the versions in `node_modules/expo/bundledNativeModules.json`.
- Browser audio must be started inside the user's tap (`AudioIO.prime()` before any `await`).
- Web platform limits are documented in `docs/BROWSER_LIMITS.md`; do not "fix" them with assumptions — test on a device.
- Provider selection in PHP goes through `kl_candidates()` and every provider call is followed by `kl_record()`; endpoints never pick a provider themselves. Refusals use `kl_refuse()` so the app gets `free_exhausted` / `limit_reached` / `not_approved` with `resetAt`.
- Engines for a session are chosen by `api/session.php`; `localLink.ts` only follows that answer.
- The Device test page reports what the browser exposes and what the tester answered; it must never print a verdict such as "compatible".
- PHP: every endpoint starts with `kl_begin()` (HTTPS, method, token) unless it is deliberately public (`auth`, `ping`, `health`, `check`); validate every input; never echo configuration values.

## Commands

```bash
npm run setup       # install app/ and server-node/
npm test            # app (250) + engine, relay and PHP backend (113; PHP tests need php on PATH, sync tests need MariaDB)
npm run typecheck
npm run build:preview  # → release/preview (simulated engines, no server) — build it BEFORE `npm run build`, both use app/dist
npm run build       # → release/khmer-live-cpanel.zip
npm run e2e         # 114 browser checks of the built package and the preview (Playwright Chromium + php)
node tools/e2e-lang.mjs  # 20 targeted interface-language and layout checks (needs `npm run build` first)
cd android && ./gradlew test assembleDebug   # Android: JVM/Robolectric tests (128) + debug APK; Robolectric needs ROBOLECTRIC_REPO_URL pointing at a Maven mirror when offline
npm run preview     # http://127.0.0.1:8080, simulated, access code 000000
# iOS: never built locally; run .github/workflows/khmer-live-ios.yml (workflow_dispatch), see docs/IOS_BUILD_WINDOWS.md
```

After any change to `app/` or `server-php/`: run the tests, rebuild the zip, run the e2e checks, and commit the new zip. Update the docs listed in `README.md` in the same change.
