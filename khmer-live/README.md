# Khmer Live

**Open the app → press Start → listen in Khmer.**

A mobile-first web app (PWA) that listens to foreign speech — television, meetings, a person in front of you — detects the language, translates it into Khmer and reads the translation aloud through headphones or the speaker, with live Khmer subtitles. Built for an older user: one large button, Khmer interface, large type.

It installs on **ordinary PHP shared hosting** (GoDaddy cPanel, PHP 8.x, HTTPS). No Node.js, Docker, VPS or database.

> **Status — read this first.** The app, the PHP backend and the translation engine are complete and pass 153 automated checks, **all with simulated or fake speech services**. No API keys were available during development, so **no real speech has been recognised, translated or spoken yet**, and **nothing has been tested on a physical iPhone, Android phone, AirPods or Bluetooth headphones**. `docs/TESTING_REPORT.md` says exactly what was and was not tested and gives the checklist for the first real test.

![Home screen](docs/screenshots/02-home-translating.png)

## Install on your hosting

1. Upload **`release/khmer-live-cpanel.zip`** to `public_html` in cPanel File Manager and extract it → folder `khmerlive`.
2. Copy `config.sample.php` to `config.php`, add an access code and your free API keys (Groq and Gemini need no bank card).
3. Open `https://your-site/khmerlive/api/check.php` to verify, then add `https://your-site/khmerlive/` to the phone's home screen.

Step by step: [`docs/INSTALL_CPANEL.txt`](docs/INSTALL_CPANEL.txt) · keys, free tiers and costs: [`docs/API_SETUP.md`](docs/API_SETUP.md)

Without keys the app runs in a clearly labelled **SIMULATED** mode, which is enough to see the interface and check the installation.

**Cost:** the default spending mode is **FREE** — only free tiers are used, and when they are used up the app stops and says so in Khmer; it never switches to a paid service by itself. What the free tiers cover (1, 3, 5 hours a day) is in `docs/API_SETUP.md`.

## How it works

```
 phone (PWA)                                 your hosting (PHP)                 providers (free tiers)
 ───────────                                 ──────────────────                 ──────────────────────
 microphone ─► voice gate ─► short recordings ─► api/transcribe.php ─► router ─► Groq Whisper (model 1, 2…)
                                   │                                    │  picks the next provider when one
                                   ▼                                    │  is used up; never a paid one in
                          text + detected language                      │  FREE mode; only approved ones for
                                   │                                    │  confidential meetings
                                   ├─► api/translate.php ─► prompt ─► router ─► Gemini, Groq, SEA-LION, …
                                   ▼        ◄── Khmer text, streamed
        Khmer subtitle + voice:  Azure Khmer voice (free monthly allowance, token from api/token.php)
                                 └► else the phone's own Khmer voice └► else subtitles only
                                   ▼
                          headphones / speaker

 Premium option: live streaming recognition straight from the phone to Azure Speech (lowest delay).
```

Every server call is a short PHP request (a recording of a few seconds, one translation, one token), which is why shared PHP hosting is enough. API keys never leave the server. Audio and text are passed through, never stored.

## Features

- **Modes:** TV (ទូរទស្សន៍), Meeting (ការប្រជុំ — formal Khmer, nothing omitted), Conversation (ការសន្ទនា — two-way, Khmer ⇄ the other person's language).
- Automatic language detection: French, English, Chinese, Vietnamese, Thai, Japanese, Korean, Russian, German, Spanish.
- Starts translating before the speaker finishes a long sentence; keeps context between sentences; never repeats or reorders sentences.
- Male / female Khmer voice, speaking speed, volume; numbers read as Khmer words; formal or everyday Khmer.
- If the voice falls behind live TV it first speaks faster, and only when far behind skips the *audio* of old sentences — the subtitles always stay complete and the skip is shown. Never in Meeting mode.
- Live subtitles with adjustable size, full-screen subtitle view, pause/resume, replay last sentence, copy / share, export TXT or PDF.
- Optional history (off by default; text only, on the device only). **Audio is never stored anywhere.**
- Reconnects by itself after a network interruption; keeps the screen awake; clear internet and headphone indicators.
- Dark and light themes; Khmer (default) and English interface; phone and tablet layouts.
- **Spending modes** FREE (default) / AUTOMATIC / PREMIUM, with the server's setting as the ceiling.
- **Provider switching in PHP** across free tiers, with hold-off, daily counters and provider-reported limits.
- **Usage page**: remaining recognition, voice and translation allowance, reset times, estimated vs provider-reported.
- **Confidential meetings** use approved providers only and are never saved to history.
- **Device test page** for checking a phone with its headphones and producing a report.
- Access codes, signed device tokens, budget for paid use, installation self-test page.

## Repository layout

| Path | What |
|---|---|
| `app/` | The app (TypeScript, React Native + react-native-web via Expo). Its web export is the PWA; the same code is the starting point for a native app. |
| `app/src/core/` | The translation engine: segmenter, session, prompt, Khmer numbers, provider adapters. Runs in the browser **and** in Node. |
| `app/pwa/` | Manifest, service worker, icons, iPhone launch images. |
| `server-php/` | The PHP backend that goes on the hosting (`api/*.php`, `config.sample.php`, `.htaccess`). |
| `server-node/` | Optional WebSocket relay running the same engine on a server (for a future native app or non-PHP hosting). Also holds the test suites for the engine and for the PHP backend. |
| `tools/` | `build-pwa.mjs` (builds the zip), `e2e.mjs` (browser tests), `make-icons.mjs`. |
| `release/khmer-live-cpanel.zip` | The package to upload. |
| `release/preview/` | (not committed) the interface preview built by `npm run build:preview`: simulated engines, no server. |
| `docs/` | Installation, API setup, browser limits, research, testing report, native-app notes. |

## Develop and build (Windows, macOS or Linux)

Requirements: [Node.js 22 LTS](https://nodejs.org) and, to run the backend locally, [PHP 8.x](https://windows.php.net/download) (on Windows: download the "Non Thread Safe" zip, extract to `C:\php`, add it to PATH, copy `php.ini-development` to `php.ini` and enable `extension=curl` and `extension=mbstring`).

```bash
cd khmer-live
npm run setup        # installs app/ and server-node/ dependencies
npm run build        # exports the web app and writes release/khmer-live-cpanel.zip
npm run preview      # serves release/khmerlive at http://127.0.0.1:8080  (access code 000000, SIMULATED)
npm test             # unit + integration tests (the PHP tests need php on PATH)
npm run build:preview  # interface preview with simulated engines → release/preview
npm run e2e          # browser tests of the built package and the preview (needs Playwright's Chromium)
npm run typecheck
```

On Windows run these in PowerShell or Command Prompt. `npm run build` uses PowerShell's `Compress-Archive` there. To test on a phone you need HTTPS — upload the zip to the hosting; `127.0.0.1` only works in a browser on the same computer.

For interface work, edit files under `app/src`, then `npm run build && npm run preview` and reload the browser (about 20 seconds per cycle).

## Documents

- [`docs/INSTALL_CPANEL.txt`](docs/INSTALL_CPANEL.txt) — upload and configure
- [`docs/API_SETUP.md`](docs/API_SETUP.md) — which keys, sign-up links, free allowances, what 1/3/5 hours a day needs, delay, free voices, spending modes, confidential meetings
- [`docs/BROWSER_LIMITS.md`](docs/BROWSER_LIMITS.md) — microphone, Bluetooth, screen lock: what browsers allow; device test matrix
- [`docs/TESTING_REPORT.md`](docs/TESTING_REPORT.md) — what was tested, how, and what was not
- [`docs/NATIVE_APP.md`](docs/NATIVE_APP.md) — turning this into a native iPhone/Android app later
- [`PROJECT_HANDOVER.md`](PROJECT_HANDOVER.md), [`CLAUDE.md`](CLAUDE.md) — architecture, decisions, rules
