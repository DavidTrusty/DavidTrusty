# CLAUDE.md — working rules for Khmer Live

Read `PROJECT_HANDOVER.md` first for the current state. This file holds the rules. (The repository root also contains KH GoPay, a separate project with its own `CLAUDE.md`; nothing under `khmer-live/` may import from it or the reverse.)

## The product rule

**Open → press Start → listen in Khmer.** The user is an older person. Do not add a step, a choice or a technical word to the main path. New options go in Settings with a sensible default.

## Rules that must not be broken

**Cost comes first for this owner: the target is $0 a month.** Rules 9–13 exist because of that and are as binding as the others.

1. **No provider key in anything the phone downloads.** Keys live in `server-php/config.php` (or `server-node/.env`). The browser gets a device token and a 10-minute Azure authorization token, nothing else. Never add a key to `app/`, to an `EXPO_PUBLIC_*` variable, or to a response body. `EXPO_PUBLIC_ACCESS_CODE` is an access code, not a provider key.
2. **Simulated must look simulated.** If any stage uses a mock provider, `simulated` is true and the banner stays. Never present mock output as a real translation.
3. **Never claim a test that did not happen.** Reports must separate: automated tests, simulated/fake-service tests, real-service tests, physical-device tests. Do not write that something works on iPhone, Android, AirPods or with a real provider unless it was run there. Keep `docs/TESTING_REPORT.md` current.
4. **Never drop content silently.** A failed translation or voice shows the source text and a notice. Audio may be skipped only by the catch-up rule (TV mode, far behind, visible `skip`), never in meeting mode; subtitles are never skipped.
5. **No audio is stored**, on the server or the phone. No translated text is stored or logged on the server. History is opt-in, text only, on the device.
6. **Never invent an endpoint or a model name.** Provider calls go through an official SDK or an endpoint confirmed in the provider's documentation; base URLs and model names come from configuration. Mark adapters that were never run against the live service as such.
7. **The PHP package must stay self-contained and harmless to the host:** PHP 8.0+, cURL only, no database, no Composer, no writes outside its own `data/` folder, relative paths only (it must work from any folder name), `config.php` never included in or overwritten by the zip.
8. **Order and exactly-once.** Sentences are translated and spoken in the order heard; no duplicates, no overlaps. The segmenter and session tests guard this — extend them when touching that code.
9. **FREE is the default and paid is never automatic.** Default spending mode is `free` on the server and in the app. No code may select a provider with `tier: paid`, or Azure on plan S0, unless the server's `spending_mode` allows it — the server decides, the phone can only ask for less. When free allowances run out, stop and say so in Khmer with the reset time; do not fall through to anything paid. A test must prove this for every new engine path.
10. **Confidential stays with approved providers.** A confidential session (Meeting mode with the confidential switch on — the default) uses only providers marked `confidential_ok`, for recognition, translation and voice, and is never written to history. No approved provider → refuse and send nothing. Never mark a provider approved in sample configuration.
11. **Stay inside providers' terms.** One account/key per provider; rotate between different services only. No unofficial or scraped endpoints (e.g. browser "read aloud" or translate-site audio).
12. **Estimated is not reported.** Any allowance or usage number shown to the user is labelled as the provider's own report or as this server's estimate. Limits and model names in `config.sample.php` are examples with a date; never present them as verified.
13. **Hosting constraint.** Everything must run on shared PHP hosting: no Node process, no VPS, no Docker, no database, no long-running request. Do not deploy to the owner's sites; deliver the ZIP.

## Conventions

- `app/src/core` is platform-neutral: no Node or DOM-only APIs, no `Buffer`, no React. It runs in the browser and in Node. Audio is `Uint8Array` (PCM16LE mono; 16 kHz in, 24 kHz out).
- New provider = implement an interface from `core/providers/types.ts` and wire it in `localLink.ts` and/or `server-node/src/providers/registry.ts`. No provider logic in `session.ts`.
- `core/prompt.ts` and `server-php/api/_prompt.php` must produce identical text; `php-backend.test.ts` enforces it. Change both together.
- `core/protocol.ts` is the contract between UI and engine. Changing it means bumping `PROTOCOL_VERSION`.
- Every user-facing string goes in `app/src/i18n.ts`, Khmer **and** English (the `Strings` type enforces parity). Khmer is the default. Use the labels the owner specified: ចាប់ផ្តើមបកប្រែ, បញ្ឈប់ការបកប្រែ, កំពុងស្តាប់, កំពុងបកប្រែ, ការកំណត់.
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
npm test            # app (35) + engine, relay and PHP backend (58; PHP tests need php on PATH)
npm run typecheck
npm run build       # → release/khmer-live-cpanel.zip
npm run build:preview  # → release/preview (simulated engines, no server) — build it BEFORE `npm run build`, both use app/dist
npm run e2e         # 60 browser checks of the built package and the preview (Playwright Chromium + php)
npm run preview     # http://127.0.0.1:8080, simulated, access code 000000
```

After any change to `app/` or `server-php/`: run the tests, rebuild the zip, run the e2e checks, and commit the new zip. Update the docs listed in `README.md` in the same change.
