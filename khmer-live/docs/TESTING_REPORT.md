# Regression and test report — Khmer Live 4.2.0 (18 December 2026)

## 4.2.0 — Smart Voice Manager (18 Dec 2026)

Nothing ran on a phone or emulator or against real Azure or Google; nothing was deployed.

| Kind | Result |
|---|---|
| Android JVM/Robolectric | **344 run, 0 failed, 17 skipped** (preview renders), lint 0 errors. New `VoiceManager42Test` (router vectors, cache, Azure refusal → `avoid` → single retry, Gemini against MockWebServer, bridge 9 shapes). `manualSkipStopsTheVoice…` failed once while the e2e suites ran in parallel on this 4-CPU machine; it passed 3 of 3 alone and in the final full run |
| Website vitest | **440 passed** (+42: router vectors, voice manager, Gemini client against a stubbed fetch, Azure avoid flow, Compare voices logic, dashboard view model, settings migration) |
| Automated, real `php` with fake providers | **175 passed**, run serially (+18 `php-voice42`: resources and quota groups, shared-suspect, S0 never in free mode, Gemini off by default / billing confirmation / confidential and other kinds refused / 402 / 429 / 503 / WAV parsing / daily cap, dashboard capacity labels) |
| Browser e2e (Chromium + php, FAKE answers, SIMULATED bridge) | e2e 115, e2e-lang 20, e2e-33 79, e2e-35 47, e2e-37 25, e2e-38 36, e2e-39 41, e2e-40 32, e2e-41 66, **e2e-42 65 (new)**: all passed |
| APK checks | `aapt`: versionCode 42000, versionName 4.2.0, same application ID, the same 14 permissions; `apksigner`: same certificate |
| Measurements (not tests) | Offline Khmer voices on an x86 server CPU (not a phone): recognition error, speed, memory — `docs/VOICE_QUALITY_4.2.md` |

Contract difference found while integrating and fixed in the code: the Android router let a server Retry-After shorter than 60 s shorten an outage rest, while the website kept at least a minute. Both now keep ≥ 1 min (rule 24), pinned by vectors case 9. One Kotlin test was updated to the agreed rule.

## 4.1.1 — connection causes, the false "No internet", continuous Live Media (18 Dec 2026)

| Kind | Result |
|---|---|
| Automated, JVM/Robolectric (Android) | **320 passed, 0 failures** (16 new; 17 preview renders skipped by default), lint 0 errors, debug APK assembled. New `Connectivity411Test`: the six-second regression (a 500, a 502 `stt_failed`, a timeout and a non-JSON answer while online → never "offline"), a proved offline, ping rate-limit, Retry-After from header/body, Wi-Fi drop and return (retry at once), cause changes, **4 simulated hours** of repeated interruptions with no stop, no give-up at start, OutageLog persistence and secret stripping, VoiceChain rest, 401 still stops. Updated on purpose (old behaviour was the bug): `PolicyUnitsTest`, `Continuity361Test`, `GeminiLiveTest`, `VoiceChainTest`, `BridgeJsonTest`. |
| Automated (app, TypeScript) | **398 passed** (25 new: `netCause`, `connDiag` incl. planted secrets, `continuity411`: Live media never pauses, Retry-After, online/visibility retry, one retry timer only), `tsc` clean |
| Automated, real `php` with fake providers | **157 passed** (8 new `php-continuity411`: a 5xx cool-down → 503 `provider_unavailable` + Retry-After, never 402; a refused key → 503; a per-minute block → 429; a real daily quota → still 402; `transcribe.php` cause; `renewToken`). Note: on this 4-CPU build machine single runs sometimes hit a 5-second test timeout or "php did not start" under load; the **4.1.0 code shows the same** (measured in the same session), and serial runs pass. Not a 4.1.1 regression; tests were not weakened. |
| Automated browser, SIMULATED engines / bridges, FAKE devices and services | `e2e.mjs` 115, `e2e-33.mjs` 79, `e2e-35.mjs` 47, `e2e-lang.mjs` 20, `e2e-37.mjs` 25, `e2e-38.mjs` 36, `e2e-39.mjs` 41, `e2e-40.mjs` 32, `e2e-41.mjs` 66 — all against the final build, no failure |
| APK checks | `aapt`: versionCode 41001, versionName 4.1.1, same application ID, the same 14 permissions as 4.1.0; `apksigner`: same certificate |
| Real services | **none** |
| Physical devices / emulator | **none** |

Real failures found while testing and fixed in the code (not in the tests): `Reachability` pinged on every failure at clock 0; per-minute limits lost their "waiting" state with delegated pipeline events; `askedWaitMs` mixed a fake clock with wall-clock reset times. Details and root causes: `docs/RELEASE_4.1.1.md`. Phone checklist: `docs/ACCEPTANCE_CHECKLIST_4.1.1.md`.

## 4.1.0 — Prism Liquid Glass and motion overhaul (11 Dec 2026)

| Kind | Result |
|---|---|
| Automated | app 373 (9 new), typecheck clean, Android 304 (31 new), lint 0 errors, debug APK 4.1.0 / 41000 (same certificate, same 14 permissions as 4.0.0) |
| Automated, real `php` with fake providers | server/PHP 149 |
| Automated browser, SIMULATED engines + fake microphone/camera + FAKE PiP / bridges / text service | `e2e-41.mjs` 66 (new), `e2e.mjs` 115, `e2e-33.mjs` 79, `e2e-35.mjs` 47, `e2e-lang.mjs` 20, `e2e-37.mjs` 25, `e2e-38.mjs` 36, `e2e-39.mjs` 41, `e2e-40.mjs` 32 — all against the final build, no failure |
| Rendering, JVM (Robolectric) | 17 Android preview images — not phone screenshots |
| Measurement, Chromium with 4× CPU slow-down on the build machine | `perf-41.mjs` on 4.0.0 and 4.1.0 in the same session (`docs/PERFORMANCE_4.1.md`) |
| Real services | **none** |
| Physical devices | **none** — `docs/ACCEPTANCE_CHECKLIST_4.1.md` |

Real failures found and fixed (tests not weakened): a 2–3× slower screen opening and ≈ 50 % more live main-thread time in the first 4.1 build (measured, fixed, re-measured); aqua icon contrast 4.45 : 1; header name clipped at 360/390 px; 10 px page spill during transitions; missing ARIA state on tabs/switches/expanders. One expectation changed by the owner's decision: the default appearance is Prism Light (was Monochrome Light).

## 4.0.0 — offline layer, Offline languages, usability, final optimisation (11 Dec 2026)

| Kind | Result |
|---|---|
| Automated | app 364 (9 new), typecheck clean, Android 273, lint 0 errors, debug APK 4.0.0 / 40000 (same certificate, same 14 permissions, 4.6 MB smaller) |
| Automated, real `php` with fake providers | server/PHP 149 (TS ≡ PHP prompt incl. the two 4.0 rules) |
| Automated browser, FAKE text service + Chromium offline emulation / simulated bridges / fake devices | `e2e-40.mjs` 32 (new), `e2e.mjs` 114, `e2e-33.mjs` 79, `e2e-35.mjs` 47, `e2e-lang.mjs` 20, `e2e-37.mjs` 25 (1 new: folded options), `e2e-38.mjs` 36, `e2e-39.mjs` 41 — all against the final build, no failure |
| Measurement, Chromium with 4× CPU slow-down on the build machine | `perf-40.mjs`: startup, navigation, heap, 5-minute simulated live session (`docs/PERFORMANCE_4.0.md`) |
| Research | offline MT harness written, **not run** (model download refused); Tesseract Khmer/Thai OCR measured on 5 850 **synthetic** images (no real photo available) — not shipped |
| Real services | **none** |
| Physical devices | **none** — the whole-app checklist is `docs/ACCEPTANCE_CHECKLIST_4.0.md` |

## 3.9.0 — floating subtitles, output modes, transcript, Smart Dubbing 2.0 (11 Dec 2026)

| Kind | Result |
|---|---|
| Automated | app 355 (14 new), typecheck clean, Android 273 (20 new), lint 0 errors, debug APK 3.9.0 / 30900 (same certificate, same 14 permissions) |
| Automated, real `php` with fake providers | server/PHP 149 |
| Automated browser, SIMULATED bridge 8 / 7 + FAKE sharing dialog + FAKE PiP window | `e2e-39.mjs` 41 (new), `e2e.mjs` 114, `e2e-33.mjs` 79, `e2e-35.mjs` 47, `e2e-lang.mjs` 20, `e2e-37.mjs` 24, `e2e-38.mjs` 36 — all against the final build |
| Measurement on the build machine (x86 CPU, synthetic speech + music) | separation benchmark, 16 mixes × 5 methods (`tools/separation/results-3.9.json`) — not a phone measurement |
| Real services | **none** |
| Physical devices | **none** — the floating window, subtitles-only, turn cuts and loudness are unproven on a phone; checklist in `docs/RELEASE_3.9.md` §7 |

## 3.8.0 — camera translation, image translation, Translate Anywhere (11 Dec 2026)

| Kind | Result |
|---|---|
| Automated | app 341 (7 new), Android 253 (7 new; incl. six Robolectric files now committed), lint 0 errors, debug APK 3.8.0 / 30800 (same certificate, same 14 permissions) |
| Automated, real `php` with fake providers | server/PHP 149 (3 new) |
| Automated browser, FAKE camera + SIMULATED bridge 7 + FAKE `text.php`/`vision.php` | `e2e-38.mjs` 36 (new), `e2e.mjs` 114, `e2e-33.mjs` 79, `e2e-35.mjs` 47, `e2e-lang.mjs` 20, `e2e-37.mjs` 24 — all against the final build |
| Real services | **none** — no real vision or translation call; ML Kit never ran (Android code is covered by JVM tests of the pure parts only) |
| Physical devices | **none** — live overlays, ML Kit, the selection menu and the shortcut are unproven on a phone; checklist in `docs/RELEASE_3.8.md` §6 |

## 3.7.0 — translation styles, text translation, personal dictionary (11 Dec 2026)

| Kind | Result |
|---|---|
| Automated | app 334 (11 new), Android 246 (7 new), lint and debug APK 3.7.0 / 30700 passed |
| Automated, real `php` with fake providers | server/PHP 146 (3 new, 1 updated) |
| Automated browser, simulated / FAKE text service | `e2e-37.mjs` 24 (new), `e2e.mjs` 114, `e2e-33.mjs` 79 (1 new), `e2e-35.mjs` 47, `e2e-lang.mjs` 20 |
| Real services | **none** — the new styles, alternatives and romanisation have not been produced by a real model here |
| Physical devices | **none** — checklist in `docs/RELEASE_3.7.md` §5 is owed by the owner |


## 3.6.1 — continuous Live Media (10 Dec 2026)

| Kind | Result |
|---|---|
| Automated, simulated | Android 239 passed (14 new), app 323 (8 new), server/PHP 143 (6 new: real `php` against fake providers), `e2e.mjs` 114, `e2e-33.mjs` 78 (1 new, simulated bridge), `e2e-35.mjs` 47, `e2e-lang.mjs` 20; lint and debug APK passed |
| Durations | 5 min to 4 h only on a **simulated clock** (one 4-hour test per engine twin covers them); no real-time run |
| Real services | **none** — no Groq, Gemini, Gemini Live or Azure call was made |
| Physical devices | **none** — the checklist in `docs/LIVE_MEDIA_CONTINUITY_3.6.1.md` §6 is owed by the owner |

## 3.6.0 — Smart Dubbing and voice matching (7 Dec 2026)

| Kind | What ran | Result |
| --- | --- | --- |
| Automated, simulated | app unit tests (315), engine/relay/PHP tests (137), Android JVM/Robolectric (225), `e2e.mjs` (114), `e2e-33.mjs` (77), `e2e-35.mjs` (47), `e2e-lang.mjs` (20) | all pass |
| Synthetic speech | eSpeak NG robot speech in Chinese, English, French, Korean (24 clips + a 3-speaker scene) through the pitch analysis | measured pitch inside eSpeak's configured range for all 24; details in `docs/SMART_DUBBING.md` §6 |
| Real services (Groq, Gemini, Azure, Gemini Live) | none | **not tested** (no keys here) |
| Physical devices, real films | none | **not tested** |

Not claimed: accuracy on real films, wrong-switch rate, Khmer voice replication in Gemini Live, availability of the two Azure Khmer voices on the owner's key (check `api/check.php`), delay on a phone, loudness balance between the two voices. Checklist: `docs/SMART_DUBBING.md` §8.


## 3.5.2 — Android compatibility hotfix (5 Dec 2026)

**Automated and simulated only. No Xiaomi, OPPO, vivo, Pixel or Samsung phone was used; the root cause is not confirmed on the reporting phone.** Device tests owed: `docs/ANDROID_COMPAT_3.5.2.md` section 7.

| Suite | Result |
|---|---|
| App unit tests (4 new: `native/runtime.test.ts` — app vs home-screen website vs browser on several makers' user agents, reasons, Diagnostics rows, instructions) | **304 / 304** |
| `tools/e2e-35.mjs` (6 new: notice in an Android browser, home-screen website with a Xiaomi user agent, its Diagnostics, refused bridge) | **39 / 39** |
| `tools/e2e-33.mjs` (4 new: device rows with a simulated Xiaomi bridge, Xiaomi instructions, battery-settings button, report section) | **75 / 75** |
| `tools/e2e.mjs` (1 updated) / `tools/e2e-lang.mjs` | **114 / 114**, **20 / 20** |
| Server / PHP | **129 / 129** |
| Android JVM/Robolectric (4 new: `DeviceFactsTest`, `deviceStatus` JSON), lint 0 errors | **214 / 214** |
| APK 3.5.2 / 30502, same debug certificate (apksigner) | built, **not installed on any device** |

## 3.5.1 — one voice boost for the whole app (4 Dec 2026)

**Automated and simulated only. No loudness was measured or heard on a device.** What is covered and what is not: `docs/RELEASE_3.5.md` section 10.

| Suite | Result |
|---|---|
| App unit tests (8 new: `audio/loudness.test.ts` — levels equalised, +3/+6/+9 dB, ceiling never passed at 150 % + 9 dB at 16/24/48 kHz with arbitrary piece sizes, no gain steps, headphone limit, device voice never reported as boosted) | **300 / 300** |
| `tools/e2e-35.mjs` (6 new: picker on Live media and in Settings, saved across a reload, Diagnostics rows) | **33 / 33** |
| `tools/e2e-33.mjs` (2 new: one saved setting shared with the simulated Android service, native choice adopted) | **71 / 71** |
| `tools/e2e.mjs`, `tools/e2e-lang.mjs`, server + PHP | **114 / 114, 20 / 20, 129 / 129** |
| Android JVM/Robolectric, lint 0 errors | **210 / 210** |
| APK 3.5.1 / 30501, same debug certificate (apksigner) | built, **not installed on any device** |

## 3.5.0 — two engines, Windows computer sound (4 Dec 2026)

**Automated and simulated only. No Google Live API call, no phone, no Windows PC.** Full table, what was never run, and the owner's checklist: `docs/RELEASE_3.5.md` sections 7–8.

| Suite | Result |
|---|---|
| App unit tests (18 new: `live/live.test.ts`, `engine/engineLink.test.ts`, `audio/share.test.ts`) | **292 / 292** |
| Server + PHP (7 new: `php-live.test.ts`, fake token service) | **129 / 129** |
| Android JVM/Robolectric (new `GeminiLiveTest`, engine setting), lint 0 errors | **210 / 210** |
| `tools/e2e-35.mjs` (new; fake sharing dialog in headless Linux Chromium) | **27 / 27** |
| `tools/e2e-33.mjs`, `tools/e2e.mjs`, `tools/e2e-lang.mjs` | **69 / 69, 114 / 114, 20 / 20** |
| APK 3.5.0 / 30500, same debug certificate (apksigner) | built, **not installed on any device** |

## 3.4.0 — performance update (4 Dec 2026)

**Physical-device result reported by the owner (3.3.3, Samsung device, YouTube):** internal audio capture works; screen-sharing consent works; YouTube becomes quieter while Khmer speaks; translation accuracy good; spoken Khmer works. Problems: 2–4 s behind, robotic voice, voice too quiet at full volume. (The owner's report; not reproduced here.)

**3.4.0 itself: automated and simulated tests only. No phone, no real provider, no real sound. No latency, loudness or voice-quality figure has been measured.**

| Suite | What it covers | Result |
|---|---|---|
| Android JVM (new `Voice34Test`, `BridgeJsonTest`) | loudness normalisation; boost +3/+6/+9 dB; the limiter never lets a sample past the ceiling, also at 200 % volume + Maximum; no clicks; streaming in pieces gives identical audio; gradual gain on a first sentence; headphone cap; phone-voice WAV parsing and resampling; sentence tidy-up; less hurrying; per-sentence timings; diagnostics JSON without text or keys | **199 / 199 passed**; `lintDebug` no errors |
| Existing Android pipeline tests | order, exactly-once, skip, catch-up, offline, permissions, Live Media source — unchanged behaviour (expectations updated only for the 300 ms pause, the gentler speed-up and bridge version 3) | included above |
| App unit tests | new: live-media diagnostics formatting, no secrets | **274 / 274 passed** |
| `tools/e2e-33.mjs` (simulated Android bridge) | new: active voice shown with a warning for the phone voice; boost sent to the service; voice settings open without starting; Diagnostics rows and report | **69 / 69 passed** |
| `tools/e2e.mjs`, `tools/e2e-lang.mjs`, server tests | regression (server responses gained a timing field) | **114 / 114, 20 / 20, 122 / 122 passed** |
| APK | 3.4.0 / 30400, same debug certificate as 3.3.x (apksigner) | built, **not installed on any device** |

Never executed anywhere: the streamed Azure voice (`StartSpeakingSsml`/`AudioDataStream`), the phone voice through `synthesizeToFile`, the MEDIA usage on Samsung, real ducking with it, PHP 8.5 connection reuse. Owner's comparison test: `docs/PERFORMANCE_3.4.md` §6. Result: **pending**.

# Previous: 3.3.3


## 3.3.3 — Live Media internal audio (4 Dec 2026)

Found by the owner on a physical Samsung tablet: Live Media translated the microphone. No earlier test checked *which capture path* the Start button of the Live media section takes inside the Android app. Targeted tests only, as requested. **All simulated; no emulator, tablet or phone. Real capture of YouTube sound is unverified.**

| Suite | What it covers | Result |
|---|---|---|
| `tools/e2e-33.mjs` block 5 (headless Chromium, simulated Android bridge) | Live media opens the internal-audio screen without a source choice; Start calls `startMedia` with source `playback`; the page's microphone is not opened and the web engine does not start; status/subtitle from the service; Pause/Resume/Skip/Replay/Stop; a blocked source is explained with no microphone fallback; layout at tablet and split-screen sizes; the separate microphone mode still works | **61 / 61 passed** (12 new) |
| Android JVM/Robolectric | new: the real `MediaActivity` resets a saved microphone source, hides the source choice, never starts the service on the microphone; messages do not suggest the microphone source; bridge ignores `source: microphone` | **188 / 188 passed**; `lintDebug` no errors |
| App unit tests + typecheck | regression | **270 / 270 passed** |
| Not re-run for this change | `tools/e2e.mjs` (114), `tools/e2e-lang.mjs` (20), server tests (122): last run for 3.3.2, code they cover untouched | not run |
| APK | 3.3.3 / 30303, same debug certificate as 3.3.2 (verified with apksigner) | built, **not installed on any device** |

Owner's physical test: `docs/LIVE_MEDIA_INTERNAL_AUDIO.md`. Result: **pending**.

# Previous: 3.3.2


## 3.3.2 — Android permission hotfix (4 Dec 2026)

A blocking permission bug was found by the owner on a physical Samsung Galaxy Z Fold. The earlier automated tests could not find it: none of them exercised the Android permission life cycle (dialog, refusal, Settings, return), and the browser tests ran with the microphone pre-granted. 3.3.2 adds tests for exactly that. **They still run on simulated Android (Robolectric) and in headless Chromium with a simulated bridge; no emulator or phone was available here. The fix is not confirmed on Samsung.**

| Suite | What it covers | Result |
|---|---|---|
| Android JVM/Robolectric (`./gradlew testDebugUnitTest`) | new: the real `WebActivity` on simulated Android 14 — granted in the dialog, refused, permanently refused → allowed in Settings → return without restart, two requests at once, fold/unfold/rotate keeps the activity and WebView, activity recreated, camera only on demand, foreign origin refused, settings page, report keys; pure rules and queue tests | **186 / 186 passed**; `lintDebug` no errors |
| App unit tests (vitest) | new: error classification, exact problem per Android state, auto-start after Settings, no retry loop, setup microphone test results, report content | **270 / 270 passed** |
| `tools/e2e-33.mjs` | new block 4 with a simulated Android bridge: blocked microphone in setup and on Start, Open settings button, setup and other features not blocked, auto-start on the `permissions` event, "granted but cannot open" not called a permission problem, Diagnostics panel, Refresh, report without secrets, layout at Fold sizes 344×882 and 884×1104 | **49 / 49 passed** |
| `tools/e2e.mjs`, `tools/e2e-lang.mjs`, server tests | regression after the change to the start path | **114 / 114, 20 / 20, 122 / 122 passed** |
| APK | `release/khmer-live-android-debug.apk`, 3.3.2 / 30302, debug-signed | built, **not installed on any device** |

Owner's physical test: steps and expected results in `docs/ANDROID_PERMISSIONS_HOTFIX.md`. Result: **pending**.


# Previous: 3.3.1

## 3.3.1 — unified interface, targeted tests (4 Dec 2026)

The owner removed the separate Simple and Full modes. Only the affected parts were tested, as asked; the full browser suite (`tools/e2e.mjs`, 114 checks) and the Android tests were **not** re-run (Android is unchanged). All results are automated/simulated; nothing ran on a phone.

| Suite | What it covers | Result |
|---|---|---|
| App unit tests (vitest) | includes the new `store.test.ts`: a saved 3.3 Simple-mode setting is dropped on load while voice, partner language, unplug switch, speed and appearance are kept; new installs have no mode setting | **259 / 259 passed** |
| Typecheck (km/en string parity) | the removed mode strings are gone from both languages | **passed** |
| `tools/e2e-33.mjs` (rewritten blocks 1–2) | 5-step setup with no mode step; ends on the unified home with orb, Start, all six sections and four-tab navigation; no mode switch on home, Profile or Settings; an old Simple-mode user lands on the unified home with all settings kept; language switch top right; home at 360/390 px in km and en with nothing clipped; Start translates on home and keeps running when a section is opened; live media controls, unplug setting, Diagnostics (unchanged block 3) | **36 / 36 passed** |
| `tools/e2e-lang.mjs` | interface-language switch and layout | **20 / 20 passed** |

Screenshots: `docs/screenshots/3.3/331-unified-home.jpg`, `331-guided-setup-km.jpg`.


# Previous: 3.3.0

## 3.3 — targeted tests (4 Dec 2026)

As the owner asked, the 3.3 testing is targeted: new tests for what changed and a re-run of the existing suites. It was not a repeat of every older manual scenario. **Every result below is automated or simulated.** Nothing was run on a phone, an emulator, the real cPanel server, with real provider keys, with YouTube/TikTok/Netflix, with Bluetooth or wired headphones, or listened to by a person.

| Suite | What it is | Result |
|---|---|---|
| App unit tests (`app`, vitest) | engine client, queue, i18n parity, theme, diagnostics report; new `TranslatorClient 3.3` block (skip ahead, delay report, unplug → pause, unplug switch off, interruption pause/auto-resume, reconnect cap → offline pause) | **257 / 257 passed** |
| Engine / relay / PHP backend (`server-node`, vitest; PHP 8.3 on PATH) | new `session33.test.ts`: skip_all keeps subtitles and drops voice, an in-flight translation is not spoken after skip, delay reporting, repeat filter (and no filtering for recording-based recognition), bounded context, prompt rules, TS ⇄ PHP parity of `kl_bounded_context` and the system prompt | **122 / 122 passed** |
| Typecheck (`tsc --noEmit`, app) | includes km/en string parity | **passed** |
| Existing browser suite `tools/e2e.mjs` (Chromium + `php -S`, fake services) | the 3.0–3.2 regression checks; adjusted only so a fresh start goes Simple → Full before the Full-mode checks | **114 / 114 passed** |
| `tools/e2e-33.mjs` (new) | guided setup (steps, skip, no key field, mic test with fake device); Simple ⇄ Full mode (removed in 3.3.1) while a simulated translation runs (keeps running, nothing lost, choice persists, independent of interface language); media controls (speed, voice volume, delay chip, Skip notice), Settings pause-on-unplug and voice preview, Diagnostics live timings and copyable report; clipping/overlap checks at 360 and 390 px in km and en | **36 / 36 passed** |
| `tools/e2e-lang.mjs` | interface-language switch and layout (3.2), re-run | **20 / 20 passed** |
| Android JVM/Robolectric (`./gradlew test`) | new LagStatus, DropReport, SpeechDedupe, OutputPolicy, FocusPolicy, retry/error messages, IdlePolicy, VoicePreview, pipeline catch-up/hold, queue hold and real audio length, bridge `pauseOnUnplug` | **168 / 168 passed**, `lintDebug` passed |
| Android APK | `release/khmer-live-android-debug.apk`, versionCode 30300 / 3.3.0, debug-signed (not for the father; release signing per `docs/ANDROID_RELEASE.md`) | built, **not installed on any device** |

Screenshots of 3.3.0 showed the Simple/Full modes and were replaced in 3.3.1 by the unified-home and setup sheets; `km-light-4-media.jpg` and `media-live-km.png` still show the live media screen.

### Not tested — needs the real-device checklist (`docs/REAL_WORLD_TEST_PLAN.md`, rows 12–20)
- Real latency. The 1–2 s target is **not proven**; Diagnostics now measures recognition, translation, voice and total time per sentence on the real phone, so the first real session gives the numbers (`docs/PERFORMANCE.md` §3.3).
- Real translation quality of the new prompt rules (accents, repeats, dates, register) with Groq/Gemini.
- Khmer voice quality, male/female, speed and voice preview with real Azure Speech.
- Android: headphone/Bluetooth connect and disconnect, calls and other interruptions, audio focus per app, which apps allow capture (YouTube, TikTok, Facebook, browsers…), music filtering, the floating controller in Khmer, screen-off and battery on a Samsung phone.
- The web build cannot change the original video's volume; only Android ducks it through audio focus. Nothing claims full muting.
- iOS: still never compiled.


# Previous: 3.2.0

## 3.2 — targeted tests (4 Dec 2026)

All automated, all with simulated or fake services, in headless Chromium and the JVM. **No real phone, emulator, API key or server was used.**

| Suite | Result | Notes |
|---|---|---|
| App unit tests (`vitest`) | **250/250** | +8 `theme.test.ts`: default appearance, migration from older saved appearances, system light/dark, owner palette, every non-semantic colour grey, WCAG AA contrast |
| TypeScript (`tsc --noEmit`) | clean | |
| Server/PHP tests | **113/113** | unchanged code; run once during 3.2 |
| Browser e2e (`tools/e2e.mjs`) | **114/114** | full run during the redesign, **before** the last changes (language switch, home brand row, two-line button/row labels). Not re-run afterwards, on the owner's request to avoid another long regression |
| Interface language + layout (`tools/e2e-lang.mjs`) | **20/20** | Khmer default; switch on home → English instantly with no reload; no Khmer left on the English home; navigation follows; voice, partner language and direction unchanged after three switches; English kept after reload; Profile → Language and Profile → Settings in sync; no clipped text and no overlap in the home brand row at 360 and 390 px in both languages, Profile and Settings; no page errors |
| Android (`./gradlew test assembleDebug`) | **128/128**, APK built | 3.2.0 / 30200, debug-signed (cert SHA-256 05d3eef2…), after the domain and colour changes. The web app's new `uiLang` field needs no Kotlin change (already parsed by `BridgeJson`) |

Found and fixed by these targeted runs: the app name clipped at 360 px (brand mark now hidden below 380 px), "Test microphone and headphones" cut off in English (button and row titles may wrap to two lines), the "Automatic → Khmer" pills wrapping in English (now one row with the microphone button), the interface language never reaching the Android shell (now sent as `uiLang`), the Settings choice not exposed to assistive technology (`aria-pressed`).

Not tested: real devices, real providers, the Android floating controller's appearance (no emulator), iOS.


## 3.1 deployment preparation — targeted tests (4 Dec 2026)

| Test | Result |
|---|---|
| App unit tests, incl. new diagnostics runner and report (6: order, server-down skips the rest, simulated / Azure recognition, missing natural voice, error codes, report without secrets) | 242 / 242 pass |
| Server tests, incl. new download page (5: syntax, unpublished, verified with no secret leaked, hash mismatch hides the button, path traversal refused) | 113 / 113 pass |
| Browser checks, incl. new: Diagnostics opens from Profile and makes no calls in the preview; `/download/` ships in the package, offers nothing while unpublished, `noindex` | 112 / 112 pass |
| Type check (app) | clean |
| Android | unchanged; not rebuilt or re-run |
| **Real server, real keys, phone, headphones** | **No.** Run `GO_LIVE.md` Part 7 and `REAL_WORLD_TEST_PLAN.md` |

## 3.1 (streamlining) — targeted regression

As the owner asked, 3.1 did not repeat the full simulated test campaign. It ran the suites touched by the change plus a release smoke test.

| Test | Result |
|---|---|
| App unit tests (`app/`), incl. new language-assistant client (3) and translation voice commands (1) | 236 / 236 pass |
| Server tests (`server-node/test`), incl. new: language mode default, archived modes refused with nothing sent, every language task's instruction, FREE never paid (3) | 108 / 108 pass |
| Browser checks (built package + preview), incl. new: six translation sections, no calendar/briefing/assistant tiles, secondary tiles open history/settings/library/language assistant, language assistant answer marked SIMULATED, Send to PDF Meeting Assistant present, no action-items template | 110 / 110 pass |
| Type check (app) | clean |
| Android `assembleDebug` (versionCode 30100) | builds. **Android unit tests not re-run** (Kotlin code unchanged except the version number and one comment; last run: 128 / 128 for 3.0) |
| iOS | version number only; not compiled (no Mac) |
| Real API, emulator, phone, iPhone, headphones | **No**. See `VOICE_PIPELINE_KEYS.md` for what is compiled vs tested and which keys are needed |

The archived 3.0 tests (calendar, briefing, meeting-memory assistant) still run and pass. Their code is kept behind `app/src/features.ts` and `'legacy_assistant'`.

---

# 3.0.0 report

## Summary

| Kind of test | Done? | Result |
|---|---|---|
| **Automated** app unit tests (`app/`: engine, docs incl. PDF/templates, library, sync client, translators, assistant/briefing/calendar, voice commands) | Yes | 232 / 232 pass |
| **Automated** server tests (`server-node/test`: engine, relay, PHP backend incl. vision/text/assistant/sync/devices/update endpoints; MariaDB 10.11 throwaway database) | Yes | 105 / 105 pass |
| **Automated** browser tests of the built package and the preview (headless Chromium, fake microphone, real PHP 8.3 with fake providers) | Yes | 108 / 108 pass |
| **Automated** Android tests (110 JVM incl. 5 against the real PHP backend, 18 Robolectric) | Yes | 128 / 128 pass, lint 0 errors |
| Android **build** (debug APK, versionCode 30000) | Yes | builds; release build needs the owner's key |
| **Automated** iOS core tests (Swift Foundation-only code, Linux Swift 6.2 toolchain — *not iOS*) | Yes | 39 / 39 pass |
| iOS app **compiled by Xcode** | **No** — no Mac; GitHub Actions workflow written, never run | — |
| Android app **run** on an emulator or a phone | **No** — no virtualisation (no /dev/kvm) | — |
| **Real API** tests (Groq, Gemini, Azure, vision models, …) | **No** — no API key | — |
| **Physical device** tests (Samsung, iPhone, iPad, headphones) | **No** | — |
| The real `.htaccess` on the host; MySQL on GoDaddy | **No** | — |
| Generated Word/PDF in Microsoft Word, Acrobat, pdf.js, phones | **No** (validated with python-docx, ISO validator, LibreOffice, poppler, PDFium) | — |
| Latency, accuracy, voice quality, battery, data | **No** | — |

All automated tests use **simulated or fake services**. They prove the logic, the money and privacy rules and the layout — not real-world behaviour. Visual review: every screen was rendered in Chromium (phone size) in the four appearances and looked at (`docs/screenshots/`).

### What the 3.0 browser checks add (19 new)
Welcome screen; home heading, six features, orb and one Start button; floating navigation; Start translating on the home screen (SIMULATED); Activity, Library (search, recycle bin), Profile; four appearances and their persistence (Titanium); security page; terminology dictionary; travel phrase (marked SIMULATED); face-to-face split screen; voice command asks before stopping; assistant, camera, text, audio, screenshot, calendar and briefing screens open without errors; delete → recycle bin → delete for good.

### 3.0 server tests (by area)
Vision/text (13): image format/size/magic bytes, never stored, FREE never paid, confidential approved-only, answer reduced to a fixed shape. Assistant (9): citations validated, unknown fields dropped, memory mode without snippets makes no call, refusal paths. Accounts/sync/update (15): no-database mode unchanged, installer refusals, device revocation, account isolation, conflicts never overwrite, quotas, database outage keeps translation working, update manifest URL validation.

### Fixed during 3.0 testing
- Recycle-bin buttons could not be pressed (nested inside a disabled row) — found by e2e.
- `.htaccess` Permissions-Policy blocked the camera (`camera=()`) — would have broken camera translation on the host; now `camera=(self)`. Not covered by e2e (the PHP test server ignores `.htaccess`).
- Android: a sentence translated just before Skip could still be spoken; update manifest `minSdk: 0` was rejected.
- Sync: two edits in the same millisecond could look identical (content now compared).
- iOS proof of concept used macOS-only ScreenCaptureKit properties.

---

*The sections below are the 2.0 report, kept for reference; every 2.0 test still runs in the suites above (some adapted to the new navigation, none removed or weakened).*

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
