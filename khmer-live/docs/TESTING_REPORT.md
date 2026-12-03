# Regression and test report — Khmer Live 2.0.0 (3 December 2026)

## Summary

| Kind of test | Done? | Result |
|---|---|---|
| **Automated** unit and integration tests (PWA, engine, PHP backend) | Yes | 176 / 176 pass |
| **Automated** browser tests of the built package (headless Chromium, fake microphone) | Yes | 89 / 89 pass |
| **Automated** tests of the Android app's logic (JVM; 5 of them against the real PHP backend) | Yes | 73 / 73 pass |
| Android app **build** (debug APK, lint) | Yes | builds; lint 0 errors, 15 warnings |
| Android app **run** on an emulator or a phone | **No** | — |
| **Simulated** services (fake recogniser, fake translation/minutes model, fake Azure token service) | Used by all of the above | — |
| **Emulator** tests (Android emulator, iOS simulator) | **No** — none available | — |
| **Real API** tests (Groq, Gemini, Azure, …) | **No** — no API key was available | — |
| **Physical device** tests (Samsung phone/tablet, iPhone, iPad) | **No** | — |
| AirPods / Galaxy Buds / any Bluetooth headphones | **No** | — |
| YouTube, TikTok, Facebook, Instagram or any live media app | **No** | — |
| Real conversations, real meetings, real television | **No** | — |
| Latency, accuracy, voice quality, battery, data, cost measurements | **No** | — |
| Generated Word documents in Microsoft Word, on a phone, or with Khmer OS fonts | **No** (validated with other tools, below) | — |

The 2.0 request asked for tests of French/English/Chinese/Vietnamese ↔ Khmer conversations, long meetings, TikTok scrolling, YouTube, Reels, Bluetooth headphones and battery use. **None of those can be done without real services and devices, and none was done.** What follows proves the logic, the safety rules and the layout — not the real-world behaviour.

Earlier functionality was re-run in full: every 0.2.0 test still passes (some were adapted to the new home screen; none was removed or weakened).

## 1. Unit and integration tests — `npm test` (176)

### App, 108 tests (`app/src`)

- **Client** (16): one press starts everything; silence is not uploaded; speech during a dropped connection is kept and the session resumed; loudspeaker echo guard; pause/resume; every failure has its own message; used-up free allowance with reset time; refused confidential meeting; spending-mode change rebuilds the session; voice-change notices.
- **PHP-backed providers** (21): streamed and buffered translations, cut-off answers, refusal codes with reset time; Azure token reuse; usage reporting; recording chunker (pause cuts, pace limit, no audio lost, ordered results with parallel requests, context and language hints, **fixed language when the user says who is speaking**, longer recordings when the allowance is low, stop reasons); voice fallback chain (cloud → device → none), **per-language voice selection**, a passing error does not abandon the better voice; Khmer device-voice detection; automatic gain.
- **Document library** (6): documents are encrypted at rest (the stored bytes contain none of the text), the key is non-extractable, data survives reopening, a copy without the key is unreadable, an unfinished meeting is found for recovery, passphrase backup and restore (wrong passphrase refused), search.
- **Minutes client** (6): transcript lines carry time, typed speaker, unclear/untranslated marks; long meetings are cut at line boundaries without losing a line; short meeting = one request; long meeting = notes per part then one merge; refusals reach the screen; an empty document is not sent.
- **Document export** (59, written by the export worker): every template; empty lists print "not stated"; an action item without owner or deadline never gets one; recommendations always carry their note; no header unless the user typed one; Khmer word break points (never inside a syllable cluster, idempotent, Latin untouched); ZIP container; Word parts well-formed, A4, 12 pt, Khmer font, page-number field, escaping; HTML A4 print rules; plain text.

### Engine, relay and PHP backend, 68 tests (`server-node/test`)

- **Segmenter** (10), **Khmer numbers** (3) — unchanged.
- **Session** (22): the 17 earlier tests, plus — conversation finds and remembers the other person's language and answers in it, with a voice for each side; the manual "who is speaking" override; Cantonese as its own language; **the voice starts on the first finished sentence** (each sentence once, in order, same subtitle); the user's terminology is added to the owner's.
- **Relay server** (10) — unchanged.
- **PHP backend against real PHP 8.3** (23): the 18 earlier tests (auth, tokens, prompt parity, streaming, provider switching, FREE never calls a paid provider, AUTOMATIC/PREMIUM budget, confidential rules, Azure free allowance, dashboard, storage) plus —
  - a conversation gets the recogniser that understands Khmer (Azure) when permitted, and the app is told when it does not;
  - user terminology is appended and the PHP prompt still equals the TypeScript prompt, including Cantonese;
  - `summarize.php` returns minutes in the fixed shape: an invented "signedBy", an action item without a task and other additions by the model are removed, an empty owner stays empty, recommendations are capped;
  - an answer that is not minutes (a refusal sentence, or empty minutes) is an error and is never passed on; junk requests are refused;
  - a confidential meeting's minutes are not sent to unapproved providers (nothing leaves the server), and FREE mode never uses a paid provider for minutes either.

## 2. Browser tests — `npm run build:preview && npm run build && npm run e2e` (89)

Headless Chromium loading the built ZIP contents served by real PHP, with a synthetic tone as the microphone. Screens emulated: Pixel 7, iPhone 14, Galaxy S9+, iPad Pro landscape — all with Chromium's engine, **not Safari, not a real device**.

1. *Fresh upload, simulated (28):* the four-section Khmer home; the media screen states that a website cannot hear other apps; sign-in; SIMULATED banner; microphone → Khmer subtitles and audio; wake lock; pause/resume/replay; network cut → reconnecting → recovery; full-screen subtitles; transcript; settings persist; installable; opens offline.
2. *Free-tier-style engines (4)* and 3. *Azure wiring (8):* as in 0.2.0.
4. *Free mode (17):* FREE default and locked; Usage page; used-up allowance message with reset time; the paid provider was never called; confidential meeting refused; consent reminder; device test page.
5. *Preview build (5):* no server, no microphone, always SIMULATED.
6. *2.0 flows (27):*
   - **Conversation:** French and Khmer turns appear as separate bubbles with original and translation; the other language is recognised and shown; the app warns when Khmer recognition is weak; "I speak" sends a fixed language to the recogniser.
   - **Meeting:** mode explanation; "being transcribed" indicator; saved as it goes; **the page is reloaded mid-meeting, the unfinished meeting is offered, and continuing keeps every sentence**; minutes are written automatically at the end; an action item with no owner/deadline shows "not stated"; recommendations carry their note; details and the confidential mark are present.
   - **Documents:** a real `.docx` is downloaded, opened with python-docx and contains the Khmer minutes; A4 preview with Khmer headings; `.txt` download; transcript search; correcting a line and adding a speaker.
   - **Library:** the meeting is listed (conversation and media were *not* saved — history is off by default); search by title and inside the transcript; favourites; **the stored records contain no readable text**; delete.
   - **File translation:** a media file chosen from the device is translated while it plays.

Screenshots: `docs/screenshots/` (00–19).

## 3. Document validation

By the export worker, with real tools: the three example `.docx` files pass the ISO 29500 schema validator, `unzip -t`, `xmllint`, open in python-docx (A4, margins, styles, 24 half-points, Khmer font, page field) and convert to PDF in LibreOffice 24.2 (which has no Khmer font here, so glyphs were substituted; layout was checked with a stand-in font). PDFs rendered by Chromium were inspected page by page: Khmer shaping, justification, tables and page numbers are correct. **Not checked:** Microsoft Word, Google Docs, phones, Safari, the real Khmer OS fonts.

## 4. Android and iOS

- Android: `./gradlew test assembleDebug` succeeds (re-run independently after the app was written): 73 JVM tests of the Android-free logic — recording chunker, ordered pipeline, stream parser, voice fallback, clip-change detector, backlog policy, Khmer numbers — of which 5 start the real PHP backend against fake providers (full round trip; a used-up free allowance stops it and the configured paid provider is never called; the Azure voice allowance running out falls to the phone's voice; a bad token; a simulated server is refused). **Everything that touches Android itself — audio capture, the foreground service, the notification, audio focus, Bluetooth, the overlay, the Azure SDK on a device — is compiled only.** The app has not been installed or run anywhere. `ANDROID_APP.md` lists 14 assumptions a device must confirm.
- iOS: nothing was compiled. `IOS_FEASIBILITY.md` separates what Apple's documentation states from what is unknown.

## 5. Financial and security tests (all automated, fake providers)

Free allowance exhaustion → stop with reset time; provider switching and hold-off; budget enforcement; FREE never reaches a paid provider (translation, recognition, voice token, minutes, session start); authentication and rate limiting; keys never in any response; documents encrypted at rest; a deleted document is gone from the store; a confidential session sends nothing without an approved provider. Not tested: the real `.htaccess` on the host, a real provider's billing, an attacker with access to the same domain.

## 6. Known risks for the first real run

| Area | Risk |
|---|---|
| Android internal audio capture | Which apps allow capture is each app's choice; behaviour of audio focus/ducking and Bluetooth differs per phone. Expect fixes |
| Free recognition of Khmer speech | Poor; conversation needs Azure |
| Minutes quality | Depends on the model; a small free model may miss or mislabel decisions. Always read before use |
| Translation quality in Khmer | Unknown per provider |
| Azure adapters in the browser | Never produced a real result |
| iPhone audio (volume, AirPods call mode, permission prompts) | See `BROWSER_LIMITS.md` |
| Word documents in Microsoft Word | Schema-valid but unseen in Word; fonts are named, not embedded |
| Share sheet with files | Browser-dependent; falls back to download |
| Sessions of several hours | Not run |

## 7. First real-test checklist

1. Install per `INSTALL_CPANEL.txt`; `check.php` all green.
2. **Android app:** `ANDROID_APP.md` checklist — YouTube, Shorts, TikTok, Facebook, Instagram, Chrome; with and without Bluetooth earbuds; fill in the table.
3. **Conversation:** with a French or English speaker, 5 minutes, without touching the phone; then the "I speak" button. Note wrong directions.
4. **Meeting:** 20 minutes of a recorded foreign-language meeting in "minutes" mode; close the app once in the middle and continue; read the minutes against what was said; export Word and open it in Microsoft Word on a PC and on the phone; share to Telegram.
5. **Device test page** on each phone with its headphones (matrix in `BROWSER_LIMITS.md`).
6. **Speed:** Settings → Usage → speed figures after each run (`PERFORMANCE.md`).
7. Settings → Usage: do allowances move; are any "reported by the provider"?
