# Changelog — Khmer Live

## 2.0.0 — 2026-12-03 (personal interpreter, meeting assistant, documents, Android companion)

The PWA, the PHP backend and cPanel compatibility are kept. `config.php` is unchanged from 0.2.0.

- **Home screen** rebuilt around four sections: ការសន្ទនា, ការប្រជុំ, បកប្រែវីដេអូផ្ទាល់, ឯកសាររក្សាទុក.
- **Two-way conversation:** Khmer ↔ the other person's language with no button presses; the other language is detected and remembered; "I speak / They speak" override; speech bubbles with original and translation; voices for both languages; Cantonese added. Azure recognition is chosen automatically for conversations when permitted, because free recognisers understand Khmer poorly.
- **Meeting assistant:** spoken, silent, or silent with automatic minutes; continuous encrypted saving; recovery after an accidental close; notes; editable transcript with typed speaker names and search; minutes (summary, objectives, key points, statements, decisions, agreements, action items, unresolved, follow-up, recommendations kept apart) through the new `api/summarize.php`, which builds the prompt and reduces any answer to a fixed shape.
- **Documents:** Word (.docx), PDF (print), text; five templates; A4 Khmer formatting with word-boundary break points; preview; share sheet or download.
- **Saved documents:** encrypted on the device, search, filters, favourites, delete, passphrase-protected backup and restore. Conversation and media history are off by default.
- **Speed:** the voice starts on the first finished sentence of a translation. In-app speed figures (median / 95 %).
- **Media:** translate an audio/video file from the device; desktop browser-tab audio; the screen states that a website cannot hear other apps.
- **Terminology:** personal dictionary in Settings, added to the server's.
- **Usage page:** provider in use, speed figures.
- **Android companion app** (`android/`, APK in `release/`): native Kotlin; captures other apps' media audio (MediaProjection + AudioPlaybackCapture, its own voice excluded), foreground service with Pause/Stop notification, Azure Khmer voice or the phone's own, three audio modes ("Khmer only" is strong ducking — Android cannot mute another app), clip-change detection from audio alone, optional floating controller, microphone source. 73 JVM tests; never run on a device. See `docs/ANDROID_APP.md`.
- **iOS:** feasibility report and uncompiled proof of concept (`docs/IOS_FEASIBILITY.md`, `ios-poc/`).
- Export file names use Latin letters only (Khmer names became "download" in testing).
- Protocol version 3 (`direction`, `glossary`).
- Not built: device sync, raw audio recording, automatic speaker identification, custom Word templates, caption translation. See `docs/FEATURES.md`.
- Still no real provider and no physical device has been used.

## 0.2.0 — 2026-12-02 (free-tier operation)

Goal: $0 a month for personal television use. Interface, PHP architecture and cPanel compatibility unchanged; `config.php` has a new layout (see `config.sample.php`).

- **Spending modes** FREE (default), AUTOMATIC, PREMIUM. The server's `spending_mode` is the ceiling. In FREE mode no paid provider and no paid Azure plan is ever used; when allowances are used up the app stops with a Khmer message and the time they return.
- **Provider switching in PHP** (`api/_router.php`), the FreeLLMAPI idea without a Node process: ordered providers, daily and per-minute counters, hold-off after a refusal using the provider's own retry time, provider-reported rate-limit headers, automatic return after the reset.
- **Free speech recognition** through Whisper-style services (Groq first): recordings end at pauses or at the quietest moment near a pace limit; two transcribed at once and delivered in order; previous words as context; language hint with regular re-check; non-speech segments dropped; recordings lengthen when the allowance runs low. Pace setting Fast / Balanced / Saver. One translation request per recording.
- **Free Khmer voice chain:** Azure free plan → the phone's own Khmer voice → subtitles only, with a notice when it changes.
- **Usage page** in Settings: remaining recognition, voice and translation allowance, providers and their state, reset times, today/month use, each figure marked estimated or provider-reported. Backed by `api/dashboard.php`.
- **Confidential meetings:** Meeting mode is confidential by default; only providers marked `confidential_ok` are used; refused when none; never saved to history.
- **Device test page:** microphone list and choice, processing on/off, five-second record and playback, device Khmer voice test, copyable report.
- **Android microphone:** all browser sound processing off and the phone's "Speakerphone" input chosen automatically when a Bluetooth input is present (from Chromium's source; unverified on devices); own automatic gain for distant sound.
- **Interface preview build** (`npm run build:preview`): simulated engines, no server.
- `check.php` tests every recognition and translation provider and shows what each reports.
- Protocol version 2 (`spend`, `confidential`, new stop reasons).
- Tests: 93 unit/integration (was 72), 60 browser checks (was 38). Still no real services and no physical devices.

## 0.1.0 — 2026-12-02

First version.

- Mobile-first PWA (installable on iPhone, iPad, Android, Samsung tablets) with a Khmer interface: one Start/Stop button, detected language, headphone and internet indicators, live waveform, live Khmer subtitles, TV / Meeting / Conversation modes, settings, transcript with copy / share / TXT / PDF, full-screen subtitles, dark and light themes.
- Translation engine: streaming recognition with automatic language detection → early sentence/clause segmentation → context-aware translation → Khmer neural voice, with ordered playback, catch-up control, pause/resume, replay and automatic reconnection.
- PHP backend for shared cPanel hosting: access codes and device tokens, short-lived Azure tokens, server-built translation prompt with multi-provider failover, optional Whisper-style transcription, usage counters and spending limits, installation self-test page.
- Package `release/khmer-live-cpanel.zip` for upload through cPanel.
- Optional Node relay and native audio layer for a future native app (not built).
- Tested with automated and simulated tests only; not yet run against real speech services or on physical devices (`docs/TESTING_REPORT.md`).
