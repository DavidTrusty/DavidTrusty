# Khmer Live 4.0 — privacy and security audit (11 December 2026)

**Kind of audit:** a review of the source code, the built website package and the debug APK in this
repository, with the automated tests named below. **No penetration test, no review of the live server
(live.chandyhack.com was not accessed), no test on a phone.** Findings are what the code does.

## 1. Credentials

| Check | How | Result |
|---|---|---|
| No provider key in the website bundle | searched `app/src`, `App.tsx` and the built `app.js` for Google (`AIza…`), Groq (`gsk_…`), OpenAI-style (`sk-…`) and Slack-style key patterns | none found |
| Client build variables | `EXPO_PUBLIC_*` used: `ACCESS_CODE` (an access code, not a key — rule 1), `BACKEND`, `SERVER_URL` | no secrets |
| No key in the APK | the APK holds the website URL and no key; Azure voices use 10-minute tokens from `api/token.php` (rule 1, 18) | unchanged in 4.0 |
| Gemini Live | one single-use token per connection from `api/live_token.php`; billing-disabled confirmation required (`php-live.test.ts`) | unchanged |
| Server configuration | `config.php` denied by `.htaccess` and never in the ZIP (`build-pwa.mjs`); `*.md` denied | unchanged |
| Signing | no keystore or password in the repository; the debug APK keeps certificate `05d3eef2…c30c` | checked with `apksigner` (see the release report) |

## 2. What leaves the device

| Data | Where it goes | 4.0 change |
|---|---|---|
| Speech audio (Live, interpreter, meeting, conversation) | the app's own PHP server → the free provider chosen by `kl_candidates()`; never stored (rule 5) | none |
| Text to translate | `text.php` → free provider; per request only the dictionary terms that occur in it (3.7) | **offline: nothing is sent**; back online: exactly one request for the waiting text (e2e-40) |
| Camera frames (Android app) | read on the phone by ML Kit; only text goes out (3.8) | none |
| Confidential sessions | only `confidential_ok` providers, else refused with nothing sent (server tests) | the offline memory never keeps a confidential text (unit test + e2e-40) |
| Diagnostics | no keys, no transcripts (3.5+) | none |
| Offline packs | **none are offered in 4.0**; the pack manager would download only from the app's own server, on the user's tap | new code, unused until a pack is approved |

## 3. What is stored on the device

| Store | Content | Protection |
|---|---|---|
| `localStorage` | settings, language codes and counts, switches — **no text** (e2e-37, e2e-40 check) | browser storage |
| IndexedDB Library | saved documents, dictionary, travel phrases, **4.0 translation memory (`tm:` records)** | AES-GCM with a non-extractable device key (`docs/library.ts`) |
| 4.0 translation memory | text + translation of text-translator answers, ≤ 500, ≤ 600 characters each | written **only** when the user turned on translation history (default off), never confidential, never simulated; **device-only**: not offered to sync, refused from sync, no sync tombstone (unit tests); deletable in Offline languages |
| Android | `allowBackup="false"`, `fullBackupContent="false"`, data-extraction rules; session transcript in memory only (3.9) | unchanged |

## 4. Network and web hardening

- HTTPS forced (`.htaccess` rewrite; Android `usesCleartextTraffic="false"`).
- Headers: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
  `Permissions-Policy: microphone=(self), camera=(self), geolocation=()`, CSP `frame-src 'self'; frame-ancestors 'self'`
  (the Android bridge is exposed to every frame of the page, so foreign frames stay forbidden).
- 4.0 adds `mod_deflate` compression (inside `<IfModule>`, so a host without it ignores the block) and the
  `application/wasm` type; no security header was relaxed.
- PHP endpoints: `kl_begin()` (HTTPS, method, token) on every non-public endpoint; inputs validated.
- Server logs: only the provider name, HTTP status and the cURL network error (`translate.php`, `text.php`,
  `vision.php`, `transcribe.php`, `assistant.php`, `summarize.php`); never the text, audio, image or key.

## 5. Android

- 14 permissions, the same as 3.9.0 (compared with `aapt`); no new permission in 4.0.
- One exported activity (the launcher / share / `PROCESS_TEXT` entry); services, receiver and the
  `FileProvider` are not exported.
- Bridge calls answer only the app's own page (`originOk`), per rule 22/26/27; unchanged.
- 4.0 removes the unused keyword-spotting libraries of the Speech SDK (`kws`, `kws.ort`): the app never had
  wake-word listening, so the microphone still opens only after a tap (rule 19). **Must be confirmed on a
  phone** (Azure recognition and voice still work) — acceptance checklist A-12.

## 6. Scope and other applications

- No calendar, reminder, task, report or general assistant feature was added; the language assistant stays
  language-only (server-built prompt).
- No access to ChandyDocument, PDF Meeting Assistant, KH GoPay, Dneth Apartment or any other site or
  database; no cross-application access; nothing deployed.

## 7. Open items (not fixed in 4.0; for the owner)

1. **Release signing**: the APK is still debug-signed (as in every version so far); `docs/ANDROID_RELEASE.md`
   describes release signing — needed before handing the phone app to anyone but the owner.
2. **Server compression and headers on the real host**: whether `mod_deflate`/`mod_headers` are active on the
   cPanel host can only be checked there (deployment chat): `curl -sI -H 'Accept-Encoding: gzip'
   https://live.chandyhack.com/app/app.js` should show `Content-Encoding: gzip`.
3. A real-device check of everything in §5.
