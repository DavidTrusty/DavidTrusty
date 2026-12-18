# Khmer Live 4.2.0: Smart Voice Manager (18 Dec 2026)

**Status:**
- Built and tested with automated tests, scripted or fake servers and a simulated Android bridge only.
- **Not** run against real Azure or Google.
- **Not** tested on a phone.
- **Not** deployed.

**About the request.** It asked for an extension of an existing "4.2.0 Endurance Update". No such version exists in this repository: the latest release was 4.1.1 (commit `ec2f9b4`), which already holds the continuity work (Live Media runs until stopped, no false "No internet"). This release is therefore **4.2.0, built directly on 4.1.1**, with its own rollback checkpoint.

## 1. What the owner and his father get

- **Natural voice for as long as the free allowances last, then a quiet switch.** The voice order is Azure (Piseth / Sreymom) → Gemini voice → phone voice. When one runs out:
  - the next one speaks the next sentence;
  - a single short notice says so;
  - nothing restarts and no consent is asked again;
  - the male/female choice is kept wherever the new voice has both.
- **Automatic recovery:**
  - Azure comes back on the 1st of the month;
  - Gemini comes back the next day;
  - after a brief outage a voice is tried again after a minute (longer if the server asks).

  There is no polling: a provider is only tried when a real sentence needs a voice.
- **Settings → Voice → Compare voices:**
  - the same eight Khmer sentences (everyday, news, film, formal) in every available voice;
  - it shows which voice really spoke;
  - pick a preferred Gemini male/female voice;
  - change the order (km/en, Prism design).
- **AI Usage → Voice:**
  - the active voice and every Azure resource (used / allowance / reset);
  - the Gemini state, characters per provider and switches;
  - estimated hours left and what 150–180 h a month would need.

  Every number is labelled measured / provider-reported / estimate / assumed.
- **Several Azure resources** in `config.php` (no APK rebuild), counted per quota group so shared allowances are never double counted: `docs/AZURE_RESOURCES_4.2.md`.
- **Efficiency:**
  - audio is kept in memory for replay and repeats (≤ 40 sentences / 8 MB, never on disk, cleared at the end);
  - the same sentence is never synthesised twice in parallel;
  - music / applause / symbols are never sent for a voice;
  - characters are counted only when really synthesised.

## 2. Honest limits

- **5–6 hours a day of natural voice is not reachable on free allowances alone.**
  - One Azure free allowance gives roughly 0.65–1.5 h/day, depending on how much of the programme is speech.
  - Microsoft allows one free account per customer; we do not create more.
  - Gemini's free voice limits are not published.
  - Details and arithmetic: `docs/VOICE_CAPACITY_4.2.md`. The rest of the day the phone's own voice speaks, without interruption.
- **Gemini voice:**
  - The adapters follow Google's published guide (endpoint `…/v1beta/interactions`, models `gemini-3.8-flash-tts` and `gemini-3.8-flash-lite-tts`, Khmer listed). They were **never run against Google**.
  - It is off until the owner enables it with the billing-disabled confirmation.
  - It is used for Live media only: on the free tier Google may use the text to improve its products.
- **No offline (local) Khmer voice is shipped.** The candidates were measured with automatic speech recognition (`docs/VOICE_QUALITY_4.2.md`):
  - Meta MMS is CC BY-NC (non-commercial) and has a single voice.
  - Khmer VITS is the best candidate. Recognition error: 26 % for its female voice, 34 % for its male voice, against 12 % for human recordings.
  - Zio: 60 % error.

  Each would add a 36 MB runtime plus a 120–160 MB model, and none was measured on a phone. The `local` slot is reserved; Khmer VITS female is the candidate for a later trial.

## 3. Changes by part

**Server (PHP):**
- `_voice.php`: Azure resources, quota groups, per-resource state, refusal classes (auth 1 h / rate 60 s / error 30 s / quota until month end), `sharedSuspect`, Gemini voice configuration.
- `token.php`: tries up to 3 resources and honours `avoid`.
- `voice.php`: new, Gemini voice. Free only, Live media + preview only, never confidential, ≤ 500 characters, own rate limit and optional daily cap; PCM 24 kHz.
- `usage.php`: `azureRes`, `azureRefused`, `voiceChars`, `voiceSwitches`.
- `session.php`: offers `gemini` and `geminiVoice`.
- `dashboard.php`, `check.php`, `health.php`.
- `config.sample.php`: `azure_resources` and `gemini_tts`.

**Android:**
- `core/VoiceRouter.kt` (router, cache, no-speech rule, Azure refusal classes) and `core/GeminiVoice.kt`.
- Azure `avoid` + a single retry on another resource; usage per resource; switch notices in km/en; outage log entries.
- **Bridge 9:**
  - `previewVoice` / `stopVoicePreview` / event `voicePreview`;
  - `setMediaOptions` `voiceOrder` / `geminiFemale` / `geminiMale`;
  - `mediaDiagnostics().voices`.

  No new permission, no new library.

**Website / app page:**
- `core/voiceRouter.ts`, which matches Kotlin; both are tested against `docs/voice-router-vectors.json`, 9 shared cases.
- `engine/voiceManager.ts`, `engine/geminiTts.ts`.
- `screens/CompareVoices.tsx`, `screens/VoiceUsage.tsx`.
- Diagnostics rows.
- An older app (bridge 8) gets a "needs the 4.2 app" notice and website previews.

**Contract:** `docs/VOICE_MANAGER_4.2.md`.

## 4. Tests (automated only)

| Suite | Result |
|---|---|
| Android JVM/Robolectric | 344 (+24; 17 preview renders skipped), lint 0 errors |
| Website vitest | 440 passed (+42) |
| Server (real `php`, fake providers) | 175 passed (+18, `php-voice42`), run serially |
| Browser e2e (Playwright Chromium + php, FAKE answers, SIMULATED bridge) | e2e 115, e2e-lang 20, e2e-33 79, e2e-35 47, e2e-37 25, e2e-38 36, e2e-39 41, e2e-40 32, e2e-41 66, **e2e-42 65 (new)** |
| Offline voice benchmark | x86 server CPU, not a phone: `tools/voice-eval/` |

- One shared rule was settled during integration: a failing voice rests **at least one minute** even if the server asks for less (rule 24). The Android and website agents had read it differently. Case 9 of the vectors now pins it, and a Kotlin test was updated to match.
- One Android timing test (`manualSkipStopsTheVoice…`) failed once while the browser checks were running at the same time on this 4-CPU machine. It passed 3 times out of 3 on its own and in the final full run. The 4.1.1 report records the same kind of load flake.

**Not tested:** real Azure, real Gemini, any phone, Bluetooth, battery, a 6-hour real session, the end of a real allowance. Owner's checklist: `docs/ACCEPTANCE_CHECKLIST_4.2.md`.

## 5. Compatibility

- APK 4.2.0 / **42000**: same application ID, same signing certificate, same 14 permissions. It updates 4.1.1 in place.
- Settings are kept; `voiceOrder` / Gemini presets get defaults.
- A 4.1.1 APK works with the 4.2 server, because new response fields are additive.
- The 4.2 page works in the 4.1.1 app (bridge 8) with website previews.
- `config.php` needs no change: with no `azure_resources` and `gemini_tts` off, behaviour equals 4.1.1 apart from the new dashboard rows.

## 6. Rollback

`release/rollback-4.1.1/` holds:
- the 4.1.1 cPanel ZIP;
- the 4.1.1 update manifest;
- the 4.1.1 APK, local only and git-ignored; it is also in commit `ec2f9b4`.

To go back:
1. Upload the 4.1.1 ZIP over the site (config.php and data/ are kept).
2. Publish `android-4.1.1.json` as the manifest.

An installed 4.2 APK cannot be downgraded in place. Android requires an uninstall for a lower versionCode, so keep 4.2 on the phone; it works against a 4.1.1 server, which simply offers no Gemini voice.

## 7. Next steps (owner)

1. Upload the ZIP (deployment chat) and install the APK on your own phone first.
2. Optional: enable the Gemini voice (`docs/AZURE_RESOURCES_4.2.md` §7), read its limits in AI Studio, then choose voices in Compare voices.
3. Go through `docs/ACCEPTANCE_CHECKLIST_4.2.md`. After a few days, read **characters per hour (measured)** in AI Usage → Voice.
4. Decide whether to spread Azure evenly across the month (`docs/VOICE_CAPACITY_4.2.md` §4).
