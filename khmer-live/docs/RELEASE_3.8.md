# Khmer Live 3.8.0 — camera translation, image translation, Translate Anywhere

Built on 11 Dec 2026 from 3.7.0 (commit `7457278`, kept as the rollback checkpoint `release/rollback-3.7.0/`). APK 3.8.0 / versionCode 30800, same application ID and signing certificate (SHA-256 `05d3eef2…b2c30c`), so it updates 3.7.0 in place. Bridge 7, protocol unchanged (7).

**What was tested:** automated unit tests, PHP tests with fake providers, and browser tests with a **fake camera, a simulated Android bridge and fake server answers**. **Not tested:** ML Kit reading a real sign, overlays on a real phone, any real AI provider, any physical device. Nothing in this document says the live camera, the overlays or Khmer OCR work on a phone: that is the owner's checklist in §6.

## 1. Audit first: what already existed and what 3.8 changed

The camera, image and screenshot translator (`screens/CameraTranslate.tsx`; `ImageTranslate.tsx` is the same screen in image mode) was audited before anything was added. No second camera screen was created; the existing one was extended.

| Feature | Before 3.8 (3.7.0) | 3.8.0 |
|---|---|---|
| Live camera | Preview; optional live mode sent the **whole picture** to `vision.php` when the camera was still (max 6 a minute); answer shown in a card under the picture | **In the Android app:** the text is read **on the phone** (Google ML Kit, free, no picture sent) about every 0.9 s; only **new** text, seen the same way twice, is sent as plain text in **one** `text.php` request (max 8 a minute, one at a time); **translations are drawn over the text** on the live preview. **Website:** the 3.7 picture path stays, and its answer now also gives approximate overlays |
| Freeze-frame | Capture stopped the camera; Translate made a new request | Capture keeps the overlays already translated on the frozen picture — **no new request** (note shown) |
| Photo / screenshot | Import, Share → Khmer Live, crop; whole picture to `vision.php`; result under the picture | Same entry points. In the app: read on the phone + text-only request for the parts not already known; **overlays on the picture**; tap one to hear it. If the phone reads nothing → the server's AI, **with a notice**. Crop works with overlays (positions moved back to the whole picture) |
| Text and language detection | Language detected by the vision model | ML Kit per-block language + the server's detection; script picker *Automatic / ABC / 中文 / 日本語 / 한국어 / हिन्दी / Other languages (AI)* (remembered), shown only where an on-device reader exists |
| Zoom, flashlight | Hardware zoom or digital 4×, pinch, flashlight where the camera supports it | Unchanged; overlays follow digital zoom (the reading is done on exactly the visible part) |
| Playback | Read the Khmer translation | + tap an overlay to hear that line; **Read the original** (source language); *Show the original on the picture* switch |
| Share to translate | Text, images, audio | Unchanged |
| Selected text | — | **"Translate with Khmer Live"** in Android's text-selection menu (`ACTION_PROCESS_TEXT`, text only, ≤ 5 000 chars) → Text translation |
| Copied text | Paste button in Text translation | + app shortcut **"Translate copied text"** (long-press the icon): the clipboard is read **once**, when that shortcut is tapped (Android lets only the focused app read it); nothing is read in the background |
| Floating button | — | Not added: it needs the overlay permission; the shortcut and the selection menu cover the need without a new permission |
| Cost control | Live picture gate | Segment cache (each text translated once per session, in memory only), stable-reading rule, one request in flight, 8/min cap, request counter shown (*N translation requests · M answers from memory*) |

## 2. Khmer OCR feasibility (investigated, not built)

- **Google ML Kit has no Khmer model** (its scripts: Latin, Chinese, Devanagari, Japanese, Korean). Thai, Cyrillic and Arabic are also missing.
- **Tesseract `khm`** (Apache-2.0 traineddata, runs on the device through a Tesseract Android port) is the only free on-device candidate found. Not integrated: it adds several MB of native code plus the language data, Khmer stacked consonants are a known weak point, and **its quality has not been measured**. It should be judged on 20–30 real photos before any decision.
- **What 3.8 does for Khmer and the other unsupported scripts:** *Other languages (AI)* sends the picture to the server's vision provider when the user presses Translate (free tier, same rules as before). Its positions are a language model's estimate and are labelled approximate.
- For this app the target language is Khmer, so reading Khmer text is mostly needed for "read this Khmer aloud". The foreign signs, menus and documents the owner's father points at (English, Chinese, Japanese, Korean, Hindi …) are covered on the device.

## 3. Privacy and free-tier check

- **No paid service, no new key, no new permission** (the 3.8 APK requests exactly the same permissions as 3.7.0; checked with `aapt`). The camera permission already existed and is still asked only when the camera is opened.
- **ML Kit runs on the phone; the picture does not leave it.** All five scripts use the unbundled models that Google Play services downloads once (free); until a model is there the app says so and sends nothing (`model_unavailable`). Google's ML Kit documentation states that the SDK may contact Google to update models and sends API performance and usage metrics; it does not say images or text are sent. That was not verified here.
- **Translation requests carry text only** (`text.php` `segments`, ≤ 60 pieces, ≤ 5 000 characters). They go through the same provider choice as every other request: FREE by default, nothing paid unless the server allows it, confidential only to approved providers (tested in `php-tools.test.ts`).
- **The personal dictionary** goes along only for the terms that occur in the texts (3.7 rule).
- **The cache is in memory** for the open screen only; nothing is saved unless the user presses Save (photo only when *Keep the photo* is ticked, as before).
- **Clipboard:** read only on the Paste button or the "Translate copied text" shortcut, once. **Selected text:** only what the user selected and sent with "Translate with Khmer Live". No accessibility service, no notification access, no reading of other apps' screens.
- Gemini stays billing-disabled and is not used by the camera.

## 4. Changed files (summary)

- Android: `OcrEngine.kt`, `core/OcrResult.kt` (pure, tested), `web/TextIntake.kt`; `NativeBridge.ocrImage` (app page only, id and script validated), bridge 7; `WebActivity` (OCR results as the `ocr` event, `ACTION_PROCESS_TEXT`, copied-text shortcut); manifest intent filters, `res/xml/shortcuts.xml`; ML Kit dependencies (Play services, unbundled); lint check `UseAppTint` disabled (AppCompat arrives only through ML Kit; the app uses platform views).
- Server: `vision.php` blocks gain `box` (approximate) and `tr`; `text.php` `segments` mode (`_tools_prompt.php`).
- Web: `tools/overlay.ts` (cache, live plan, geometry; tested), `tools/ocr.ts` (on-device reader + batched translation), `native/bridge.ts` (`ocr`), `tools/client.ts`, `tools/strings.ts` (km + en), `screens/CameraTranslate.tsx`.
- Tests: `OcrResultTest`, `TextIntakeTest`, `NativeBridgeRobolectricTest` (OCR bridge), `BridgeJsonTest`; `overlay.test.ts`; 3 PHP tests; new `tools/e2e-38.mjs`.
- Repository: `khmer-live/.gitignore` now re-includes the Kotlin test folder `…/khmerlive/android/`. The root rule `android/` had matched it, so six Robolectric test files (they ran locally) **had never been committed**; they are committed now.

## 5. Test results (11 Dec 2026)

| Kind | Suite | Result |
|---|---|---|
| Automated | App unit tests (7 new in `tools/overlay.test.ts`) | **341 / 341** |
| Automated, real `php` with fake providers | Engine, relay and PHP backend (3 new: vision boxes/`tr` incl. clamping; segments success, count mismatch → next provider → 502, validation 400s with no upstream call; segments FREE/paid/confidential rules) | **149 / 149** |
| Automated (JVM/Robolectric) | Android (7 new: `OcrResultTest` 4, `TextIntakeTest` 2, OCR bridge guard 1; bridge version 7) | **253 / 253**, lint 0 errors, debug APK built |
| Automated browser, **SIMULATED camera/bridge + FAKE server** | `tools/e2e-38.mjs` (new): fake camera plays; nothing read or sent before live mode; on-device reads as JPEG, never `vision.php`; both texts in one request; Natural/FREE/no picture; **same sign not translated again**; overlay position from the box; show original; freeze keeps overlays with no request; Khmer and original playback; frozen Translate answered from cache; request counter; empty reading → `vision.php` once with notice; approximate label; *Other languages (AI)*; chosen script passed and remembered; model not downloaded → nothing sent; crop moves overlays; shared text → Text translation; website path unchanged with approximate overlays | **36 / 36** |
| Regression, automated browser (simulated) | `tools/e2e.mjs`, `e2e-33.mjs` (bridge stubs → 7, version → 3.8.0), `e2e-35.mjs`, `e2e-lang.mjs`, `e2e-37.mjs` | §5a |
| Real AI providers | — | **not run** (no keys here) |
| Physical devices | — | **not run**: ML Kit, overlays, the selection menu and the shortcut have never run on a phone |

### 5a. Browser suites against the final build

| Suite | Result |
|---|---|
| `tools/e2e-38.mjs` (new; fake camera, simulated bridge 7, FAKE `text.php`/`vision.php`) | **36 / 36** |
| `tools/e2e.mjs` (built package + preview) | **114 / 114** |
| `tools/e2e-33.mjs` (simulated Android bridge, now version 7 / 3.8.0) | **79 / 79** |
| `tools/e2e-35.mjs` (fake sharing dialog, engines, voice matching) | **47 / 47** |
| `tools/e2e-lang.mjs` (interface language, layout) | **20 / 20** |
| `tools/e2e-37.mjs` (styles, text translation, dictionary; FAKE `text.php`) | **24 / 24** |

Screenshots (headless Chromium, Pixel 7 profile, **fake camera picture and fake translations**): `docs/screenshots/3.8/`.

APK: `release/khmer-live-android-debug.apk` = 3.8.0 / 30800, 38,957,018 bytes (3.7.0: 34,629,673; +4.3 MB for ML Kit's Play-services client), SHA-256 `03f61294dda7b4708b0160fad25c98760753e33514adcd3a0dff2daa1bec127f`, signer certificate SHA-256 `05d3eef29baceb6b70254db2384e1378c71d341e982eef8b38a20fc1b0b2c30c` (unchanged), minSdk 29, the same 14 permissions as 3.7.0. Manifest: `release/android-3.8.0.json`. A first build with ML Kit's **bundled** Latin model measured 58.8 MB, so all scripts now use the Play-services models.

## 6. Physical-device checklist (owed by the owner)

1. Install APK 3.8.0 over 3.7.0 (Samsung, then the Xiaomi). It must update in place, stay signed in and keep its settings.
2. Camera → Allow → switch on live mode. Point it at an English sign or menu. Wait about 2 seconds: do Khmer labels appear over the text? Do they stay roughly in place when you hold still? Write down how long they take and whether they jump.
3. Press the capture button: the labels must stay on the frozen picture. Tap one: it must be spoken in Khmer. Press *Read the original*.
4. With live mode on for 2 minutes over the same page, check *Translation requests* in the result card after capture. It should stay low (the same text is not sent again).
5. First use of Chinese / Japanese / Korean / Hindi: choose the script. If "Google Play is still downloading this text model" appears, wait a few minutes on Wi-Fi and try again.
6. A Khmer or Thai sign: choose *Other languages (AI)* → Translate. The overlays are approximate: say whether they are usable.
7. Screenshot of a chat in English → Share → Khmer Live: the translations appear over the bubbles?
8. In Chrome or Telegram, select a sentence → the menu shows **Translate with Khmer Live** (on Samsung it may be under ⋮) → the Text screen opens with it.
9. Copy a sentence, long-press the Khmer Live icon → **Translate copied text**.
10. Repeat 2–3 in poor light with the flashlight, and with zoom at 2–3×.
11. Confirm that Live Media, Gemini Live, voice boost, Smart Dubbing, styles and the dictionary behave as in 3.7.

## 7. Rollback

`release/rollback-3.7.0/` holds `khmer-live-3.7.0.apk` (local; also in git at commit `7457278` as `release/khmer-live-android-debug.apk`), `khmer-live-3.7.0-cpanel.zip` and `android-3.7.0.json`.
- Website: upload `khmer-live-3.7.0-cpanel.zip` as for any update (`config.php` and `data/` are never in the ZIP).
- Android: a lower versionCode cannot be installed over 30800. Uninstall 3.8.0, then install the 3.7.0 APK (the access code is asked again; settings on the phone are lost).
- Code: `git checkout 7457278 -- khmer-live` restores the 3.7.0 sources.
- A 3.7.0 website with a 3.8.0 APK (or the reverse) works: `segments` is only used by the 3.8 camera screen. An older server answers it as an ordinary text request, so the 3.8 screen shows an error instead of overlays.

## 8. Outstanding limitations

- **Real-time overlays and on-device OCR are unproven on a phone.** The read interval (0.9 s) and the cap (8/min) are starting values, not measured ones.
- Overlays are boxes with the translation inside: no inpainting of the original text, no perspective correction; long Khmer may cover more than the original line.
- Positions from the server's AI (website, *Other languages (AI)*, fallback) are estimates.
- No Khmer, Thai, Cyrillic or Arabic on-device OCR (§2).
- Website: no free on-device reader in normal browsers (Chrome's `TextDetector` is used only if a browser offers it), so the website keeps sending the picture on Translate. Windows `Windows.Media.Ocr` (roadmap) is not reachable from a website and was not built.
- The first use of a script needs Google Play services to download its model; phones without Play services can use *Other languages (AI)* only.
- iOS: no change (never built).
