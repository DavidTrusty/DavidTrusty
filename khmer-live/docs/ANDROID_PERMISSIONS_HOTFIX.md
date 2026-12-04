# Khmer Live 3.3.2 — Android compatibility hotfix (permissions)

4 December 2026 · APK 3.3.2 (versionCode 30302) · website 3.3.2

**Status: fixed in code and verified on simulated Android only. NOT yet confirmed on a Samsung phone.**
This environment has no Android emulator (no hardware virtualisation) and no connected phone. The bug
counts as fixed only when the owner confirms it on the Galaxy Z Fold with the steps below.

## What was wrong (root causes found in the code)

The report was: "the app tells me to enable the permission in Settings; I did; it still refuses."
Five defects each produce exactly that, and all five are fixed. Which one the Fold hit cannot be told
without the phone; the new diagnostic report shows it.

1. **Every microphone failure was reported as "allow the microphone in the phone settings".**
   The web app turned *any* failure to open the microphone (busy, a WebView refusal, an unavailable
   device, a rejected option) into the same permission message. With the permission already granted in
   Android, the message was simply wrong and following it could never help.
2. **The app never asked Android for the real state.** The web interface trusted the WebView's answer.
   Nothing re-read the Android permission, and nothing told the page when it changed.
3. **Nothing was refreshed when returning from Settings.** The stale error stayed on screen until the
   user started again by hand. On a foldable in split screen (Settings next to the app) Android does not
   even send the usual "resumed" signal, so a refresh tied to it would never run.
4. **Two permission dialogs at the same moment.** Android accepts one permission request at a time and
   answers a second one "refused" instantly, with no dialog. Starting a meeting asked for notifications
   while the page asked for the microphone: the microphone was refused although the user never saw a
   dialog, and the app then said "enable it in Settings".
5. **"Permanently refused" was never detected.** After two refusals Android stops showing its dialog.
   The app showed only a short generic toast, with no button and no name of the permission.

Also found: the manifest lacked `MODIFY_AUDIO_SETTINGS`, which Chromium's audio code inside WebView
uses for the page's microphone (without it, it logs that it runs "with reduced functionality"). It is an
install-time permission with no dialog. Added as a precaution; not proven to be a cause.

## What changed

Native (Android):
- The real Android permission is read every time (`PermissionStatus`), never cached.
- One permission dialog at a time (`PermissionGate.Queue`); a waiting request is no longer refused.
- A refusal is classified: an ordinary "Don't allow" → the next tap asks again; Android no longer asks
  ("blocked") → one dialog that **names the permission** and has an **Open settings** button that opens
  Khmer Live's own settings page.
- The page is told the real state after every dialog, on every return to the app, and when the window
  gets the focus back (split screen, pop-up view, fold/unfold) — bridge event `permissions`.
- New bridge methods (bridge version 2): `permissions()`, `requestPermission()`, `openAppSettings()`.
- Live media screen: the stale "permission needed" message disappears as soon as the permission is
  granted; notifications are optional and never stop a start.
- Nothing is requested when the app starts. Microphone: when listening starts. Camera: when the camera
  is opened (a refused camera still lets you import a photo). Capture consent: when media translation
  starts. Overlay: only when the floating controller is switched on. Notifications: optional.

Web app:
- Messages say what is really wrong, in Khmer and English: not allowed yet (tap again), switched off in
  Android (exact path + button), allowed but could not be opened (not a permission problem), busy or
  phone-wide microphone switch off, no microphone.
- Back from Settings with the microphone allowed: translation **starts by itself**; no restart.
- A failed microphone test in the guided setup never blocks the setup and says which case it is.
- Profile → Diagnostics → **Permissions**: bridge connection, Android microphone / camera /
  notification state, overlay, phone-wide microphone switch, capture consent, foreground service,
  WebView permission, server reachable, and the reason translation cannot start. **Refresh permissions**
  and **Copy** buttons. No keys, codes, tokens or transcripts.

What Android does not allow, stated honestly: an app cannot read the position of the phone-wide
"Microphone access" switch (quick panel). The app says the switch exists and reports a muted microphone;
if the microphone is allowed but silent, check that switch.

## Install on the Galaxy Z Fold

1. Upload the new `khmer-live-cpanel.zip` to live.chandyhack.com (same steps as before; `config.php` is
   kept). The website part of the fix is in the ZIP.
2. Install `khmer-live-android-debug.apk` over the existing app (same test signature, so settings and
   saved data are kept). If Android refuses to update, the installed app came from a different
   signature: uninstall it first (this deletes its data on the phone).
3. Open the app. Profile → the version line must say **3.3.2**.

## Test steps (please tell me the result of each)

| # | Do this | Expected |
|---|---|---|
| 1 | Settings → Apps → Khmer Live → Permissions → Microphone → **Don't allow**. Open the app, press Start | Android's dialog appears. Choose **While using the app** → translation starts |
| 2 | Refuse the dialog twice (so Android stops asking), press Start again | A dialog names **Microphone** and has **Open settings** |
| 3 | Press Open settings → Permissions → Microphone → Allow → go back to the app | Translation starts by itself. No restart, no second redirect to Settings |
| 4 | Same as 3, but with Settings and Khmer Live side by side in split screen (unfolded) | The message clears when you touch the app again |
| 5 | While translating: fold, unfold, rotate | Translation continues; no permission message |
| 6 | Camera translation with the camera permission refused | Message names **Camera**; importing a photo still works; the rest of the app works |
| 7 | Live media translation (YouTube) | Microphone dialog (Android requires it for capture), then Android's capture dialog, then translation |
| 8 | Quick panel → turn **Microphone access** off, press Start | No "go to Settings" loop; the message mentions the phone-wide switch (or the microphone is silent) |
| 9 | Close the app completely, open it again, press Start | Starts without any dialog |
| 10 | Profile → Diagnostics → Permissions → Refresh → Copy | Send me the copied report |

If any step fails, the copied report from step 10 is the most useful thing to send: it says which
permission Android reports, what the WebView answered, and the exact reason.

## Collecting Android logs (only if a step fails)

Simplest, no computer: Profile → Diagnostics → Copy, paste it into the chat.

With a computer (more detail):
1. On the phone: Settings → About phone → Software information → tap **Build number** seven times.
   Then Settings → Developer options → **USB debugging** on.
2. On the computer install Android platform-tools (the `adb` program), connect the phone by USB and
   accept the prompt on the phone.
3. Run, then reproduce the problem, then press Ctrl+C:
   `adb logcat -c && adb logcat -v time KhmerLivePerm:V chromium:W AudioRecord:W ActivityManager:W *:S > khmerlive-log.txt`
4. Also send: `adb shell dumpsys package com.chandyhack.khmerlive | grep -A12 "runtime permissions"`

The app's own log lines (tag `KhmerLivePerm`) contain only permission names, states and timings: no
keys, tokens or spoken text. System log lines from other tags may mention other apps; look through the
file before sending it.

## Tests run for this hotfix (all simulated; none on a phone)

- Android, Robolectric (the real `WebActivity` on a simulated Android 14): granted in the dialog; refused
  in the dialog; permanently refused → Settings → return; two requests at once; fold/unfold/rotate;
  activity recreated; camera asked only for the camera; another origin refused; settings page; report
  keys. Plus pure tests of the rules and the queue. **186 / 186** Android tests pass; lint has no errors.
- Web unit tests: **270 / 270** (11 new).
- Browser checks with a simulated Android bridge (`tools/e2e-33.mjs`, block 4): **49 / 49**.
- Regression: `tools/e2e.mjs` 114 / 114, `tools/e2e-lang.mjs` 20 / 20, server 122 / 122.

Not tested: any real phone, Samsung One UI, a real WebView, Bluetooth, real capture, the phone-wide
microphone switch.
