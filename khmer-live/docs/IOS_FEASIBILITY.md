# Khmer Live on iPhone and iPad — what Apple allows

Written 3 December 2026. Research and design only: **no Mac, no Xcode and no iPhone were available. Nothing described here was built, run or tested on a device.** The code in `../ios-poc/` is an uncompiled proof of concept.

How to read the tags: **[V]** read directly in Apple's own documentation or in a post by Apple staff · **[R]** read directly, but it is another developer's report on Apple's forum (unconfirmed by Apple) · **[S]** seen only as a search-result summary · **[M]** from memory, not checked.

## Verdict

**Yes, the requested experience looks buildable on an iPhone or iPad — more fully than expected, but only on the newest system, and it is unproven until tried on a real device.** The brief asked about iOS 26; the current system is **iOS/iPadOS 27** (27.2 is released, 27.3 is in beta [V]), and iOS 27 changed the picture: Apple brought **ScreenCaptureKit** to iPhone and iPad, which lets an ordinary app — after the person agrees in Apple's own prompt — receive the sound of the other apps, keep doing so while YouTube or TikTok is in front, and leave its own voice out of what it hears [V]. Other developers are already building "real-time dubbing" apps on it [R]. On iOS 26 and earlier the only route is the older **ReplayKit broadcast extension**, which can also deliver other apps' sound but is tighter, clumsier and now deprecated [V]. Three things cannot be promised: **one tap** (Apple always shows its own confirmation, every session), **a locked screen** (probably stops capture; unanswered for iOS 27), and **every app** (apps and protected videos can arrive as silence; nobody has reported on TikTok, Instagram or Facebook). Apple's own Live Translation for AirPods does not help: it is for in-person conversation and Khmer is not among its languages [S]. Building needs a Mac with Xcode 27; trying it can cost $0 with a free Apple Account (the install expires every 7 days), and a lasting install costs **US$99 a year** — not to be paid without the owner's approval.

## Requested experience vs what iOS allows

| Requested | iOS/iPadOS 27.2+ (ScreenCaptureKit, route A) | iOS/iPadOS 17–26 (ReplayKit broadcast, route B) |
|---|---|---|
| **Capture other apps' audio** | **Allowed after consent.** `SCStream` with `capturesAudio`, delivered to the app as audio buffers at 16 kHz mono if asked [V]. A developer reports real audio from the Music app and a radio app [R]. | **Allowed after consent.** A system broadcast delivers `.audioApp` buffers to the extension [V]. Format undocumented; a 2018 report got real YouTube audio but silence from Safari on an iOS 12 beta [R]. |
| **Keep running while YouTube is in front** | **Yes, by design**: background mode `screen-capture` — "the app captures and streams screen content while in the background" [V]. Without it the stream ends when the app leaves the foreground [R]. | **Yes for the extension** (the system runs it for the length of the broadcast [M]). The app that speaks must be kept awake by playing audio continuously — a workaround, not a guarantee. |
| **Speak Khmer at the same time, in AirPods** | **Expected yes**: playback audio session with "mix with others" [M]. No microphone is used, so AirPods stay in normal quality (the PWA's hands-free problem does not arise) [M]. Own voice excluded from capture with `excludesCurrentProcessAudio` [V]; reported broken on 27.0, fixed in 27.2 beta 2 [R]. | **Expected yes** for playback [M]. Whether the app's own Khmer voice is fed back into `.audioApp` is **unknown** — no evidence found either way. |
| **Screen locked** | **Unknown.** Asked on Apple's forum in October 2026, no answer [R]. Plan for "the screen stays on" (video apps keep it on anyway). | **Probably not**: screen recording ends when the phone is locked [M]. |
| **One-tap start** | **No.** One tap in Khmer Live, then Apple's content-sharing picker must be confirmed, every session [V]. Realistically 2–3 taps. | **No.** One tap on Apple's broadcast button, then "Start Broadcast" on Apple's sheet, then a 3-second countdown, every session [V for the picker; M for the countdown]. |
| **Continue automatically from video to video** | **Yes** — capture is of the whole device, not of one video; scrolling to the next clip changes nothing [V that full-display capture exists; behaviour unverified]. | **Yes**, same reason [M]. |
| **Apps that block capture** | Call audio (Zoom, Teams) arrives as **silence** [R]. Copy-protected video (films, subscription services) is expected to be silent or black [M]. YouTube, TikTok, Instagram, Facebook, Safari: **no reports found — device test needed**. | Same expectations [M]; Apple notes ReplayKit "is incompatible with AVPlayer content" for in-app recording [V]. Per-app behaviour: **device test needed**. |
| **Indicator while it runs** | A system recording indicator is always shown; it cannot be hidden [M for the exact look on iOS 27]. | Red recording indicator in the status bar / Dynamic Island [M]. |
| **Free of charge** | Backend stays FREE mode. App install: $0 for 7 days at a time, or $99/year for a lasting install. | Same. |

Also: while capture is on, **everything the phone plays goes to the free recognition service** — a voice message, another app's video, a call's ringtone. It must be stopped before anything private is played, and it is not for confidential meetings (the proof of concept is fixed to TV mode, non-confidential).

## Recommended architecture

**Route A on iOS/iPadOS 27.2 or later; route B only if the family device cannot be updated to iOS 27.** The backend does not change at all.

```
ROUTE A — iOS/iPadOS 27.2+ : everything inside the Khmer Live app

  YouTube / TikTok / Facebook / Instagram (in front)
        │ their sound (system-wide, after the person agrees in Apple's picker)
        ▼
  ┌──────────────────────── Khmer Live app (in the background) ────────────────────────┐
  │ ScreenCaptureKit SCStream .audio  (16 kHz mono, own voice excluded, video dropped) │
  │        ▼                                                                           │
  │ Chunker: recordings end at pauses, ≤ 6 s            (same idea as the PWA)         │
  │        ▼  POST WAV                    ▼  POST text                                 │
  │   api/transcribe.php  ──text──▶  api/translate.php ──Khmer text (stream + 0x1E)    │
  │        ▼                                                                           │
  │ Subtitles on screen  +  SpeechPlayer: api/token.php → Azure Khmer voice → play     │
  │                         (audio session: playback, mixed with the video)            │
  └─────────────────────────────────────────┬──────────────────────────────────────────┘
                                            ▼
                                 AirPods: video sound + Khmer voice

ROUTE B — iOS/iPadOS 17–26 (and 27.0–27.1): two processes

  other apps' sound ──▶ Broadcast Upload Extension (run by the system during the broadcast)
                          .audioApp → 16 kHz mono → Chunker → transcribe.php → translate.php
                                   │ Khmer text only: file in the App Group + Darwin notification
                                   ▼
                        Khmer Live app (kept awake in the background by playing silence)
                          subtitles + token.php → Azure Khmer voice → AirPods

  Both routes:  PHP backend unchanged · device token in the Keychain · spending mode "free" ·
                api/usage.php reports · no provider key on the phone · nothing stored
```

Why this shape:

- **Recognition and translation stay on the existing free backend.** Apple's on-device speech recognition and Translation framework could have saved requests, but their language lists are only available at run time and Khmer is not known to be a translation target [M]; the backend already handles Khmer.
- **The voice is fetched by the app from Azure with the 10-minute token** (as the PWA does), second choice the phone's own Khmer voice if one exists (none known [M]; checked at run time), last subtitles only. Reasons in `ios-poc/README.md`.
- **Route B sends only text between the two processes**, so the extension stays tiny. The extension's memory ceiling is reported as about 50 MB and it is killed when it exceeds it [S]; the proof of concept holds well under 2 MB of audio and never touches video frames.
- **Feedback (translating our own Khmer voice)** is handled in layers: route A excludes the app's audio at the source [V/R]; both routes ignore anything recognised as Khmer (the project's existing rule); and the voice plays into headphones, not a loudspeaker. For route B, if the device test shows the voice is captured back and harms recognition, the fallback is to pause listening while the voice plays (loses some speech) — not built.

## What the user would actually do

First time only: install the app, open it, type the access code.

**Each time (route A, iOS 27.2+):**
1. Put the AirPods in. Open **Khmer Live**, press **ចាប់ផ្តើមបកប្រែ**.
2. Apple's sharing sheet appears: choose the whole screen and confirm. *(Apple requires this every session; an app cannot skip or pre-answer it.)*
3. A recording indicator appears at the top of the screen and stays there. This is Apple's sign that capture is on; it cannot be removed.
4. Open YouTube, TikTok, Facebook or Instagram and watch normally. After a few seconds of speech the Khmer voice speaks over the video; scrolling to another video needs nothing.
5. To stop: tap the indicator (or return to Khmer Live) and press **បញ្ឈប់ការបកប្រែ**.

**Each time (route B, iOS 17–26):** the same, except step 2 is Apple's "Screen Broadcast" sheet — tap **Start Broadcast**, wait for the 3-2-1 countdown — and stopping is also possible from the red indicator or Control Center. Starting is also possible without opening the app: Control Center → long-press Screen Recording → choose Khmer Live → Start Broadcast [M].

What will feel different from the product rule "open → press Start → listen": one extra confirmation by Apple, a permanent recording indicator, and the need to keep the screen on. The delay is the same as the PWA's free mode (an estimated 2.5–10 s, unmeasured), so the Khmer voice trails the picture; in fast short videos it may still be talking when the next clip starts.

## Limits and unknowns that need a physical iPhone

1. **Does each app's sound actually arrive?** YouTube, TikTok, Instagram, Facebook, Safari — none reported for iOS 27. Protected video and calls are expected to be silent.
2. **Locked screen.** Unanswered for route A; expected to end route B.
3. **Does the Khmer voice mix with the video in AirPods** without pausing or ducking it unexpectedly, and in normal quality?
4. **Route A:** does `excludesCurrentProcessAudio` really work on the installed version; what does the picker look like and can it be reduced to one confirmation; does iOS accept a stream whose pictures we ignore; battery and heat over an hour (the system still renders screen frames for us to throw away).
5. **Route B:** does the app stay awake in the background to speak; is its voice captured back; does the extension survive 30+ minutes; does the deprecated broadcast API still run on iOS 27.
6. **How long a session lasts** before the system or a phone call ends it, and whether it recovers by itself.
7. **Free allowances.** Continuous speech at "balanced" pace is up to ~10 recognition and ~10 translation requests a minute; an evening of short videos may exhaust a free daily allowance sooner than television does. Music-only clips are filtered by the server but still cost a recognition request.
8. **The Azure REST voice call** was written from memory and never run.
9. The compiler has never seen the Swift code.

`ios-poc/README.md` contains the step-by-step first-run test script for these.

## Cost and requirements

| Item | Cost | Notes |
|---|---|---|
| A Mac with Xcode 27 | $0 if one can be borrowed | Required to build. There is no supported way to build an iOS app on Windows or Linux. A rented cloud Mac or a CI service is the alternative (price not checked) [M]. The Expo cloud build in `NATIVE_APP.md` does not cover this Swift project as it stands. |
| Free Apple Account ("Personal Team") | **$0** | Enough to install on the owner's own device from Xcode. App Groups, Background Modes and Keychain Sharing are available to free accounts [V]; ScreenCaptureKit on iOS needs no entitlement (Apple DTS engineer) [V]. Limits: the install **stops working after 7 days** and must be re-installed from the Mac; up to 10 app identifiers and 3 devices [V]. Fine for the test, impractical for an older person's daily use. |
| Apple Developer Program | **US$99 per year** [V] | Needed for an install that lasts: an ad-hoc/development profile lasts up to a year [M], or TestFlight (builds last 90 days; outside testers need a light Apple review) [M]. Stopping payment later makes the app stop working when the profile expires [M]. **Requires the owner's explicit approval.** |
| Backend | $0 | Unchanged; FREE spending mode. |
| App Store listing | not planned | See below. |

Device: route A needs an iPhone/iPad that runs iOS/iPadOS 27.2 or later; route B runs on iOS 17–26.

## App Store review and legal points

- For one family device there is no App Store review: a development, ad-hoc or internal TestFlight install is the owner's own.
- If it were ever submitted: guideline 2.5.14 requires explicit consent and a clear indication when recording screen or user activity [V] — the system prompt and indicator provide that, and the app must say plainly what it listens to. Guideline 2.5.4 limits background modes to their intended purposes [V] — route A uses `screen-capture` for screen capture; route B's silent keep-alive audio is the kind of thing reviewers reject. Guideline 5.2.3 forbids saving, converting or downloading media from third-party sources and warns that even streaming may breach those services' terms [V] — Khmer Live stores nothing, but a reviewer could still object to processing YouTube/TikTok audio. Expect questions; approval is not assured.
- The video services' own terms generally restrict recording or reproducing their content [M]. Listening in real time for a personal interpretation, storing nothing, is the cautious end of that, but it is the owner's decision; this is not legal advice.
- The audio of whatever is playing is sent to the recognition provider and the text to the translation provider, under their retention terms (already true for the PWA).

## Other routes, briefly

| Route | Assessment |
|---|---|
| Apple's **Live Translation with AirPods** | In-person conversation only; languages listed are English, French, German, Portuguese, Spanish, Italian, Chinese, Japanese, Korean [S]. No Khmer; not for video sound. |
| Apple **Translation / Speech frameworks** (`SpeechAnalyzer`, `SpeechTranscriber`) | Exist [V]; supported languages are reported by the device at run time [V]. Khmer support not known [M]. On-device recognition of the *source* language (English, French, Chinese…) could later replace the free Whisper requests on route A — worth a follow-up, not needed for a first test. |
| `AVSpeechSynthesisVoice` Khmer voice | None known [M]; the app checks at run time and never assumes. |
| **Share sheet / "Open in"** with a video link | Possible only by downloading the video's audio from the service — against the services' terms and App Store rule 5.2.3. Not recommended. |
| **Shortcuts** | Cannot start a screen capture or read other apps' audio [M]. Could at most open Khmer Live. |
| **Picture-in-Picture tricks** to stay alive | Not needed on route A; misuse of PiP is a review risk. Not recommended. |
| **Safari web extension** | Only inside Safari pages, cannot reach the audio of a video element across sites reliably, useless for the apps [M]. No. |
| **Microphone listening to the phone's own loudspeaker** | With AirPods connected the video sound goes to the AirPods, so the microphone hears nothing; without them the Khmer voice and the video fight on one loudspeaker. No. |
| **Second device** | Works today with no new code: the video plays aloud on one device (or the TV), the existing PWA listens on another with wired earphones. The dependable fallback. |
| **CarPlay** | Irrelevant; needs Apple-granted entitlements for specific app categories [M]. |
| `com.apple.developer.persistent-content-capture` entitlement | macOS, for VNC apps, by request to Apple [V]. Not applicable. |

## Compared with the Android app and the PWA

| | iPhone/iPad app (this design) | Android companion app | PWA (today) |
|---|---|---|---|
| Hears other apps directly | Yes after Apple's prompt (27.2+: in-app; ≤26: broadcast extension) | Yes after Android's screen-capture prompt (MediaProjection / AudioPlaybackCapture); apps can opt out [M] | No — microphone only |
| Runs behind YouTube/TikTok | Yes (designed for it) | Yes (foreground service) [M] | No |
| Start | 1 tap + Apple's confirmation, every session | 1 tap + Android's confirmation, every session [M] | 1 tap |
| Indicator | Always | Always (notification + cast icon) [M] | none needed |
| Screen locked | Unknown / probably not | Generally yes while audio plays [M] | No |
| AirPods / earbuds quality | Normal (no microphone in use) | Normal [M] | Telephone quality on iPhone with AirPods |
| Install | Mac + Xcode; 7-day free or $99/year | APK, free | Add to Home Screen, free |
| State | Uncompiled proof of concept | In progress (separate work) | Complete, untested on devices |

The Android statements are from memory and belong to the parallel effort; they are here only for orientation.

## Verified / not verified

**Read in Apple's documentation or from Apple staff [V]**
- ScreenCaptureKit lists iOS 27.0 and iPadOS 27.0 as its first iPhone/iPad versions (macOS 12.3); it is therefore **not available on iOS 26**. Its overview says it "replaces ReplayKit for screen streaming and mirroring. A broadcast extension is no longer necessary", recommends `SCContentSharingPicker`, and says background capture needs the appropriate background mode.
- `UIBackgroundModes` value `screen-capture` exists for iOS, iPadOS and visionOS: "The app captures and streams screen content while in the background."
- `SCStreamConfiguration` on iOS 27: `capturesAudio` (off by default), `sampleRate` 8000/16000/24000/48000, `channelCount` 1 or 2, `excludesCurrentProcessAudio`. `SCStreamOutputType.audio` exists on iOS 27. Error codes include `userStopped`, `systemStoppedStream`, `missingBackgroundMode`.
- Apple's sample article "Capturing screen content on iOS" declares background modes `screen-capture` and `audio` and offers a full-display capture through the picker. (The sample project download was blocked; only the article was read. The article shows screen and microphone outputs, not the `.audio` output.)
- Apple staff on the forums: ScreenCaptureKit is the screen-sharing API from iOS 27 and `SCContentSharingPicker` replaces the broadcast extension; ScreenCaptureKit on iOS needs no entitlement; App Store Connect's rejection of `screen-capture` was fixed in August 2026.
- `RPBroadcastSampleHandler`, `RPSampleBufferType.audioApp`, `RPSystemBroadcastPickerView`, `RPScreenRecorder` are marked deprecated in iOS 27 ("Use ScreenCaptureKit…").
- ReplayKit: sample-buffer mode is enabled by `RPBroadcastProcessMode = RPBroadcastProcessModeSampleBuffer`; buffer types are `audioApp`, `audioMic`, `video`; methods are called serially; a buffer is valid only until the call returns; silence is delivered as silent buffers; `preferredExtension` and `showsMicrophoneButton` exist on the picker; `finishBroadcastWithError` ends a broadcast. "ReplayKit is incompatible with AVPlayer content."
- iOS & iPadOS 27, 27.2 release notes and 27.3 beta 3 release notes exist.
- Free accounts: App Groups, Background Modes and Keychain Sharing are available; Personal Team installs expire after 7 days, 10 app identifiers, 3 devices. Developer Program fee: US$99 a year.
- App Review Guidelines 2.5.1, 2.5.4, 2.5.14, 5.2.2, 5.2.3 as quoted above.
- `SpeechTranscriber`/`DictationTranscriber` (iOS 26) and the Translation framework expose their supported languages only at run time; the documentation pages contain no language list.

**Read directly, but another developer's unconfirmed report [R]**
- iOS 27.0, iPhone 15 Pro Max: `.audio` gave real sound from Music and a radio app, and all-zero buffers for Zoom and Teams call audio (September 2026).
- `excludesCurrentProcessAudio` had no effect on iOS 27.0 and works from 27.2 beta 2 (a real-time dubbing developer, August–September 2026).
- Without `screen-capture`, the stream ends with `missingBackgroundMode` when the app is backgrounded; playing silent audio does not prevent that.
- Lock-screen behaviour of ScreenCaptureKit on iOS 27: asked October 2026, no reply.
- ReplayKit, iOS 12 beta (2018): real `.audioApp` audio from YouTube and Photos, zeros from Safari, GarageBand, Clock; iOS 11: no app audio at all.

**Search summaries only [S]**
- Broadcast extension memory limit of about 50 MB.
- AirPods Live Translation language list (as of iOS 26.1); no iOS 27 list found.
- Apple Translate gained languages in iOS 27 (list not seen).

**Not verified — memory or open [M]**
- Everything about behaviour on a real device: mixing with other apps' audio, AirPods quality, the picker's exact flow, indicators, countdown, lock screen on ReplayKit, the extension's lifetime, whether the host app's audio is inside `.audioApp`, whether the deprecated broadcast API still runs on iOS 27.
- `.audioApp` buffer format (commonly reported as 44.1 kHz stereo 16-bit).
- No Khmer in Apple's translation, on-device recognition or system voices.
- Using an App Group id as a Keychain access group.
- TestFlight 90 days, ad-hoc profile one year, cloud Mac prices.
- Azure text-to-speech REST address, headers and output-format name.
- All Android statements.

**Could not be opened from the research environment:** `support.apple.com`, `learn.microsoft.com`, `en.wikipedia.org`, `docs-assets.developer.apple.com` (Apple's sample download). `developer.apple.com` documentation, forums and guidelines were reachable. No WWDC session was read.

## Suggested next step

Borrow a Mac with Xcode 27 and the family iPhone for an afternoon, with a free Apple Account ($0). Build `ios-poc`, run the first-run test script, and record the results in `docs/TESTING_REPORT.md`. Decide on the $99 programme only after that test shows the experience is worth keeping.
