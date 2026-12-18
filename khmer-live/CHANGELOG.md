# Changelog — Khmer Live

## 4.2.0 — 2026-12-18 (Smart Voice Manager; automated tests with fake servers and a simulated bridge only — NOT tested on any device or against real Azure/Google; NOT deployed)

**New APK 4.2.0 / 42000** (same application ID, same signature, same 14 permissions; updates 4.1.1 in place; bridge 9) **and new website ZIP**. The request named an existing "4.2.0 Endurance Update"; none existed, so 4.2.0 is built on 4.1.1. Report: `docs/RELEASE_4.2.md`. Owner's checklist: `docs/ACCEPTANCE_CHECKLIST_4.2.md`.

- **Voice order Azure → Gemini voice → phone voice**, switched automatically per sentence (`core/voiceRouter.ts` = `core/VoiceRouter.kt`, shared vectors `docs/voice-router-vectors.json`). Each provider is ready / resting (≥ 1 min) / limited / exhausted (until its reset) / off. There is at most one attempt per provider per sentence and no polling. A switch gives one notice, keeps the male/female choice, and never restarts Live Media or asks consent again.
- **Several Azure resources** (`azure_resources` in `config.php`, `_voice.php`):
  - priority order and up to 3 tries per token;
  - auth, rate, quota and error are told apart;
  - the phone reports Microsoft's refusals (`azureRefused`) and asks for another resource (`avoid`);
  - allowances are counted per quota group (the same key, or KEY 1 + KEY 2, = one), and a possible sharing is flagged `sharedSuspect`;
  - S0 is never used in free mode.

  Guide: `docs/AZURE_RESOURCES_4.2.md`.
- **Gemini voice** (`api/voice.php`): `gemini-3.8-flash-tts` and `gemini-3.8-flash-lite-tts`, as listed in Google's guide with Khmer support. Free tier only (reuses Gemini Live's key and billing confirmation), Live media and previews only, never confidential. Off by default. Never run against Google.
- **Settings → Voice → Compare voices**:
  - eight Khmer sample sentences in every available voice;
  - shows the voice that really spoke;
  - Gemini male/female choice and the voice order;
  - bridge 9 `previewVoice` in the app.
- **AI Usage → Voice:**
  - active voice, Azure resources, Gemini state, characters per provider, switches;
  - capacity: hours left, and what 150–180 h would need, labelled measured / estimate / assumed.

  Report: `docs/VOICE_CAPACITY_4.2.md`.
- **Efficiency:**
  - in-memory audio cache (≤ 40 sentences / 8 MB) for repeats and replay;
  - the same sentence is never made twice in parallel;
  - no voice for music or symbol-only text;
  - voice characters are counted only when synthesised.
- **No offline Khmer voice shipped.** Zio, Khmer VITS and Meta MMS were measured on a server CPU (automatic recognition error, speed, size, licences): `docs/VOICE_QUALITY_4.2.md`, `tools/voice-eval/`, samples in `docs/voice-samples-4.2/`.
- Tests:
  - Android 344 (+24);
  - website vitest 440 (+42);
  - server 175 (+18);
  - new `tools/e2e-42.mjs` with 65 checks;
  - all earlier e2e suites pass.
- Rollback checkpoint: `release/rollback-4.1.1/`.

## 4.1.1 — 2026-12-18 (connection and Live Media reliability; automated tests with scripted servers, fake networks and a fake clock only — NOT tested on any device, emulator or real provider; NOT deployed)

**New APK 4.1.1 / 41001** (same application ID, same signature, same 14 permissions; updates 4.1.0 in place) **and new website ZIP**. Bridge 8 and protocol 8 are unchanged. Report with root causes and rollback: `docs/RELEASE_4.1.1.md`. Owner's checklist: `docs/ACCEPTANCE_CHECKLIST_4.1.1.md`.

- **The false "No internet" is fixed at its cause.** Android reported every failed recognition request as "offline": a provider 5xx, a server 502, a timeout, or an answer that was not JSON. Each failure now gets one cause, the same on Android (`core/NetCause.kt`) and on the website (`core/netCause.ts`):
  - **offline**: only when Android has no validated network **and** the server's `ping.php` does not answer (website: the browser says offline);
  - **unreachable**: the network is there but the server was not reached;
  - **server** or **provider** trouble;
  - **rate limit**.
  Only *quota*, *auth*, *not approved* and *config* end a session. There are new km/en messages for each cause.
- **Live Media no longer stops by itself:**
  - the 5-minute start give-up is gone;
  - the 2-hour silence stop is gone; after 15 minutes of silence the app waits in low power and wakes at the first sound;
  - a short provider outage (`provider_unavailable` with a time) no longer ends a session;
  - a network change (Wi-Fi ↔ mobile) retries at once;
  - Retry-After is honoured from the header or the body;
  - the wake lock is renewed hourly.
  Capture consent is never bypassed and the app never switches to the microphone.
- **Server:**
  - a brief cool-down after a provider error is no longer answered with 402 "free allowance used up". `kl_candidates` separates quota (402), brief limits (429 `busy`) and provider faults (new 503 `provider_unavailable` with Retry-After);
  - `session.php` passes these through;
  - `transcribe.php` adds a cause and Retry-After;
  - `session.php` renews a device token that expires within 30 days.
- **Natural voice:** a network failure now rests the Azure voice for one minute instead of retiring it for the session.
- **Gemini Live:** no answer from our server is "unreachable" (or offline only without a network) and is not counted as a Gemini failure. A token 429 waits as asked.
- **Website Live media (tv mode) never pauses by itself.** Back-off ≤ 30 s, and it retries at once when the browser comes back online or the page becomes visible. "Server not found" appears only for an address that is not a Khmer Live server.
- **Diagnostics → Connection and continuity** (website and app):
  - network type and validation, whether the server was reached and the ping time;
  - providers, last translation, last error with its cause, counts of attempts, interruptions and recoveries;
  - foreground service, consent, low-power state, battery restrictions;
  - an interruption log kept across restarts (≤ 40 entries);
  - Copy and Share.
  No token, key, URL, transcript or translation is ever included.
- **Tests:** Android 320 (16 new), app 398 (25 new), server 157 (8 new), including the six-second regression, 401/402/429/500/503, Wi-Fi drop and return, cause changes, and 4 simulated hours of repeated interruptions. All are simulated (see the report).
- Rollback checkpoint: `release/rollback-4.1.0/` (commit `b7040b3`).

## 4.1.0 — 2026-12-11 (Prism Liquid Glass and motion overhaul; automated tests with simulated engines, fake microphone/camera and fake PiP only — NOT tested on any device or with a real provider; NOT deployed, waiting for the owner's visual review)

**New APK 4.1.0 / 41000 (same application ID and signature, same 14 permissions, updates 4.0.0 in place) and new website ZIP** (bridge 8 and protocol 8 unchanged; a 4.0.0 APK also works with the 4.1 website). Release report and rollback: `docs/RELEASE_4.1.md`; design: `docs/DESIGN_SYSTEM_4.1.md`; measurements: `docs/PERFORMANCE_4.1.md`; device checklist: `docs/ACCEPTANCE_CHECKLIST_4.1.md`.

- **Prism Liquid Glass** replaces Monochrome Glass:
  - Frost White / Midnight with Electric Blue, Aqua and Violet; light and dark designed separately; frosted glass, soft light, blue → violet actions.
  - AA contrast and "no pink" are enforced by tests.
  - Monochrome users move to Prism once; Monochrome and the 3.0 designs stay under *Other designs*.
- **Liquid-glass orb** showing only real states and levels:
  - listening follows the microphone;
  - speaking follows the translated voice (passive meter);
  - also translating, reconnecting (amber), waiting, paused and error.
  - Android native capture shows the state only, with no fake level.
  - Profile → Appearance shows every state as a labelled demonstration.
- **Waveforms** use real levels only, are calm in silence, and show a distinct processing sign.
- **New home:**
  - interpreter stage with ONE Start button;
  - **quick text box** (type or paste → opens the text translator with that text and pair; sends nothing itself);
  - Live media first and largest; bento of the six sections; six secondary tiles; wide layout on tablets and desktop.
- **Floating glass navigation** with a gliding indicator; side rail on landscape screens ≥ 900 px.
- **Every screen restyled:** text (animated swap, source badges), conversation (orb dock), Live media (session time), camera (viewfinder and scan line as page layers, rimmed overlays), library, offline, profile, sign-in/onboarding (animated background, shake on a wrong code).
- **Android:** Live media, capture guidance, floating controller, floating subtitles (opacity, compact/expanded, fade), voice settings and update screen restyled natively; capture untouched.
- **Desktop mini window** in Prism style; timing unchanged.
- **Motion system:**
  - transform/opacity only; CSS loops; nothing loops when idle (except the orb's slow breathing) or hidden;
  - reduced motion respected;
  - new **Reduced effects** setting, automatic on weak devices.
- **Accessibility:** tabs, switches and expanders now announce their state on the website (found by the new tests); "Khmer Live" no longer clipped at 360/390 px; no page spill during page transitions.
- **Measured against 4.0.0 in Chromium (not a phone):**
  - opening screens is as fast as 4.0 (a 2–3× slowdown in the first build was found and fixed);
  - the idle home costs the same;
  - a live session uses ≈ 20 % more main-thread time for the real-level orb (≈ 8 % with Reduced effects; JavaScript equal to 4.0);
  - +42 KB code. Battery not measured.
- Nothing removed, nothing paid, no new permission, no server change.
- **Tests:** app 373 (9 new), server/PHP 149, Android 304 (31 new), new `tools/e2e-41.mjs` 66; regression `e2e.mjs` 115, `e2e-33.mjs` 79, `e2e-35.mjs` 47, `e2e-lang.mjs` 20, `e2e-37.mjs` 25, `e2e-38.mjs` 36, `e2e-39.mjs` 41, `e2e-40.mjs` 32. **All automated/simulated.**

## 4.0.0 — 2026-12-11 (complete translation experience, offline feasibility, final optimisation; automated tests with simulated engines, fake services and Chromium offline emulation only — NOT tested with a real provider or on any device)

**New APK 4.0.0 / 40000 (same application ID and signature, updates 3.9.0 in place; 4.6 MB smaller) and new website ZIP; install both** (bridge 8 and protocol 8 unchanged, so a 3.9.0 APK also works with the 4.0 website). Release report, rollback and limitations: `docs/RELEASE_4.0.md`; offline feasibility, performance, privacy/security, free tier, feature coverage and the whole-app device checklist: the other `docs/*_4.0.md` files.

- **Text translation without internet:** answers from what is already on the device — a translation you saved or a travel phrase (**Saved phrase**), or an earlier online answer for exactly the same text (**Cached translation**, kept only when translation history is on, never for confidential texts, encrypted, never synchronised). Every result is labelled (**Online AI** / Cached translation / Saved phrase). A new text is never invented offline: it waits and is translated once, by itself, when the internet returns.
- **Offline languages** (Profile, and from Text translation): online/offline status, saved phrases, cached translations with size and Delete, camera reading on the phone, device voice, optional downloads (size, progress, installed, storage, delete), the seven priority languages with their real offline status, and why there is no offline Khmer translation.
- **Offline Khmer translation models:** NLLB-200, M2M-100, OPUS-MT, MADLAD-400 and community models investigated — **not included** (630–900 MB or more, non-commercial or weak for Khmer by their authors' figures; our own quality measurement could not run because the model download was refused in this session — the harness is in `tools/offline-mt/`). Online translation retained.
- **Offline Khmer/Thai text reading (Tesseract):** measured on 5 850 synthetic camera-like images — good on clean print and cropped lines after preprocessing, weak on whole photos, prices (៛) and Thai numbers; real photos could not be tested → **not offered yet** (proposed as an experimental pack once real photos are measured). Google ML Kit camera reading unchanged.
- **Text translation is quicker to use:** the result sits right under the text; style, translate-while-typing, explanation and confidential are folded into one "Options" row with a summary.
- **Accuracy:** a name already translated in the session keeps the same Khmer spelling; film dialogue uses natural Khmer forms of address (TS and PHP prompts identical). No extra request.
- **Performance:** website compression (app code ≈ 2.0 MB → ≈ 0.58 MB on the wire where the host supports it); APK without the unused wake-word libraries (−4.6 MB); startup, navigation and a 5-minute live session measured — no regression, no memory growth.
- **Live Media:** every capability of 3.4–3.9 kept; remaining delay audited (`docs/PERFORMANCE_4.0.md` §4); no change to the live path without real-provider measurement.
- Home "type to translate" bar **proposed only** (`docs/proposals/home-quick-text-4.0.png`); the approved home is unchanged.
- Tests: app 364 (9 new), server/PHP 149, Android 273, new `tools/e2e-40.mjs` 32; regression `e2e.mjs` 114, `e2e-33.mjs` 79, `e2e-35.mjs` 47, `e2e-lang.mjs` 20, `e2e-37.mjs` 25, `e2e-38.mjs` 36, `e2e-39.mjs` 41. **All automated/simulated.**

## 3.9.0 — 2026-12-11 (advanced Live Media and Smart Dubbing 2.0; automated tests with a simulated Android bridge, a fake sharing dialog, a fake PiP window and fake services only — NOT tested with a real provider or on any device)

**New APK 3.9.0 / 30900 (same application ID and signature, updates 3.8.0 in place) and new website ZIP; install both** (bridge 8 and protocol 8; an older APK keeps working, the 3.9 options are hidden). Audit, results, device checklist, rollback and limitations: `docs/RELEASE_3.9.md`; separation and speed measurements: `docs/PERFORMANCE_FEASIBILITY_3.9.md`.

- **Output choice in Live media:** voice + subtitles (default), voice only, subtitles only. Subtitles only with Standard sends **no** voice request (saves the voice allowance); with Gemini Live the voice is muted and the app says nothing is saved.
- **Floating Khmer subtitles over other apps (Android, optional, off by default):** uses the overlay permission the floating controller already had (asked only on Android's settings page); size S/M/L/XL, opacity, dark/light/no background, drag to move, double-tap compact/expanded, original + Khmer, hide/show from the controller; Khmer line breaking never splits a vowel sign; shown with the voice and held long enough to read. Desktop mini window (Chrome/Edge PiP): original line and A−/A+ text size.
- **Session transcript:** original + Khmer, search, copy one line, replay one line's voice, mark and save selected lines to the encrypted library, export. Memory only, no audio, cleared at the next session.
- **Smart Dubbing 2.0:** a recording is cut at a clear speaker change (max 6 per minute) so each speaker keeps their own voice; loud/quiet speech gets a slightly stronger/softer delivery; male and female Khmer voices levelled separately. Still exactly two Khmer voices; Gemini Automatic/Original unchanged; nothing paid, no voiceprints.
- **Dialogue vs music:** free local separation measured (DTLN, HPSS, MDX models) — not enabled; Android cannot change another app's sound; ducking kept.
- Speed/continuity: 3.6.1 behaviour unchanged; no new minimum-length shortening. No new permission, nothing paid.
- Tests: app 355 (14 new), server/PHP 149, Android 273 (20 new), new `tools/e2e-39.mjs` 41; regression `e2e.mjs` 114, `e2e-33.mjs` 79, `e2e-35.mjs` 47, `e2e-lang.mjs` 20, `e2e-37.mjs` 24, `e2e-38.mjs` 36. **All automated/simulated.**

## 3.8.0 — 2026-12-11 (camera translation, image translation, Translate Anywhere; automated tests with a fake camera, a simulated Android bridge and fake services only — NOT tested with a real provider, real ML Kit or on any device)

**New APK 3.8.0 / 30800 (same application ID and signature, updates 3.7.0 in place) and new website ZIP; install both.** Audit, Khmer OCR feasibility, free-tier and privacy check, results, device checklist, rollback and limitations: `docs/RELEASE_3.8.md`.

- **Camera (Android app):** text is read **on the phone** with Google ML Kit (free, no picture sent; Latin, Chinese, Japanese, Korean, Devanagari; models from Google Play services). Live mode reads about every 0.9 s and sends only **new, stable** text as plain text (one `text.php` `segments` request, max 8/min, one at a time); **Khmer translations are drawn over the text** on the live preview and on photos; tap one to hear it; *Show the original on the picture*; **Read the original**.
- **Freeze-frame** keeps the overlays already translated, with no new request. Segment cache: the same text is never translated twice in a session; request counter shown.
- **Photos and screenshots:** the same on-device path; when the phone reads nothing → the server's AI with a notice; *Other languages (AI)* for Khmer, Thai, Cyrillic, Arabic … (positions approximate). Crop keeps overlays aligned. Website: unchanged picture path, now with approximate overlays.
- **Translate Anywhere:** "Translate with Khmer Live" in Android's text-selection menu (`ACTION_PROCESS_TEXT`); app shortcut "Translate copied text" (clipboard read once, on that tap only). Share → Khmer Live unchanged.
- **Khmer OCR:** investigated, not built (ML Kit has no Khmer; Tesseract `khm` is a candidate whose quality is unmeasured) — see the release doc §2.
- Server: `vision.php` blocks gain `box` and `tr`; `text.php` `segments` mode (FREE/paid/confidential rules as everywhere). Bridge 7 (`ocrImage` → `ocr` event); protocol unchanged (7). No new permission, nothing paid.
- Repository: six Robolectric test files under `…/khmerlive/android/` had been hidden by the root `.gitignore`; re-included and committed.
- Tests: app 341 (7 new), server/PHP 149 (3 new), Android 253 (7 new), new `tools/e2e-38.mjs` 36; regression `e2e.mjs` 114, `e2e-33.mjs` 79, `e2e-35.mjs` 47, `e2e-lang.mjs` 20, `e2e-37.mjs` 24. **All automated/simulated.**

## 3.7.0 — 2026-12-11 (translation intelligence, text translation, personal dictionary; automated tests with simulated/fake services only — NOT tested with a real provider or on any device)

**New APK 3.7.0 / 30700 (same application ID and signature, updates 3.6.1 in place) and new website ZIP; install both.** Audit, details, free-tier and privacy check, results, device checklist, rollback and limitations: `docs/RELEASE_3.7.md`. The 3.8–4.0 roadmap: `docs/ROADMAP_3.8-4.0.md`.

- **Translation styles:** Natural (default; follows the speaker's level, never makes films or chats formal), Formal, Casual, Literal — in Settings and Text translation. New prompt rules for idioms, slang, jokes, emotion, technical terms and numbers/dates/currencies/units (never converted); TS and PHP prompts identical.
- **Personal dictionary:** edit and search; only the terms that appear in a sentence are sent (fewer tokens, room for 500 terms); **now also used by Android native Live Media**, together with the chosen style.
- **Text translation:** searchable language list with recent languages, 26 languages (7 new), translate while typing (1.2 s pause; switch in the screen), in-memory cache, alternatives and alternative meanings for short phrases, romanisation for zh/yue/ja/ko/ru/uk/th/ar/hi/bn (not Khmer), read the original aloud — all in one request.
- **Conversation:** audited; it already had auto direction, Khmer + partner recognition, face to face, hands-free playback and the feedback guard; unchanged apart from the styles and the dictionary.
- Protocol 7 (`Register` gains `casual`, `literal`); bridge stays 6 (`setMediaOptions` accepts `register`, `glossary`). No new permission, no new provider, nothing paid.
- Tests: app 334 (11 new), server/PHP 146 (3 new, 1 updated), Android 246 (7 new), new `tools/e2e-37.mjs`, regression suites in `docs/RELEASE_3.7.md` §4. **All automated/simulated.**

## 3.6.1 — 2026-12-10 (continuous Live Media reliability hotfix; simulated tests only — NOT tested on a real provider, a real Gemini connection or any device)

**New APK 3.6.1 / 30601 (same application ID and signature, updates in place) and new website ZIP; install both — the server change is part of the fix.** Root cause, changes, the 120-minute question, device guidance, results and the physical checklist: `docs/LIVE_MEDIA_CONTINUITY_3.6.1.md`.

- **Root cause of "Live Media stops after about five minutes" (from the code, not confirmed on the phone):** a free provider's *per-minute* limit made the server answer 402 `free_exhausted` (as if the daily allowance were gone), Google's `retryDelay` was ignored and escalated to a next-day block, and the app ended the whole session on any 402.
- **Server:** a short block answers 429 `rate_limited` + `Retry-After`; Google's `retryDelay` honoured; next-day block only on a real daily quota; cooldowns capped at 10 minutes. The daily allowance used up still stops with its reset time; nothing paid is tried.
- **Android and web engines:** temporary refusals are waited out and translation resumes by itself (status "Waiting"); no network = "No internet", retried without end; no stop after 6 failed recordings (web).
- **Gemini Live:** failures counted afresh after a stable connection; no network never ends it; GoAway / time limit → new session with a fresh single-use token; refused resumption → new session; idle close after silence → dormant, reopened by sound; Gemini unreachable while online → Standard with notice (unchanged).
- **Android:** silence stop 15 min → 2 h; partial wake lock (+ Wi-Fi lock on Android ≤ 13) for the session; Android 15+ screen lock ends sharing → clear message + **Continue** (Android's own consent dialog again); floating controller keeps the screen on on Android 15+; honest statuses (Translating, Listening, Reconnecting, No internet, Waiting, Resumed, Switched to Standard, Free allowance used up, Screen-sharing permission required, Stopped); Diagnostics: session length, interruptions, recoveries, last events, why the last session ended (kept across restarts). New install-time permission `ACCESS_NETWORK_STATE`.
- Protocol 6 (`rate_limited`, `reconnecting` notices). Bridge stays 6 (`mediaStatus` gains optional `state`, `until`, `endReason`).
- Unchanged: Smart Dubbing, both engines, boost/limiter, ducking, internal capture, Windows capture, Bluetooth, floating controls, km/en, settings, spending safeguards (the 120-min Gemini cap is this server's own setting and stays).
- Tests: Android 239 (14 new, incl. a simulated 4-hour session and the five-minute regression), app 323 (8 new), server/PHP 143 (6 new), `tools/e2e-33.mjs` 78 (1 new), `tools/e2e.mjs` 114, `tools/e2e-35.mjs` 47, `tools/e2e-lang.mjs` 20. **All simulated.**

## 3.6.0 — 2026-12-07 (Smart Dubbing and voice matching; simulated and synthetic-speech tests only — NOT tested on a real film, a real provider or any device)

**New APK 3.6.0 / 30600 (same application ID and signature, updates in place) and new website ZIP; install both. Contains 3.5.0–3.5.2.** Full description, limits, results, free-tier check, device checklist and rollback: `docs/SMART_DUBBING.md`.

- **Voice Matching** (Live media, Settings → Voice, the Android Live media screen and Android voice settings; one saved choice; Khmer and English): **Automatic — Smart Dubbing**, **Original Voice Style** (Gemini Live), **Male Voice**, **Female Voice**. **The default is unchanged** (the fixed voice already saved); Smart Dubbing becomes the default only after the owner has verified it.
- **Standard engine, Smart Dubbing:** the pitch of each recording already sent to recognition is measured on the device (no new request, nothing sent, nothing stored); a low-pitched speaker gets `km-KH-PisethNeural`, a high-pitched one `km-KH-SreymomNeural`. Each distinguishable speaker keeps a voice during the session (temporary numbers only); music, tones, noise, whispering and overlapping voices never change the voice; a weak hint must be heard twice; when unsure the current voice is held, then the saved fixed voice is used and reported as the fallback. Only two Khmer voices exist: a second speaker of the same kind is the same voice with a ±6 % pitch change, never presented as another voice. It describes the sound of a voice, never a person's gender or identity.
- **Gemini Live:** Automatic / Original ask for no preset voice, so Google's model imitates each speaker itself (documented behaviour; **untested in Khmer**); Male / Female use the owner's `live.voice_male` / `live.voice_female` presets (empty by default: Google gives its presets no gender labels); `live.voice_matching => false` turns it off. Still public media only, single-use token, free-tier gates.
- **Diagnostics:** voice matching mode, whether automatic matching is really active (or why not), current Khmer voice, temporary speaker number, number of distinguishable speakers, pitch confidence (pitch evidence, not a probability), voice changes, speaker-analysis time. Nothing is reported when nothing was measured.
- **`api/check.php`** lists the Khmer voices your Azure key really offers (free listing call).
- Limits: one voice per recording (a man and a woman inside the same few seconds get one voice); the phone's or browser's own Khmer voice is a single voice, so matching is reported as not active there; Live media only, never meetings or conversations.
- Protocol 5 (message `dub`), Android bridge 6 (`voiceMatch`, `dub*` diagnostics). Unchanged: capture, consent, background translation, ducking, boost and limiter, Bluetooth, floating controls, Windows computer sound, sign-in, documents, free-only operation.
- Tests: Android 225 (11 new), app 315 (11 new), server/PHP 137 (8 new, 2 of them on eSpeak synthetic speech in zh/en/fr/ko), `tools/e2e-35.mjs` 47 (8 new), `tools/e2e-33.mjs` 77 (2 new), `tools/e2e.mjs` 114, `tools/e2e-lang.mjs` 20. **All simulated.**

## 3.5.2 — 2026-12-05 (hotfix: Android Live Media on non-Samsung phones; NOT confirmed on the Xiaomi or any device)

**New APK 3.5.2 / 30502 (same application ID and signature, updates in place) and new website ZIP; install both. Contains 3.5.0 and 3.5.1** (never deployed). Investigation, evidence, instructions and the device tests still owed: `docs/ANDROID_COMPAT_3.5.2.md`.

- **Root cause of the report (from the screenshot and the code, not confirmed on the phone):** the Xiaomi was showing the *website* placed on the home screen from a browser (same name and icon), not the APK. The website has no native bridge, so no screen-sharing dialog and only the microphone. Not a 3.5.x regression; no manufacturer check exists in the app; no evidence of a Xiaomi restriction.
- **The website on an Android phone now says so**: a prominent Khmer/English notice on Live media ("this is the website, not the Android app", microphone only here) with a button to the APK download page, also while a microphone session runs. No silent microphone interface.
- **The APK no longer hands the user to the external browser silently** when its page is redirected to another address; it stays and names the address.
- **Native screen explains itself**: bridge refusing the page, Android older than 10, screen-sharing refused or ended, and background instructions for this phone's system (Xiaomi/Redmi/POCO, OPPO/realme/OnePlus, vivo/iQOO, Huawei/Honor, Tecno/Infinix) with a button to Android's battery settings. The maker only selects the instructions; it never gates a feature.
- **Diagnostics → Device and app** (and in the report): running as app or website, manufacturer and model, Android version, installed APK version, website version, bridge, WebView, internal-capture support, screen-sharing permission, background service, battery/background restrictions, reason native Live Media is unavailable. Bridge version 5 (`deviceStatus`, settings page `battery`).
- Unchanged: engines, capture, consent, background translation, ducking, voice boost and limiter, Bluetooth, floating controls, Windows computer sound, sign-in, documents, preferences, free-only operation.
- Tests: Android 214 (4 new), app 304 (4 new), `tools/e2e-35.mjs` 39 (6 new), `tools/e2e-33.mjs` 75 (4 new), `tools/e2e.mjs` 114 (1 updated), `tools/e2e-lang.mjs` 20, server/PHP 129. **All simulated: no Xiaomi, OPPO, vivo, Pixel or Samsung was used.**

## 3.5.1 — 2026-12-04 (one voice boost for the whole app; NOT yet heard on a device)

**New APK 3.5.1 / 30501 (same signature, updates in place) and new website ZIP; install both. Contains everything of 3.5.0** (which was never deployed). Details and limits: `docs/RELEASE_3.5.md` section 10.

- **One saved setting "Translated voice boost": Normal, +3 dB, +6 dB, +9 dB**, in Settings → Voice, on the Live media screen and on the Android internal-audio screen. All three write the same setting; a choice made earlier in the Android app (3.4) or on its voice-settings screen is taken over.
- **The 3.4 loudness stage now covers every mode.** New `app/src/audio/loudness.ts` (same algorithm as the Android `VoiceLeveler`): loudness normalisation, volume, boost and a look-ahead peak limiter for every voice the web engine plays itself — two-way conversations, meetings, replay, Live media on the website, read-aloud, saved documents, travel phrases, voice previews — with Azure voices and with Gemini Live. Before 3.5.1 these had only a plain volume (which could clip above 100 %).
- Read-aloud and saved-document playback now go through Web Audio so the same stage applies; if a browser cannot, the plain audio player is used with volume only, and Diagnostics says so.
- Kept: +9 dB is held at +6 dB on headphones; Android media-channel playback, normalisation, limiter and ducking unchanged. Gemini Live on Android already used the same player; on the website it now gets the same stage.
- **Honest limits**: a voice the device speaks by itself (browser `speechSynthesis`; on Android the rare direct fallback of the phone engine) cannot be amplified, normalised or limited by the app — its volume can only be lowered. The app never reports a boost for it: the picker shows a warning, Diagnostics shows "NOT boosted", and the Android service now reports 0 dB for that path. On the website, headphones are only known when the browser reveals them or the user sets the output, so the +6 dB headphone limit cannot be guaranteed there.
- Diagnostics → Translation engine: "Translated voice boost" and "Last sentence was played by" (what was really applied).
- Tests: app 300 (8 new, `audio/loudness.test.ts`), `tools/e2e-35.mjs` 33 (6 new), `tools/e2e-33.mjs` 71 (2 new, 1 updated), `tools/e2e.mjs` 114, `tools/e2e-lang.mjs` 20, server/PHP 129, Android 210. **All simulated: no loudness was measured or heard on any device.**

## 3.5.0 — 2026-12-04 (two engines + Windows computer sound; NOT yet tested with a real key, phone or Windows PC)

**New APK 3.5.0 / 30500 (same signature, updates in place) and new website ZIP; install both.** Reports, setup, checklist and rollback: `docs/RELEASE_3.5.md`, `docs/GEMINI_LIVE_SETUP.md`.

- **Two engines in Live Media**: *Standard (Reliable)* = the 3.4 engine, unchanged and still the default; *Gemini Live (Experimental)* = Google's speech-to-speech model `gemini-4-live-translate`, streamed directly from the phone/browser with a single-use short-lived token minted by the server (`api/live_token.php`). The permanent key never leaves `config.php`.
- **Strictly free**: Gemini Live is OFF unless `gemini_live.enabled`, a key, AND the owner's confirmation `billing_disabled => true` (the server cannot see Google's billing state and never assumes it). Own daily cap (120 min), Google's quota refusal → 15-minute cool-down → visible notice → Standard. Nothing paid is ever selected.
- **Public media only**: refused by the server and the app for meetings, conversations and confidential sessions.
- **Fallback without duplicates**: three failed connections, a quota refusal or "not set up" → notice, Standard continues; subtitle numbers never collide, sound is never sent twice, late messages from the stopped engine are dropped. Reconnection every ~10 minutes at a quiet moment with buffered sound; session resumption requested and dropped by itself if Google rejects it.
- **Windows / desktop Chrome and Edge, nothing to install**: Live Media → *Computer* (whole-system sound through the browser's sharing dialog) or *One tab*. Audio only (the video track is stopped at once), never a silent microphone fallback, clear messages for cancelled / no sound shared / unsupported / sharing stopped. The page asks the browser to leave its own sound out and reports what the browser confirmed; otherwise it warns, guards half-duplex and recommends One tab. Optional always-on-top mini player (Document Picture-in-Picture) where the browser has it.
- **Android**: `GeminiRunner` feeds the existing internal capture to Gemini Live and plays its voice through the existing player (own app excluded from capture, leveler/boost/limiter and ducking apply). Standard pipeline untouched; bridge version 4 (`setMediaOptions({engine})`, engine facts in `mediaDiagnostics()`).
- **Diagnostics → Translation engine**: selected/running engine, model, providers, voice, connection, reconnections, resumption, engine changes with reasons, sound source, feedback protection, first-sound time, delay, A/B comparison; this server's estimate of Gemini minutes (labelled as an estimate; Google exposes no remaining-quota figure).
- Layout: the Live Media screen scrolls inside itself (side column on wide screens), so the added controls never push the page below the window.
- No provider added from the FreeLLMAPI review (none testable here; see the release report). Protocol version 4.
- Tests: app 292 (18 new), server/PHP 129 (7 new), Android 210 (11 new), `tools/e2e-35.mjs` 27 (new), `tools/e2e-33.mjs` 69, `tools/e2e.mjs` 114, `tools/e2e-lang.mjs` 20. **All simulated.** Never run: any call to Google's Live API, Khmer speech from the model, Windows capture, the APK on a device.

## 3.4.0 — 2026-12-04 (real-world performance: faster, more natural, louder; NOT yet measured on a device)

After the owner's first successful physical test of Live Media (capture, consent, ducking, accuracy and voice worked; delay 2–4 s, robotic voice, voice too quiet). **New APK 3.4.0 / 30400 (same signature) and new website ZIP; install both.** Report, voice comparison and test: `docs/PERFORMANCE_3.4.md`.

- Louder: the Khmer voice plays on the MEDIA channel (follows the volume keys; ASSISTANT was quiet on Samsung), every voice goes through the app's own player with loudness normalisation, a look-ahead peak limiter and an optional **Khmer voice boost** (Normal / +3 / +6 / +9 dB; +6 dB at most with headphones). The volume slider no longer clips.
- More natural: the app shows which voice really speaks (natural Azure voice or the phone's own); previews for Sreymom, Piseth and the phone voice that never substitute another voice; sentences tidied for the voice; the voice hurries later and less (15 % at most).
- Faster: the natural voice is streamed and starts with the first 100 ms; its connection is opened at session start; phrases are cut after a 300 ms pause; the server reports each service's own time and reuses connections on PHP 8.5+.
- Diagnostics → "Live media: speed and voice": real providers, voice, fallback, capture, recognition/translation/voice times, queue delay, total delay, volume, boost, output. Bridge version 3 (`mediaDiagnostics`, `setMediaOptions`, `openMediaSettings`).
- Unchanged: capture, consent, ducking modes, order/exactly-once, permissions, free-only operation.
- Tests: Android 199 (11 new), app 274 (4 new), `tools/e2e-33.mjs` 69 (8 new), `tools/e2e.mjs` 114, `tools/e2e-lang.mjs` 20, server 122. All simulated: no device, no real provider, no real sound.

## 3.3.3 — 2026-12-04 (Live Media = internal device audio; NOT yet confirmed on a device)

Reported on a Samsung tablet: Live Media translated the microphone, not the YouTube video. **New APK 3.3.3 / 30303 (same signature, updates in place) and new website ZIP; install both.** Details, Android limits and test steps: `docs/LIVE_MEDIA_INTERNAL_AUDIO.md`.

- Root cause: in the Android app the Live media section opened the web media screen, whose Start button ran the web engine on the microphone; the native AudioPlaybackCapture service (correct) was only behind a secondary button.
- Android app: Live media now has ONE Start button that starts the native internal capture (`screens/NativeMedia.tsx`); status, detected language, Khmer subtitle, Pause/Resume, Skip, Replay from the Android service.
- Live Media never uses the microphone: the native source choice is removed, a saved "microphone" source is reset, the bridge ignores it. No silent fallback; a source that delivers no sound gets an explanation. Microphone translation stays in Live interpreter, Two-way conversation and Meeting translator.
- No redesign, no provider or settings change. Browser (non-app) media screen unchanged.
- Tests: Android 188 (2 new + 1 changed), `tools/e2e-33.mjs` 61 (12 new, simulated bridge), app 270. Not re-run for this change: `tools/e2e.mjs`, `tools/e2e-lang.mjs`, server tests (code they cover was not touched). None on a device.

## 3.3.2 — 2026-12-04 (Android compatibility hotfix: permissions; NOT yet confirmed on a phone)

Reported on a Samsung Galaxy Z Fold: the app said "enable the permission in Settings" although it was already enabled, and could not be used. **New APK 3.3.2 / 30302 and new website ZIP; install both.** Verified on simulated Android only; details, test steps and log collection in `docs/ANDROID_PERMISSIONS_HOTFIX.md`.

- Root causes fixed: every microphone failure was reported as a missing permission; the real Android state was never read; nothing was refreshed on return from Settings (and never in split screen); two permission dialogs at once made Android refuse the microphone without showing a dialog; "Android no longer asks" was not detected.
- Android: real permission state read every time; one dialog at a time; a blocked permission gets one dialog that names it with an Open settings button; the page is told the state after every dialog, on resume and on window focus; `MODIFY_AUDIO_SETTINGS` added (no dialog); bridge version 2 (`permissions`, `requestPermission`, `openAppSettings`, event `permissions`).
- Web: exact Khmer/English messages for five different microphone situations; translation starts by itself after the permission is allowed in Settings; a failed microphone test never blocks the guided setup; camera message names the camera.
- Diagnostics → Permissions: bridge, Android microphone/camera/notifications, overlay, phone-wide microphone switch, capture consent, foreground service, WebView permission, server, reason; Refresh and Copy buttons; no keys, codes or transcripts.
- No new feature, no redesign, no data migration. Permissions are requested only when a feature needs them.
- Tests: Android 186 (18 new, including the WebActivity permission life cycle under Robolectric), app 270 (11 new), `tools/e2e-33.mjs` 49 (13 new, simulated bridge), `tools/e2e.mjs` 114, `tools/e2e-lang.mjs` 20, server 122. None on a phone.

## 3.3.1 — 2026-12-04 (one unified interface; awaiting approval, not deployed)

Owner decision: no separate Simple and Full modes. Web app only; the Android APK (3.3.0 / 30300) is unchanged, no new build needed.

- The full Monochrome Glass home is again the only home screen: orb, large Start button, «ខ្មែរ | English» at the top right, six translation sections, six tiles, floating navigation with all four tabs.
- Removed the Simple/Full switch from Profile and the mode step from the guided setup (now language → voice → microphone → headphones → ready).
- Existing users who chose Simple mode in 3.3.0 open the unified home automatically; every other setting and all saved data are kept.
- Every other 3.3 improvement is kept unchanged (translation intelligence, bounded context, queue control and Catch up, headphone protection, voice controls, recovery, diagnostics).
- Tests (targeted): app 259, `tools/e2e-33.mjs` 36, `tools/e2e-lang.mjs` 20. Full browser suite not re-run.

## 3.3.0 — 2026-12-04 (intelligence, performance and everyday use; awaiting approval, not deployed)

**Nothing here has been run on the real server, with real keys, on a phone or on an Android emulator.** New APK (3.3.0 / 30300). No redesign: Monochrome Glass and the Khmer/English switch are kept; no feature removed; no productivity feature added.

- **Simple mode** (new, recommended for new users): status line (connection, microphone), «ខ្មែរ | English», settings; a large orb with automatic language detection and one-tap translation; the latest Khmer sentence in large type; three large tiles (Interpreter, Video & TV, Conversation); «More features» opens Full mode. The floating navigation shows only Home and Profile. **Full mode** is the complete 3.2 app plus «Switch to Simple mode». Switching is instant, keeps a running translation, and is remembered; Profile → Interface mode. People who already used the app stay in Full mode.
- **Guided setup**: language → Simple or Full → Khmer voice with a preview → microphone permission and a 3-second level test (microphone released at once) → headphone check → Start. Skippable; no account, no keys.
- **Translation intelligence**: context capped at 1 600 characters (newest pairs) in the app and in `api/translate.php`; prompt adds meaning over word-for-word, accents, recogniser repeats, translating from the language actually spoken, Khmer date order and units. TypeScript and PHP prompts are tested to be identical. A recogniser repeat within 6 s is not translated twice.
- **Queue control**: Skip / Catch up drop the voice of everything waiting (subtitles stay; translations already in progress are shown but not spoken); the engine reports its delay; the interpreter and media screens show "Live" / "Behind N s" and offer Catch up from 8 s.
- **Media screen**: Khmer voice speed (slower/normal/faster) and volume right on the player; a note that lowering YouTube/TikTok's own sound needs the Android app.
- **Conversation**: replay button on each translated bubble.
- **Reliability**: headphones unplugged → pause with an explanation (Settings switch, on by default); phone call or another app → pause and automatic resume; long outage → stops retrying after ~2½ min, keeps the text, Resume reconnects. Clear Khmer/English messages for all of these.
- **Diagnostics**: live medians of recognition, translation, voice and total to the first Khmer sound, voice-queue delay, sound source, output, services; all in the copyable report (no keys, codes or transcripts).
- **Settings**: voice preview; pause when headphones are unplugged.
- **Android** (APK 3.3.0): delay badge and Catch up in the floating controller and media screen; drop reporting ("N sentences skipped", "New video — previous translation cleared"); duplicate-sentence filter; pause on headphone disconnect (noisy broadcast + device callback) with optional resume within 2 min; audio-focus policy (transient loss holds the voice); neutral error messages and limited translate retries with Retry-After; start-up retries capped at 5 min; capture stops after 15 min of silence; voice preview buttons; real audio length used for the delay estimate. 168 JVM tests (was 128).
- Tests: app 257, server 121, e2e (existing) see TESTING_REPORT, new `tools/e2e-33.mjs` 36, `tools/e2e-lang.mjs` 20, Android 168. New `docs/PERFORMANCE.md` 3.3 section and 20-row `docs/REAL_WORLD_TEST_PLAN.md`.


## 3.2.0 — 2026-12-04 (Monochrome Glass; awaiting design approval, not deployed)

**Nothing here has been run on the real server, with real keys, on a phone or on an Android emulator.** New APK (3.2.0 / 30200) because the default address and native colours changed.

- **Address:** the production address is **https://live.chandyhack.com/** (was translate.chandyhack.com) in the web app, Android (default URL, origin guard, update check), iOS project, download page, cPanel and go-live guides.
- **Monochrome Glass** replaces the 3.0 Hybrid Glass and the rejected pink "Aurora" draft: pearl/white frosted glass, charcoal dark mode, black buttons with white text, silver orb, floating glass navigation, redesigned home (brand row, white-glass interpreter stage, two large + one wide + three compact feature cards, a tray of six), interpreter, conversation (bubbles, copy, push-to-talk dock), media (player panel), meeting, camera, audio, text, library, profile, appearance, settings and diagnostics. Teal switch knobs and green "good" chips removed. Secondary text #636A76 instead of #6B7280 so it passes WCAG AA on #EEF1F4.
- **Appearances:** Glass Light (default), Glass Dark, System; Hybrid, Glacier, Titanium kept as optional legacy. Saved Hybrid/Aurora choices are migrated once to Glass Light/Dark.
- **Interface language «ខ្មែរ | English»** at the top right of the home screen, a Language section in Profile and the existing control in Settings (now with a note). Instant, persistent, Khmer default, and independent of the translation languages, voice and source. Now also sent to the Android shell (`uiLang`), which it never received before. The voice-command button moved into the interpreter stage.
- Button and row titles may wrap to two lines instead of being cut off.
- **Android:** monochrome colours for native screens and the floating controller (not seen: no emulator); versionCode 30200. `docs/ANDROID_RELEASE.md` §0: create the permanent release key on the owner's Windows PC; the debug APK is not for the father's phone (switching from it to the release build needs one uninstall).
- Tests: app 250 (+8), server 113, e2e 114 (before the last layout fixes), new `tools/e2e-lang.mjs` 20, Android 128. Screenshots in `docs/screenshots/3.2/`.


## 3.1.0 deployment preparation — 2026-12-04 (same version; not yet deployed)

**Nothing here has been run on the real server, with real keys or on a phone.** Web and PHP only; the Android app is unchanged (it already loads https://translate.chandyhack.com/ and already starts media translation in Khmer priority mode), so no new APK is needed.

- **Profile → Diagnostics** (new): one button runs real checks against the server: reachability, sign-in, Khmer recognition available (Azure), natural Khmer voice available, real English/Chinese/French → Khmer and Khmer → English translations with timings. Plus a Khmer voice test ("did you hear it?"), a one-sentence microphone test, and **Copy report** (plain text, no keys or codes). In the preview it is marked and makes no calls.
- **APK download page** `/download/` (new): shows the published version, verifies the APK's SHA-256 on the server before offering the button, refuses mismatching or oddly named files, Khmer and English install steps, `noindex`. Included in the cPanel package.
- `config.sample.php`: `azure.recognition` now defaults to **true**. With `false`, a configured Azure key would not have been used for Khmer recognition in conversations. Provider facts in the comments checked against the official pages (4 Dec 2026); Gemini limits marked as examples to replace with the project's own.
- New `docs/GO_LIVE.md` (subdomain, AutoSSL, the three keys step by step, upload after approval, `config.php`, checks, APK and signing) and `docs/REAL_WORLD_TEST_PLAN.md` (11 real tests with a results table). `VOICE_PIPELINE_KEYS.md` now cites the official pages directly.
- Tests: app 242 (+6 diagnostics), server 113 (+5 download page), e2e 112 (+2).

## 3.1.0 — 2026-12-04 (streamlining: a specialised translator)

**Not tested with real services, on a phone, on an Android emulator or on an iPhone.** Targeted regression only (see `docs/TESTING_REPORT.md`).

Khmer Live now does listening, speaking, interpreting, translating and saving translations. Document analysis, scheduling, reminders and administrative work belong to the owner's separate PDF Meeting Assistant (which was not touched).

Removed from the app (archived behind `app/src/features.ts`; code and saved data kept)
- Standalone calendar, appointments, tasks and deadline reminders. The reminder timer no longer runs in the background.
- Daily and weekly briefings (home card and screen).
- AI questions about previous meetings and the general-purpose assistant. The server refuses those modes unless `'legacy_assistant' => true` is set in `config.php`.
- The "action items" export template. Minutes, summary, Khmer and bilingual exports stay.
- Briefing and multi-meeting reports never had a screen; they are now marked archived.

Changed
- Home: six translation sections (Live interpreter, Two-way conversation, Live media translation, Meeting translator, Camera and image, Voice messages and audio) and six secondary tiles that are always visible (Text, Travel, Translation history, Language assistant, Saved documents, Settings). There is no calendar or briefing. The Hybrid Glass design, the four appearances and the orb are unchanged.
- New **AI language assistant**: explain a word or sentence, improve Khmer, formal terms, pronunciation, alternative translations, formal vs everyday. It can take the last translated sentence with one tap. The server prompt keeps it to language only, and nothing from saved documents is sent.
- Documents: **Send to PDF Meeting Assistant** shares the PDF through the system share sheet (manual; asks first for confidential documents). There is no automatic connection.
- Voice commands: added Language assistant, Travel, Voice messages and Text. There are no calendar or task commands.
- New `docs/VOICE_PIPELINE_KEYS.md`: which keys a real voice translation needs (Groq + Gemini are not enough for Khmer speech or a Khmer voice on iPhone; Azure Speech F0 is), and a compiled vs tested table for the priority requirements.
- Versions: app 3.1.0, Android versionCode 30100, iOS 3.1.0 (30100). JS-only for the Android app, which loads the hosted web app; the new APK only carries the version number.

## 3.0.0 — 2026-12-04 (Hybrid Glass Edition)

**Not tested with real services, on a phone, on an Android emulator or on an iPhone.** See `docs/RELEASE_REPORT_3.0.md`.

Design
- New Hybrid Glass design (Glacier + Titanium, approved palette only), with four appearances: Hybrid (default), Glacier, Titanium and System. There is a solid-surface fallback, plus reduced motion, large text and haptics settings.
- New home screen: branding, the heading «អ្នកបកប្រែផ្ទាល់ខ្លួនរបស់អ្នក», and the interpreter orb, which follows the real microphone level and the real states. It also shows the language indicator, headphone status and one large Start button that translates right there. Below are six primary features plus "More".
- Floating glass navigation: Home, Activity, Library, Profile. There is a one-time welcome screen and a calm error screen.

New features
- Camera, image/screenshot, audio and voice-message (Telegram via Share), text and travel translators. Travel phrases work offline after their first translation.
- AI assistant with meeting memory and citations; daily, weekly, monthly and selection briefings; calendar and tasks suggested from minutes (confirmed by the user) with `.ics` export.
- Instant replay of recent sentences, bookmarks and "save the moments"; read-aloud of documents.
- Conversation: face-to-face split screen and push-to-talk.
- Voice commands (only after a tap; asks before stopping anything).
- Library: folders, tags, type filters, recycle bin with automatic emptying, earlier versions, duplicate, speaker names.
- Documents: real Khmer PDF files (HarfBuzz shaping, embedded Kantumruy Pro), Word inside your own template, briefing and multi-meeting reports.
- Personal terminology dictionary with categories and CSV import/export.
- App lock with fingerprint, face or PIN (WebAuthn in the browser, BiometricPrompt on Android).
- Optional accounts and devices, end-to-end encrypted sync between devices (isolated MySQL, `install.php`), and device revocation.
- Update server (`api/update.php`). Android in-app updates check SHA-256 and the signing certificate, then go through the system installer.
- Android app reworked for 3.0 (see `docs/ANDROID_APP.md`). iOS native project with a Windows-friendly build path (GitHub Actions + sideloading), never compiled by Xcode.

Server
- New endpoints: `vision.php`, `text.php`, `assistant.php`, `sync.php`, `devices.php`, `update.php`, `install.php`. All go through the provider router; FREE never reaches a paid provider, and confidential requests go to approved providers only (tested).
- New address: https://translate.chandyhack.com/ (its own subdomain). Not deployed.

Changed
- Settings moved under Profile. The 2.x dark/light theme was replaced by the appearances (everyone starts on Hybrid).
- Deleting a document moves it to the recycle bin.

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
