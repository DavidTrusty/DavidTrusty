# Khmer Live 3.3.3 — Live Media translates the device's internal sound

4 December 2026 · APK 3.3.3 (versionCode 30303) · website 3.3.3

**Status: fixed in code; verified with simulated Android (Robolectric) and a simulated bridge in headless
Chromium only. NOT tested on a tablet or phone.** No emulator or device is available in this
environment. Whether YouTube is really heard and translated must be confirmed by the owner with the
steps below.

## What was wrong (root cause)

Reported on a Samsung tablet: Live Media translated the owner's voice and room sound from the microphone,
not the sound of the YouTube video playing on the same tablet.

The native capture code was correct and was not the cause: `TranslateService` records with
`AudioPlaybackCaptureConfiguration` on a `MediaProjection` (usages MEDIA, GAME, UNKNOWN; Khmer Live's
own sound excluded). **The Start button never reached it.** Inside the Android app, the "Live media
translation" section opened the *web* media screen, and its big Start button started the *web* engine.
A web page cannot hear other apps (rule 16), so that engine listened through the microphone. The real
internal capture was only behind a small secondary button lower on the screen ("Translate YouTube,
TikTok, Facebook… on this phone"). In addition, the native screen offered a "Microphone" source and its
messages suggested switching to it.

## What changed

- **Android app → Live media → one Start button → native internal capture.** New screen
  `app/src/screens/NativeMedia.tsx`, shown instead of the web media screen whenever the app runs inside
  the Android shell. Start calls the bridge (`startMedia`, source `playback`); the page's microphone is
  never opened. It shows the state reported by the Android service (listening to internal sound, paused),
  the detected language, the latest Khmer subtitle, Pause/Resume, Skip, Replay, and a button to the
  native settings (voice, volume, speed, original-sound mode, floating subtitles).
- **Live Media never uses the microphone.** `MediaActivity` resets a saved "microphone" source, hides
  the source choice and has no microphone start path; the bridge ignores a page that asks for the
  microphone source. Microphone translation remains the separate **Live interpreter** (home Start
  button), Two-way conversation and Meeting translator, unchanged.
- **No silent fallback.** If no sound arrives from the playing app, the service says that the app may
  not allow capture and that Khmer Live does not switch to the microphone by itself. A failed capture
  says the same.
- In a normal browser (website without the Android app) nothing changed: the web media screen with its
  microphone / file / tab sources is still what a browser can do.

## What Android permits, stated honestly

- **Apps decide whether they can be captured.** Android captures an app's sound only if that app allows
  it (`allowAudioPlaybackCapture`, the default for apps targeting Android 10+) and plays it with a
  media/game usage. Apps can opt out; protected (DRM) video, most banking and call apps do. Khmer Live
  never bypasses that. YouTube, Facebook, TikTok and browsers are *expected* to be capturable, but this
  was **not verified** here; an app that blocks capture simply delivers silence, and the app then shows
  the explanation above.
- **Phone calls and voice chats** (usage "voice communication") cannot be captured by any ordinary app.
- **The Microphone permission is still required.** Android demands `RECORD_AUDIO` for every kind of
  capture, including internal sound. The permission is requested; the microphone is not opened.
- **Android's capture dialog appears on every start** (Android 14+ no longer remembers the consent).
  Choose **the entire screen / whole device**, not "a single app": only that carries the sound of
  whatever is playing. The screen picture is never read.
- **Background, split screen, full screen:** the capture runs in a foreground service, so it continues
  when YouTube is in front, in Samsung split screen or full screen. Designed so; not device-tested.
- **Khmer voice is not captured again:** Khmer Live's own sound is excluded from the capture
  (`excludeUid`), and frames are muted while the device voice speaks on the media channel.
- **Volumes:** Android does not let one app set another app's volume. Available: the Khmer voice
  volume and speed, and three original-sound modes — Khmer priority (original lowered while Khmer
  speaks), mixed, Khmer only (original lowered; labelled as lowering, not muting). The original's own
  loudness is set with the tablet's volume keys.
- **Floating subtitles:** already built (`Overlay.kt`): a floating controller with the Khmer subtitle
  over other apps. It needs the "Display over other apps" permission, asked only when switched on in
  the native Live media settings. Not device-tested.
- **Bluetooth headphones:** the Khmer voice follows Android's normal media route. Not device-tested.
- **Latency** is recognition + translation + voice over the network, a few seconds behind the video.
  Not measured on a device.

## Install

1. Upload the new `khmer-live-cpanel.zip` to live.chandyhack.com (as before; `config.php` is kept).
   **Required:** the new Live media screen is part of the website files the app loads.
2. Install `khmer-live-android-debug.apk` over the existing app. It is signed with the same test
   certificate as 3.3.2 (SHA-256 `05d3eef2…b2c30c`), so Android updates in place and keeps the data.
3. Profile must show version **3.3.3**. If the old screen still appears, close the app fully and open
   it again (the website files are cached).

## Test on the tablet (please report each result)

| # | Do this | Expected |
|---|---|---|
| 1 | Home → Live media translation | A screen that says "This device's internal sound… The microphone is not used", one Start button, no microphone/file choice |
| 2 | Start translation | Microphone permission dialog only if never granted; then Android's capture dialog → choose the whole screen/device |
| 3 | Open YouTube, play an English video, stay silent | Khmer voice and subtitle a few seconds behind |
| 4 | Pause the video and talk loudly | **Nothing** is translated (the microphone is not listening) |
| 5 | YouTube full screen; then split screen with Khmer Live | Translation continues |
| 6 | Bluetooth headphones | Khmer voice in the headphones |
| 7 | Native settings → floating subtitles on → allow "Display over other apps" | Khmer subtitle floats over YouTube |
| 8 | Facebook / TikTok / Chrome video | Translated, or the "app may not allow capture" message; never the microphone |
| 9 | Home → Start (Live interpreter) and speak | Microphone translation still works |

If step 3 fails, send Profile → Diagnostics → Copy and the text shown on the Live media screen.
