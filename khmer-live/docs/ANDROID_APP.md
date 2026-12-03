# Khmer Live for Android (native companion app)

Version 0.1.0 · 3 December 2026 · source in `android/` · debug build in `release/khmer-live-android-debug.apk`

> **Status in one sentence: the app compiles, its logic is unit-tested on a computer, and it has
> NEVER been run on a phone, a tablet or an emulator.** No device and no emulator were available.
> Every statement below carries one of these labels:
>
> - **[unit-tested]** — proven by an automated test on the JVM (`./gradlew test`), with scripted or fake services.
> - **[php-tested]** — proven against the real PHP backend (`server-php`, run with `php -S`) with *fake* upstream providers.
> - **[compiled-only]** — written against the Android SDK, compiles, passes Android lint with 0 errors; never executed.
> - **[untested-on-device]** — an expectation about how Android, Samsung's One UI or another app behaves; taken from Android's documentation and general knowledge, not observed.
>
> No real provider (Groq, Gemini, Azure …) was contacted at any point.

## What it does

The PWA can only listen through the microphone. The Android app can listen to **what the phone itself is playing**:

1. Open Khmer Live, press **ចាប់ផ្តើមបកប្រែ**, accept Android's capture dialog, leave the app.
2. Play anything — YouTube, Shorts, TikTok, Facebook, Instagram, a browser, a podcast.
3. A Khmer voice interprets what is being said, through the Bluetooth headphones or the speaker, until **បញ្ឈប់ការបកប្រែ** (in the app, in the notification, or on the floating controller).

It uses the same PHP backend as the PWA, unchanged: `auth.php`, `session.php`, `transcribe.php`, `translate.php`, `token.php`, `usage.php`, `ping.php`. The backend still decides engines and spending; the app holds no provider key, only the device token from `auth.php` (encrypted with an Android Keystore key) and, for the natural voice, a 10-minute Azure token from `token.php`.

| Part | Where | State |
|---|---|---|
| Recording chunker (port of `WhisperHttpStt`: pause cut, quietest-point cut at the pace limit, long-pause flush, stretch) | `core/RecordingChunker.kt` | [unit-tested] |
| WAV writer, level meter, gain | `core/Pcm.kt` | [unit-tested] |
| Digits → Khmer words for the voice (port of `khmerNumbers.ts`, same test vectors) | `core/KhmerNumbers.kt` | [unit-tested] |
| API client, error mapping (`free_exhausted`, `resetAt`, 401…), streamed translation split at `0x1E` | `core/Api.kt` | [unit-tested] + [php-tested] |
| Pipeline: ≤ 2 recognitions at once, results in order, context + language hint with re-check, one translator, ordered exactly-once speech, epochs for clip changes, back-off when offline, stop on refusal | `core/Pipeline.kt`, `core/SpeechQueue.kt` | [unit-tested] |
| Backlog policy (speed-up ≤ +30 %, drop oldest audio beyond 14 s) | `core/BacklogPolicy.kt`, `core/SpeechQueue.kt` | [unit-tested] |
| Voice fallback chain (Azure → phone's voice → subtitles; 402 retires an engine) | `core/Voice.kt` | [unit-tested] + [php-tested] |
| Clip-change detector | `core/TransitionDetector.kt` | [unit-tested] on synthetic signals only |
| "Nothing heard / app blocks capture" hint | `core/SilenceWatch.kt` | [unit-tested] |
| Usage reports, Azure token cache, SSML | `core/UsageMeter.kt`, `core/Api.kt`, `core/Ssml.kt` | [unit-tested] |
| Foreground service, MediaProjection audio capture, microphone capture, notification | `TranslateService.kt` | [compiled-only] |
| Azure Speech SDK voice, phone text-to-speech voice, AudioTrack player, audio focus | `VoiceEngines.kt` | [compiled-only] |
| Screen, settings, access-code dialog, permissions flow | `MainActivity.kt` | [compiled-only] |
| Floating controller | `Overlay.kt` | [compiled-only] |
| Token storage (AES-GCM, Android Keystore) | `Prefs.kt` (`TokenStore`) | [compiled-only] |

What the app does **not** do: no analytics, no notification/accessibility/screen-content access, no history, no audio or text written to storage, no provider key, no attempt to capture apps or content that Android protects.

## Installing on a Samsung phone or tablet

Requirements: Android 10 or newer (One UI 2+). The APK contains ARM libraries only (arm64-v8a, armeabi-v7a) — every Samsung Galaxy phone/tablet of that age is ARM. Size ≈ 30 MB (most of it Microsoft's Speech SDK).

1. Copy `khmer-live-android-debug.apk` to the phone (USB, Google Drive, a message to yourself) and tap it in **My Files**.
2. Samsung asks to allow installing from that app: **Settings → allow from this source**, go back, **Install**. Play Protect may ask to scan an unknown app — allow the scan, then install. (You can switch "install unknown apps" off again afterwards.)
3. This is a **debug build**, signed with a throw-away debug key. It is fine for testing; a later build made on another computer will have a different key, and Android will then ask you to uninstall the old one first (settings are lost, the access code must be typed again).
4. Open **Khmer Live**. First run, in this order:
   1. Press **ចាប់ផ្តើមបកប្រែ**. → **Access code** dialog: type the code from `config.php` (once; it is exchanged for a device token).
   2. Android asks **"Allow Khmer Live to record audio?"** → *While using the app*. This permission is required by Android even for capturing other apps' playback; the microphone itself is only opened when the source is set to "Microphone".
   3. Android 13+: **"Allow notifications?"** → Allow (the notification carries Pause and Stop; if refused, translation still works and the controls are in the app).
   4. A one-time explanation in Khmer, then Android's own dialog **"Start recording or casting with Khmer Live?"** → *Start now* / *Start*. On Android 14+ the app asks for the whole display, so there should be no "single app" choice; if there is, choose **entire screen**. This dialog appears **every time** Start is pressed — Android does not allow remembering it.
5. Leave the app (Home button) and play a video.
6. Optional: Settings → **ប៊ូតុងអណ្តែតលើអេក្រង់** (floating controller) → Android opens "Appear on top" → allow Khmer Live → come back.

All of section 4 is [untested-on-device]: the dialogs' exact wording and order on One UI were not seen.

The server address is in **កម្រិតខ្ពស់** (Advanced), default `https://chandyhack.com/khmerlive`. Plain `http://` is refused.

## What happens after Start

1. `GET api/session.php?mode=free&confidential=0`. The answer decides recognition, translation and the voice engines in order. If the server says `simulated` (no real providers configured) the app **refuses to start** and says so — it has no mock engines and never invents a translation. [php-tested]
2. Audio is read as 16 kHz mono PCM in 100 ms frames, cut into recordings, wrapped as WAV and posted to `transcribe.php` with `X-KL-Spend`, `X-KL-Confidential: 0`, and — when available — `X-KL-Lang` and `X-KL-Prompt`. [unit-tested]
3. Each recording's words go to `translate.php` (`mode: "tv"`, `spend`, `confidential: false`, the last ≤ 6 pairs as context). [unit-tested]
4. The Khmer sentence is shown, and spoken by the first voice engine that works: Azure neural voice (Speech SDK, token from `token.php`, voices and region from `session.php`, SSML prosody rate) → the phone's own Khmer text-to-speech if it has one → subtitles only. Digits are spoken as Khmer words; subtitles keep digits. [unit-tested] for the chain and number conversion, [compiled-only] for the two real engines.
5. Every 20 s: `usage.php` with `{listenSeconds, azureSttSeconds: 0, azureTtsChars}`; a failed report is added to the next. [unit-tested]

### Spending (CLAUDE.md rule 9)

- The app sends spending mode **`free`** everywhere unless someone deliberately changes "ការចំណាយ" in the Advanced area; the server caps whatever is asked at its own `spending_mode`. [unit-tested]
- `402 free_exhausted` / `limit_reached` from `session`, `transcribe` or `translate`: the session **stops**, shows the Khmer message with the `resetAt` time, posts a notification, and sends nothing more. [unit-tested] + [php-tested: a paid provider configured next to the exhausted free one was never called]
- `402` from `token.php` (Azure's free characters used up): the Azure voice is retired for the session and the phone's voice takes over, announced in Khmer; if the phone has no Khmer voice, subtitles only. There is nothing paid after it. [unit-tested] + [php-tested]
- `401`: the stored token is deleted and the access code is asked for at the next Start. [unit-tested] for the error path, [compiled-only] for the dialog.

## The three audio modes — what is and is not verified

Android gives an app exactly one official tool to make *another* app quieter: holding **audio focus of the type "transient, may duck"**. A well-behaved player then lowers its own volume, or Android lowers it for the player. **No official API lets an app mute another app**, and a player may ignore the request or pause instead of ducking.

| Mode (label in the app) | What the app does | State |
|---|---|---|
| **សំឡេងខ្មែរជាចម្បង** — Khmer priority (default) | Requests "may duck" focus when the Khmer voice starts speaking; gives it back when the queue is empty (kept across consecutive sentences, so the video does not pump up and down between them). | Focus request/abandon logic: [compiled-only]. Whether YouTube / TikTok / … actually get quieter, by how much, and whether any of them pauses instead: [untested-on-device]. |
| **លាយគ្នា** — Mixed | No focus request at all. Video and Khmer voice at their own volumes. | [compiled-only]; nothing app-specific to go wrong. |
| **ខ្មែរខ្លាំងបំផុត** — "Khmer strongest" | The same "may duck" focus, held for the **whole session** instead of only while speaking — the video stays ducked all the time. | [compiled-only] / [untested-on-device]. **This is not "Khmer only".** A true Khmer-only mode is not possible with official APIs; the app says so on screen and never claims the video is muted. |

Why not something stronger for "Khmer only": requesting full or transient (non-duck) focus makes media apps **pause** — then there is nothing left to translate. Setting the media volume to zero would silence the Khmer voice as well, because (in stock Android) it shares the media volume. Both were rejected.

Other audio facts:

- **Khmer voice volume** is a gain (20–200 %) applied by the app to its own audio before it reaches Android, so it is independent of the video's volume. Above 100 % loud passages are clipped. [unit-tested] for the gain, [compiled-only] for playback. The phone's own text-to-speech only accepts 0–100 %.
- **Speed** 70–150 %, plus up to +30 % automatically when the voice is behind.
- **Bluetooth stays in the music profile (A2DP)**: the app never enters communication mode and never opens a Bluetooth microphone. In microphone mode it uses the `VOICE_RECOGNITION` source of the built-in microphone. [compiled-only]; which microphone One UI really picks with a headset connected is [untested-on-device].
- **The Khmer voice is played with usage `ASSISTANT`, content type speech.** Reasoning (from Android's documentation): playback capture can only match `MEDIA`, `GAME` and `UNKNOWN`, so the voice cannot come back in — which matters for the phone's text-to-speech, whose audio is played by *another app* (the TTS engine) and therefore is not covered by the `excludeUid(own uid)` rule that protects the app's own player. In stock Android `ASSISTANT` follows the media route and media volume. **Risk:** Samsung has its own assistant plumbing; if the Khmer voice turns out silent, very quiet, or controlled by a different volume slider, switch **Advanced → ឆានែលសំឡេងខ្មែរ → មេឌៀ**. In that setting, while the *phone's* voice is speaking, captured audio is discarded (half-duplex) to avoid a feedback loop. All [untested-on-device].
- **Ducking is also captured.** When the video is ducked, the audio Android hands to the app is very probably ducked too (≈ 14 dB quieter). The chunker therefore uses a much lower "this is sound" threshold for phone audio (0.002) than for the microphone (0.008), and the clip-change detector ignores loudness changes after a pause. [unit-tested] for both rules; whether captured audio really is ducked is [untested-on-device].
- A phone call (or ringing) pauses the session until the call ends. [compiled-only]

## Which apps can be captured

**This section is from Android's documentation and general knowledge. Not one app was tested.**

Android's rule (`AudioPlaybackCaptureConfiguration`, Android 10+): another app's audio can be captured only if **all** of these hold —

1. the playing app allows it: `android:allowAudioPlaybackCapture` is `true`, which is the **default for apps targeting Android 10 (API 29) or newer** and `false` for older targets; an app can opt out in its manifest or at run time (`setAllowedCapturePolicy`);
2. the audio's usage is `MEDIA`, `GAME` or `UNKNOWN` (calls, alarms, notifications, assistants are never capturable);
3. the content is not protected (DRM video usually plays through a secure path that capture cannot see).

When capture is not allowed the app receives **silence** — no error. Khmer Live cannot tell "nothing is playing" from "this app forbids capture" by the audio; its only extra signal is Android's "is media playing" flag. If media is reported playing and 20 s of pure silence arrive, it shows: *"មិនឮសំឡេងពីកម្មវិធីដែលកំពុងចាក់ទេ … អាចប្តូរទៅ «មីក្រូហ្វូន»"*. [unit-tested] for the rule; whether the flag is reliable on One UI is [untested-on-device]. The app does not and must not try to get around an opt-out. The fallback is the **Microphone** source with the sound on the loudspeaker.

Expectation per app (guesses to be replaced by the test results):

| App | Expected | Why (not verified) | Result on your device (fill in) |
|---|---|---|---|
| YouTube | probably yes | modern target SDK, no known opt-out for ordinary videos; purchased/rented films are protected | |
| YouTube Shorts | probably yes | same app as YouTube | |
| TikTok | unknown, likely yes | no public statement; screen recorders are commonly used with it | |
| Facebook (videos, Reels) | unknown, likely yes | same reasoning | |
| Instagram (Reels, Stories) | unknown, likely yes | same reasoning | |
| Chrome (web video) | probably yes for ordinary sites | DRM sites (Netflix etc. in the browser) → silence | |
| Samsung Internet | probably yes for ordinary sites | Chromium-based, same reasoning | |
| Spotify | **likely no** | music services commonly opt out of capture | |
| Podcast apps (Google/YouTube Music, Pocket Casts, …) | varies per app | each app decides | |
| Netflix, Disney+, Prime Video | **no** | protected content | |
| Phone calls, WhatsApp/Messenger calls | **no, by design** | call audio is never capturable | |

For each row, note: Khmer voice heard (yes/no), delay in seconds, whether the video got quieter in "Khmer priority", whether the hint appeared.

## Scrolling between clips (Shorts / TikTok / Reels): the transition detector

Goal: when the listener swipes to the next clip, the Khmer voice must not keep talking about the previous one. **Only the captured audio is used** — no notification listener, no accessibility service, no screen content.

Every 100 ms frame is reduced to its level and a coarse spectral shape (8 bands from 94 Hz to 8 kHz, each in dB relative to the frame's average, floored 40 dB under its strongest band so that loudness does not matter). A clip change is declared in three cases:

| Rule | Condition | Rationale |
|---|---|---|
| **GAP** | ≥ 250 ms of digital silence, and the first second after it differs from the up-to-3 s before it by ≥ 6 dB (RMS over the bands) in spectral shape | A player that stops and another that starts leave a short hole; a pause inside one video continues with the same voice or music |
| **LONG** | ≥ 2.5 s of digital silence | Whatever comes next, the old context is stale and nothing is queued any more |
| **ABRUPT** | no silence, but the last 0.6 s differs from the 2.4 s before by ≥ 10 dB in shape **and** ≥ 6 dB in level, three frames in a row | A hard cut between two clips |

Never twice within 2.5 s; a clip younger than 1.5 s cannot be judged.

On a clip change the app: discards the buffered audio from before the boundary; abandons recordings of the old clip that are waiting or being recognised; cancels the translation in flight and drops queued ones; drops every Khmer sentence that has not started speaking (the one being spoken finishes); empties the translation context, the "previous words" and the language hint. A short "⏭ វីដេអូថ្មី" notice is shown. [unit-tested] for the pipeline side, with scripted services.

**Limits — read this before trusting it:**

- The thresholds were chosen on **synthetic signals** (tones, a crude artificial voice, noise). They have never seen real app audio. Expect to retune them (`TransitionDetector.Config`).
- **False positives** lose one or two sentences: e.g. a video with studio-clean silences where the speaker changes after a pause, or a narrator followed by a music sting after a silent gap. This is by design the rarer error, but it will happen.
- **Misses**: two clips with similar voices and no gap; clips that cross-fade; apps that pre-buffer so there is no silence. A miss costs the tail of the previous clip being spoken into the next (bounded by the backlog rule below) and one translation with stale context.
- Whether TikTok / Shorts / Reels leave ≥ 250 ms of silence when swiping is [untested-on-device].
- It can be switched off: Advanced → **ដឹងពេលប្តូរវីដេអូ**.

### Backlog

Estimated speech waiting (65 ms per character ÷ speed) above 2.5 s → the next sentences are synthesised faster, up to +30 %. Above 14 s → with the **phone-audio** source, the audio of the oldest waiting sentences is dropped (their subtitles stay, a "⏭" notice is shown); with the **microphone** source nothing is ever dropped. If the connection is so slow that more than three recordings wait to be sent, the oldest waiting one is dropped, with the same notice. [unit-tested]

## Robustness

| Situation | Behaviour | State |
|---|---|---|
| No connection at Start | "កំពុងភ្ជាប់ឡើងវិញ…", `session.php` retried after 1, 2, 4 … 30 s | [compiled-only] |
| Connection lost while running | The recording that hit the outage is retried once; then recordings are **not queued** (they would be spoken minutes late) and one recording per back-off interval (1 → 30 s) probes the connection; the session keeps running | [unit-tested] |
| Server error (5xx, 429) | Treated like an outage, not a stop | [unit-tested] |
| Translation fails twice for a sentence | The original words are shown with "(បកប្រែមិនបាន)"; the next sentence goes on | [unit-tested] |
| Android ends the capture (another app starts capturing, the user taps the system "stop sharing" control, and — on recent Android versions — possibly when the screen locks) | The session stops, the app says so and posts a notification; Start must be pressed again (Android does not allow re-using the permission) | [compiled-only] / [untested-on-device] |
| Android kills and restarts the service | Not restarted (`START_NOT_STICKY`): the capture permission died with the process | [compiled-only] |
| Pause | Recorder stopped (the microphone is really closed), queue emptied, voice silenced at once; Resume starts fresh | [compiled-only]; pipeline part [unit-tested] |

## Battery and mobile data

Estimates from the design, not measurements:

- **Uplink:** one WAV per recording, 32 kB per second of sound → about **115 MB per hour** of continuous speech (same as the PWA). Silence is not sent. Downlink: text, plus Azure voice audio as raw 24 kHz PCM (≈ 170 MB per hour *of Khmer speech*; MP3 output would cut that by ~10× — not implemented).
- **Requests:** with the default pace about 10–20 recognition requests and as many translation requests per minute of continuous speech; when the server reports few requests left, recordings get longer (up to 3×).
- **Battery:** continuous audio capture, one FFT per 100 ms (negligible), network every few seconds, audio playback. Expect consumption similar to a voice call over Wi-Fi/4G. Not measured.
- Samsung's battery optimiser can stop background apps. If translation stops by itself after some minutes with the screen off: Settings → Apps → Khmer Live → Battery → **Unrestricted**. [untested-on-device]
- The app takes no wake lock; it relies on the foreground service plus active audio recording keeping the processor awake. [untested-on-device]

## Device test checklist

Do these in order; stop at the first failure and note what you saw. A computer with `adb logcat -s KhmerLive AudioRecord AudioTrack AndroidRuntime` attached helps a lot.

**Install and start**
- [ ] APK installs; app opens; everything is in Khmer and readable.
- [ ] Wrong access code → "លេខកូដមិនត្រឹមត្រូវ"; right code → continues.
- [ ] Permission dialogs appear in the order described; after accepting, the notification "កំពុងស្តាប់" appears.
- [ ] The app does not crash at Start (most likely first failure — see risks 1 and 2).

**Phone audio**
- [ ] YouTube video in a foreign language, phone speaker: Khmer subtitles appear in the app; Khmer voice is heard.
- [ ] Same with Bluetooth headphones: voice in the headphones, music quality unchanged (no "phone call" sound).
- [ ] The Khmer voice is **not** translated again (no echo loop) — with Azure voice and with the phone's voice.
- [ ] Fill in the app table above.
- [ ] An app that blocks capture (try Spotify or Netflix): the Khmer hint appears after about 20 s.

**Audio modes**
- [ ] Khmer priority: video gets quieter while Khmer speaks and comes back afterwards. Note any app that pauses instead.
- [ ] Mixed: video volume never changes.
- [ ] Khmer strongest: video stays quiet all the time; still faintly audible.
- [ ] Volume slider and speed slider change the Khmer voice; phone volume keys change both.

**Scrolling**
- [ ] Shorts / TikTok: swipe in mid-sentence. Does the Khmer voice stop after its current sentence? Does "⏭ វីដេអូថ្មី" appear? Count false alarms during one long normal video.

**Controls and endurance**
- [ ] Pause / Resume / Stop from the notification, from the app, from the floating controller.
- [ ] Floating controller: drag it, hide it (translation continues).
- [ ] Screen off for 10 minutes while a podcast plays: still translating? (see risk 3)
- [ ] Incoming call: translation pauses and resumes.
- [ ] Airplane mode for 30 s: "កំពុងភ្ជាប់ឡើងវិញ…", then it recovers.
- [ ] Microphone source in front of a TV, with headphones and with the loudspeaker.
- [ ] 30 minutes continuous: delay does not grow; the Usage page of the PWA shows the listening time and Azure characters.
- [ ] Free allowance exhausted (set a provider's `rpd` to 2 in `config.php`): the Khmer message with the reset time; nothing paid is used.

## Known risks — most likely to need fixing on the first real run

1. **Foreground-service start on Android 14–16.** The service is declared `mediaProjection|microphone` and started with both types after the capture dialog. If One UI rejects the combination (a `SecurityException` at `startForeground`), the app shows "មិនអាចចាប់ផ្តើមបានទេ". Fix would be starting with `mediaProjection` only. Conversely, if recording were silent with `mediaProjection` only, the `microphone` type is what fixes it — which is why both are requested.
2. **Azure Speech SDK on device.** Token authorisation, region, SSML and PCM output were only compiled. A failure does not crash the app: after three failed sentences the voice falls back to the phone's voice / subtitles and says so. The SDK also brings a 12 MB native library per ABI.
3. **Capture ending when the screen locks.** Newer Android versions stop screen sharing on lock; whether audio-only use is affected on the target device is unknown. If it is, listening with the screen off is not possible with the phone-audio source — only with the microphone source.
4. **`ASSISTANT` usage on Samsung** (volume or routing surprise) — see "Other audio facts"; remedy is the Advanced switch.
5. **Ducked capture / thresholds.** If recordings are never produced in "Khmer priority" mode, the level threshold (0.002) is still too high for ducked audio, or the opposite: constant background music keeps every recording at the maximum length. Both are one-line changes.
6. **Transition detector thresholds** — untuned, see above.
7. **The phone's Khmer voice.** Whether Samsung's or Google's text-to-speech on the device has `km-KH` installed is unknown; without it and without Azure characters there are subtitles only.
8. **`AudioManager.isMusicActive()`** as the "something is playing" signal for the capture hint may be true while the Khmer voice itself plays, or unreliable on One UI → a missing or spurious hint (harmless).
9. **Whisper on music and sound effects.** Phone audio contains music; the server already filters hallucinated segments, but short clips with songs will cost requests and may produce odd sentences.
10. **Edge-to-edge layout on Android 15/16** (status-bar overlap) and the look of the notification/overlay were never seen.
11. **Target SDK.** Built against API 36 (Android 16). API 37 exists; it was not used because the build machine's Gradle 8.14.3 limits the Android Gradle Plugin to 8.13, which is validated up to API 36, and API-37 behaviour changes could not be checked without a device.

## Building

```bash
cd khmer-live/android
# once: Android SDK (command-line tools, platforms;android-36, build-tools;36.0.0) and
#       echo "sdk.dir=/path/to/android-sdk" > local.properties     (not committed)
./gradlew test assembleDebug      # 73 JVM tests (5 of them start the real PHP backend; skipped without php)
./gradlew lintDebug
# → app/build/outputs/apk/debug/app-debug.apk
```

JDK 17+ (built with 21), Gradle 8.14.3 (wrapper), Android Gradle Plugin 8.13.2, Kotlin 2.2.21, compileSdk/targetSdk 36, minSdk 29. Dependencies: OkHttp 4.12.0, Microsoft Speech SDK `client-sdk` 1.53.1; tests: JUnit 4.13.2, MockWebServer, org.json. No AndroidX, no Google Play services.

A release build for regular use needs its own signing key (kept outside the repository) and `minifyEnabled` — not set up.

### Repository note

The repository's root `.gitignore` ignores every `android/` folder and every `*.apk` (rules written for the other project in this repository). To commit this app and the APK, `khmer-live/.gitignore` needs:

```
!/android/
!/release/khmer-live-android-debug.apk
```

`android/.gitignore` then keeps build outputs and `local.properties` out.
