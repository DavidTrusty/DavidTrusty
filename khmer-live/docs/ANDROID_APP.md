# Khmer Live for Android (3.0 "Hybrid Glass")

Version 3.0.0 (versionCode 30000) · 4 December 2026 · source in `android/` · test build in
`release/khmer-live-android-debug.apk` · related: `docs/NATIVE_BRIDGE.md` (web ⇄ native contract),
`docs/ANDROID_RELEASE.md` (release key, publishing updates, moving from the test build)

> **Status in one sentence: the app compiles, passes Android lint with 0 errors, its logic is tested
> on a computer (JVM and Robolectric), and it has NEVER been run on a phone, a tablet or an emulator.**
> The build machine has no hardware virtualisation (`ls /dev/kvm` → "No such file or directory";
> `grep -cE 'vmx|svm' /proc/cpuinfo` → `0`), so no emulator could be started.
> Every statement below carries one of these labels:
>
> - **[unit-tested]** — proven by an automated JVM test with scripted or fake services.
> - **[php-tested]** — proven against the real PHP backend (`server-php`, started with `php -S` by the test) with *fake* upstream providers.
> - **[Robolectric-tested]** — an Android component (activity, notification, intent, content resolver) run on the JVM under Robolectric 4.18.1 (Android 16 framework classes). This is closer than a plain unit test but it is **not** a device: no real WebView engine, no Keystore, no audio, no One UI.
> - **[compiled-only]** — written against the Android SDK, compiles, passes lint; never executed.
> - **[untested-on-device]** — an expectation about Android, Samsung's One UI or another app, from documentation and general knowledge, not observed.
>
> No real provider (Groq, Gemini, Azure …) was contacted.

## What is in the app

The main screen is the **Khmer Live web app** (`https://live.chandyhack.com/` by default) in a
WebView — the same Home, six features, glass navigation, documents and meetings as the website.
The native part adds what a website cannot do (CLAUDE.md rule 16): translating **other apps' audio**
(YouTube, TikTok …), receiving files shared from Telegram and other apps, fingerprint/face lock,
meetings that keep running with the screen off, saving/sharing/printing files, and verified updates.

| Part | Where (`android/app/src/main/java/com/chandyhack/khmerlive/…`) | State |
|---|---|---|
| Web shell: WebView, origin routing (other sites → browser), permissions for the page's microphone/camera, file chooser with camera photo, back button/gesture, Khmer offline page (no internet / bad certificate / page crashed), edge-to-edge, splash | `web/WebActivity.kt`, `EdgeToEdge.kt`, `res/layout/activity_web.xml` | [Robolectric-tested] load, routing, offline page; the rest [compiled-only] |
| Bridge `window.KhmerLiveNative` v1, origin check on every call, events | `web/NativeBridge.kt`, `web/BridgeJson.kt`, `web/OriginGuard.kt` | [unit-tested] + [Robolectric-tested] |
| Share targets: images, audio (Telegram voice: ogg/opus, m4a, mp3, aac, wav), text; ≤ 50 MB; up to 10 per share | `web/ShareIntake.kt`, `web/ShareStore.kt` | [unit-tested] + [Robolectric-tested] |
| Save to Downloads/Khmer Live, share sheet, print | `web/FileOps.kt`, `web/FileNames.kt` | names [unit-tested]; [compiled-only] |
| Fingerprint / face / screen lock | `web/Biometrics.kt` | [compiled-only] |
| Meeting foreground service (screen off) | `meeting/MeetingService.kt` | notification [Robolectric-tested]; service [compiled-only]; background recording [untested-on-device] |
| Verified in-app updates | `update/*` | checks [unit-tested]; download/install [compiled-only] |
| Live media screen, settings, advanced screen (long-press the logo on the splash or offline page) | `MediaActivity.kt`, `AdvancedActivity.kt` | [compiled-only] |
| Media notification (Pause/Resume, Say again, Skip, Stop) | `Notifications.kt`, `core/NotificationPlan.kt` | [unit-tested] plan + [Robolectric-tested] notification |
| Floating glass controller | `Overlay.kt`, `WaveformView.kt`, `core/OverlayGeometry.kt` | geometry [unit-tested]; view [compiled-only] |
| Capture service (MediaProjection / microphone) | `TranslateService.kt` | [compiled-only] |
| Recording chunker, pipeline (ordered exactly-once, ≤ 2 recognitions, epochs), backlog speed-up, manual skip/replay, clip-change detector, music/silence gate, voice fallback chain, usage, API client | `core/*` | [unit-tested] (API + voice chain also [php-tested]) |
| Voices: Azure Speech SDK with a 10-min token, phone's own TTS, PCM player | `VoiceEngines.kt` | [compiled-only] |

What the app does **not** do: no analytics, no notification/accessibility/screen-content access, no
audio stored anywhere, no provider key, no attempt to capture apps or content that Android protects,
no silent installs.

## Installing on a Samsung phone or tablet

Requirements: Android 10 or newer (One UI 2+), ARM (every Samsung Galaxy is). APK size 34.3 MB
(mostly Microsoft's Speech SDK).

1. Copy `khmer-live-android-debug.apk` to the phone (USB, Google Drive, Telegram "Saved messages")
   and tap it in **My Files**.
2. Samsung asks to allow installing from that app: **Settings → Allow from this source**, back,
   **Install**. Play Protect may offer to scan — allow it, then install.
3. Open **Khmer Live**. The splash (Khmer Live logo, «អ្នកបកប្រែផ្ទាល់ខ្លួនរបស់អ្នក») is replaced by the web app.
4. **This is a test build** (debug key). The app says so once a week («នេះជាកំណែសាកល្បង»). A
   later release build cannot update it: you must back up documents, uninstall, install the release
   (`docs/ANDROID_RELEASE.md` §5). For the father's everyday phone, wait for the release build.

All of this is [untested-on-device].

### Permissions — in the order they appear, with the app's Khmer wording

Nothing is asked at install. Each permission appears only when its feature is first used:

| # | When | Android's dialog | App's own text around it |
|---|---|---|---|
| 1 | The web app first uses the microphone (Start, Conversation, Meeting) | "Allow Khmer Live to record audio?" → *While using the app* | if refused: «មិនបានអនុញ្ញាត។ អាចបើកវិញក្នុង ការកំណត់ → កម្មវិធី → Khmer Live → ការអនុញ្ញាត។» |
| 2 | Camera feature, or "take photo" in a file picker | "Allow Khmer Live to take pictures and record video?" | same refusal text |
| 3 | First meeting, or first live media (Android 13+) | "Allow Khmer Live to send you notifications?" | (no text; asked once; refusing still lets it work, controls stay in the app) |
| 4 | Live Media → Start | record audio (if not yet given), then the explanation «ការអនុញ្ញាតឱ្យស្តាប់សំឡេង — បន្ទាប់ពីនេះ ទូរសព្ទនឹងសួរថា តើអនុញ្ញាតឱ្យ Khmer Live ចាប់យកអ្វីដែលកំពុងចាក់ឬទេ។ សូមចុចយល់ព្រម។», then Android's "Start recording or casting with Khmer Live?" → *Start now*. **Every time**: Android does not allow remembering it. If refused: «មិនបានអនុញ្ញាតឱ្យចាប់យកសំឡេងទេ។ ចុច «ចាប់ផ្តើមបកប្រែ» ម្តងទៀត បើចង់សាកឡើងវិញ។» |
| 5 | Floating controller switched on | Android's "Appear on top" settings page | «សូមអនុញ្ញាត «បង្ហាញលើកម្មវិធីផ្សេង» សម្រាប់ Khmer Live រួចត្រឡប់មកវិញ។» |
| 6 | Protected documents (app lock) | fingerprint / face / PIN prompt «បញ្ជាក់ថាជាអ្នក» | — |
| 7 | First in-app update | "Allow from this source" for Khmer Live, then Android's "Do you want to update this app?" | «ដំបូង Android ត្រូវការការអនុញ្ញាត៖ សូមបើក «អនុញ្ញាតពីប្រភពនេះ» សម្រាប់ Khmer Live រួចត្រឡប់មកវិញ។» |

Dialog wording on One UI and the exact order: [untested-on-device].

## Live media translation

1. In the web app: **Live Media** (calls `startMedia`) — or the native screen «បកប្រែវីដេអូផ្ទាល់».
2. Permissions (above), then leave the app and play a video.
3. The Khmer voice interprets until **បញ្ឈប់ការបកប្រែ** (app, notification, floating controller).

Server side unchanged: `session.php?mode=free&confidential=0&kind=tv`, `transcribe.php`,
`translate.php` (`mode: "tv"`), `token.php`, `usage.php`. The app holds no provider key — only the
device token handed over by the web app (`setSession`, stored with an Android-Keystore key) and a
10-minute Azure token. [unit-tested] + [php-tested]

### Free first (rule 9)

- Spending mode `free` unless changed; the server caps whatever is asked. [unit-tested]
- `402 free_exhausted` / `limit_reached`: the session **stops**, the Khmer message
  «ចំនួនប្រើឥតគិតថ្លៃអស់ហើយ។ កម្មវិធីមិនប្តូរទៅសេវាបង់ប្រាក់ដោយខ្លួនឯងទេ។» with «អាចប្រើវិញនៅ …»,
  a notification, nothing more is sent. [unit-tested] + [php-tested: a paid provider configured next
  to the exhausted free one was never called]
- Azure voice allowance used up → phone's voice → subtitles only, announced in Khmer. [unit-tested] + [php-tested]
- The server says `simulated` → the app refuses to start and says so; it never shows invented translations. [php-tested]

### New in 3.0

| Feature | Behaviour | State |
|---|---|---|
| **Music / silence gate** («មិនបកប្រែតន្ត្រី និងភាពស្ងាត់», on by default, phone-audio source only) | A recording is not sent when it is ≥ 2 s of steady sound without the level dips of speech (25 ms slices: level spread < 3 dB, < 2 % of slices 15 dB under the loud ones) and with a tonal spectrum (flatness < 0.3 in 312 Hz–4 kHz). Deliberately conservative: when in doubt it sends. Shown as «♪ តន្ត្រី — មិនបកប្រែ». Saves free requests during songs/intros. | [unit-tested] on synthetic tones, chords, noise, speech-like signals; never on real music — expect misses with sung vocals, and possibly speech over steady music being skipped [untested-on-device] |
| **Skip** («រំលង») | Stops the sentence being spoken at once and drops everything queued (recordings, the translation in flight, the Khmer queue), clears the context; reported «⏭ បានរំលងការបកប្រែនេះ» | [unit-tested] |
| **Say again** («និយាយម្តងទៀត») | Speaks the last Khmer sentence once more, before anything queued | [unit-tested] |
| **Remember this moment** («ចងចាំពេលនេះ») | Keeps time + Khmer + source text in memory (max 200) for the web app (`mediaBookmarks()`); nothing written to storage | [unit-tested] |
| `kind=tv` | tells `session.php` this is media translation | [unit-tested] |
| Adaptive speed | Speech waiting > 2.5 s → next sentences up to +30 % faster; > 14 s → oldest waiting audio dropped (phone-audio source only, subtitles kept, «⏭» shown); never in microphone/meeting use | [unit-tested] |

### Scrolling between clips (Shorts / TikTok / Reels) — limits

Only the captured audio is used (no notification, accessibility or screen reading). A clip change
is declared after ≥ 250 ms of digital silence followed by a different spectral shape, after ≥ 2.5 s
of silence, or on an abrupt change of shape and level without silence. Then the old clip's queued
speech, translation and context are dropped («⏭ វីដេអូថ្មី»). [unit-tested] on **synthetic signals only**.
Expect: false alarms that lose a sentence (clean pauses before a speaker change), misses on
cross-fades or similar voices (the tail of the old clip is spoken into the new one). Whether these
apps leave 250 ms of silence when swiping: [untested-on-device]. Switch: Advanced/settings «ដឹងពេលប្តូរវីដេអូ».

### Floating glass controller

A pill on top of other apps: live dot, language, a **waveform of the Khmer voice level** (real level
from the app's own player; a calm pattern while the phone's TTS speaks because its level is not
visible to the app), subtitle toggle, minimise. Tap to expand: Pause/Resume, Say again, Skip, Remember,
Stop, Hide. Hidden → the notification says «ប៊ូតុងអណ្តែតត្រូវបានលាក់» and the media screen offers «បង្ហាញប៊ូតុងអណ្តែតវិញ».
Minimised → a small dot. Drag anywhere; on release it snaps to the nearer left/right edge, never into
the bottom-centre 22 % band (where video apps put their own controls and swiping happens), never under
the status bar/cutout. Position is stored as fractions, so it survives rotation and fits tablets.
Light/dark follows the system; animations off when the system's animations are off.
Geometry [unit-tested]; the view itself [compiled-only]; how it looks on One UI [untested-on-device].

### Audio modes — "Khmer only" is ducking

Android has **no** official way for one app to mute another. The only tool is audio focus
"transient, may duck", which asks the playing app to lower its volume (it may ignore it or pause).

| Mode | What it does | State |
|---|---|---|
| **សំឡេងខ្មែរជាចម្បង** — Khmer priority (default) | "may duck" focus while Khmer speaks | logic [compiled-only]; effect per app [untested-on-device] |
| **លាយគ្នា** — Mixed | no focus request | [compiled-only] |
| **ខ្មែរខ្លាំងបំផុត** — Khmer strongest | "may duck" focus for the whole session: the video stays **lowered (ducked), not muted**; the screen says «Android មិនអនុញ្ញាតឱ្យកម្មវិធីមួយបិទសំឡេងកម្មវិធីផ្សេងទេ …» | [compiled-only] / [untested-on-device] |

The Khmer voice is played with usage `ASSISTANT` (cannot be re-captured); if it is silent or on the
wrong volume slider on Samsung, Advanced → «ឆានែលសំឡេងខ្មែរ» → មេឌៀ. [untested-on-device]

### Media compatibility

**Not one app was tested (3.3 included).** This table can only be filled in on a real phone; use `docs/REAL_WORLD_TEST_PLAN.md` row 7 and write the result into the last column. Android lets an app's audio be captured only if the app allows it
(default for modern apps), the usage is media/game/unknown, and the content is not DRM-protected.
Blocked apps deliver silence; after ~20 s the app shows «មិនឮសំឡេងពីកម្មវិធីដែលកំពុងចាក់ទេ … អាចប្តូរទៅ «មីក្រូហ្វូន»».

| App | Expectation (not verified) | Tested |
|---|---|---|
| YouTube | probably capturable; bought/rented films protected | **not tested** |
| YouTube Shorts | as YouTube | **not tested** |
| TikTok | unknown, likely capturable | **not tested** |
| Facebook videos | unknown, likely capturable | **not tested** |
| Facebook Reels | unknown, likely capturable | **not tested** |
| Instagram Reels | unknown, likely capturable | **not tested** |
| Chrome (web video) | ordinary sites probably; DRM sites silent | **not tested** |
| Samsung Internet | as Chrome | **not tested** |
| Podcast apps | each app decides | **not tested** |
| Spotify | likely blocks capture | **not tested** |
| Netflix / Disney+ / paid film apps | protected (DRM): silence, by design; Khmer Live does not try to get around it | **not tested** |

3.3 on Android: Skip and **Catch up** in the floating controller, a delay badge, "New video — previous translation cleared", automatic pause when headphones are unplugged, voice held during a short audio-focus loss, duplicate-sentence filter, stop after 15 minutes of silence, and voice preview buttons in the media screen. The overlay was restyled earlier and has **not been seen on a phone** (no emulator).

## Meetings with the screen off

When the web app starts a meeting it calls `startMeetingService`: a foreground service of type
*microphone* with the notification «កំពុងកត់ត្រាកិច្ចប្រជុំ» (timer + «បញ្ឈប់»), a partial wake lock
(max 6 h, released at stop), and the WebView is **not** paused while the activity is in the background.
**Verified:** the notification's content and that its Stop button sends the stop action to the web
screen [Robolectric-tested]. **Assumed, not verified:** that Chromium keeps the page's microphone,
timers and network running with the screen off and the app in the background, and that One UI's
battery manager leaves it alone [untested-on-device]. If a meeting stops recording when the screen
turns off: Settings → Apps → Khmer Live → Battery → **Unrestricted**, and report it.

## Updates

Every 6 h (and on «ពិនិត្យឥឡូវ») the app reads `<web address>/api/update.php?platform=android`,
verifies size, SHA-256, package name, version and signing certificate (= manifest = installed app),
then lets Android's installer ask the user. Never silent. [unit-tested] checks, [compiled-only] install.
Details and publishing: `docs/ANDROID_RELEASE.md`.

## Battery and mobile data (estimates, not measurements)

- Live media uplink: one WAV per recording, 32 kB per second of sound ≈ **115 MB per hour** of continuous speech; silence and (with the gate) music are not sent. Azure voice downlink ≈ 170 MB per hour *of Khmer speech* (raw PCM).
- The WebView itself: the web app's own traffic (text, small); the page is cached by the browser engine.
- Battery: similar to a voice call over Wi-Fi/4G during live media or a meeting. A meeting holds a partial wake lock (max 6 h).
- Samsung's battery optimiser may stop background work: Settings → Apps → Khmer Live → Battery → Unrestricted. [untested-on-device]

## Device test checklist

Attach `adb logcat -s KhmerLive chromium AndroidRuntime` if possible. Stop at the first failure.

**Shell**
- [ ] Installs, opens, splash then web app; Khmer readable; status bar not covering content (edge-to-edge), light and dark.
- [ ] Airplane mode at start → Khmer offline page, «ព្យាយាមម្តងទៀត» works afterwards.
- [ ] A link to another site opens Chrome; back gesture goes back in the web app, then leaves.
- [ ] Long-press the logo on the offline page → advanced screen.
- [ ] Sign in; the web app's microphone works (permission 1); camera translation (permission 2); file picker with "take photo".

**Share / files**
- [ ] Telegram: share a voice message → Khmer Live → the web app receives it. Also a screenshot and a text. A 60 MB video file → «ឯកសារធំពេក».
- [ ] Export a document: Save → Downloads/Khmer Live; Share → Telegram; Print → Save as PDF.
- [ ] App lock with fingerprint.

**Live media**
- [ ] Start from the web app; capture consent; YouTube in a foreign language: Khmer voice + subtitles; no echo loop.
- [ ] Fill in the compatibility table (voice heard? delay? video quieter in "Khmer priority"? hint shown?).
- [ ] Notification: Pause/Resume, Say again, Skip, Stop. Floating controller: drag, snap, bottom band avoided, minimise, hide/show, rotate, tablet.
- [ ] Music video: «♪ តន្ត្រី» shown during songs, speech still translated.
- [ ] Shorts/TikTok: swipe mid-sentence; count false «⏭ វីដេអូថ្មី» in one long video.
- [ ] Free allowance exhausted (set a provider's `rpd` to 2): Khmer stop message with reset time; nothing paid used.

**Meetings and updates**
- [ ] Meeting, screen off 10 min: still recording? Stop from the notification: does the web app stop?
- [ ] Publish a higher test version signed with the same key → update card → Android's installer → data kept.

## Known risks — most likely to need fixing on the first real run

1. Foreground service types (`mediaProjection|microphone`, meeting `microphone`) on Android 14–16 / One UI.
2. WebView in the background during meetings (Chromium throttling, microphone in a hidden page).
3. Media notification without a MediaSession: One UI may show it as a plain notification with buttons.
4. Azure Speech SDK on a real device (token auth, region, SSML).
5. Thresholds tuned only on synthetic signals: ducked-capture level, clip-change detector, music gate.
6. `ASSISTANT` usage routing on Samsung.
7. Capture may end when the screen locks on newer Android versions.
8. Edge-to-edge insets and the glass look on One UI were never seen.

## Building and tests

```bash
cd khmer-live/android
# once: Android SDK with platforms;android-36 and build-tools;36.0.0; local.properties with sdk.dir=…
ANDROID_HOME=/opt/android-sdk ./gradlew clean test assembleDebug lintDebug
# → app/build/outputs/apk/debug/app-debug.apk
```

Behind a rate-limited network (Maven Central answered HTTP 429 for Robolectric's large jars on the
build machine) point Robolectric and Gradle at Google's Maven Central mirror:
`ROBOLECTRIC_REPO_URL=https://maven-central.storage-download.googleapis.com/maven2` (read by
`app/build.gradle.kts`) plus a local Gradle init script that adds the same URL as the first repository.

Result on 4 December 2026 (build machine, Linux, JDK 21):
- `test`: **128 tests, 0 failures, 0 skipped** per variant (debug and release unit tests both run):
  110 plain JVM tests (5 of them [php-tested] with PHP 8.3 starting `server-php`; among them PipelineTest 21,
  ApiClientTest 12, TransitionDetectorTest 11, UpdateLogicTest 6, MusicGateTest 6, OriginGuardTest 6,
  OverlayGeometryTest 5, ShareStoreTest 5) and 18 Robolectric tests (`NativeBridgeRobolectricTest` 7,
  `NotificationsRobolectricTest` 4, `ShareIntakeRobolectricTest` 4, `WebActivityRobolectricTest` 3).
- `lintDebug`: **0 errors**, 21 warnings (11 unused resources, 3 overdraw, 2 SetTextI18n, and single
  InlinedApi, RtlSymmetry, PluralsCandidate, ChromeOsAbiSupport, AppBundleLocaleChanges, KtxExtensionAvailable), 1 hint.
- `release/khmer-live-android-debug.apk`: 34,263,933 bytes, SHA-256
  `a2ed8e584fb9b15b0fb576e7620b84969420bae4d57a9394280eb9c9bed83a54`, signed (APK Signature Scheme v2)
  with the build machine's **debug** certificate, SHA-256
  `05d3eef29baceb6b70254db2384e1378c71d341e982eef8b38a20fc1b0b2c30c` (`CN=Android Debug`).

Versions: Gradle 8.14.3 (wrapper), Android Gradle Plugin 8.13.2, Kotlin 2.2.21, compileSdk/targetSdk 36
(Android 16), minSdk 29, build-tools 36.0.0, JDK 17 bytecode. Dependencies: OkHttp 4.12.0, Microsoft
Speech SDK `client-sdk` 1.53.1, AndroidX Core 1.18.0 (FileProvider only; 1.19 needs compileSdk 37).
Tests: JUnit 4.13.2, MockWebServer 4.12.0, org.json 20260814, Robolectric 4.18.1.

Release builds: `docs/ANDROID_RELEASE.md` (key from `keystore.properties` or `KL_*` environment
variables; `assembleRelease` refuses to run without one).
