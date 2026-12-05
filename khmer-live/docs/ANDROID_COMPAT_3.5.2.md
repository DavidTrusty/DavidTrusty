# Android Live Media compatibility — investigation and 3.5.2 hotfix (5 December 2026)

> **Status: built and tested in simulation only. Nothing here was run on a Xiaomi, OPPO, vivo or Pixel phone, and
> the conclusion about the Xiaomi phone is drawn from the screenshot and the code, not confirmed on the phone.**
> The check that confirms or disproves it takes one minute and is described in section 5.

## 1. What was reported

- Samsung Galaxy Z Fold: the native "Live video translation" screen, Android's screen-sharing dialog, YouTube captured. Works.
- Xiaomi (Mi) phone: a different Live Media screen, no screen-sharing dialog, the microphone is used.

## 2. Root cause (evidence-based, not device-confirmed)

**The Xiaomi screenshot shows the Khmer Live *website*, not the Android app (APK).** The website can be put on the
home screen from a browser ("Add to Home screen" / "Install app"). It then has the same name and icon as the app
and opens full-screen, but it is still a web page: there is no native bridge, so it cannot ask for screen sharing
or hear other apps, and its Live Media screen listens through the microphone.

Evidence:

| Observation | Meaning |
|---|---|
| The navigation bar in the Xiaomi screenshot is dark navy, measured `#081325`; the status bar is light (`#dbe5e7`) over a light page | `#081425` is the website's `theme-color` / manifest `background_color` (`index.html`, `manifest.webmanifest`). Android paints the bars of an installed web app from the manifest. |
| `git log -S"081425" -- android` finds only the 3.0-era commits | The APK has not contained this colour since 3.0. The APK draws transparent bars over one page colour (`#F6F7F9` light, `#0F1113` dark); it cannot show a navy bar under a light page. |
| The screen shown is the web "Live media" screen with the microphone source | In the APK (any 3.x) with any website ≥ 3.3.3, Live Media is always the native internal-audio screen: `App.tsx` shows `NativeMedia` whenever `window.KhmerLiveNative` exists. |
| No code path anywhere reads the manufacturer to decide a feature | `Build.MANUFACTURER` was used only as text in Diagnostics. `minSdk` is 29 (Android 10), which is all `AudioPlaybackCapture` needs. |

What was ruled out, and how:

| Suspect | Finding |
|---|---|
| Regression in 3.5.0 / 3.5.1 | No. Neither was deployed; the hosted site is at most 3.4.0, and the phone loads the hosted site. The bridge-detection code is unchanged since 3.3.3. |
| Manufacturer detection / MIUI / HyperOS block of the feature | No such check exists in the app. MediaProjection + AudioPlaybackCapture are standard Android 10+ APIs that Xiaomi ships. Not verified on a Xiaomi. |
| Android API level | The APK does not install below Android 10; from 10 up capture is supported. |
| Authentication / access code | Not involved: the screenshot is not the native screen at all. |
| Service worker / cached assets | The cached page is the same code; a stale cache cannot remove the bridge. It can only show an older website version (now visible in Diagnostics). |
| Auto-update installed a wrong APK | The updater only installs an APK whose SHA-256 and signing certificate match the manifest. Whether the APK is installed on the Xiaomi at all is the open question (section 5). |

**Did Xiaomi-specific restrictions contribute?** There is no evidence that they did. Two things about Xiaomi may
matter *around* the problem and are now handled: (a) MIUI/HyperOS asks for "Install from this source" (and sometimes
a Mi account or a security scan) before installing an APK, so the installation may have been abandoned and the
browser's "install" offer used instead; (b) once the APK runs, MIUI/HyperOS stops background apps aggressively
unless Autostart is on and battery saver is "No restrictions" — this affects background translation, not whether the
native screen appears.

## 3. Real weaknesses found while investigating (fixed in 3.5.2)

1. **The website on an Android phone quietly offered microphone "Live media"** with one faint line of text. That
   is the "different interface" seen. Now a prominent notice says *this is the website, not the Android app*, that
   here only the microphone works, with a button to the APK download page. It stays visible while a microphone
   session runs. The microphone mode is not removed (it is the mode for sound in the room) and never starts by itself.
2. **A redirect of the app's page to another address made the APK open the external browser without a word**
   (hosting parking page, captive portal). The user then continued in the browser. The APK now stays, shows the
   offline screen and names the address it was sent to.
3. **If the page's address is not the app's address, the bridge exists but refuses to answer**; the native screen's
   Start button then did nothing. It now explains this.
4. **No diagnostics for the device.** Added (section 4).
5. Android's consent dialog missing or refused left no trace. The app now records asked / granted / denied / ended
   and explains it on the native screen.

Nothing was gated, relaxed or bypassed: consent is still Android's own dialog, every time.

## 4. What 3.5.2 adds

- **Bridge 5: `deviceStatus()`** — manufacturer, brand, model, Android release and API, APK version, WebView,
  capture support (API ≥ 29, nothing else), consent state, service running, capture active, battery-optimisation
  exemption, background restriction, notifications, and a `risks` list. A page of another address receives only
  `{bridge, originOk:false}`. No keys, tokens or text.
- **`core/DeviceFacts.kt`**: the maker is used only to choose which instructions to show. `battery_optimised` is
  reported only on systems known to stop apps (Xiaomi/Redmi/POCO, OPPO/realme/OnePlus, vivo/iQOO, Huawei/Honor,
  Tecno/Infinix/itel); `background_restricted` and `notifications_off` on every phone.
- **Native screen**: instructions for this phone's system in Khmer and English with a button to Android's battery
  settings, when a risk is found; reasons when the consent was refused or ended, the bridge refuses, or Android is too old.
- **Diagnostics → "Device and app"** (also in the copyable report): running as (Android app / website on the home
  screen / website in a browser / computer), manufacturer and model, Android version, installed APK version, website
  version (with a warning when they differ), bridge, WebView or browser, internal-capture support, screen-sharing
  permission, background service, battery and background, and the reason native Live Media is unavailable.
- Everything else is unchanged: engines, capture, consent, background translation, ducking modes, voice boost,
  limiter, Bluetooth, floating controls, Windows computer sound, sign-in, documents, preferences, free-only operation.
  Application ID `com.chandyhack.khmerlive`, same signing certificate, versionCode 30502: updates in place.

## 5. How to confirm on the Xiaomi (1 minute)

1. Android **Settings → Apps → Manage apps**, search "Khmer Live". If there is **no** entry with package
   `com.chandyhack.khmerlive`, the APK is not installed and the icon is the website → install the APK (step 3).
2. Or long-press the Khmer Live icon → **App info**. If it opens Chrome / Mi Browser information or shows
   "installed from Chrome", it is the website.
3. In a browser open `https://live.chandyhack.com/download/`, download the APK, allow **Install from this source**
   when MIUI/HyperOS asks, install, and open the new app. Remove the old home-screen shortcut.
4. After 3.5.2 is deployed: **Profile → Diagnostics → Device and app** shows "Running as" on either icon.

If the APK *is* installed and still shows the microphone screen, the conclusion above is wrong: please send the
3.5.2 Diagnostics report (Copy button) from that phone; it contains what is needed and no secrets.

## 6. Supported devices

- **Any manufacturer, Android 10 (API 29) or newer**, with the APK installed and Android System WebView / Chrome
  up to date. No allow-list, no block-list.
- Whether a particular app's sound can be captured is decided by that app (Android rule): YouTube, TikTok,
  Facebook video and browsers allow it; calls, some banking and DRM-protected apps do not. The app never works
  around this.
- Android 9 and older, iPhone/iPad and the website on a phone: no internal capture; the app says so.

### Background settings by system (shown in the app when needed)

| System | Setting |
|---|---|
| Xiaomi / Redmi / POCO (MIUI, HyperOS) | Settings → Apps → Manage apps → Khmer Live → Autostart ON; Battery saver → No restrictions |
| OPPO / realme / OnePlus | Settings → Battery → Khmer Live → allow background activity and auto-launch |
| vivo / iQOO | Settings → Battery → Background power consumption → allow Khmer Live; allow autostart |
| Huawei / Honor | Settings → Battery → App launch → Khmer Live → Manage manually, all three on |
| Tecno / Infinix / itel | Settings → Battery → do not close Khmer Live in the background; allow auto-start |
| Samsung, Pixel, others | Normally nothing. If "background use restricted" is reported: Apps → Khmer Live → Battery → Unrestricted |

Menu names differ between system versions; these are the usual paths, not verified on each model.

## 7. Tests

Automated, all simulated (JVM/Robolectric, headless Chromium with a fake bridge and fake user agents):
Android 214 (4 new), app 304 (4 new, `native/runtime.test.ts`), `tools/e2e-35.mjs` 39 (6 new: Android browser,
home-screen website, refused bridge), `tools/e2e-33.mjs` 75 (4 new: device rows, Xiaomi instructions, battery
button, report), `tools/e2e.mjs` 114, `tools/e2e-lang.mjs` 20, server/PHP 129. APK 3.5.2 / 30502 verified with
`apksigner` (same certificate).

**Physical tests still required — none has been run:**

| # | Test | Device |
|---|---|---|
| 1 | Section 5: is the APK installed? Install it, open it, Live Media shows the native screen | the Xiaomi |
| 2 | Start → Android's screen-sharing dialog → YouTube and TikTok translated | Xiaomi; then any OPPO, vivo, Pixel available |
| 3 | Screen off / other app in front for 10 minutes; does translation continue? With and without the battery setting | Xiaomi (MIUI/HyperOS) first |
| 4 | Diagnostics → Device and app shows the right maker, model, Android version, battery state | every phone tested |
| 5 | Refuse the dialog once: the native screen explains it; Start asks again | any |
| 6 | Opening the site in Chrome / Mi Browser on the phone shows the "website, not the app" notice | Xiaomi |
| 7 | Update in place 3.4.0 → 3.5.2, sign-in and settings kept; 3.5.x features on the Samsung (still unconfirmed) | Samsung Fold |
