# Khmer Live for iPhone / iPad — proof of concept

> ## UNCOMPILED PROOF OF CONCEPT
> Every file here was written on Linux on 3 December 2026 **without a Mac, without Xcode and without an iPhone**.
> Nothing was compiled. Nothing was run. Nothing was tested against the real backend, Azure, YouTube, TikTok, Facebook, Instagram or AirPods.
> Expect compiler errors on the first build, and expect behaviour on a real device to differ from what the comments hope for.
> Read `../docs/IOS_FEASIBILITY.md` first: it says what Apple allows and what is still unknown.

## What it is meant to do

Press Start once in Khmer Live, agree to Apple's capture prompt, open a video app, and hear a Khmer voice over the video while Khmer subtitles collect in the app. It reuses the existing PHP backend unchanged (`auth.php`, `session.php`, `transcribe.php`, `translate.php`, `token.php`, `usage.php`).

Two capture routes are included; the app picks one from the iOS version.

| Route | iOS / iPadOS | Where the work happens | Files |
|---|---|---|---|
| **A. ScreenCaptureKit** (recommended) | 27.2 and later | everything inside the app | `KhmerLive/ScreenCaptureSource.swift` |
| **B. ReplayKit broadcast** (older systems; deprecated by Apple in iOS 27) | 17 – 27.1 | listening + network in a Broadcast Upload Extension, voice in the app | `KhmerLiveBroadcast/SampleHandler.swift`, `KhmerLive/BroadcastPicker.swift` |

```
Shared/                     compiled into BOTH targets
  Config.swift              ids, server address (from Info.plist), spending mode "free"
  KeychainStore.swift       device token in the shared Keychain group
  ApiClient.swift           auth / session / transcribe / translate (0x1E trailer) / token / usage
  WavWriter.swift           16 kHz mono PCM16 → WAV
  PCM16Converter.swift      CMSampleBuffer (any format) → 16 kHz mono PCM16 with AVAudioConverter
  Chunker.swift             pause-aware recordings ≤ 6 s (port of WhisperHttpStt's cutter)
  Pipeline.swift            recognise (2 at once, ordered) → translate (one by one) → Khmer line
  CaptureFeeder.swift       converter + chunker + pipeline, with "is any sound arriving?" counters
  SharedBus.swift           App Group file queue + Darwin notifications (route B)
KhmerLive/                  the app (SwiftUI)
  KhmerLiveApp.swift, ContentView.swift, AppModel.swift
  SpeechPlayer.swift        audio session, Azure voice by token, device voice if one exists
  ScreenCaptureSource.swift route A
  BroadcastPicker.swift     route B start button (Apple's RPSystemBroadcastPickerView)
  Info.plist.additions.xml, KhmerLive.entitlements
KhmerLiveBroadcast/         the Broadcast Upload Extension (route B)
  SampleHandler.swift, Info.plist, KhmerLiveBroadcast.entitlements
```

## Project rules this code follows

- **No provider key in the app.** It holds only the device token from `auth.php` (Keychain) and, in memory, the 10-minute Azure token from `token.php`.
- **Spending mode is `free`, hard-coded** (`KLConfig.spend`). There is no setting to raise it. `free_exhausted` / `limit_reached` stop the session with the Khmer message and the reset time; nothing falls through to a paid service.
- **The server decides the engines** (`session.php`). The proof of concept only implements the free recording-based recogniser; if the server answers anything else, or is in simulated mode, it refuses to start rather than show something that is not a real translation.
- **Nothing is stored.** Audio lives in memory until its recording is sent. The App Group queue files (route B) are deleted as they are read and cleared at start. No history.
- **Never silent.** A failed recognition or translation shows a line with a warning and the source text; audio skipped to catch up is marked.
- **Khmer is never a source** — anything recognised as Khmer is ignored, the last defence against translating the app's own voice.
- **Usage is reported** to `usage.php` every 20 s (listening seconds; Azure voice characters), because the server counts the free monthly voice allowance from those reports.

Not ported from the PWA (deliberately left out of a proof of concept): spelling digits as Khmer words for the voice (`khmerNumbers.ts`), voice speed-up when behind, pace setting (fixed at "balanced"), meeting/conversation modes, history, the usage page, English interface.

## Decisions and their reasons

**Voice: Azure text-to-speech over its REST interface with the backend's short-lived token; device voice second; subtitles last.** The alternatives were (a) `AVSpeechSynthesizer` — to our knowledge iOS has no Khmer voice, so it cannot be the main path (the code checks at run time and uses one if it exists); (b) the Azure Speech SDK for iOS — a large binary dependency for what is one HTTPS request per sentence; (c) audio returned by our own PHP — would need a new endpoint and push audio through shared hosting. The REST call keeps the existing rule "the phone talks to Azure directly with a 10-minute token".
⚠ The Azure endpoint, headers and output-format name in `Config.swift` / `SpeechPlayer.swift` are **from memory**; `learn.microsoft.com` could not be opened where this was written. Check them against Microsoft's "Text to speech REST API" page before the first run (project rule 6).

**Route B: the extension does recognition and translation itself, and only text crosses to the app.** The extension is the process iOS keeps alive during a broadcast; sending text is far lighter than sending audio; and it holds at most one recording (≤ 800 kB, normally ≤ 192 kB) plus a handful waiting, far below the reported ~50 MB ceiling. Video frames are ignored on arrival and never copied.

**Route B: the app plays silence between sentences to stay awake.** In the background, an app with the `audio` mode runs only while it plays. This is a well-known technique but not a documented guarantee, and App Review has rejected apps for it. It is acceptable for a personal install only. Route A does not need it.

## Requirements

- A Mac with **Xcode 27** (iOS 27 SDK). Route A does not compile with older Xcode. To build with Xcode 26 for an iOS 26 device, remove `ScreenCaptureSource.swift`, the `.direct` branch in `AppModel.swift`/`ContentView.swift`, and the `screen-capture` background mode.
- An Apple Account. Free "Personal Team" signing is expected to be enough to try it (App Groups, Keychain Sharing and Background Modes are listed by Apple as available to free accounts; an Apple engineer wrote on the forums that ScreenCaptureKit on iOS needs no entitlement). Free installs **expire after 7 days**. See the feasibility report for the paid options. **Do not enrol in the paid programme without the owner's approval.**
- A physical iPhone or iPad. Screen/audio capture cannot be tried in the Simulator.
- The Khmer Live PHP package installed with real providers, HTTPS, and an access code.

## Xcode project setup (exact steps)

1. Xcode → File → New → Project → iOS → **App**. Product Name `KhmerLive`, Interface SwiftUI, Language Swift, Organization Identifier `com.chandyhack` → bundle id must read **`com.chandyhack.khmerlive`** (edit it in the target's General tab if Xcode capitalised it). Minimum Deployments: iOS 17.0.
2. Delete the generated `ContentView.swift` and `KhmerLiveApp.swift`; drag in the five Swift files from `ios-poc/KhmerLive/` (target membership: KhmerLive).
3. File → New → Target → iOS → **Broadcast Upload Extension**. Product Name `KhmerLiveBroadcast`, **untick "Include UI Extension"**, Embed in Application: KhmerLive. Set its bundle id to **`com.chandyhack.khmerlive.broadcast`**. Activate the scheme if asked. Set its Minimum Deployment to iOS 17.0.
4. Replace the generated `SampleHandler.swift` with `ios-poc/KhmerLiveBroadcast/SampleHandler.swift`. In the extension's `Info.plist` keep Xcode's `NSExtension` block (compare with `ios-poc/KhmerLiveBroadcast/Info.plist`: `NSExtensionPointIdentifier = com.apple.broadcast-services-upload`, `RPBroadcastProcessMode = RPBroadcastProcessModeSampleBuffer`) and add `KLServerURL`.
5. Drag in the nine files from `ios-poc/Shared/` and tick **both** targets for each of them (File inspector → Target Membership).
6. KhmerLive target → Signing & Capabilities:
   - Team: your Apple Account (Personal Team is fine to start).
   - **+ Capability → App Groups** → add `group.com.chandyhack.khmerlive`.
   - **+ Capability → Background Modes** → tick "Audio, AirPlay, and Picture in Picture" and (Xcode 27) "Screen Capture". Check that Info shows `UIBackgroundModes = audio, screen-capture`.
   - **+ Capability → Keychain Sharing** only if step 9's Keychain test fails (see the comment in the entitlements file).
7. KhmerLiveBroadcast target → Signing & Capabilities: same Team; **+ App Groups** → the same `group.com.chandyhack.khmerlive`.
8. KhmerLive target → Info: add the keys from `ios-poc/KhmerLive/Info.plist.additions.xml` — `KLServerURL` (your site folder, `https://…`, without `/api`) and `NSScreenCaptureUsageDescription`. Put the same `KLServerURL` in the extension's Info.plist.
9. Build (⌘B) and fix what the compiler reports — this code has never met a compiler. Likely places: Swift 6 concurrency checks (`@Sendable` closures, `@MainActor` hops) — set "Swift Language Version" to 5 and "Strict Concurrency Checking" to Minimal for the first build; ScreenCaptureKit property names on iOS; `Data` slicing in `Chunker.swift`; the `CFNotificationCenter` callback in `SharedBus.swift`.
10. Connect the iPhone, enable Developer Mode on it (Settings → Privacy & Security → Developer Mode), select it as the run destination, Run. On first launch with a free account: Settings → General → VPN & Device Management → trust the developer certificate.

If a free account has reached its weekly limit of new App IDs, change both bundle ids and the group id consistently (`KLConfig` holds the group id and the extension's bundle id).

## First-run test script (on a real iPhone, in this order)

Write down the iPhone model, the iOS version, the headphones, and the result of **every** step, including the ones that fail. Send the notes and the line shown under "Details" in the app (`in: … · sound … · silent …`). Until this has been done, nothing may be described as working.

**0. Before the phone**
- [ ] `check.php` on the server shows a working recognition provider and a working translation provider; note whether Azure voice is configured (plan F0).
- [ ] Compare the Azure REST address/headers in the code with Microsoft's documentation.

**1. Sign in**
- [ ] Wrong access code → an error is shown. Right code → the Start screen. Close and reopen the app → still signed in (Keychain).

**2. Voice alone** (no capture yet; use a debugger breakpoint or a temporary button calling `player.speak`)
- [ ] With AirPods in: is a Khmer sentence heard, in normal (not telephone) quality?
- [ ] Start a YouTube video, switch back, speak again: does the video keep playing while the Khmer voice plays? (This is the `.mixWithOthers` question.)

**3. Capture — route A (iOS 27.2+)**
- [ ] Tap ចាប់ផ្តើមបកប្រែ. What does Apple's picker show? Can "entire screen" be chosen? Which indicator appears afterwards (status bar, Dynamic Island)?
- [ ] Open YouTube, play a video with clear speech in English or French. Within ~10 s: do Khmer subtitles appear in Khmer Live (switch back to look)? Is the Khmer voice heard over the video?
- [ ] Details line: what input format is reported? Do the "sound" buffers increase?
- [ ] Stay in YouTube for 10 minutes without returning to Khmer Live. Does the voice continue the whole time? Note the delay between speech and Khmer.
- [ ] **Feedback check:** while the Khmer voice speaks, does the app start "translating" its own voice (repeated or nonsense lines)? It should not (own audio excluded; Khmer ignored).
- [ ] Repeat the first two checks in **TikTok, Instagram (Reels), Facebook (video), Safari (a news site's video)**. For each: sound captured or silent? (After 20 s of pure silence the app shows the "no sound" notice.)
- [ ] A film in a subscription app (protected video): expected silent or black — note what happens.
- [ ] Scroll through several short videos: does translation follow each new video without touching Khmer Live?
- [ ] Lock the screen while a video with background-capable audio plays. Does capture continue? After unlocking, is it still running, or must Start be pressed again? Note the "last stop" text in Details.
- [ ] Receive a phone call during capture; after hanging up, does the voice resume?
- [ ] Stop from Khmer Live's red button; stop from the system indicator. Both end cleanly?

**4. Capture — route B (iOS 17–27.1)**
- [ ] Tap ចាប់ផ្តើមបកប្រែ → Apple's sheet lists only "Khmer Live" → "Start Broadcast" → 3-second countdown. Does the broadcast start? Which indicator appears?
- [ ] Same YouTube / TikTok / Instagram / Facebook / Safari checks as above.
- [ ] Does the app (in the background) receive lines and speak them? If it speaks only after you return to it, the keep-alive did not hold — note that.
- [ ] **Feedback check** as above. If the Khmer voice is being captured back, note how badly recognition suffers.
- [ ] 30 minutes continuous: does the broadcast end by itself (memory)? Xcode → Debug navigator shows the extension's memory when attached to the `KhmerLiveBroadcast` process.
- [ ] Lock the screen: does the broadcast end?
- [ ] Stop from the app's button (an Apple alert with the stop message is expected) and from the red indicator / Control Center.

**5. Allowances**
- [ ] After 30 minutes, open the PWA's Usage page: do recognition requests, listening time and voice characters look plausible? (Balanced pace means up to about 10 recognition + 10 translation requests per minute of continuous speech.)
- [ ] If possible, set a tiny limit in `config.php` and confirm the session stops with the Khmer "free allowance used up" message and never continues.

## Known weak points to look at first

1. Route A: audio-only streams, `width`/`height`/`minimumFrameInterval` on iOS, and the exact picker flow are guesses from the documentation text.
2. Route B: whether the app stays awake in the background; whether the app's own voice is part of `.audioApp`; the real format of `.audioApp` buffers (the converter reads it from each buffer, so any PCM format should be handled).
3. `SpeechPlayer`: Azure REST details from memory; `.duckOthers` behaviour; resuming after interruptions.
4. Khmer sentences added for this proof of concept (error messages, hints) need a native speaker's review.
5. Diagnostics counters in `CaptureFeeder` are read from another thread without a lock — harmless for a test build, not for a release.
