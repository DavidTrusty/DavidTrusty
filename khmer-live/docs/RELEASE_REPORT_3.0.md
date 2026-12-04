# Khmer Live 3.0 — release report (4 December 2026)

This report collects the reports the 3.0 brief asked for: media compatibility, performance, providers and cost, Android emulator testing, the physical-device checklist, regression, and known limitations. Every statement is labelled with how it is known:

- **[A]** automated test that ran in this sandbox
- **[F]** run against fake or simulated services
- **[D]** from documentation or research, not run
- **[?]** unknown until tested on a real device or service

**Headline:** nothing in 3.0 has been run with a real API key, on a real phone, on an Android emulator, or on an iPhone. The sandbox has no API keys, no virtualisation (so no emulator), and no Mac. Passing simulated tests does **not** mean the release is ready for production.

---

## 1. Media compatibility (Android system-wide dubbing)

How it works: Android's MediaProjection with AudioPlaybackCapture (Android 10+). The user agrees in Android's own dialog every session. The app can capture only audio that the playing app allows to be captured. **DRM is never bypassed**; an app that opts out gives silence and the app says so.

| Source | Expected | Basis | Tested |
|---|---|---|---|
| YouTube (app) | Capturable | Apps targeting Android 10+ allow capture by default (`ALLOW_CAPTURE_BY_ALL`) unless they opt out [D] | [?] |
| TikTok, Facebook, Instagram (apps) | Likely capturable | Same default; any of them may opt out [D] | [?] |
| Chrome / browser video | Likely capturable | Same default [D] | [?] |
| Netflix, Disney+ and other DRM video | **Not capturable**: protected playback is excluded | Platform rule [D] | [?] |
| Phone calls, WhatsApp/Telegram/Zoom calls | **Not capturable** (voice-communication usage is excluded) | Platform rule [D] | [?] |
| Telegram voice messages | Use **Share → Khmer Live** (Audio translator) instead of live capture | 3.0 share target [A: intake code compiles; JVM tests] | [?] |
| Microphone fallback (TV in the room) | Works in the PWA and the Android app | [F] e2e with fake audio | [?] |

**Audio modes** (Android): Khmer + original (ducked), Khmer only (labelled as *lowering* the original, because another app's volume cannot be muted), subtitles only. See `ANDROID_APP.md`.

**iOS:** live capture of other apps is possible only from iOS/iPadOS 27.2 with ScreenCaptureKit, and Apple's picker must be confirmed every session [D]. It has never compiled or run (`IOS_FEASIBILITY.md`).

## 2. Performance

Target: Khmer voice 1–2 s after a sentence ends. **Not guaranteed and not measured.** No real provider was reachable, so no real latency exists yet. Estimates from the design (unchanged from 2.0, `PERFORMANCE.md`):

| Setup | Estimated end-of-speech → first Khmer sound |
|---|---|
| Free (Groq Whisper + free LLM + Azure F0 voice), pace Fast | about 2.5–5.5 s |
| Free, pace Balanced (default) | about 3–7.5 s |
| Azure streaming recognition (premium, or F0's 5 h/month) | about 2–4 s |

What 3.0 changed:
- **One tap from opening the app to translating.** The home Start button starts TV-style translation directly; 2.0 needed a section first.
- Instant replay keeps the last 12 sentences' audio in memory, so replaying makes no new request.
- Travel phrases are cached, encrypted, after their first translation: no network and no delay afterwards.
- The orb takes the microphone level through an Animated value, with no React re-render per audio frame.
- Glass blur can be switched off (Appearance → solid surfaces) on slow devices.

**Measured here [A]:** PDF generation in Node takes about 150–225 ms for a 600-line transcript. The built-in per-sentence timing panel (Profile → Usage) is ready for the real benchmark; the procedure is in `PERFORMANCE.md`.

## 3. Providers and cost

Unchanged from the research of 2 December 2026 (`API_SETUP.md`), **not re-verified** for this release:
- Recognition: Groq Whisper (free, two models).
- Translation: Gemini Flash-Lite, Groq, SEA-LION, Cloudflare and OpenRouter free tiers.
- Voice: Azure F0, about 9 h a month, then the phone's own voice.

Default mode is **FREE**, and paid services are never used automatically. Each new 3.0 endpoint (vision, text, assistant, summarize) goes through the same router and the same FREE/confidential rules, with tests [A].

| New 3.0 feature | Uses | Free-tier impact |
|---|---|---|
| Camera / image translation | a vision-capable LLM marked `'vision' => true` | 1 request per photo; live camera mode at most 6 per minute |
| Audio/voice message | Whisper, then translation | about 1 request per 25 s of audio |
| Text translator | LLM | 1 request per text (≤ 5,000 characters) |
| AI assistant | LLM, with only the passages it needs | 1 request per question; meeting memory answers some questions without AI |
| Briefings | none (built on the device); optional AI summary is 1 request | — |
| Sync, devices | your hosting's MySQL (optional) | no AI cost |
| Read-aloud, travel voice | phone voice first; Azure F0 only if permitted | Azure characters |

Expected monthly cost with free tiers: **$0** (hosting not included). Paid use needs both a paid provider in `config.php` and a raised `spending_mode`.

## 4. Android emulator test report

**Blocked.** The sandbox has no hardware virtualisation (no `/dev/kvm`, no `vmx`/`svm` CPU flags), so the Android emulator cannot start. What ran instead, all on the JVM:
- JVM and Robolectric unit tests of the pipeline, updater checks and overlay geometry (counts in `TESTING_REPORT.md`)
- `assembleDebug`: the APK builds

None of these exercise MediaProjection, real audio, the overlay window, the installer or biometrics.

## 5. Physical-device checklist (to do on the owner's phones)

**iPhone (Safari, Add to Home Screen)**
1. The app opens and the welcome screen shows.
2. Glass looks right in Hybrid, Glacier, Titanium and System; solid surfaces works.
3. Home Start: the microphone is asked for once, the orb pulses with your voice, and subtitles appear.
4. AirPods: Khmer voice in the AirPods, and the microphone still hears the TV.
5. Conversation: face-to-face, push-to-talk.
6. Meeting for 30 minutes with the screen on: minutes, Word and real PDF export open in Files.
7. Camera translation; photo from the library.
8. Read-aloud: iPhone has no Khmer system voice, so this needs Azure.
9. App lock with Face ID (WebAuthn).
10. Recycle bin and restore; backup file.

**Android / Samsung**
1. Install the APK (unknown sources).
2. Media dubbing with YouTube, TikTok, Facebook and Instagram, the screen locked after 5 minutes, and Bluetooth headphones.
3. Floating controller: pause, resume, stop, replay, skip, bookmark.
4. Share a Telegram voice message, a screenshot and text into Khmer Live.
5. App update: publish a second versionCode and update from Profile → Updates. The system installer asks; data is kept.
6. Fingerprint lock.
7. Battery and data use after 1 hour.

**Server (translate.chandyhack.com)**
1. `api/check.php` all green.
2. `.htaccess` protections (two URLs in `INSTALL_CPANEL.txt`).
3. Optional: `install.php`, then sync two devices; revoke one.

## 6. Regression report (2.0 features after the 3.0 redesign)

| 2.0 feature | Status |
|---|---|
| Media translation (mic, file, tab) | [A][F] e2e: SIMULATED banner, Khmer subtitles, audio scheduled, wake lock |
| FREE mode never calls paid; refuses with Khmer message and reset time | [A][F] |
| Confidential meeting refusal without approved provider | [A][F] |
| Two-way conversation, direction by language | [A][F] |
| Meeting, minutes ("not stated", recommendations separate), Word/PDF/TXT | [A][F]. PDF is now a real file (HarfBuzz-shaped Khmer) with print as fallback |
| Saved documents encrypted on device; search; favourites | [A][F]. Delete now goes to the recycle bin |
| Usage dashboard labels estimates vs provider numbers | [A][F] |
| Device test page (no verdicts) | [A][F] |
| Offline shell (service worker) | [A][F] |
| Settings (voice, speed) remembered | [A][F]. Settings moved under Profile; the 2.x dark/light theme was replaced by the four appearances |

Test totals for this release are in `TESTING_REPORT.md`.

## 7. Known limitations

- No real provider, phone, emulator or iPhone test (see the headline).
- The 1–2 s target is not reachable with free batch recognition; expect 3–7 s.
- Browsers cannot capture other apps' audio. System-wide dubbing exists only in the Android app, and on iOS 27.2+ only as untested code.
- "Khmer only" on Android lowers the original; it cannot mute another app.
- iPhone has no Khmer system voice: read-aloud and travel voice need Azure there.
- The browser app lock is a local screen lock (WebAuthn without a server check).
- Sync: a document deleted on one device while edited on another stays deleted on the first device.
- Calendar reminders work only while the app is open. The `.ics` export carries alarms for the phone's calendar.
- Camera mode does not overlay the translation on the picture.
- Word templates: the placeholder is looked for only in the document body.
- iOS sideloading with a free Apple Account must be redone every 7 days.
- Nothing has been deployed; translate.chandyhack.com still needs the owner's go-ahead.
