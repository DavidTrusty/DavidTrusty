# Khmer Live — project handover

Version 4.2.0 (Smart Voice Manager on top of 4.1.1; awaiting the owner's phone checklist, not deployed) · 18 December 2026

## What it is

A personal AI interpreter for the owner's father: two-way conversation, a meeting assistant that produces Khmer documents, live translation of television and media, and a library of saved documents. A PWA on the owner's GoDaddy cPanel PHP hosting (intended address **`https://live.chandyhack.com/`**, not deployed), plus a native Android app (system-wide media dubbing, share intake, verified updates) and an uncompiled native iOS project. Guiding rule: **open → press the one big Start button (or tap one of six translation sections).** Since 3.1 Khmer Live is a **specialised translator only**; document analysis, scheduling, reminders and administrative work belong to the owner's separate PDF Meeting Assistant.

## Owner's standing requirements (do not lose these)

1. **Cost:** minimise recurring cost; target **$0 a month** for personal television use. No VPS, no Docker, no computer left on. Hosting is the existing GoDaddy cPanel (PHP 8.3, HTTPS).
2. **Free API architecture:** a FreeLLMAPI-style provider-switching system implemented in PHP (FreeLLMAPI itself needs a persistent Node process and cannot be used). Use free tiers — Groq, Google Gemini, OpenRouter, others that handle Khmer and permit the use; Cerebras no longer has a usable free tier. Switch automatically between providers when an allowance is exhausted, **within their terms** (one account per provider).
3. **Recognition:** Groq Whisper is the primary free option; keep optimising recording length, silence detection, request frequency and delay; Azure streaming stays as the optional premium mode.
4. **Voice:** free Khmer voice options in order — Azure free plan, the device's own Khmer voice, subtitles only. Keep evaluating open-source / on-device Khmer voices.
5. **Spending protection:** three modes — FREE (default: never incur paid charges), AUTOMATIC (best available within the approved budget), PREMIUM (speed and accuracy with explicitly authorised paid services). When free allowances are exhausted, say so clearly **in Khmer**. **Never switch to a paid service without the owner's permission.**
6. **Usage dashboard** in Settings: remaining daily recognition allowance, remaining monthly voice allowance, available translation providers, estimated remaining translation minutes, daily and monthly usage, reset dates — distinguishing estimates from provider-reported figures.
7. **Device compatibility:** a test mode for iPhone + AirPods, Samsung phones + Bluetooth headphones, Samsung tablets, iPad. Keep investigating microphone routing. **Never claim hardware compatibility without a real device test.**
8. **Privacy:** confidential government meeting audio and transcripts must not go to unapproved free providers; public television translation is kept separate from confidential meeting translation. All permanent credentials stay on the PHP backend.
9. **Do not deploy** to the owner's websites; deliver the cPanel ZIP and an interactive preview. Keep the PWA interface, the PHP architecture and all earlier features.
10. The product rule: usable by an older person without instruction.

**Added with 2.0 (3 December 2026):**

11. **Two-way conversation** that needs no button presses: detects and remembers the other person's language, translates Khmer ↔ that language, speaks both, shows bubbles, offers a manual override. Priority languages: Khmer, English, French, Mandarin, Cantonese, Vietnamese, Thai, Japanese, Korean, Russian.
12. **System-wide live media translation is a top priority:** press Start once, minimise, open YouTube / Shorts / TikTok / Facebook / Instagram, scroll normally, hear a Khmer interpreter in headphones. Native Android first (Samsung Galaxy phones and tablets; MediaProjection + AudioPlaybackCapture, foreground service, notification, optional floating controller, audio modes Khmer priority / mixed / Khmer only, transition handling when scrolling). iPhone/iPad: investigate honestly, closest legitimate alternative. Never bypass DRM or capture restrictions; never pretend a website can hear other apps.
13. **Meeting assistant:** live, silent, and minutes modes; hours-long meetings; automatic saving and crash recovery; editable, searchable transcript; minutes with summary, objectives, key points, statements, decisions, agreements, action items, responsible persons, deadlines, unresolved issues, follow-up, and recommendations clearly separated. **Never fabricate** names, statements, decisions, responsibilities or deadlines; mark unclear speech.
14. **Documents:** Word, PDF, text; templates (Khmer transcript, bilingual, summary, minutes, action items, custom); Khmer official formatting (A4, 12 pt, Khmer Unicode fonts, justified, margins, page numbers, no broken Khmer); preview, edit, rename, download, print, share (Telegram, e-mail, Files). Support the owner's own templates where practical; never invent letterheads, logos or approvals.
15. **Saved-document library:** search, date filter, rename, favourite, delete, reopen, regenerate, export; private local storage by default, optional authenticated sync, secure backup. Media history optional, not automatic.
16. **Speed:** target the Khmer voice starting about 1–2 seconds after enough speech under good conditions (a goal, not a promise), without sacrificing meaning. Measure before optimising. In media mode outdated translations may be cancelled at a reliable video change; in meetings and conversations nothing is dropped.
17. **Security:** confidential government meetings — encryption of saved documents, clear recording indicators, consent, raw audio recording off by default, no confidential material to unapproved providers, no silent provider switch for confidential sessions, investigate local-only processing, say plainly when safe processing is not available.
18. **Hosting and money:** keep PHP 8.3 / cPanel; deploy address (since 3.0) `https://live.chandyhack.com/`; do not interfere with the owner's PDF Meeting Assistant, other sites, databases, sessions or files; keep folders, cookies, service workers, caches and credentials isolated; buy nothing (hosting, domain, VPS, API credit) without approval; do not deploy without approval.
19. **Testing honesty:** distinguish automated, simulated, emulator, real-API and physical-device tests; never claim a phone, AirPods or a live media app was tested unless it was.

**Added with 3.0 (4 December 2026) — permanent:**

20. ~~Hybrid Glass design~~ (replaced by rule 32 in 3.2; kept as an optional legacy appearance) with the 3.0 palette (#EDF1F6, #F5F7FA, #FFFFFF, #D5DDE7, #171D26, #728094, #1C2533, #1B2430, #8EAAD3, #E0EAF9, #111317, #22262B, #DDE3EB); no turquoise, no neon. Appearances Hybrid (default), Glacier, Titanium, System; glass always has a solid fallback; the orb shows only real states and the real microphone level.
21. **Layout:** home = branding, heading, orb, language indicators, one big Start, headphone status, six primary features (Conversation, Live Media, Meetings, AI Assistant, Camera, Documents) + More (Calendar, audio/voice messages, Text, Screenshot, Travel, Briefing). Floating navigation Home / Activity / Library / Profile.
22. **Hosting:** `https://live.chandyhack.com/` (own subdomain = own browser origin). Deploying needs the owner's go-ahead. Optional isolated MySQL (`kl_` tables) only for accounts, devices, encrypted sync and update metadata; the core works without it.
23. **Never interfere** with the PDF Meeting Assistant, Dneth Apartment, KH GoPay, other sites or databases. The PDF Meeting Assistant integration is a proposal only.
24. **Native apps:** no permanent key in an APK or iOS app; never commit signing keys; APK updates verified (SHA-256 + certificate) and installed only through the system installer with the user's confirmation; never bypass DRM; "Khmer only" is labelled as ducking.
25. **Privacy defaults:** no hidden microphone (voice commands only after a tap); clipboard only on Paste; other apps' content only via the user's Share; no access to notifications/messages/screen contents; confidential documents synced only with per-document approval; raw audio off.
26. **Honesty:** never claim a real-device, emulator or real-API test that did not happen; simulated passes are not production readiness.

**Added with 3.1 (4 December 2026) — permanent:**

27. **Khmer Live is a specialised premium AI translator, not an office-productivity application.** Removed from the interface and background: standalone calendar, appointments, tasks, deadline reminders, daily/weekly briefings, AI questions about previous meetings, advanced administrative reports, the general-purpose assistant. They are archived behind `app/src/features.ts` (server: `'legacy_assistant'`); the code and saved data are kept. Never modify the PDF Meeting Assistant.
28. **Home sections:** Live interpreter, Two-way conversation, Live media translation, Meeting translator, Camera and image, Voice messages and audio; secondary: Text, Travel, Translation history, Language assistant, Saved documents, Settings. Since 3.2 in Monochrome Glass (rule 32).
29. **The AI assistant is a language assistant** (words, sentences, Khmer wording, formal terminology, pronunciation, alternatives, formal/conversational, contextual translation questions).
30. **Meeting translator** keeps capture and translation (live interpretation, silent transcription, auto-save, original + Khmer transcript, speaker labels, timestamps, basic summaries, Word/PDF/TXT, history) and a manual **Send to PDF Meeting Assistant**; no automatic cross-app access without approval.
31. **Development priority now:** real Khmer voice, real recognition, real two-way translation, YouTube/TikTok capture, original + Khmer playback with ducking, Bluetooth, speed, long-session stability. Always separate compiled from tested (`docs/VOICE_PIPELINE_KEYS.md`). No more large simulated overhauls.

**Added with 3.2 (4 December 2026) — permanent:**

32. **Monochrome Glass is the design direction.** Premium black-and-white glass: pearl #F6F7F9 / #EEF1F4, frosted white glass rgba(255,255,255,0.70), rgba(0,0,0,0.08) borders, text #111111, black buttons with white text; dark #0F1113, rgba(255,255,255,0.06) surfaces, #F5F5F5 text; only very subtle silver light. No pink, aurora, rainbow, pastel or teal (the owner rejected the pink Aurora draft). Secondary text #636A76 instead of #6B7280 for WCAG AA. Appearances: Glass Light (default), Glass Dark, System; Hybrid, Glacier, Titanium optional.
33. **The production address is https://live.chandyhack.com/** (not translate.chandyhack.com) in the web app, Android, iOS, docs and cPanel guides.
34. **Interface language switch «ខ្មែរ | English»** on the home screen (top right, next to the profile button), in Profile → Language and in Profile → Settings. Khmer is the default; the switch is instant, persistent, reaches the Android shell (`uiLang`) and never changes the translation languages, voice, source or direction.
35. **Android release signing** happens on the owner's Windows PC with a permanent key (`docs/ANDROID_RELEASE.md` §0–1). The debug APK in `release/` is signed with a throw-away debug key and must not be given to the father; moving from it to the release build needs one uninstall.

**Added with 3.3 (4 December 2026) — permanent priorities:**

36. **Priorities, in this order of spirit:** premium black-and-white Monochrome Glass · Khmer and English interface · extremely simple everyday operation · fast, natural Khmer voice translation · intelligent live media translation · reliability and low battery use · translator-only functionality · production domain live.chandyhack.com. Quality, speed and reliability before new features.
37. **One unified interface (owner, 3.3.1).** There are no separate Simple and Full modes: the full Monochrome Glass home (orb, large Start button, «ខ្មែរ | English» top right, six translation sections, six tiles, floating navigation) is the only home screen. Do not reintroduce a mode switch. The 3.3 `uiMode` setting is dropped on load, keeping every other setting. The guided setup is language → voice → microphone → headphones → ready; no account, no keys on his phone.
38. **Live queue rules**: strict order; one Khmer voice at a time; Skip / Catch up drop voice, never subtitles, and are announced; headphones unplugged → pause; automatic pauses may auto-resume, user pauses never; retries bounded; context per request capped at 1 600 characters; TS and PHP prompts identical.
39. **Honesty about speed and devices**: the 1–2 s target is unproven until Diagnostics on a real phone shows it; Bluetooth, TikTok/YouTube capture, ducking and voice quality count as untested until `docs/REAL_WORLD_TEST_PLAN.md` rows are filled.

## Current state (3.3)

3.3 adds the guided setup, queue control (Skip/Catch up, delay indicator), unplug/interruption/outage handling, live Diagnostics timings, bounded context and prompt refinements, and the Android media reliability work (168 JVM tests). Targeted tests: app 257, server 122, `tools/e2e-33.mjs` 36/36, `tools/e2e-lang.mjs` 20/20, existing e2e suite 114/114, Android 168 with APK 3.3.0 / 30300 (debug-signed). Screenshots: `docs/screenshots/3.3/`. Performance: `docs/PERFORMANCE.md` §3.3. **Not deployed; nothing run on the real server, with real keys, on a phone or emulator.**

**4.2.0 (18 Dec 2026): Smart Voice Manager. Built and tested with fake servers and a simulated Android bridge only; NOT deployed; NOT run on a phone or against real Azure/Google.** The request named an existing "4.2.0 Endurance Update"; none existed, so 4.2.0 is built on 4.1.1. Report: `docs/RELEASE_4.2.md`; contract: `docs/VOICE_MANAGER_4.2.md`.

What changed:
- **Voice router** azure → gemini → device (`app/src/core/voiceRouter.ts` = `android/.../core/VoiceRouter.kt`, vectors `docs/voice-router-vectors.json`):
  - states ready / resting ≥ 1 min / limited / exhausted until reset / off;
  - one attempt per provider per sentence, no polling;
  - one notice per switch, gender kept, no restart.
- **Azure resources** (`server-php/api/_voice.php`, `token.php` `avoid`, `usage.php` `azureRefused`/`azureRes`), counted per quota group; `sharedSuspect`. Guide: `docs/AZURE_RESOURCES_4.2.md`.
- **Gemini voice** `api/voice.php`: free only, Live media + preview only, never confidential, off by default, never run against Google.
- **Screens:** Compare voices (`screens/CompareVoices.tsx`; bridge 9 `previewVoice`), AI Usage → Voice (`screens/VoiceUsage.tsx`), Diagnostics voice rows.
- **Efficiency:** in-memory audio cache (≤ 40 sentences / 8 MB); no voice for non-speech; characters counted when synthesised.
- **No local voice shipped:** measured in `docs/VOICE_QUALITY_4.2.md` / `tools/voice-eval/`; Khmer VITS female is the candidate for a later trial.
- **APK** 42000: same certificate, same 14 permissions, bridge 9, protocol 8.

**Capacity reality** (`docs/VOICE_CAPACITY_4.2.md`):
- one Azure free allowance ≈ 0.65–1.5 h/day of Live Media;
- 150–180 h/month would need ≈ 3–9 such allowances;
- extra free accounts are not allowed;
- Gemini free limits are unpublished.

**Owed by the owner:**
- `docs/ACCEPTANCE_CHECKLIST_4.2.md`;
- optionally enable the Gemini voice and copy its limits from AI Studio;
- decide whether Azure should be spread evenly over the month;
- deploy the ZIP before or with the APK, after approval, via the deployment chat.

Rollback: `release/rollback-4.1.1/`, commit `ec2f9b4`.

**4.1.1 (18 Dec 2026): connection classification, the false "No internet", continuous Live Media. Built and tested with scripted servers, fake networks and a fake clock only; NOT deployed; NOT tested on a phone, an emulator or a real provider.** Root causes and fixes are in `docs/RELEASE_4.1.1.md`:
- the Pipeline mapped every recognition failure to offline;
- a 5-minute start give-up and a 2-hour silence stop ended sessions;
- the server answered 402 for brief provider cool-downs and refused keys;
- `provider_unavailable` was always fatal;
- the natural voice was retired after outages;
- Gemini token errors were "offline";
- the website said "server not found" and Live media paused after long outages.

What changed:
- One classifier: `android/.../core/NetCause.kt` = `app/src/core/netCause.ts`, with `Reachability` (validated + `ping.php`, ≤ 1 ping per 10 s).
- Server reasons `busy` / `unavailable` / `exhausted` (`kl_block_class`, `coolWhy`).
- `renewToken` in `session.php`.
- No start or silence timers on Android (low-power waiting after 15 min). The network callback retries at once.
- `OutageLog` / `kl_netlog` feed Diagnostics → Connection and continuity (copy/share, no secrets or text).
- APK 41001, same certificate, same 14 permissions; protocol 8, bridge 8.

**Owed by the owner:**
- `docs/ACCEPTANCE_CHECKLIST_4.1.1.md` on the tablet and phone. If a problem remains, send the copied Connection report.
- Deploy the ZIP before or with the APK, after approval, via the deployment chat.

Rollback: `release/rollback-4.1.0/`, commit `b7040b3`.

**4.1.0 (11 Dec 2026): Prism Liquid Glass and motion overhaul — built and tested with simulated engines, fake devices and Chromium only; waiting for the owner's visual review, then `docs/ACCEPTANCE_CHECKLIST_4.1.md` (on top of the 4.0 checklist).** Design system `PRISM` / `prismTheme` / `prismDarkTheme` in `theme.ts` (Monochrome kept optional, one-time migration `prismSeen`), `effects` setting (Reduced effects, automatic on weak devices), motion system `ui/motion.tsx`, liquid orb `ui/Orb.tsx` on real states and levels (`ui/liveState.ts` maps engine/voice state; voice level from the passive meter `AudioIO.outputLevel`), `ui/Waveform.tsx`, floating nav with rail (`ui/Nav.tsx`, `useRailInset`), new home `screens/Hub.tsx` with the approved quick text box, all screens restyled, Android native restyle (`Prism.kt`, `core/LiveLook.kt`, `SubtitleLook`; `docs/ANDROID_PRISM_4.1.md`), mini window CSS. No feature, permission, server or protocol change (APK 41000, protocol 8, bridge 8). Docs: `docs/RELEASE_4.1.md`, `docs/DESIGN_SYSTEM_4.1.md`, `docs/PERFORMANCE_4.1.md`. **Owed by the owner:** visual review of `docs/screenshots/4.1/` and the interactive preview; approval before deployment; the device checklist (battery and smoothness are unmeasured). Rollback: `release/rollback-4.0.0/`, commit `3cfd3da`. **Stopped after 4.1** for the owner's visual review.

**4.0.0 (11 Dec 2026): complete translation experience, offline translation feasibility, final optimisation — built and tested with simulated engines and fake services only; superseded by 4.1.0 (same features).** Offline layer in Text translation (`offline/memory.ts`: saved phrases → device-only encrypted translation memory `tm:`, written only with history on, never confidential/simulated; `Via` label online / saved / cache / model on every result; unknown text waits and goes online once when the connection returns), **Offline languages** screen (`screens/OfflineLanguages.tsx`, pack manager `offline/packs.ts`, catalogue `offline/catalogue.ts`), text options folded below the result, prompt rules (consistent names, film forms of address; TS ≡ PHP), `.htaccess` gzip + wasm, APK without Speech SDK keyword-spotting libraries (−4.6 MB). No offline Khmer translation model (download for measurement refused in the session; sizes 630–900 MB, licences, authors' figures → `docs/OFFLINE_FEASIBILITY_4.0.md`; harness `tools/offline-mt/` ready). Home "type to translate" bar only proposed (`docs/proposals/`). APK 40000, protocol 8, bridge 8. **Owed by the owner:** the acceptance checklist; decide on the home proposal; allow the model download if offline translation should be measured. Rollback: `release/rollback-3.9.0/`, commit `1c3c06f`.

**3.9.0 (11 Dec 2026): advanced Live Media and Smart Dubbing 2.0 — built and tested with a simulated bridge and fake services only; superseded by 4.0.0.** Output `liveOutput` both / voice / subtitles (`core/Subtitles.kt` `Output`; subtitles only = no voice request with Standard, Gemini voice muted); optional floating subtitle window (`SubtitleOverlay.kt`, existing overlay permission, off by default) timed by `SubtitleTimeline`; session transcript in memory (`core/SessionHistory.kt`, 300 lines) with bridge 8 `mediaTranscript` / `replayMediaLine` / `clearMediaTranscript`, web `screens/SubtitleSettings.tsx`, `screens/Transcript.tsx` search/copy, `native/transcript.ts`; desktop mini window (`miniPlayer.ts`) gains original line and text size. Smart Dubbing 2.0: speaker-turn cuts (≤ 6/min) and expression prosody (`core/speaker.ts` ↔ `core/SpeakerMatch.kt`), per-voice loudness. Separation measured (`tools/separation/`, `docs/PERFORMANCE_FEASIBILITY_3.9.md`): DTLN is light but modest, MDX is good but too heavy for a phone — not enabled, ducking kept. APK 30900, protocol 8, bridge 8. **Owed by the owner:** `docs/RELEASE_3.9.md` §7. Rollback: `release/rollback-3.8.0/`, commit `fa92c80`.

**3.8.0 (11 Dec 2026): camera translation, image translation, Translate Anywhere — built and tested with a fake camera, simulated bridge and fake services only; superseded by 3.9.0.** Android reads text on the phone (ML Kit via Play services: `OcrEngine.kt`, `core/OcrResult.kt`, bridge 7 `ocrImage` → `ocr` event); the web screen (`screens/CameraTranslate.tsx`) draws Khmer over the text from boxes (`tools/overlay.ts`: `SegmentCache`, `LiveOcrPlan` 0.9 s / stable ×2 / one in flight / 8 per min, geometry; `tools/ocr.ts`), translates only unknown texts via `text.php` `segments`, keeps overlays on freeze, falls back to `vision.php` (now with approximate `box` + `tr`) with a notice; `ACTION_PROCESS_TEXT` and the "Translate copied text" shortcut (`web/TextIntake.kt`). Khmer OCR investigated, not built. APK 30800, protocol 7, bridge 7. **Owed by the owner:** `docs/RELEASE_3.8.md` §6. Rollback: `release/rollback-3.7.0/`, commit `7457278`.

**3.7.0 (11 Dec 2026): translation intelligence, text translation, personal dictionary — built and simulated/fake-service tested only; superseded by 3.8.0.** Styles Natural (default, wire value `everyday`) / Formal / Casual / Literal with new idiom/slang/emotion/number rules (TS = PHP prompts); dictionary edit + search, per-sentence filtering (`core/glossary.ts` ↔ Android `core/Glossary.kt`, keep identical), dictionary and style passed to Android Live Media via `setMediaOptions`; Text translation: searchable/recent languages (`tools/langPrefs.ts`, `TEXT_LANGS` = PHP `KL_TOOLS_LANGS`), translate while typing (1.2 s), cache, alternatives + romanisation in the same `text.php` request. Conversation audited, unchanged. APK 30700, protocol 7, bridge 6. **Next phase:** 3.8 per `docs/ROADMAP_3.8-4.0.md` (camera overlays, Khmer OCR investigation, Translate Anywhere). **Owed by the owner:** `docs/RELEASE_3.7.md` §5. Rollback: `release/rollback-3.6.1/`, commit `e1c98af`.

**3.6.1 (10 Dec 2026): continuous Live Media hotfix — built and simulated-tested only; superseded by 3.7.0.** Root cause (code analysis, not seen on the phone): per-minute limits of the free services were answered as 402 `free_exhausted` and ended the whole session after ~5 minutes. Server answers 429 `rate_limited` for short blocks; both engines wait and resume; Gemini Live reconnects (new session at GoAway/time limit, dormant after silence, never stops for no network); Android: silence stop 2 h, wake lock, screen-lock message + Continue (Android 15+ ends sharing on lock, cannot be bypassed), honest statuses, interruption diagnostics with the last end reason. APK 30601, protocol 6, bridge 6. **Owed by the owner:** the physical checklist in `docs/LIVE_MEDIA_CONTINUITY_3.6.1.md` §6 (2-hour film per phone, screen lock on Android 15+, Wi-Fi off, Gemini 1 hour) and the Diagnostics lines after any stop. Rollback: `release/rollback-3.6.0/`, commit `02aea5a`.

**3.6.0 (7 Dec 2026): Smart Dubbing / voice matching — built, simulated and synthetic-speech tested only; this is now the version to deploy (3.5.x never was).** Setting `voiceMatch` (Automatic — Smart Dubbing, Original Voice Style, Male, Female) in Live media, Settings, the native Live media screen and `MediaActivity`; default = the saved fixed voice. Standard: local pitch analysis per recording (`core/speaker.ts` ↔ `core/SpeakerMatch.kt`), tracker with hold/fallback, Piseth/Sreymom per sentence, ±6 % pitch variant for a second same-kind speaker. Gemini Live: no preset voice for auto/original (`live_token.php` `match`), owner presets for male/female. Protocol 5, bridge 6, APK 30600. `api/check.php` lists the Azure Khmer voices. **Owed by the owner:** check that row after deployment; the device checklist in `docs/SMART_DUBBING.md` §8 (real films, both engines, Khmer voice replication in Gemini Live, loudness between the two voices, delay); only then consider making Smart Dubbing the default. Rollback: `release/rollback-3.5.2/`, commit `c72538b`.

**3.5.2 (5 Dec 2026): hotfix after "Live Media differs on a Xiaomi" — built and simulated-tested only; superseded by 3.6.0.** Conclusion from the screenshot (navy `#081425` system bar = the website's manifest colour, absent from the APK): the Xiaomi ran the website from the home screen, not the APK. **Not confirmed on the phone**; the one-minute check and the device tests owed are in `docs/ANDROID_COMPAT_3.5.2.md`. Added: "website, not the app" notice on Android browsers, no silent hand-off to the external browser on redirects, bridge 5 `deviceStatus()`, consent tracking, per-system background instructions, Diagnostics → Device and app. APK 30502, manifest `release/android-3.5.2.json`.

**3.5.1 (4 Dec 2026): one app-wide voice boost — built and simulated-tested only; superseded by 3.5.2.** Setting `voiceBoost` (Normal / +3 / +6 / +9 dB) in Settings, Live media and the Android internal-audio screen; `app/src/audio/loudness.ts` (TypeScript twin of the Android `VoiceLeveler`) levels every voice the web engine plays (conversations, meetings, replay, website Live media, read-aloud, saved documents; Azure and Gemini Live); `voice/speaker.ts` plays through Web Audio; the device's own voice is never reported as boosted. Table of what is and is not covered, limits and checklist: `docs/RELEASE_3.5.md` section 10.

**3.5.0 (4 Dec 2026): two engines and Windows computer sound — built and simulated-tested only.** Live Media has *Standard (Reliable)* (the 3.4 engine, default) and *Gemini Live (Experimental)* (`gemini-4-live-translate`, direct streaming with single-use tokens from `api/live_token.php`; off until the owner sets `gemini_live` with `billing_disabled => true`; public media only; falls back to Standard with a notice). Desktop Chrome/Edge can translate computer or tab sound through the browser's sharing dialog (`audio/share.ts`, `AudioIO.web.ts`). Web engine code: `app/src/live/` (wire format, session), `engine/geminiLink.ts`, `engine/engineLink.ts`, `engine/liveStats.ts`, `engine/engineDiag.ts`, `screens/EnginePicker.tsx`, `miniPlayer.ts`. Android: `core/GeminiLive.kt`, `GeminiRunner.kt`, engine decision in `TranslateService.runSession`. **Open, in this order:** (1) owner confirms 3.5.0 Standard still works on the Samsung; (2) owner creates a no-billing Google key and does the first real Gemini test — nobody has yet heard Khmer from this model, and the token WebSocket address is derived from the docs, not observed; (3) Windows test of system audio and own-audio exclusion; (4) the A/B comparison decides the default engine. Everything: `docs/RELEASE_3.5.md`, `docs/GEMINI_LIVE_SETUP.md`. Rollback: `release/rollback-3.4.0/`, commit `983731f`.

**3.4.0 (4 Dec 2026): performance update after the owner's first successful physical test of Live Media** (Samsung, YouTube: capture, consent, ducking, accuracy, voice all worked; problems: 2–4 s delay, robotic voice, quiet voice). Done: voice on the MEDIA channel through the app's own player with normalisation, limiter and a 0/3/6/9 dB boost; streamed Azure voice with a warmed connection; 300 ms pause cut; the active voice shown everywhere; three voice previews; live-media Diagnostics measured by the Android service (bridge 3). APK 3.4.0 / 30400, same debug signature; `release/android-3.4.0.json` is the filled update manifest. Tests: Android 199, app 274, e2e-33 69, e2e 114, e2e-lang 20, server 122 — simulated only. **Open: the owner's comparison test and Diagnostics report (`docs/PERFORMANCE_3.4.md` §6). Most likely finding: the robotic voice is the phone's text-to-speech because no Azure Speech key is configured on the server — the owner decides whether to add the free F0 key. Next step on latency depends on the measured split (service vs network/host); candidate: one combined recognise+translate request.** Checkpoint of the device-confirmed version: commit `8cf38ca` (3.3.3).

**3.3.3 (4 Dec 2026): Live Media now captures the device's internal sound.** The owner's tablet test showed Live Media translating the microphone: the Android app's Live media section ran the web (microphone) engine; the native AudioPlaybackCapture service was only behind a secondary button. Fixed with `screens/NativeMedia.tsx` (one Start → native capture) and by removing the microphone source from `MediaActivity`/bridge. APK 3.3.3 / 30303 (same debug signature) + new ZIP. Tests: Android 188, e2e-33 61, app 270 — simulated only. **Open items: the owner must confirm on the tablet (a) internal audio translation (`docs/LIVE_MEDIA_INTERNAL_AUDIO.md`) and (b) the 3.3.2 permission fix.**

**3.3.2 (Android compatibility hotfix, 4 Dec 2026): the owner's first test on a Samsung Galaxy Z Fold was blocked by a permission loop ("enable it in Settings" although enabled).** Five causes were fixed in the Android shell and the web app, with a permission panel in Diagnostics; see `docs/ANDROID_PERMISSIONS_HOTFIX.md` for causes, test steps and log collection. APK 3.3.2 / 30302 + new ZIP. Tests: Android 186, app 270, e2e-33 49, e2e 114, e2e-lang 20, server 122 — all simulated. **Open item: the owner must confirm the fix on the phone; do not call it fixed before that, and do not start other work first.**

3.3.1 (web only, Android unchanged) removes the Simple/Full modes again: one unified home, a 5-step setup, automatic migration of the old setting. Targeted tests: app 259 (2 new migration tests), `tools/e2e-33.mjs` 36/36 (rewritten for the unified home and migration), `tools/e2e-lang.mjs` 20/20; the full browser suite was not re-run, at the owner's request.

## Previous state (3.2)

3.2 is visual plus the domain and the interface-language switch; no feature was added or removed. Targeted tests: app 250 (+8 theme), server 113, e2e 114 (full run before the last layout fixes), `tools/e2e-lang.mjs` 20/20 (language switch and layout at 360/390 px), Android 128 with APK 3.2.0 / 30200 rebuilt (debug-signed). Screenshots: `docs/screenshots/3.2/`. **Not deployed; nothing run on the real server, with real keys or on a phone; the Android floating controller was restyled but not seen (no emulator).**

## Previous state (3.1)

3.1 changes only the scope (above); everything in the table below is unchanged except that the calendar, briefings and meeting-memory assistant rows are now **archived** (off, code kept), and the AI language assistant is new (fake-provider tests; SIMULATED in the preview). Targeted regression: app 236, server 108, e2e 110; APK rebuilt as 3.1.0 / 30100. Deployment preparation (same day): Profile → Diagnostics, the `/download/` APK page, `azure.recognition` on in the sample, `docs/GO_LIVE.md` and `docs/REAL_WORLD_TEST_PLAN.md`; app 242, server 113, e2e 112. **Not deployed; nothing run on the real server or a phone.**


| Part | State |
|---|---|
| Monochrome Glass UI (3.2; Hybrid Glass before): home, Activity, Library, Profile, all feature screens, onboarding, lock screen | Complete; 108 e2e checks in headless Chromium; screenshots in `docs/screenshots/` |
| Conversation (auto direction, push-to-talk, face-to-face), Travel | Complete; scripted recognisers |
| Meeting assistant, minutes, speaker names, moments/bookmarks | Complete; stand-in model |
| Camera / image / screenshot / audio / text translators (`src/tools`, `vision.php`, `text.php`) | Complete; fake providers |
| AI assistant, briefings, calendar/tasks (`src/intel`, `src/calendar`) | **Archived in 3.1** (off; code, tests and data kept) |
| AI language assistant (`screens/LanguageAssistant.tsx`, `src/language`, `assistant.php` mode `language`) | Complete; fake provider |
| Documents: Word, real PDF (HarfBuzz), TXT, owner's templates, read-aloud; library with folders/tags/bin/versions | Complete; .docx validated, PDF generated in Node; never opened on a phone or in Microsoft Word |
| Accounts, devices, E2E sync (`src/sync`, `sync.php`, `devices.php`, `install.php`) | Complete; real PHP against a throwaway local MariaDB |
| App lock (WebAuthn / BiometricPrompt) | Written; never used with a real fingerprint or face |
| Android app (`android/`) | Builds (debug APK `release/khmer-live-android-debug.apk`, versionCode 30300 / 3.3.0; it loads the hosted web app, so interface changes come from the server); 128 JVM/Robolectric tests reported by the build; **never run on a device or emulator** (no KVM here) |
| iOS (`ios/`, `.github/workflows/khmer-live-ios.yml`) | Source + XcodeGen project; core logic tests run on Linux Swift (39); **never compiled by Xcode, never run** |
| Real services, real phones, real headphones | **Never tested.** No API keys, no devices, no emulator, no Mac |

Test totals and detail: `docs/TESTING_REPORT.md`; all release reports: `docs/RELEASE_REPORT_3.0.md`.

## Architecture

```
app/src/
  core/            platform-neutral engine (runs in browser and Node)
    protocol.ts      messages between screen and engine (ClientMsg / ServerMsg / AudioHeader)
    session.ts       one listening session: recognition → segmenter → translation → voice → ordered audio
    segmenter.ts     cuts stable sentence/clause units out of partial recognition results
    prompt.ts        the interpreter prompt (ported 1:1 to server-php/api/_prompt.php)
    khmerNumbers.ts  digits → Khmer words for the voice
    languages.ts     source languages, Azure locales and voices
    providers/       types, azure-stt, azure-tts (SDK injected), mock (SIMULATED)
  engine/
    TranslatorClient.ts  UI-facing state machine: start/stop/pause, voice gate, reconnect, replay
    link.ts              Link interface + WebSocket link (Node relay)
    localLink.ts         engine in the app, backed by the PHP API  ← the PWA uses this
    phpProviders.ts      Api, PhpTranslator, WhisperHttpStt (recording-based recognition), PhpMeter, Azure token cache
    deviceVoice.ts       the phone's own voice (Web Speech) and FallbackTts (cloud voice → device voice → none)
    dashboard.ts         Usage page data (and example data for the preview)
    minutes.ts           meeting minutes client: transcript in parts → api/summarize.php → merge
  docs/                saved documents: model.ts (SavedDoc, Minutes, Block), library.ts (encrypted IndexedDB, backup),
                       blocks.ts → docx.ts / html.ts / text.ts, khmerBreak.ts (word break points), zip.ts
  web.ts               browser helpers: pick a file, save or share, print
    sdkLoader.ts         loads vendor/speech-sdk.js on demand
  audio/               AudioIO.web.ts (PWA), AudioIO.native.ts (future), pcm.ts (gate, resampler)
  screens/             tab roots Hub (home), Activity, LibraryScreen, Profile; Conversation, Meeting, Home (media),
                       Travel, CameraTranslate, ImageTranslate, AudioTranslate, TextTranslate, Assistant, Briefing,
                       Calendar, SyncSettings, DocView, Transcript, Settings, Usage, DeviceTest, Gate (lock/onboarding)
  ui/                  kit (Glass, Backdrop, Row, Section…), Orb, Nav (floating navigation)
  tools/ intel/ calendar/ sync/ security/ voice/ travel/ native/   3.0 modules
  docs/                library (encrypted IndexedDB), model, docx, pdf + shaper (HarfBuzz), template, reports
  store.ts, i18n.ts, theme.ts, wakeLock.ts, exporter.ts
app/pwa/             manifest, service worker template, head/body snippets, icons, launch images
server-php/api/      auth, session, token, translate, transcribe, summarize, vision, text, assistant, devices, sync,
                     update, usage, dashboard, ping, health, check, _lib, _router, _prompt, _minutes, _db
server-php/install.php  optional isolated database installer (HTTPS + install key)
android/             native Kotlin app (WebView shell, MediaProjection dubbing, share intake, verified updates)
ios/                 native iOS project (XcodeGen, WKWebView, ScreenCaptureKit 27.2+), never compiled
docs/examples/       sample generated documents (fictional meeting)
server-node/         optional relay (Fastify + ws) running core/session.ts; all engine + PHP tests
tools/               build-pwa.mjs, e2e.mjs, e2e-lang.mjs, e2e-33.mjs, make-icons.mjs
```

### Data flow (PWA, FREE mode — the default)

1. Start → `GET api/session.php?mode=…&confidential=…`. The **server** decides the engines for this session from its `spending_mode` ceiling, the requested mode, whether the session is confidential, and what allowance is left: recognition (`whisper` or `azure`), translation, and the permitted voice engines in order.
2. Microphone → 100 ms PCM frames → own gain → voice gate (silence is not sent) → `Session.onAudio`.
3. `WhisperHttpStt` cuts recordings (pause, or pace limit) → `POST api/transcribe.php` → router picks a free Whisper provider → text + language. One recording = one recognition result.
4. `Session` translates each recording in one request (`wholeFinals`): `POST api/translate.php` → PHP builds the prompt → router picks a translation provider → Khmer text streamed back.
5. Subtitle updates; the sentence goes to the first available voice: Azure (token from `api/token.php?purpose=tts`, refused when the free monthly characters are used) → device voice → none. A change is announced.
6. Every 20 s the app reports listening time and its Azure use to `api/usage.php`.
7. `api/dashboard.php` serves the Usage page from the router's state.

Premium path (`azure.recognition` + mode `premium`, or no Whisper provider): the Azure Speech SDK streams from the browser with a token from `api/token.php?purpose=stt`, and the segmenter cuts units from partial results.

### 2.0 flows

- **Navigation** (`App.tsx`): `hub` → `conversation` | `meeting` | `media` | `library` → `doc`; plus settings, usage, device test. Opening a section sets `settings.mode` (`conversation` / `meeting` / `tv`).
- **Conversation:** `session.php?kind=conversation` chooses Azure recognition when permitted (it understands Khmer; free Whisper does not). `Session.listenLanguages()`: Khmer + nine candidates when the partner is automatic; Khmer + partner when chosen; one language when the user pressed "I speak" / "They speak" (`direction`). Target language: Khmer speech → the remembered partner language (`mem.partner`), anything else → Khmer. Voices are chosen per sentence language (`FallbackTts` skips an engine that has no voice for that language, for that sentence only).
- **Meeting:** `useApp.beginRecording(doc)` → every finished line (translated or not) is appended and written to the encrypted library within a second → `endRecording()`. `Library.unfinished()` finds a meeting whose `endedAt` is null after a restart; the home screen offers continue / finish. Modes: live (`speak: true`), silent, minutes (silent + `autoMinutes` on the document screen).
- **Minutes:** `engine/minutes.ts` sends the Khmer transcript in parts (≤ 9,000 characters) to `summarize.php` stage `notes`, then stage `merge`. The server builds the prompt (`_minutes.php`), calls the router with the session's spending mode and confidential flag, and reduces the answer with `kl_minutes_clean()`.
- **Export:** `DocView` → `buildBlocks(doc, {template, labels: docLabels(t), header})` → `toDocx` / `toHtml` (print or preview) / `toPlainText` → `saveOrShare` (share sheet if the browser shares files, else download).
- **Early voice:** in `Session.translateUnit`, `speakReady()` sends each completed sentence of the streaming translation to the voice while the rest is still arriving.
- **Media sources** (`AudioIO.web.setSource`): microphone, a media file (played and fed to the translator), or a desktop browser tab (`getDisplayMedia`).

### The router (`server-php/api/_router.php`)

- State in `data/router.json` (one locked file): per provider — today's requests / tokens / audio seconds (day boundary in the provider's own reset time zone), a 60-second window, `cooldown` time, strikes, last latency, and the last **reported** rate-limit headers; per day and month — listening seconds, request counts, Azure use, paid dollars.
- `kl_candidates(kind, mode, confidential)` → ordered providers usable now. FREE: free tier only. AUTOMATIC: free then paid (if budget allows). PREMIUM: paid then free. Confidential: only `confidential_ok`.
- `kl_record()` after every call: success resets strikes; 429/402 → hold for `retry-after`, else 1 min / 5 min / 30 min, then until the daily reset; 401/403 → "bad key" for an hour; 5xx/timeouts → 30 s.
- Empty candidate list → `free_exhausted` (with `resetAt`), `limit_reached` (budget), `not_approved` (confidential) — the app shows each in Khmer and stops. **There is no code path from FREE to a paid provider.**
- Azure is handled alongside: plan F0 = free tier with a monthly allowance counted from the phones' reports (stopping at 97 %), S0 = paid.

### Key decisions

| Decision | Why |
|---|---|
| Browser talks to Azure directly with server-issued tokens | Shared PHP hosting cannot hold streaming connections; also removes a network hop. Microsoft's documented pattern for web apps. |
| Cascade (recognition → LLM → voice) rather than one speech-to-speech model | The only speech-to-speech model listing Khmer is a preview; the cascade allows formal/everyday register, terminology, subtitles and provider choice. |
| Translation from stable partial results | Presenters speak 20–30 s without pausing; waiting for final results would make the voice hopelessly late. |
| Prompt built on the server | The endpoint cannot be used as a general chatbot; terminology (glossary) lives with the keys. |
| Android companion as a small native Kotlin app, not a build of the React Native project | Internal audio capture, a foreground service and an overlay are pure platform work; a lean app builds quickly, stays small, and reuses the PHP API unchanged. The React Native project remains the shared UI for a later unified app. |
| Direction of a conversation from the language heard | Khmer or not-Khmer is a reliable signal; voice-based speaker identification is slower and wrong more often. |
| Minutes shape fixed on the server | The model cannot add fields; empty stays empty. |
| Documents encrypted on the device, no server copy, no sync | Confidential meetings; the owner has not decided to store documents on shared hosting. |
| Latin-only export file names | Khmer names turned into "download" without extension in testing. |
| Provider router in PHP | Free tiers rate-limit; this gives FreeLLMAPI-style pooling without a Node process. |
| Server decides engines and spending per session; the phone can only ask for less | Spending protection cannot be bypassed from a phone. |
| FREE is the default everywhere; paid needs both a `paid` provider and a raised `spending_mode` | The owner's explicit authorisation is a deliberate edit of `config.php`. |
| Meeting mode confidential by default; providers opt in with `confidential_ok` | Free tiers may use data for training; safe unless the owner says otherwise. |
| One translation request per recording in free mode | Free allowances count requests. |
| All browser audio processing off + own gain | Keeps Android out of call mode (Bluetooth quality) and keeps a distant TV audible. Unverified on devices. |
| Khmer-as-source is ignored in TV/meeting mode | A routing-independent guarantee that the app never translates its own voice. |
| No database, JSON files with locks | Nothing to set up, nothing shared with the owner's other sites. |
| React Native + Expo web export as the PWA | One codebase for the PWA today and a native app later. |
| Raw PCM both ways by default | Simplest and lowest delay; costs mobile data (≈115 MB/h up). "Save mobile data" switches the voice to MP3. |

### Security and privacy

- Provider keys exist only in `config.php` on the server (blocked by `.htaccess`, and PHP source is never served).
- Access code → HMAC-signed device token (`data/secret.json` holds the generated secret). Removing a code from `config.php` invalidates its tokens. Wrong codes are rate-limited (8 per 5 minutes per address).
- HTTPS enforced by `.htaccess` and by the API.
- Stored on the server: usage counters, rate-limit timestamps keyed by a hash of the address, the signing secret. **No audio, no text.**
- Stored on the phone: settings, device token, and — only if the user turns it on — text history.
- The speech provider and the translation provider receive the audio/text; their retention policies apply. For confidential meetings check those policies (Azure does not store real-time audio by default).

## Known limitations

- iPhone PWA: no phone-microphone + AirPods combination; no operation with the screen locked (`docs/BROWSER_LIMITS.md`).
- Azure continuous language detection: 10 candidate languages, and it cannot switch language inside one sentence.
- Verb-final languages (Japanese, Korean, German) are translated sentence by sentence, so they lag more.
- Azure use is self-reported by the app; the hard guarantee is Azure's F0 plan itself (it cannot bill).
- Free limits in `config.sample.php` are from public sources of 2 December 2026 and unverified; one source says Groq's free tier shrinks on 14 December 2026.
- The natural Khmer voice is free for about 9 hours a month only; beyond that the device voice (Android) or subtitles (iPhone, which has no Khmer voice).
- Whisper recognises *Khmer* speech poorly, so conversation mode needs Azure recognition.
- Gemini's terms describe the API as not for consumer use; the owner decides whether to use it.
- Free recognition is not streaming: estimated 2.5–10.5 s delay depending on pace (unmeasured).
- Uplink audio is uncompressed.
- `.htaccess` behaviour on the real host is assumed, not verified.

## Not built in 3.0 (decided or deferred — do not assume they exist)

Raw audio recording (deliberately off) · voice-biometric speaker identification (names are typed) · translating existing captions / embedded media · camera overlay of the translation on the picture · server-verified WebAuthn · the PDF Meeting Assistant integration (proposal only) · any measurement with real providers · anything verified on a physical device, emulator or iPhone · a compiled iOS build.

## Next steps, in order

1. Owner: create the subdomain `live.chandyhack.com` (+ AutoSSL); create free keys **Groq, Gemini and Azure Speech F0** (Azure is required for Khmer speech recognition and the natural Khmer voice, see `docs/VOICE_PIPELINE_KEYS.md`); follow `docs/GO_LIVE.md` (upload `release/khmer-live-cpanel.zip`, `config.php`, `api/check.php`, then Profile → Diagnostics and `docs/REAL_WORLD_TEST_PLAN.md`). Deploying needs the owner's go-ahead.
2. First real tests, in this order: Khmer voice (Device test page) → TV/room interpretation → two-way conversation → Android app with YouTube and TikTok (capture, original + Khmer, ducking, Bluetooth) → a 2-hour meeting and a 2-hour media session. Record the timing panel's numbers in `TESTING_REPORT.md`. Expect fixes.
3. Fix what those runs show, before any new feature.
4. iPhone: GitHub Actions iOS workflow + sideloading from Windows (`docs/IOS_BUILD_WINDOWS.md`).
5. Decide: which provider (if any) is approved for confidential meetings; Azure paid voice or not.

## Commands

See `README.md` and `CLAUDE.md`. In short: `npm run setup`, `npm test`, `npm run typecheck`, `npm run build:preview`, `npm run build`, `npm run e2e`, `cd android && ./gradlew test assembleDebug`.
