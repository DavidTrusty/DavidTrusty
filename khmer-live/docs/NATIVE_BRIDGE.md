# Native bridge — web app ⇄ Khmer Live Android app

3 December 2026 · bridge version **3** (3.4 added `mediaDiagnostics()` — providers, timings, voice, volume of the running or last live-media session, never keys or text —, `setMediaOptions(json)` e.g. `{"voiceBoost":"strong"}`, and `openMediaSettings()`; see `docs/PERFORMANCE_3.4.md`); bridge version 2 (3.3.2 added `permissions()`, `requestPermission(name)`, `openAppSettings(page)` and the event `permissions`; see `docs/ANDROID_PERMISSIONS_HOTFIX.md`) · contract: `app/src/native/bridge.ts` · Android side:
`android/app/src/main/java/com/chandyhack/khmerlive/web/` (`NativeBridge.kt`, `BridgeJson.kt`, `WebActivity.kt`)

The Android app (3.0) is a shell: its main screen is a WebView showing the hosted web app
(default `https://live.chandyhack.com/`, changeable in the native Advanced screen). It adds what a
browser cannot do: capture other apps' audio, receive files shared from other apps, biometrics,
background meetings, saving/sharing/printing files, and verified updates.

Labels: **[unit-tested]** JVM test · **[Robolectric-tested]** run against Robolectric's Android
framework on the JVM (not a phone) · **[compiled-only]** · **[untested-on-device]**. Nothing in this
document was run on a phone, tablet or emulator (the build machine has no KVM).

## How it is wired

- Native → web methods: `window.KhmerLiveNative` (Android `addJavascriptInterface`, name `KhmerLiveNative`).
  All methods are synchronous; arguments and results are strings (plus `number`/`boolean` where
  bridge.ts says so). They run on WebView's background "JavaBridge" thread; UI work is posted to the main thread.
- Native → web events: `window.__klNative.emit(event, json)`, called with `evaluateJavascript` on the
  main thread. Both arguments are passed as JavaScript string literals escaped by the app (`jsString`:
  quotes, backslash, all control characters, U+2028/2029, `<` as `\u003c`) [unit-tested].
  Event names must match `^[a-z]{1,20}$` or nothing is sent [unit-tested]. If `__klNative` is not
  installed yet the call does nothing.
- User agent: the WebView's default plus ` KhmerLiveAndroid/<versionName>` (lets the server tell the shell apart).

## Security

| Check | Detail | State |
|---|---|---|
| Origin check on **every** call | Each method first reads the URL of the **top-level page** currently shown (on the UI thread, 2 s timeout) and compares scheme + host + port with the configured web address. Another origin gets the denial value: `""` for JSON getters, `"[]"` for lists, `"error"` for save/share, `"unavailable"` for canAuthenticate, nothing for void methods. | [unit-tested] (`OriginGuard`) + [Robolectric-tested] (`NativeBridgeRobolectricTest`: allowed origin, other origin, `http://` downgrade, look-alike host) |
| Navigation | Links to other origins open in the phone's browser (`https`, `http`, `mailto:`, `tel:`, `sms:` only); `intent:`, `file:`, `javascript:`, `content:` are refused. | [unit-tested] + [Robolectric-tested] |
| Web address | Must be `https://` (only `localhost`, `127.0.0.1`, `10.0.2.2` may use http, for development). | [unit-tested] |
| WebView settings | JavaScript and DOM storage on; file and content access off; mixed content never; no multiple windows; Safe Browsing on; third-party cookies off; TLS errors → the request is cancelled and the Khmer offline page explains why (no "proceed anyway"). | [compiled-only] |
| `setSession` input | token 1–4096 characters without control characters; `serverUrl` must give an https API address, otherwise nothing is stored. The token is stored with an Android-Keystore AES-GCM key. | [Robolectric-tested] for validation; Keystore [compiled-only] (Robolectric has no Keystore) |
| Shared files | Only `content://` URIs from other apps (never the app's own FileProvider, never `file://`); image/audio/text only; 50 MB per item; at most 20 items, 24 h. | [unit-tested] + [Robolectric-tested] |

**Known limit — iframes.** Android injects the interface into every frame, and the check looks at the
top-level page. A cross-origin `<iframe>` inside the web app could therefore call the bridge. The web
app should send `Content-Security-Policy: frame-src 'self'` (or `'none'`) — proposed to the web/PHP
side; the native side cannot tell which frame called. Not verified on a device.

## Methods (`RawBridge`, bridge.ts v1)

| Method | Android behaviour |
|---|---|
| `info()` | `{"platform":"android","versionName":"3.0.0","versionCode":30000,"sdk":<Android API>,"bridge":1}` [Robolectric-tested] |
| `setSession(token, serverUrl, settingsJson)` | Stores the device token (for the background media service) and the API address: `serverUrl` (if empty/`"null"`/`"undefined"`, the web address) with a trailing `/api` or `/api/` removed — the native client appends `api/…` itself. Then applies `settingsJson` (keys below). [Robolectric-tested] |
| `clearSession()` | Deletes the token; stops live-media translation if it runs. [Robolectric-tested] |
| `startMedia(optionsJson)` | Applies the options (same keys as settings), opens the native live-media screen and starts at once: record-audio permission → Khmer explanation → Android's capture consent ("Start recording or casting…"). Android requires that consent **every time**. [compiled-only] |
| `stopMedia()`, `pauseMedia()`, `resumeMedia()` | Sent to the foreground service. [compiled-only] |
| `skipMedia()` | Drops the sentence being spoken and everything queued (recordings, translation in flight, Khmer queue), clears the context; reported as skip events. [unit-tested] pipeline, service [compiled-only] |
| `replayMedia()` | Speaks the last Khmer sentence once more, before anything queued. [unit-tested] pipeline |
| `mediaStatus()` | `MediaStatus` JSON: `running`, `paused`, `source` (`"playback"` \| `"microphone"`), `lang`, `lastKhmer`, `error` — **plus an extra field `bookmarks`** (number of "remember this moment" marks waiting). **3.6.1 (optional, absent from older APKs):** `state` (`idle` \| `starting` \| `listening` \| `translating` \| `paused` \| `call` \| `reconnecting` \| `offline` \| `waiting`), `until` (ms, while waiting), `endReason` (why the last session ended). `mediaDiagnostics()` adds the continuity fields (`sessionSeconds`, `interruptions`, `recoveries`, `longestInterruptionMs`, `interruptedNow`, `continuityLog`, `endReason`, `lastEnd`, `live*` recoveries/outages/fresh sessions/log). [unit-tested] |
| `pendingShares()` | `SharedItem[]` JSON. [unit-tested] |
| `readShare(id, offset, length)` | base64 of at most 1 MB per call (bridge.ts asks for 512 kB); `""` for an unknown id or a range outside the file. [unit-tested] |
| `releaseShare(id)` | Deletes the copy. [unit-tested] |
| `authenticate(id, titleKm)` | Android's own BiometricPrompt (fingerprint / face / screen lock as allowed by the phone). Result: event `auth` `{id, ok, error}`; `error` is `""`, `"cancelled"`, `"unavailable"`, or Android's message. The app never sees biometric data. [compiled-only] |
| `canAuthenticate()` | `"yes"` \| `"no_hardware"` \| `"none_enrolled"` \| `"unavailable"`. [compiled-only] |
| `checkUpdate()` / `startUpdate()` / `updateStatus()` | See "Updates". `updateStatus()` returns `UpdateInfo` JSON. [unit-tested] state machine + checks; download/install [compiled-only] |
| `startMeetingService(titleKm)` / `stopMeetingService()` | A foreground service of type *microphone* with an ongoing notification "កំពុងកត់ត្រាកិច្ចប្រជុំ" (timer + Stop button) and a partial wake lock (released at stop, at most 6 h). The WebView is not paused while a meeting runs (`onPause` skipped, renderer priority kept "important"). Whether Chromium keeps the page's microphone and timers running with the screen off on One UI is **[untested-on-device]**. |
| `keepScreenOn(on)` | `FLAG_KEEP_SCREEN_ON` on the activity. [compiled-only] |
| `saveFile(name, mime, base64)` | Writes to **Downloads/Khmer Live** through MediaStore (no storage permission). Name made Latin-only and safe; `"saved"` \| `"error"`. [unit-tested] names, MediaStore [compiled-only] |
| `shareFile(name, mime, base64, textKm)` | Android's share sheet (Telegram, Gmail, Files…) through the app's FileProvider; temporary copies older than 1 h are removed at the next app start. `"shared"` \| `"error"`. [compiled-only] |
| `printHtml(html, jobName)` | Android print service (A4; "Save as PDF" is offered by Android). The HTML is loaded in an offscreen WebView **with JavaScript off**. [compiled-only] |

### Extra method (not in bridge.ts v1)

| Method | Behaviour |
|---|---|
| `mediaBookmarks()` | `[{"time":<epoch ms>,"khmer":"…","source":"…","lang":"en"}]` — the moments the user marked with "ចងចាំពេលនេះ" in the notification/floating controller/media screen, kept in memory only (max 200). **Taking empties the list** (then a `media` event follows). [unit-tested] |

### Settings keys accepted by `setSession` / `startMedia`

Unknown keys and invalid values are ignored (the native setting stays as it was). [unit-tested]

| Key (aliases) | Values |
|---|---|
| `spend` (`spendingMode`) | `free` \| `automatic` \| `premium` — the server still caps it (rule 9) |
| `voice` | `female` \| `male` |
| `uiLang` (`lang`) | `km` \| `en` (native screens' language) |
| `speed` (`rate`) | 0.7–1.5 or 70–150 (percent), clamped |
| `volume` | 0.2–2.0 or 20–200 (percent), clamped |
| `audioMode` | `priority` \| `mixed` \| `only` ("only" = keep the video ducked; it is **not** muting) |
| `pace` | `fast` \| `balanced` \| `saver` |
| `source` | `playback`/`media` \| `microphone`/`mic` — ignored while translation runs |
| `overlay` (`floating`), `overlaySubtitle` (`subtitles`), `detectTransitions`, `skipMusic` | booleans |

## Events (`window.__klNative.emit`)

| Event | When | Data |
|---|---|---|
| `media` | the media status changed (start, stop, pause, language, new Khmer sentence, error, bookmarks) — only when the JSON differs from the last one sent | `MediaStatus` (+ `bookmarks`) |
| `shared` | once per item shared into the app, right after it was copied (items that arrive before the page is ready stay in `pendingShares()`) | `SharedItem` |
| `update` | every update state change | `UpdateInfo` |
| `auth` | result of `authenticate` | `{id, ok, error}` |
| `resume` | the app came back to the foreground | `{}` |
| **`meeting`** (extra, not in bridge.ts) | the meeting service started/stopped; especially when the user pressed **Stop in the notification** | `{"running":false,"reason":"notification_stop"}`; `reason` is `""` for ordinary changes and `"start_failed"` if Android refused to start the service |

The web app should handle `meeting` with `running:false` by stopping its recording and saving the
minutes — otherwise the notification's Stop only removes the notification and the page keeps
recording until the user stops it in the page. [Robolectric-tested]: the notification's Stop button
targets the web screen with the stop action; the emission itself is [compiled-only].

## Updates

`checkUpdate()` fetches `<web address>/api/update.php?platform=android` (see `docs/ANDROID_RELEASE.md`
for the manifest), `startUpdate()` downloads, verifies (size, SHA-256, package name, versionCode,
certificate = manifest = installed app) and hands the APK to Android's PackageInstaller, which always
asks the user. `UpdateInfo.state`: `idle` → `checking` → `downloading` (progress 0–1) → `verifying` →
`ready` → `installing`, or `error` with `error` one of `network`, `manifest`, `not_newer`, `sdk`,
`corrupt`, `invalid` (wrong package / not an APK / versionCode differs), `certificate`, `migration`
(test build → release build: see ANDROID_RELEASE.md §5), `storage`, `allow_source`, `cancelled`, `failed`. If the page calls `updateStatus()` or `checkUpdate()`, the
native update card stays hidden (the page shows its own UI); otherwise a native card appears at the
bottom of the screen.

## Proposed changes to bridge.ts (not made — owned by the web-app worker)

1. Add `mediaBookmarks(): string` to `RawBridge` and `bookmarks?: number` to `MediaStatus`.
2. Add `| { event: 'meeting'; data: { running: boolean; reason: '' | 'notification_stop' | 'start_failed' } }` to `NativeEvent`, and stop the page's recording on `notification_stop`.
3. Add `'migration' | 'certificate' | …` as documented `UpdateInfo.error` codes (today `error: string`).
4. Optional: `openNativeSettings(): void` to open the native Advanced screen from Profile (today: long-press the logo on the splash/offline screen).

## Bridge version 4 (3.5)

- `setMediaOptions({engine: "standard" | "gemini"})` and the same key in `startMedia` settings. Applied only while no session is running; unknown values are ignored (the stored choice stays). Web side: `native.canEngine()` (bridge ≥ 4).
- `mediaDiagnostics()` adds: `engine`, `engineActive`, `engineFallback`, `liveModel`, `liveVoice`, `liveState`, `liveConnects`, `liveReconnections`, `liveResumption`, `liveLastClose`, `liveDroppedMs`, `liveUsageCount`, `liveSentSeconds`, `liveFirstAudioMs`, `liveDelayMs`, `liveDelaySamples`, `capture`, `feedback`. Names and numbers only: no key, token or spoken text (enforced by `BridgeJsonTest`).
- The single-use Gemini token is fetched by the Android service itself (`Api.liveToken`) and never crosses the bridge.

## Bridge version 5 (3.5.2)

- `deviceStatus(): string` — JSON `{bridge, originOk, manufacturer, brand, model, family, release, sdk, versionName, versionCode, webView, captureSupported, consent, captureActive, serviceRunning, batteryExempt, backgroundRestricted, notificationsOn, overlay, risks[]}`. `consent` is `"" | asked | granted | denied | ended` (since the app process started). `family` only selects instruction text. A page of another origin gets `{bridge, originOk:false}` and nothing else. Never keys, tokens or text.
- `openAppSettings("battery")` opens Android's battery-optimisation list. The app never requests the exemption itself.
- A main-frame redirect to another origin without a user gesture no longer opens the external browser; the offline screen names the host.
- Web side: `native.answers` (bridge present AND answering), `native.deviceStatus()`, `native/runtime.ts`.

## Bridge version 6 (3.6)

- `setMediaOptions({ voiceMatch })`: `"auto" | "original" | "male" | "female"` (unknown values are ignored; `male` / `female` also set the saved voice).
- `mediaDiagnostics()` adds `voiceMatch`, `dubActive` (a plain sentence: yes / no / fallback and why), `dubVoice`, `dubSpeaker` (temporary number, null before the first decision), `dubHeld`, `dubF0` (Hz), `dubSpeakers`, `dubConfidence` (pitch evidence 0–1 or null; never invented), `dubReason`, `dubSwitches`, `dubEvents`, `dubAnalysisMs`, `dubSamples`. Numbers and names only: no audio, no text.
- The web app shows the picker on the native Live media screen only when `bridge >= 6`.

## Bridge version 7 (3.8)

- `ocrImage(id, dataUrl, script)` → event `ocr` (`{id, ok, engine, script, ms, w, h, blocks[{text, lang, lines, box}], error}`); app page only, id and script validated. See `docs/RELEASE_3.8.md`.

## Bridge version 8 (3.9)

- `setMediaOptions` / `startMedia` accept `liveOutput` (`"both" | "voice" | "subtitles"`), `subWindow`, `subDual`, `subVisible` (booleans), `subSize` (`s|m|l|xl`), `subOpacity` (0–100, clamped), `subBg` (`dark|light|none`), `subLayout` (`compact|expanded`). Invalid values are ignored.
- `mediaDiagnostics()` adds `dubTurnCuts`, `dubExpr`, `liveOutput`, `subtitleWindowShown`, `geminiVoiceMuted` and `subtitles` (the stored settings above). Settings and counts only, never text.
- `mediaTranscript(): string` — JSON `[{id, source, khmer|null, lang, at, failed}]`, the current or last Live media session (≤ 300 lines, memory only on the phone). `replayMediaLine(id)` speaks one line again (only while the session runs; ignored for an unknown line). `clearMediaTranscript()`. All three answer only the app's own page (`[]` / nothing for another origin; Robolectric test).
- Web side: `native.canSubtitles()` (bridge ≥ 8), `native.subtitleOptions()`, `native.setSubtitleOptions()`, `native.mediaTranscript()`, `native.replayMediaLine()`; the 3.9 options are hidden for an older app.
