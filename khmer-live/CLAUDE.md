# CLAUDE.md — working rules for Khmer Live

Read `PROJECT_HANDOVER.md` first for the current state. This file holds the rules. (The repository root also contains KH GoPay, a separate project with its own `CLAUDE.md`; nothing under `khmer-live/` may import from it or the reverse.)

## The product rule

**Open → press Start → listen in Khmer.** The user is an older person. Do not add a step, a choice or a technical word to the main path. New options go in Settings with a sensible default.

## Rules that must not be broken

1. **No provider key in anything the phone downloads.** Keys live in `server-php/config.php` (or `server-node/.env`). The browser gets a device token and a 10-minute Azure authorization token, nothing else. Never add a key to `app/`, to an `EXPO_PUBLIC_*` variable, or to a response body. `EXPO_PUBLIC_ACCESS_CODE` is an access code, not a provider key.
2. **Simulated must look simulated.** If any stage uses a mock provider, `simulated` is true and the banner stays. Never present mock output as a real translation.
3. **Never claim a test that did not happen.** Reports must separate: automated tests, simulated/fake-service tests, real-service tests, physical-device tests. Do not write that something works on iPhone, Android, AirPods or with a real provider unless it was run there. Keep `docs/TESTING_REPORT.md` current.
4. **Never drop content silently.** A failed translation or voice shows the source text and a notice. Audio may be skipped only by the catch-up rule (TV mode, far behind, visible `skip`), never in meeting mode; subtitles are never skipped.
5. **No audio is stored**, on the server or the phone. No translated text is stored or logged on the server. History is opt-in, text only, on the device.
6. **Never invent an endpoint or a model name.** Provider calls go through an official SDK or an endpoint confirmed in the provider's documentation; base URLs and model names come from configuration. Mark adapters that were never run against the live service as such.
7. **The PHP package must stay self-contained and harmless to the host:** PHP 8.0+, cURL only, no database, no Composer, no writes outside its own `data/` folder, relative paths only (it must work from any folder name), `config.php` never included in or overwritten by the zip.
8. **Order and exactly-once.** Sentences are translated and spoken in the order heard; no duplicates, no overlaps. The segmenter and session tests guard this — extend them when touching that code.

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
- PHP: every endpoint starts with `kl_begin()` (HTTPS, method, token) unless it is deliberately public (`auth`, `ping`, `health`, `check`); validate every input; never echo configuration values.

## Commands

```bash
npm run setup       # install app/ and server-node/
npm test            # app (22) + engine, relay and PHP backend (50; PHP tests need php on PATH)
npm run typecheck
npm run build       # → release/khmer-live-cpanel.zip
npm run e2e         # 38 browser checks of the built package (Playwright Chromium + php)
npm run preview     # http://127.0.0.1:8080, simulated, access code 000000
```

After any change to `app/` or `server-php/`: run the tests, rebuild the zip, run the e2e checks, and commit the new zip. Update the docs listed in `README.md` in the same change.
