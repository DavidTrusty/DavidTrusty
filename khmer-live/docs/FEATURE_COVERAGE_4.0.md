# Khmer Live 4.0 — feature coverage and regression audit (3.4 → 4.0)

Every feature introduced from 3.4 to 4.0, whether it is still present in the 4.0 code, and which automated test
covers it. **"Covered" means an automated or simulated test ran against the 4.0 build and passed — not that it was
tried on a phone.** The phone column refers to `ACCEPTANCE_CHECKLIST_4.0.md`.

Suites run against the final 4.0 build: app unit 364, server/PHP 149, Android 273, browser:
`e2e.mjs` 114/114, `e2e-lang` 20/20, `e2e-33` 79/79, `e2e-35` 47/47, `e2e-37` 25/25, `e2e-38` 36/36,
`e2e-39` 41/41, `e2e-40` 32/32 (new).

| Version | Feature | Present in 4.0 | Automated coverage (kind) | Phone check |
|---|---|---|---|---|
| 3.4 | App's own player for every voice (PcmPlayer, MEDIA usage), shows which voice speaks | yes | Android JVM tests; e2e-33 live-media diagnostics (simulated bridge) | D-10, D-11 |
| 3.4 | Voice leveller: normalisation, boost 0/3/6/9 dB, look-ahead limiter | yes | Android `Voice34Test`; app `audio/loudness` tests | D-10, E-4 |
| 3.4 | Streaming voice start, 300 ms phrase pause | yes | Android pipeline tests | D-4 |
| 3.5 | Desktop computer/tab sound via the browser's sharing dialog, never a microphone fallback | yes | e2e-35 (FAKE sharing dialog) | G-1, G-3 |
| 3.5 | Gemini Live: off unless enabled + billing disabled; single-use tokens; public media only; fallback to Standard | yes | server `php-live.test.ts`; e2e-35 engine choice/fallback | D-12 |
| 3.5.1 | One loudness stage, one boost setting app-wide; device voice not amplifiable | yes | app loudness tests; e2e-33 boost | D-10 |
| 3.5.2 | No manufacturer gating; website-vs-app notices; device diagnostics; no external browser without a tap | yes | e2e-35 website-vs-app; e2e-33 device rows (Xiaomi stub) | A-8, A-9, D-14 |
| 3.6 | Smart Dubbing voice matching (auto/original/male/female), describes sounds not people | yes | app `speaker` tests ≡ Android `SpeakerMatch` tests; e2e-35 voice matching | E-1, E-5, E-6 |
| 3.6.1 | **Live Media runs until the user stops it** (the five-minute shutdown fix): temporary limits waited out, no-network never ends, Gemini reconnect, visible states | yes | server `php-continuity.test.ts`; app `engine/continuity` tests; Android `Continuity361Test` | D-5 … D-8 |
| 3.7 | Styles Natural/Formal/Casual/Literal; nothing becomes formal by itself | yes | prompt TS ≡ PHP tests; e2e-37 | C-5 |
| 3.7 | Text translation: searchable languages, recent, typing debounce, cache, alternatives, romanisation | yes (4.0: options folded) | e2e-37 (FAKE text.php, now 25 checks incl. folded options) | I-1, I-2 |
| 3.7 | Personal dictionary edit/search, only used terms sent, also in Android Live Media | yes | app `glossary` ≡ Android `Glossary` tests; e2e-37 | C-6 |
| 3.8 | Camera overlays from on-device ML Kit reading, segment cache, freeze, vision fallback, script picker, crop | yes | e2e-38 (FAKE camera, SIMULATED bridge 7); app overlay tests; Android OCR result tests | H-1 … H-6 |
| 3.8 | Translate Anywhere: PROCESS_TEXT, copied-text shortcut, Share | yes | e2e-38 shared text; Android `ShareIntakeRobolectricTest`, `TextIntakeTest` | J-1, J-2 |
| 3.9 | Output modes voice/subtitles/both; subtitles-only sends no voice request | yes | Android `Subtitles39Test`; e2e-39 | F-1 |
| 3.9 | Floating subtitle window (off by default) + bilingual subtitles | yes | Android `Subtitles39Test` (timing, Khmer-safe cut); e2e-39 settings | F-2, F-3 |
| 3.9 | Session transcript: search, copy, replay, save; memory only | yes | Android `SessionHistory` tests; e2e-39 | F-4 |
| 3.9 | Smart Dubbing 2.0: turn cuts ≤ 6/min, expression prosody, per-voice loudness | yes | app `speaker` tests ≡ Android `Dubbing39Test` | E-2 … E-4 |
| 3.9 | Desktop mini window (PiP): original line, text size | yes | e2e-39 (FAKE PiP window) | G-2 |
| 3.x | Automatic Android updates: signed manifest (SHA-256 + certificate), system installer with confirmation | yes | Android `UpdateLogicTest` (manifest, SHA-256, certificate, higher versionCode only) | A-2 |
| 3.3.2 | Permission chain (one dialog at a time, re-read on focus, exact names) | yes | Android `PermissionGate` tests; e2e-33 permission chain | A-11, D-15 |
| **4.0** | Offline layer: saved phrases, cached translations, labels, back-online, Offline languages screen | **new** | app `offline.test.ts` (9); e2e-40 (32) | I-3 … I-11 |
| **4.0** | Prompt: consistent name spelling; natural forms of address in film dialogue | **new** | prompt TS ≡ PHP test (server 149) | C-7 |
| **4.0** | APK without unused wake-word libraries (−4.6 MB) | **new** | Android build + 273 tests | A-10, A-12 |
| **4.0** | Website gzip + wasm type | **new** | `.htaccess` (only checkable on the host) | L-3 |

## Removed or changed on purpose
- None of the features above was removed. The text-translation options moved under a folded "Options" row below
  the result (style, translate while typing, explanation, confidential); the e2e-37 suite was extended to open it
  (the old checks still run unchanged after that tap) and to check the folded summary.
- Archived productivity features (calendar, briefing, tasks, general assistant) stay off (`features.ts`), as the owner
  decided in 3.1.

## Failures found during the 4.0 regression
None. Every suite passed on the first run against the final 4.0 build. The only test edits were intended: e2e-37 opens the new folded Options row before its style checks (and gained one check for the folded summary), and the version stubs in e2e-33/38/39 say 4.0.0 / 40000.
