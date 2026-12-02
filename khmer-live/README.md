# Khmer Live

**Open the app → press Start → listen in Khmer.**

A mobile-first web app (PWA) that listens to foreign speech — television, meetings, a person in front of you — detects the language, translates it into Khmer and reads the translation aloud through headphones or the speaker, with live Khmer subtitles. Built for an older user: one large button, Khmer interface, large type.

It installs on **ordinary PHP shared hosting** (GoDaddy cPanel, PHP 8.x, HTTPS). No Node.js, Docker, VPS or database.

> **Status — read this first.** The app, the PHP backend and the translation engine are complete and pass 110 automated checks, **all with simulated or fake speech services**. No API keys were available during development, so **no real speech has been recognised, translated or spoken yet**, and **nothing has been tested on a physical iPhone, Android phone, AirPods or Bluetooth headphones**. `docs/TESTING_REPORT.md` says exactly what was and was not tested and gives the checklist for the first real test.

![Home screen](docs/screenshots/02-home-translating.png)

## Install on your hosting

1. Upload **`release/khmer-live-cpanel.zip`** to `public_html` in cPanel File Manager and extract it → folder `khmerlive`.
2. Copy `config.sample.php` to `config.php`, add an access code and your API keys.
3. Open `https://your-site/khmerlive/api/check.php` to verify, then add `https://your-site/khmerlive/` to the phone's home screen.

Step by step: [`docs/INSTALL_CPANEL.txt`](docs/INSTALL_CPANEL.txt) · keys, free tiers and costs: [`docs/API_SETUP.md`](docs/API_SETUP.md)

Without keys the app runs in a clearly labelled **SIMULATED** mode, which is enough to see the interface and check the installation.

## How it works

```
 phone (PWA)                                   your hosting (PHP)            providers
 ───────────                                   ──────────────────            ─────────
 microphone ─► voice gate ─► Azure Speech SDK ══════════ WebSocket ═════════► Azure: recognition +
                │  (in the browser)   ▲                                         language detection
                │                     └── 10-minute token ◄── api/token.php ──► Azure (key stays on server)
                ▼
          segmenter  (cuts sentences/clauses as soon as they are stable)
                │
                ├─► api/translate.php ──► builds the interpreter prompt ──────► translation service(s),
                │        ◄── Khmer text, streamed                               tried in order (failover)
                ▼
     Khmer subtitle + Azure Khmer voice (Sreymom / Piseth) ══ WebSocket ══════► Azure: speech synthesis
                ▼
          playback queue ─► headphones / speaker
```

Audio never passes through the hosting, which is why shared PHP hosting is enough and why the delay is low. API keys never leave the server.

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
- Access codes, signed device tokens, spending limits, usage counters, installation self-test page.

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
| `docs/` | Installation, API setup, browser limits, research, testing report, native-app notes. |

## Develop and build (Windows, macOS or Linux)

Requirements: [Node.js 22 LTS](https://nodejs.org) and, to run the backend locally, [PHP 8.x](https://windows.php.net/download) (on Windows: download the "Non Thread Safe" zip, extract to `C:\php`, add it to PATH, copy `php.ini-development` to `php.ini` and enable `extension=curl` and `extension=mbstring`).

```bash
cd khmer-live
npm run setup        # installs app/ and server-node/ dependencies
npm run build        # exports the web app and writes release/khmer-live-cpanel.zip
npm run preview      # serves release/khmerlive at http://127.0.0.1:8080  (access code 000000, SIMULATED)
npm test             # unit + integration tests (the PHP tests need php on PATH)
npm run e2e          # browser tests of the built package (needs Playwright's Chromium)
npm run typecheck
```

On Windows run these in PowerShell or Command Prompt. `npm run build` uses PowerShell's `Compress-Archive` there. To test on a phone you need HTTPS — upload the zip to the hosting; `127.0.0.1` only works in a browser on the same computer.

For interface work, edit files under `app/src`, then `npm run build && npm run preview` and reload the browser (about 20 seconds per cycle).

## Documents

- [`docs/INSTALL_CPANEL.txt`](docs/INSTALL_CPANEL.txt) — upload and configure
- [`docs/API_SETUP.md`](docs/API_SETUP.md) — providers, free tiers, FreeLLMAPI, costs, limits
- [`docs/BROWSER_LIMITS.md`](docs/BROWSER_LIMITS.md) — microphone, Bluetooth, screen lock: what browsers allow
- [`docs/TESTING_REPORT.md`](docs/TESTING_REPORT.md) — what was tested, how, and what was not
- [`docs/NATIVE_APP.md`](docs/NATIVE_APP.md) — turning this into a native iPhone/Android app later
- [`PROJECT_HANDOVER.md`](PROJECT_HANDOVER.md), [`CLAUDE.md`](CLAUDE.md) — architecture, decisions, rules
