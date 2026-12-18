# Khmer Live

**A specialised AI translator in Khmer — 3.3 (Intelligence & Performance, Monochrome Glass).** Live interpretation, two-way conversation, live media, meeting translation, camera/image, voice-message, text and travel translation, an AI language assistant, and an encrypted library of saved translations. (Scheduling, reminders and administrative work belong to the separate PDF Meeting Assistant.)

Built for an older user: open the app → press the one big Start button → listen in Khmer. One unified home screen (3.3.1; the separate Simple and Full modes were removed at the owner's request). Six translation sections are one tap away (Live interpreter, Two-way conversation, Live media, Meeting translator, Camera and image, Voice messages and audio), plus six small tiles (Text, Travel, History, Language assistant, Saved documents, Settings). Floating navigation: Home · Activity · Library · Profile. Appearances: Glass Light (default), Glass Dark, System, plus the legacy Hybrid, Glacier and Titanium. Interface language «ខ្មែរ | English» at the top right of the home screen (Khmer default).

It is a web app (PWA) for iPhone, iPad, Android and Samsung tablets that installs on **ordinary PHP shared hosting** (GoDaddy cPanel, PHP 8.x, HTTPS; no Node.js, Docker or VPS; a MySQL database is **optional**, only for accounts and encrypted sync). The planned address is **https://live.chandyhack.com/** (not deployed). A native **Android app** hosts the same interface and adds system-wide media dubbing, a floating controller, share intake, fingerprint lock and verified in-app updates. An **iOS project** (with a Windows-friendly build path) exists but has never been compiled by Xcode.

> **Status — read this first.** 3.3 passes 257 app unit tests, 121 server/PHP tests, 168 Android JVM tests, the existing browser suite (see `docs/TESTING_REPORT.md`) plus 36 targeted 3.3 and 20 interface-language browser checks (the 39 iOS-core tests were not re-run). 3.3 is waiting for the owner's approval and is **not deployed**. **All of them use simulated or fake speech, translation and AI services.** No API key, no phone, no Android emulator (no virtualisation) and no Mac were available: **no real speech has been recognised, translated or spoken, and nothing has run on a physical iPhone, Android phone, tablet, emulator or headphones.** `docs/RELEASE_REPORT_3.0.md` has the reports and the device checklist; `docs/TESTING_REPORT.md` has the detail.

![Home](docs/screenshots/00-home.png)

## Install on your hosting

1. In cPanel create the subdomain **live.chandyhack.com** (own folder, AutoSSL), upload **`release/khmer-live-cpanel.zip`** there and extract it.
2. Copy `config.sample.php` to `config.php`, add an access code and your free API keys (Groq and Gemini need no bank card).
3. Open `https://live.chandyhack.com/api/check.php` to verify, then add the site to the phone's home screen.

Step by step: [`docs/INSTALL_CPANEL.txt`](docs/INSTALL_CPANEL.txt) · keys, free tiers and costs: [`docs/API_SETUP.md`](docs/API_SETUP.md) · optional database: [`docs/DATABASE.md`](docs/DATABASE.md)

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
- Prism Liquid Glass design (4.1; Monochrome Glass and the 3.0 designs kept as optional appearances), solid-surface fallback, reduced motion, reduced effects, large text; Khmer (default) and English interface; phone and tablet layouts.
- **3.1:** streamlined to translation only: calendar, tasks, reminders, briefings, meeting Q&A and the general assistant archived (code kept, off); AI language assistant; Send to PDF Meeting Assistant (manual share); which keys a real voice pipeline needs (`docs/VOICE_PIPELINE_KEYS.md`). Deployment prep: Profile → Diagnostics, `/download/` APK page, `docs/GO_LIVE.md`.
- **4.2.0:** Smart Voice Manager: the natural voice moves from Azure to the Gemini voice to the phone's voice by itself when a free allowance runs out (no restart, one notice, same male/female choice), several Azure resources counted honestly per allowance, Settings → Voice → Compare voices, and a Voice section in AI Usage with labelled capacity estimates. No offline Khmer voice shipped (measured, not good enough). Simulated tests only. See `docs/RELEASE_4.2.md` and `docs/ACCEPTANCE_CHECKLIST_4.2.md`.
- **4.1.1:** reliability release: a failure is called "No internet" only when the phone really has no internet (otherwise the real cause is shown and it continues by itself), Live Media no longer stops after 5 minutes of reconnecting or 2 hours of silence, brief provider outages are waited out instead of reported as "free allowance used up", and Diagnostics → Connection and continuity has a copyable report. Simulated tests only. See `docs/RELEASE_4.1.1.md` and `docs/ACCEPTANCE_CHECKLIST_4.1.1.md`.
- **4.1.0:** **Prism Liquid Glass** design (Frost White / Midnight with Electric Blue, Aqua and Violet; light and dark designed separately), a liquid-glass orb and waveforms that show only real states and real microphone / voice levels, a new home with a quick text box and a bento of the six sections, floating glass navigation (side rail on wide screens), a motion system, Reduced effects (automatic on weak devices), restyled Android Live media, floating controller, floating subtitles and update screens. No feature removed. Simulated tests only. See `docs/RELEASE_4.1.md`, `docs/DESIGN_SYSTEM_4.1.md`, `docs/PERFORMANCE_4.1.md`.
- **4.0.0:** Offline layer for text translation (saved phrases and cached translations answer without internet, every result labelled *Online AI* / *Cached translation* / *Saved phrase*, automatic return to the online AI), **Offline languages** page, simpler text translation (result first, options folded), prompt rules for consistent names and natural film forms of address, website compression, APK 4.6 MB smaller. Offline Khmer translation models investigated and **not** included (too large / not measured as good). Simulated tests only. See `docs/RELEASE_4.0.md` and the 4.0 reports.
- **3.9.0:** Live media output choice (voice + subtitles / voice only / subtitles only — subtitles only sends no voice request), an optional floating Khmer subtitle window over other apps on Android (size, opacity, background, position, compact/expanded, original + Khmer), the session transcript with search, copy, replay and save, a larger desktop mini window, and Smart Dubbing 2.0 (cuts at speaker changes, expression from loudness). Dialogue/music separation measured and not enabled. Simulated tests only. See `docs/RELEASE_3.9.md` and `docs/PERFORMANCE_FEASIBILITY_3.9.md`.
- **3.8.0:** Camera translation with Khmer drawn over the text (read on the phone by ML Kit in the Android app, only new text sent, freeze keeps translations, tap to hear, read the original), photo/screenshot overlays, "Translate with Khmer Live" in the text-selection menu and a "Translate copied text" shortcut. Simulated tests only. See `docs/RELEASE_3.8.md`.
- **3.7.0:** Translation styles Natural (default) / Formal / Casual / Literal; smarter handling of idioms, slang, numbers; personal dictionary with edit and search, sent only when a term appears and now used by Android Live Media; text translation with searchable and recent languages, translate while typing, alternatives and romanisation. Simulated tests only. See `docs/RELEASE_3.7.md`; next steps in `docs/ROADMAP_3.8-4.0.md`.
- **3.6.1:** Continuous Live Media: per-minute limits of the free services and short network drops no longer stop translation (it waits and resumes by itself); Gemini Live reconnects by itself; clear message + Continue when Android ends screen sharing on screen lock; interruption diagnostics. Simulated tests only. See `docs/LIVE_MEDIA_CONTINUITY_3.6.1.md`.
- **3.6.0:** Voice Matching for Live media: Automatic — Smart Dubbing (the Khmer voice follows the pitch of the speaker: low → male voice, high → female voice), Original Voice Style (Gemini Live), Male Voice, Female Voice. Not the default until verified on real media; simulated tests only. See `docs/SMART_DUBBING.md`.
- **3.5.2:** hotfix for Android phones of every maker: the app says whether it runs as the Android app or as the website (which can only use the microphone), explains why internal Live Media is unavailable, shows background/battery instructions for the phone's system, and Diagnostics has a *Device and app* section. See `docs/ANDROID_COMPAT_3.5.2.md`. Not yet confirmed on a device.
- **3.5.1:** one app-wide *Translated voice boost* (Normal / +3 / +6 / +9 dB): the 3.4 loudness stage (normalisation, limiter) now covers conversations, meetings, read-aloud, saved documents and Live media on the website and in the app, with Azure and Gemini Live voices; the device's own voice cannot be boosted and is reported as such.
- **3.5.0:** two engines in Live Media — Standard (Reliable, default) and Gemini Live (Experimental, free-only, public media only, off until configured) — and computer-sound translation on Windows in Chrome/Edge through the browser's sharing dialog; engine diagnostics and A/B comparison. Simulated tests only: see [`docs/RELEASE_3.5.md`](docs/RELEASE_3.5.md).
- **3.4.0:** performance update after the first successful physical test: louder Khmer voice (media channel, normalisation, limiter, boost), the active voice shown and previews, streamed natural voice, live-media speed diagnostics. Not yet measured on a device. See `docs/PERFORMANCE_3.4.md`.
- **3.3.3:** Live Media in the Android app captures the device's internal sound (YouTube, TikTok, Facebook, browsers, where the app permits) instead of the microphone. Not yet confirmed on a device. See `docs/LIVE_MEDIA_INTERNAL_AUDIO.md`.
- **3.3.2:** Android permission hotfix after the first physical test (Galaxy Z Fold): real Android permission state, one dialog at a time, exact messages, auto-continue after Settings, permission panel in Diagnostics. Not yet confirmed on the phone. See `docs/ANDROID_PERMISSIONS_HOTFIX.md`.
- **3.3 / 3.3.1:** one unified home (3.3.1 removed the Simple/Full modes), guided first-time setup, Skip / Catch up with a delay indicator, pause on headphone unplug and during calls, bounded retries, live timings in Diagnostics, bounded translation context and refined prompt, Android media reliability (drop reporting, duplicate filter, focus policy, idle stop, voice preview), APK 3.3.0 / 30300. See `docs/PERFORMANCE.md`.
- **3.2:** Monochrome Glass redesign of every screen (the pink Aurora draft was dropped), address https://live.chandyhack.com/, Khmer/English interface switch on the home screen and in Profile, Android colours, APK 3.2.0 / 30200.
- **3.0:** camera / screenshot / voice-message / text / travel translators; AI assistant with meeting memory and citations; daily/weekly briefings; calendar and tasks (user-confirmed, .ics); instant replay and bookmarks; read-aloud; face-to-face and push-to-talk; voice commands; folders, tags, recycle bin, versions; real Khmer PDF and Word templates; terminology dictionary; app lock; optional end-to-end encrypted sync; verified Android updates.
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
| `app/src/docs/` | Saved documents: encrypted library, Word / PDF / text export. |
| `app/src/core/` | The translation engine: segmenter, session, prompt, Khmer numbers, provider adapters. Runs in the browser **and** in Node. |
| `app/pwa/` | Manifest, service worker, icons, iPhone launch images. |
| `server-php/` | The PHP backend that goes on the hosting (`api/*.php`, `config.sample.php`, `.htaccess`). |
| `android/` | Native Kotlin app: hosts the web app, system-wide media dubbing, floating controller, share intake, biometrics, verified updates. |
| `ios/` | Native iOS project (XcodeGen; WKWebView shell, share extension, ScreenCaptureKit for iOS 27.2+). Never compiled by Xcode. Built by `.github/workflows/khmer-live-ios.yml` (manual). |
| `server-node/` | Optional WebSocket relay running the same engine on a server (for a future native app or non-PHP hosting). Also holds the test suites for the engine and for the PHP backend. |
| `tools/` | `build-pwa.mjs` (builds the zip), `e2e.mjs` (browser tests), `e2e-lang.mjs` (interface-language and layout checks), `e2e-33.mjs` (3.3 checks), `e2e-35.mjs` (3.5/3.6), `e2e-37.mjs` (3.7 text translation and dictionary, fake text service), `e2e-38.mjs` (3.8 camera overlays, on-device reading, cache, shared text; fake camera, simulated bridge, fake services), `e2e-39.mjs` (3.9 output modes, floating subtitles, transcript, mini window; simulated bridge 8), `e2e-40.mjs` (4.0 offline layer, labels, Offline languages; fake text service, Chromium offline emulation), `e2e-41.mjs` (4.1 Prism themes, orb states and real levels, reduced motion/effects, responsive layouts, quick text, camera layers, mini window), `shots-41.mjs` (rendered previews), `perf-40.mjs` / `perf-41.mjs` (startup, navigation, memory, long-session and CPU measurements), `offline-mt/` and `ocr-eval/` (4.0 offline feasibility research), `separation/` (3.9 dialogue/music separation benchmark), `make-icons.mjs`. |
| `release/khmer-live-cpanel.zip` | The package to upload. |
| `release/khmer-live-android-debug.apk` | The Android app 4.2.0, versionCode 42000 (debug-signed, for testing on your own phone only, not for your father's phone; release signing in `docs/ANDROID_RELEASE.md`). |
| `release/rollback-4.1.1/` | The previous version (cPanel ZIP, update manifest; APK local and in commit `ec2f9b4`) for going back: `docs/RELEASE_4.2.md` §6. Older checkpoints: `rollback-4.1.0/`, `rollback-4.0.0/`, `rollback-3.9.0/`, `rollback-3.8.0/`, `rollback-3.7.0/`, `rollback-3.6.1/`, `rollback-3.6.0/`, `rollback-3.5.2/`, `rollback-3.4.0/`. |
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

- [`docs/RELEASE_4.2.md`](docs/RELEASE_4.2.md) — **4.2: Smart Voice Manager, results, limits, rollback** · [`docs/ACCEPTANCE_CHECKLIST_4.2.md`](docs/ACCEPTANCE_CHECKLIST_4.2.md) — **simple phone checklist** · [`docs/VOICE_CAPACITY_4.2.md`](docs/VOICE_CAPACITY_4.2.md) — natural-voice hours per day/month · [`docs/AZURE_RESOURCES_4.2.md`](docs/AZURE_RESOURCES_4.2.md) — Azure resources and Gemini voice setup · [`docs/VOICE_QUALITY_4.2.md`](docs/VOICE_QUALITY_4.2.md) — offline Khmer voice comparison · [`docs/VOICE_MANAGER_4.2.md`](docs/VOICE_MANAGER_4.2.md) — voice routing contract
- [`docs/RELEASE_4.1.1.md`](docs/RELEASE_4.1.1.md) — **4.1.1: connection causes, the false "No internet", continuous Live Media; root causes, results, rollback** · [`docs/ACCEPTANCE_CHECKLIST_4.1.1.md`](docs/ACCEPTANCE_CHECKLIST_4.1.1.md) — **simple phone checklist**
- [`docs/RELEASE_4.1.md`](docs/RELEASE_4.1.md) — **4.1: Prism Liquid Glass and motion; results, rollback**
- [`docs/DESIGN_SYSTEM_4.1.md`](docs/DESIGN_SYSTEM_4.1.md) — 4.1 design system: palette, components, orb, motion
- [`docs/PERFORMANCE_4.1.md`](docs/PERFORMANCE_4.1.md) — 4.1 vs 4.0 measurements (Chromium, not a phone)
- [`docs/ANDROID_PRISM_4.1.md`](docs/ANDROID_PRISM_4.1.md) — 4.1 Android native restyle
- [`docs/ACCEPTANCE_CHECKLIST_4.1.md`](docs/ACCEPTANCE_CHECKLIST_4.1.md) — **4.1 physical-device checklist (design, orb, motion, battery)**
- [`docs/RELEASE_4.0.md`](docs/RELEASE_4.0.md) — **4.0: offline layer, Offline languages, usability, results, rollback**
- [`docs/OFFLINE_FEASIBILITY_4.0.md`](docs/OFFLINE_FEASIBILITY_4.0.md) — 4.0 offline translation, speech and OCR feasibility
- [`docs/PERFORMANCE_4.0.md`](docs/PERFORMANCE_4.0.md) — 4.0 performance measurements and Live Media delay audit
- [`docs/PRIVACY_SECURITY_AUDIT_4.0.md`](docs/PRIVACY_SECURITY_AUDIT_4.0.md) — 4.0 privacy and security audit
- [`docs/FREE_TIER_4.0.md`](docs/FREE_TIER_4.0.md) — 4.0 free-tier verification
- [`docs/FEATURE_COVERAGE_4.0.md`](docs/FEATURE_COVERAGE_4.0.md) — 3.4 → 4.0 feature coverage and regression
- [`docs/ACCEPTANCE_CHECKLIST_4.0.md`](docs/ACCEPTANCE_CHECKLIST_4.0.md) — **whole-app physical-device acceptance checklist**
- [`docs/RELEASE_3.9.md`](docs/RELEASE_3.9.md) — **3.9: floating subtitles, output modes, transcript, Smart Dubbing 2.0; results, checklist, rollback**
- [`docs/PERFORMANCE_FEASIBILITY_3.9.md`](docs/PERFORMANCE_FEASIBILITY_3.9.md) — 3.9 dialogue/music separation and speed measurements
- [`docs/RELEASE_3.8.md`](docs/RELEASE_3.8.md) — **3.8: camera overlays, on-device reading, Translate Anywhere; Khmer OCR feasibility, results, checklist, rollback**
- [`docs/RELEASE_3.7.md`](docs/RELEASE_3.7.md) — **3.7: styles, text translation, dictionary; results, checklist, rollback** · [`docs/ROADMAP_3.8-4.0.md`](docs/ROADMAP_3.8-4.0.md) — **the plan for 3.8, 3.9 and 4.0**
- [`docs/RELEASE_3.5.md`](docs/RELEASE_3.5.md) — **3.5: what is new, comparison procedure, device checklist, privacy audit, rollback** · [`docs/GEMINI_LIVE_SETUP.md`](docs/GEMINI_LIVE_SETUP.md) — **Gemini Live key without billing, free-tier verification**
- [`docs/FEATURES.md`](docs/FEATURES.md) — **what works, what is limited, what needs a real device**
- [`docs/GO_LIVE.md`](docs/GO_LIVE.md) — **owner's step-by-step go-live guide: subdomain, HTTPS, Groq/Gemini/Azure keys, upload, config, APK download page**
- [`docs/REAL_WORLD_TEST_PLAN.md`](docs/REAL_WORLD_TEST_PLAN.md) — the 11 real-device tests with a results table
- [`docs/VOICE_PIPELINE_KEYS.md`](docs/VOICE_PIPELINE_KEYS.md) — **3.1: which API keys real Khmer recognition and voice need; compiled vs tested for the priority requirements**
- [`docs/RELEASE_REPORT_3.0.md`](docs/RELEASE_REPORT_3.0.md) — **3.0 reports: media compatibility, performance, providers and cost, emulator, device checklist, regression, limitations**
- [`docs/ANDROID_APP.md`](docs/ANDROID_APP.md) — the Android app: install, permissions, what is verified · [`docs/ANDROID_RELEASE.md`](docs/ANDROID_RELEASE.md) — release signing and updates · [`docs/NATIVE_BRIDGE.md`](docs/NATIVE_BRIDGE.md) — web ⇄ native contract
- [`docs/IOS_FEASIBILITY.md`](docs/IOS_FEASIBILITY.md) — what iPhone/iPad allow on iOS 27 · [`docs/IOS_BUILD_WINDOWS.md`](docs/IOS_BUILD_WINDOWS.md) — build on GitHub, install from a Windows PC
- [`docs/CAMERA_AUDIO_TEXT.md`](docs/CAMERA_AUDIO_TEXT.md) — camera, image, voice-message and text translation
- [`docs/ASSISTANT_CALENDAR.md`](docs/ASSISTANT_CALENDAR.md) — AI assistant, meeting memory, briefings, calendar
- [`docs/DOCUMENTS.md`](docs/DOCUMENTS.md) — Word, real PDF, templates, reports
- [`docs/ACCOUNTS_SYNC.md`](docs/ACCOUNTS_SYNC.md), [`docs/DATABASE.md`](docs/DATABASE.md) — optional accounts, devices, encrypted sync
- [`docs/PDF_MEETING_ASSISTANT_INTEGRATION.md`](docs/PDF_MEETING_ASSISTANT_INTEGRATION.md) — integration proposal (nothing connected)
- [`docs/SECURITY.md`](docs/SECURITY.md) — keys, documents, confidential meetings, sharing a domain
- [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md) — where the delay comes from, how to measure it
- [`docs/examples/`](docs/examples) — sample Word and PDF documents (fictional meeting)
- [`docs/INSTALL_CPANEL.txt`](docs/INSTALL_CPANEL.txt) — upload and configure
- [`docs/API_SETUP.md`](docs/API_SETUP.md) — which keys, sign-up links, free allowances, what 1/3/5 hours a day needs, delay, free voices, spending modes, confidential meetings
- [`docs/BROWSER_LIMITS.md`](docs/BROWSER_LIMITS.md) — microphone, Bluetooth, screen lock: what browsers allow; device test matrix
- [`docs/TESTING_REPORT.md`](docs/TESTING_REPORT.md) — what was tested, how, and what was not
- [`docs/NATIVE_APP.md`](docs/NATIVE_APP.md) — turning this into a native iPhone/Android app later
- [`PROJECT_HANDOVER.md`](PROJECT_HANDOVER.md), [`CLAUDE.md`](CLAUDE.md) — architecture, decisions, rules
