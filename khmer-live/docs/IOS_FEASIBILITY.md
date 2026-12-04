# Khmer Live 3.0 on iPhone and iPad — what Apple allows

First written 3 December 2026; **re-verified and extended 4 December 2026** for Khmer Live 3.0. Research and design only: **no Mac, no Xcode and no iPhone were available. Nothing described here was built by Xcode, run or tested on a device.** The native project is `../ios/` (generated with XcodeGen, uncompiled by Xcode); how to build it without a Mac is in `IOS_BUILD_WINDOWS.md`.

How to read the tags: **[V]** read directly in Apple's own documentation (developer.apple.com, read 4 Dec 2026 unless marked "3 Dec") or in a post by Apple staff · **[R]** read directly, but another developer's report on Apple's forum, not confirmed by Apple · **[S]** seen only as a search-result summary · **[M]** from memory, not checked · **[G]** read directly in GitHub's own `actions/runner-images` repository.

## Verdict

**Most of the 3.0 brief is possible on iPhone/iPad, in a native shell that hosts the existing web app** — with three honest limits: background media dubbing needs **iOS/iPadOS 27.2 or later** and Apple's confirmation every session; **meetings recorded by the web app are expected to pause when the person leaves the app or locks the phone**; and **nothing works offline** except the native screens. The shell in `../ios/` implements every bridge method of `app/src/native/bridge.ts` that iOS allows. Installing it costs **$0** with the owner's free Apple Account and a Windows PC (the install must be renewed every 7 days); a lasting install costs **US$99/year** and needs the owner's approval.

## 3.0 features on iOS — verdict table

| Requested 3.0 feature | Possible on iOS? | How (in `../ios/`) | Verified? |
|---|---|---|---|
| **Background media dubbing** while YouTube/TikTok play (បកប្រែវីដេអូផ្ទាល់) | **Yes, iOS/iPadOS 27.2+ only.** Apple's picker must be confirmed every session; a system indicator stays on; screen-locked behaviour unknown; some apps may deliver silence. | `startMedia` → ScreenCaptureKit `SCStream` audio-only (16 kHz mono, own voice excluded) → `transcribe.php` → `translate.php` → Khmer voice (Azure token from `token.php`) mixed over the video; background mode `screen-capture`. `App/Native/MediaController.swift`, `ScreenCaptureSource.swift`. | API: [V]. Own-voice exclusion fixed in 27.2 b2: [R]. Real audio from media apps, zeros for call apps: [R]. TikTok/YouTube/Instagram/Facebook: **no report — device test**. Lock screen: **unanswered** [R]. |
| **Conversation** (ការសន្ទនា) | **Yes, with the app in front.** | The web app's existing microphone path (getUserMedia) inside the WKWebView; the shell grants the microphone to the configured site only; iOS shows its permission prompt once (Khmer/English text). | WKWebView microphone permission API [V]. AirPods microphone quality inside WebKit: **unknown** — iOS 26 added `bluetoothHighQualityRecording` for native audio sessions [V], but WebKit manages its own session [M]. Device test. |
| **Meetings in the background** (ការប្រជុំ) | **Partly.** Phone on the table with Khmer Live open: yes — the shell keeps the screen awake. Switching to another app or locking: recording is **expected to pause** and resume on return. | `startMeetingService` keeps the screen on and asks for a short background grace period; the app declares background mode `audio`; the web app gets a `resume` event. A reliable background recorder would need native microphone capture (not in bridge v1). | Developers report a WKWebView's microphone is muted shortly after backgrounding, even with the `audio` mode, while native capture keeps working [R]. `audio` mode keeps *playback* running when switching apps or locking [V]. Device test. |
| **Camera translation** | **Yes.** | The web app's camera (getUserMedia or a photo input) in the WKWebView, granted to the configured site; text recognition and translation by the server (`vision.php`). `NSCameraUsageDescription` in Khmer/English. | Permission API [V]. Apple's own Live Text has no Khmer per a forum comment [S] — not needed, the server reads the picture. Device test. |
| **Screenshot / image share** into Khmer Live | **Yes.** The person must open Khmer Live afterwards (a share extension cannot open its app). | Share extension `KhmerLiveShare` → App Group inbox → web app via `pendingShares` / `readShare` / `shared` event. | Share-extension activation keys [V]. `NSExtensionContext.open` supported only by Today and iMessage extensions [V]. App Groups available to free accounts [V]; whether the Windows sideloading tool provisions the group: **unknown — device test**. |
| **Telegram voice-message share** | **Probably.** | Same share extension: accepts audio files and any file with an audio extension (`.ogg`, `.opus`, `.m4a`, …). | Whether Telegram offers its voice messages to other apps' share extensions, and in which format: [M] — **device test**. Whether the web app/server can decode Ogg/Opus: to check (outside the iOS shell). |
| **Face ID lock** | **Yes.** | `authenticate` → LocalAuthentication `.deviceOwnerAuthentication` (Face ID, passcode as fallback) → `auth` event; `canAuthenticate`. A web page in a WKWebView cannot call Face ID itself, so the shell does it. | API and `NSFaceIDUsageDescription` requirement [V]. Device test. |
| **Documents / Files** (ឯកសាររក្សាទុក) | **Yes.** | `saveFile` → Apple's "Save to Files" picker; `shareFile` → share sheet (Telegram, Mail, AirDrop); `printHtml` → AirPrint / Save as PDF. The encrypted library stays in the web app's storage inside the WKWebView (persistent default data store). | APIs [M — standard UIKit, not re-read]. Whether iOS ever clears a WKWebView's storage for a sideloaded app: [M] — keep exporting important minutes. |
| **Notifications / reminders** | **Possible natively, not built.** | Local notifications need no paid capability [M] but bridge v1 has no method for them; remote push needs the paid programme (Push notifications not available to free accounts [V]). Web Push inside a WKWebView is not available [M]. | — |
| **Offline** | **No** for translation (the server does recognition and translation; Apple's on-device Speech/Translation have no known Khmer support); the shell shows a Khmer/English offline page. | `App/Views/OfflineView.swift`. | Speech/Translation language lists only at run time [V, 3 Dec]; iOS 27 Translate added 9 languages (Hebrew, Cantonese, Danish …), no Khmer found [S]. |

Also: while media dubbing runs, **everything the phone plays goes to the free recognition service** (a voice message, another app's video). It is TV mode, never confidential; stop it before playing anything private.

## Key facts re-checked on 4 December 2026

**ScreenCaptureKit on iPhone/iPad**
- Framework availability: iOS 27.0, iPadOS 27.0 (macOS 12.3, Mac Catalyst 18.2) [V]. Not available on iOS 26.
- Overview: "ScreenCaptureKit replaces ReplayKit for screen streaming and mirroring. A broadcast extension is no longer necessary." Use `SCContentSharingPicker`; background capture needs the matching background mode; add `NSScreenCaptureUsageDescription` [V].
- `UIBackgroundModes` value `screen-capture` (iOS, iPadOS, visionOS): "The app captures and streams screen content while in the background." [V]. Apple's sample "Capturing screen content on iOS" (requires iOS 27) declares `screen-capture` "so the stream survives backgrounding for full-display capture" and `audio` [V].
- `SCStreamConfiguration` on iOS 27: `capturesAudio`, `sampleRate`, `channelCount`, `excludesCurrentProcessAudio`, `width`, `height` [V]. **`minimumFrameInterval` and `queueDepth` are macOS/Mac Catalyst only** [V] — the 3 Dec proof of concept used them; removed in `../ios/`.
- `SCContentSharingPicker` on iOS 27: `present()`, `presentForCurrentApplication()`, `isAvailable`; configuration `showsMicrophoneControl`, `showsCameraControl` (`allowedPickerModes` is macOS only) [V].
- Stream errors include `userStopped`, `userDeclined`, `systemStoppedStream`, `missingBackgroundMode`, `failedToStartAudioCapture` [V].
- `excludesCurrentProcessAudio` had no effect on 27.0; DTS acknowledged; reported fixed in 27.2 beta 2 on iPhone 16 Pro [R, thread 842854].
- `.audio` from VoIP apps (Zoom, Teams) arrives as all-zero PCM [R, thread 848245].
- **Locked screen**: forum question from October 2026 ("continues screen recording after device lock") still has **no reply** on 4 Dec 2026 [R, thread 853061]. Unknown.

**ReplayKit**: `RPBroadcastSampleHandler` and `RPScreenRecorder` are deprecated in iOS/iPadOS 27.0 [V]. The broadcast-extension route of the proof of concept (for iOS 17–27.1) is **not carried into `../ios/`**: it is deprecated, it costs a second App ID on a free account, and it needs a silent keep-alive that App Review rejects. It remains in git history (`ios-poc/`, commit of 3 Dec 2026).

**Audio session and AirPods**
- `.mixWithOthers` may be set with `.playback`; "your app mixes its audio with audio playing in background apps" [V]. The Khmer voice uses it.
- "The system automatically routes to A2DP ports if you configure an app's audio session to use the ambient, soloAmbient, or playback categories." [V] — no microphone is used during media dubbing, so AirPods stay on their high-quality route.
- `bluetoothHighQualityRecording` (iOS 26): "full-bandwidth audio when the Bluetooth route supports it, such as on certain AirPods models"; "isn't currently supported in the European Union" [V]. Applies to native audio sessions; inside WebKit: unknown.
- Background mode `audio`: "your app's audio continues when people switch to another app or lock their iOS device" [V] (playback).

**Microphone inside a WKWebView**: `WKUIDelegate.requestMediaCapturePermission` (iOS 15) lets the app grant or deny per origin [V]. Background: microphone muted after backgrounding even with `audio` mode; native AVAudioSession capture unaffected [R — threads 698961 (no answer), 689182; WebKit bugs 233419, 241480 seen only in search results [S]].

**Speech, Translation, voices**: `SpeechTranscriber` iOS 26, Translation framework iOS 17.4 [V]; languages only at run time [V, 3 Dec]. Khmer in `SFSpeechRecognizer`: not confirmed anywhere [S]. Khmer system voice for `AVSpeechSynthesizer`: none found [S/M]; the code checks at run time and never assumes.

**Face ID**: `.deviceOwnerAuthentication` = "biometry, Apple Watch, or the device passcode"; fails with `passcodeNotSet` without a passcode [V]. `NSFaceIDUsageDescription` "is required if your app uses APIs that access Face ID" [V].

**Share extensions**: activation-rule keys `NSExtensionActivationSupportsImageWithMaxCount`, `…FileWithMaxCount`, `…AttachmentsWithMaxCount`, `…Text` [V]. `NSExtensionContext.open(_:)`: "In iOS, the Today and iMessage app extension points support this method" [V] — so no automatic opening of the app.

**Free Apple Account** ("Apple Developer", no fee): App groups ✓, Background modes ✓, Keychain sharing ✓, Data protection ✓; Push notifications ✗, Associated domains ✗ [V, supported-capabilities table]. Personal-team installs expire after 7 days; 10 App IDs; 3 devices [V, 3 Dec]. Khmer Live uses 2 App IDs (app + share extension). Sideloadly's FAQ: a free account allows 3 sideloaded apps at a time and 7 days [S].

**Developer Mode**: Settings → Privacy & Security → Developer Mode, restart, confirm; needed for development-signed apps, including "installing an `.ipa` file with Apple Configurator"; "Developer Mode only appears in Settings if you initiate pairing or if you previously paired the device to a Mac" [V]. Whether pairing with a Windows sideloading tool makes it appear: [S/M] — expected (the tools pair over USB), device test.

## Architecture (3.0)

```
 iPhone / iPad — KhmerLive.app (SwiftUI shell)                         Server (unchanged PHP API)
 ┌─────────────────────────────────────────────────────────────┐
 │ WKWebView ── https://translate.chandyhack.com/ (the PWA) ───┼──▶ auth, session, transcribe,
 │   window.KhmerLiveNative  (JS shim, only on that origin)    │    translate, token, vision, …
 │        │ postMessage (async)         ▲ __klNative.emit       │
 │        ▼                             │ (+ cache for getters) │
 │ NativeBridge ─ Biometrics (Face ID) · FileActions (Files,   │
 │               share sheet) · Printer · MeetingKeepAlive ·   │
 │               MediaController ── ScreenCaptureKit (27.2+) ──┼──▶ transcribe.php → translate.php
 │                                   SpeechPlayer (Azure token)┼──▶ token.php; Azure TTS (REST)
 └──────────────▲──────────────────────────────────────────────┘
                │ App Group inbox (files)
 KhmerLiveShare.appex ◀── share sheet of Photos / Telegram / Files
```

Rules kept: no provider key in the app (device token from the web app's `setSession`, memory only; 10-minute Azure token) · spending mode `free`, final refusals stop · simulated server → media route refuses · nothing stored (temporary files deleted; shared items deleted on release or after 24 h) · the bridge exists only on the configured origin; other sites open in Safari.

## Limits and unknowns that need a physical iPhone

1. Does the app even build (never compiled by Xcode), and does a Windows sideloading tool install it **with the share extension and the App Group** on a free account?
2. Media dubbing: does each app's sound arrive (YouTube, TikTok, Instagram, Facebook, Safari)? Does the stream survive locking? Does `startMedia` from a web tap present Apple's picker (no user-gesture problem)? Is a stream with a 64×64 screen output accepted? Battery/heat over an hour.
3. Khmer voice mixed over the video in AirPods, normal quality, no unexpected ducking; recovery after a phone call.
4. Meetings: how long does WKWebView recording continue after leaving the app or locking (expected: seconds)? Does it resume cleanly?
5. Conversation with AirPods: telephone quality or full quality inside WebKit?
6. Telegram: does "Share" on a voice message offer Khmer Live, and what file arrives?
7. Face ID prompt text and fallback to passcode; Files picker; print sheet on iPhone and iPad.
8. The Azure REST voice call (address/headers seen only in search snippets) has never run.

`../ios/README.md` has the step-by-step device test script.

## Cost and requirements

| Item | Cost | Notes |
|---|---|---|
| Build on GitHub's Mac (workflow `khmer-live-ios.yml`) | **$0** in a public repository; in a private one it uses the account's free monthly minutes (macOS ×10) | Runs only when the owner presses "Run workflow". Details in `IOS_BUILD_WINDOWS.md`. |
| Free Apple Account + Windows sideloading tool | **$0** | Re-install every 7 days from the PC. |
| Apple Developer Program | **US$99/year** [V, 3 Dec] | Lasting installs, TestFlight, push. **Only with the owner's approval.** |
| A Mac | not needed | GitHub's Mac builds; a borrowed Mac helps for debugging. |
| Device | iPhone/iPad; media dubbing needs iOS/iPadOS 27.2+ | Everything else: iOS 17+. |

## App Store review and legal points

- A personal sideloaded install has no App Store review. If ever submitted: guideline 2.5.14 (explicit consent and indication when recording screen/activity), 2.5.4 (background modes only for their purpose), 5.2.3 (no saving/converting third-party media; even streaming may breach services' terms) [V, 3 Dec]. Khmer Live stores nothing, but a reviewer may still object to processing YouTube/TikTok audio.
- The video services' own terms generally restrict reproducing their content [M]. Real-time personal interpretation that stores nothing is the cautious end; the owner decides; not legal advice.

## Other routes, briefly

| Route | Assessment |
|---|---|
| Apple Live Translation with AirPods | In-person conversation only; no Khmer in the languages seen [S]. |
| Apple Speech / Translation on device | No known Khmer; languages only at run time [V]. Could later recognise the *source* language on device to save free requests. |
| ReplayKit broadcast extension (iOS ≤ 27.1) | Deprecated in 27 [V]; dropped (see above). |
| Second device (TV or another phone plays aloud, the PWA listens) | Works today with no new code; the dependable fallback. |
| `persistent-content-capture` entitlement | macOS only, by request [V, 3 Dec]. Not applicable. |

## Could not be opened from the research environment

`support.apple.com`, `learn.microsoft.com`, `docs.github.com`, `github.blog`, `sideloadly.io`, `altstore.io`, `bugs.webkit.org`, `9to5mac.com`, `en.wikipedia.org` (not in the session's allowed network). `developer.apple.com` (documentation JSON, help pages, forums) and `raw.githubusercontent.com` were reachable. No WWDC session was watched.
