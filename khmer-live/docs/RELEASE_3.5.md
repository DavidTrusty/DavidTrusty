# Khmer Live 3.5 / 3.5.1 — release report (4 December 2026)

> **3.5.2** is the version to install (Android compatibility hotfix, `docs/ANDROID_COMPAT_3.5.2.md`); wherever this report says APK 3.5.1, use 3.5.2 / 30502.
>
> **3.5.1** adds one app-wide voice boost (section 10). 3.5.0 was never deployed; install 3.5.1 directly. The test table in section 7 shows the 3.5.1 numbers.

Everything in this release was tested **only by automated, simulated tests**. Three levels are kept apart in this document:

- **Simulated** — unit tests and a headless browser with fake services, a fake sharing dialog and a fake Android bridge. Done.
- **Real API** — a real Google/Groq/Azure key answering. **Not done** (no keys in the build environment).
- **Real device** — your Samsung phone/tablet, a Windows PC with Chrome or Edge. **Not done.**

## 1. What is new

1. **Two engines in Live Media**: *Standard (Reliable)* — the 3.4 engine, unchanged, default — and *Gemini Live (Experimental)* — Google's speech-to-speech model. One simple switch on the Live Media screen (website and Android app). Setup: `docs/GEMINI_LIVE_SETUP.md`.
2. **Windows (Chrome / Edge) without installing anything**: Live Media → **Computer** → Start → the browser's own sharing window → choose *Entire screen* and switch on *Also share system audio*. Only the sound is kept; the picture is discarded at once and never sent anywhere. **One tab** is the alternative.
3. **Automatic, visible fallback**: if Gemini Live is not set up, fails three times, or its free allowance ends, a notice appears and Standard continues from that moment. Subtitles are not duplicated; sound already translated is not sent again.
4. **Diagnostics → Translation engine**: selected and running engine, model, the three providers and the voice, connection state, reconnections, session resumption, engine changes and why, sound source, feedback protection, time to first Khmer sound, ongoing delay, and an A/B table.
5. Unchanged: Android internal capture, consent, ducking, boost/limiter, floating controls, permissions, meetings, documents, saved data, application id and signature.

## 2. Audit of 3.4.0 (before the change)

| Stage | Provider configured in `config.sample.php` | Notes |
|---|---|---|
| Recognition | Groq `whisper-large-v3-turbo`, then `whisper-large-v3` | free tier |
| Translation | 1. Google `gemini-3.5-flash-lite` (OpenAI-compatible endpoint) 2. Groq `openai/gpt-oss-120b` 3. SEA-LION 4. Cloudflare Gemma 5. OpenRouter free | free tier, switched automatically by `api/_router.php` |
| Voice | Azure Speech F0 (Sreymom / Piseth), else the phone's own Khmer voice | free tier |

So the answer to "which Gemini model do we use today" is: **`gemini-3.5-flash-lite`, for the text translation step only** — if your real `config.php` still matches the sample. Your live `config.php` cannot be read from here; Diagnostics shows the provider that really answered.

**FreeLLMAPI** (<https://github.com/tashfeenahmed/freellmapi>) was reviewed again: it is a self-hosted Node.js router for one user's own keys. It cannot run on PHP shared hosting, and running it would need a paid, always-on server. Its idea (several free tiers, automatic switching, per-provider limits) is what `api/_router.php` already does. Its own terms-of-service table marks Groq, Cerebras, Mistral and OpenRouter as likely acceptable for personal use, Gemini and NVIDIA as "caution" and Cohere as "avoid". **No provider was added in 3.5**: none could be tested here, and adding untested endpoints only to lengthen the list would not make translation more reliable. Cerebras or Mistral can be added later as extra `llm` entries (both are OpenAI-compatible) once you have a key and can test Khmer quality.

## 3. Performance comparison (procedure — no figures yet)

**No latency, accuracy or voice figure exists for 3.5.** The 1–2 second target is neither reached nor missed: it is unmeasured. The app now measures both engines the same way so you can compare them:

1. Choose three public videos of 3–5 minutes: one English, one French, one Chinese news clip.
2. Live Media → engine **Standard** → play the video → Stop at the end.
3. Same video from the start → engine **Gemini Live** → Stop at the end.
4. Account → Diagnostics → **Translation engine** → **A/B comparison** shows for each engine: time to the first Khmer sound, the median delay (speech begins → Khmer sound), sentences, and whether a fallback happened. Press **Copy report**.
5. Note what only ears can judge:

| | Standard | Gemini Live |
|---|---|---|
| Time to first Khmer sound (Diagnostics) | | |
| Median delay (Diagnostics) | | |
| Meaning correct? (0–5) | | |
| Natural Khmer wording? (0–5) | | |
| Pronunciation / naturalness of the voice (0–5) | | |
| Loud enough? | | |
| Missing or repeated sentences | | |
| Music / several speakers / silence handled? | | |
| After 15+ minutes: reconnections (Diagnostics), anything lost? | | |
| Free allowance: any "used up" notice? | | |

How the delay is measured: on the website both engines are measured the same way — from the first sound after a silence to the first Khmer sound played. In the Android app, Standard keeps its 3.4 per-stage timing (Diagnostics → Live media: speed and voice → total delay) and Gemini Live reports first-sound-after-silence → first Khmer sound; compare them as "how long after someone starts speaking do I hear Khmer", not to the millisecond.

Standard stays the default until this comparison says otherwise. That decision is yours.

## 4. Voice quality — findings

- **Azure Sreymom / Piseth vs the phone voice**: 3.4 already shows which one is really speaking and warns when it is the phone voice. If the voice sounds robotic, first check Diagnostics → Voice: a robotic voice is usually the phone's own voice because the Azure key is missing or its free allowance is used up.
- **Segmentation and speed-up**: unchanged from 3.4 (phrases cut after a 300 ms pause, gentle catch-up). Nothing was changed without a measurement to justify it.
- **Khmer punctuation**: sentence tidying from 3.4 unchanged.
- **Gemini Live voice**: a preset voice is fixed for the whole session (default `Kore`), so the voice stays the same person. Whether it pronounces Khmer better than Sreymom is **unknown** — a newer model is not automatically a better Khmer voice. On Android its sound goes through the same player as the Standard voice, so volume, boost, limiter and ducking apply.
- **Previews**: Sreymom, Piseth and the phone voice have previews (3.4). Gemini presets cannot be previewed: Google offers no way to hear one without a live session.
- **Other free Khmer neural voices**: none found that is official, free and usable from shared hosting. None added.

## 5. Windows: feedback (the Khmer voice being captured again)

- **One tab**: the translated voice plays in the Khmer Live tab, which is not the captured tab → no feedback by construction.
- **Computer (whole-system sound)**: the page asks Chrome to leave its own sound out (`restrictOwnAudio`) and then **reads back from the browser whether it did**. If the browser confirms: "our Khmer voice is not captured". If not (older Chrome/Edge, or a window was shared): the screen says so in a warning, the app stops listening while the Khmer voice speaks (words spoken at that moment can be missed), and recommends **One tab**.
- **Not tested on Windows.** Whether your Chrome/Edge version supports and honours this is unknown until you try (checklist below). Do not rely on it before that.
- Headphones do not help here: system capture takes the sound before it reaches the speakers.

## 6. Privacy

- Gemini Live is refused by the server for meetings, conversations and confidential sessions, and the app does not even ask. Meetings, the PDF Meeting Assistant and saved documents are untouched.
- **Standard providers, audited**: in the sample configuration every provider is marked `confidential_ok => false`. With that, a confidential meeting is **refused** rather than sent anywhere. Free tiers of Google (stated in its terms) and possibly others may use content to improve their services; the terms of Groq, Azure F0, SEA-LION, Cloudflare and OpenRouter were not re-read for 3.5. **Do not assume the Standard engine is suitable for confidential content**; mark a provider `confidential_ok => true` only after reading its terms yourself.
- From a shared screen only the audio track is used; the video track is stopped immediately. No image leaves the computer.
- Permanent keys stay in `config.php`. The browser and the APK receive only a single-use token valid for one connection. Diagnostics never shows keys or tokens.

## 7. Test status

| Suite | Result | Level |
|---|---|---|
| App unit tests (new: Gemini wire format, reconnecting session, engine switch without duplicates, sharing options, delay meter) | 300 / 300 | simulated |
| Server + PHP tests (new: `php-live.test.ts` — off by default, billing confirmation, public media only, daily cap, quota cool-down, key never returned) | 129 / 129 | simulated (fake token service) |
| Android JVM/Robolectric (new: `GeminiLiveTest`, engine setting) | 210 / 210, lint 0 errors, APK built | simulated |
| `tools/e2e-35.mjs` (new: desktop capture with a fake sharing dialog, no microphone fallback, warnings, engine choice, fallback, diagnostics, layouts) | 33 / 33 | simulated |
| `tools/e2e-33.mjs`, `tools/e2e.mjs`, `tools/e2e-lang.mjs` | 71 / 71, 114 / 114, 20 / 20 | simulated |
| Gemini Live against Google | **not run** | real API |
| Khmer speech from `gemini-4-live-translate` | **not heard** | real API |
| Windows Chrome/Edge system audio, sharing dialog, own-audio exclusion, mini window | **not run** | real device |
| APK 3.5.1 on a phone; Gemini sound through the Android player with ducking | **not run** | real device |

## 8. Real-device checklist

**Android (Samsung phone / Fold / tablet)** — install APK 3.5.1 over 3.4.0 (same signature, data kept).
1. Standard engine first: YouTube → Live Media → Start. Same behaviour as 3.4? (capture, consent, ducking, voice, volume boost, floating controls, pause/resume, Bluetooth). **This must still work before anything else.**
2. Switch to Gemini Live **without** configuring the server: a notice "not set up — using Standard" appears and translation works.
3. After `docs/GEMINI_LIVE_SETUP.md`: Gemini Live → Start. Khmer speech? YouTube quieter while it speaks? The Khmer voice is not translated again (no echo loop)?
4. Leave it 20 minutes: Diagnostics → Reconnections ≥ 1, "Sound not kept" near 0, no repeated sentences.
5. Background (screen off, another app), TikTok, headphones unplugged → pause.
6. Switch engine: Stop → choose the other → Start. No leftover voice from the first engine.

**Windows (Chrome and Edge)**
1. Open `https://live.chandyhack.com` → Live Media → **Computer** → Start. Does the sharing window offer *Entire screen* with *Also share system audio*?
2. Play YouTube in another tab, then a video in another program (e.g. VLC, Facebook in Edge). Khmer subtitles and voice?
3. Read the line under the engine choice: "our Khmer voice is not captured" or the warning. **If no warning: does the Khmer voice get translated again (echo)?** This is the decisive check.
4. Share without ticking the audio box → the app must say that no sound was shared and must **not** use the microphone.
5. **One tab** → pick the YouTube tab. Works, no echo?
6. Press "Stop sharing" in the browser bar → the app stops and says so.
7. "Mini player" button (if shown): an always-on-top mini window with the subtitle and Stop.
8. Both engines; 20 minutes continuous.

Report failures with Account → Diagnostics → Copy report.

## 9. Rollback

Nothing in 3.5 changes stored data, settings format, the application id or the signature, so going back is safe.

- **Website**: upload `release/rollback-3.4.0/khmer-live-3.4.0-cpanel.zip` exactly as any update (your `config.php` and `data/` are not in the ZIP and stay). The unused `gemini_live` section in `config.php` is ignored by 3.4.
- **Android**: Android does not install an older version over a newer one. Uninstall 3.5.1, then install `release/rollback-3.4.0/khmer-live-3.4.0.apk` (SHA-256 `f41a3d8a…f00b`); you will sign in again with the access code. Saved documents on that phone are lost on uninstall unless sync is on — so prefer the softer rollback: keep 3.5.1 and leave the engine on **Standard**, which is the 3.4 engine.
- **Update manifest**: `release/rollback-3.4.0/android-3.4.0.json`.
- **Source**: commit `983731f` (local tag `khmer-live-3.4.0-working`).
- **Without reinstalling anything**: set `'enabled' => false` in `gemini_live` → every device uses Standard.

## 10. 3.5.1 — one voice boost for the whole app

**Setting:** Settings → Voice → *Translated voice boost*: Normal, +3 dB, +6 dB, +9 dB. The same control is on the Live media screen and on the Android internal-audio screen. It is saved, survives restarts, and is one setting: the Android Live Media service receives it at once, and a boost chosen in 3.4 (or on the Android voice-settings screen) is taken over by the app.

**What happens to the sound** (same three steps as the 3.4 Android player): the speech level is measured and normalised → volume and boost are applied → a look-ahead peak limiter keeps every sample under the ceiling, with gain ramps instead of steps (no clipping, no clicks). The boost raises only the translated voice, never the original video.

| Where the Khmer voice plays | Voice | Normalisation, boost, limiter |
|---|---|---|
| Android app — Live Media, Standard | Azure Sreymom / Piseth | yes (since 3.4) |
| Android app — Live Media, Standard | phone voice, rendered to a file and played by the app | yes (since 3.4) |
| Android app — Live Media, Standard | phone voice speaking directly (rare fallback when rendering fails) | **no** — reported as 0 dB, with a warning |
| Android app — Live Media, Gemini Live | Gemini voice | yes (same player) |
| Android app and website — conversations, meetings, replay; website Live media | Azure voices, Gemini Live | **yes, new in 3.5.1** |
| Read-aloud, saved documents, travel phrases, voice previews | Azure voice | **yes, new in 3.5.1** (through Web Audio); if the browser cannot, volume only — shown in Diagnostics |
| Any of the above | the device's own voice through the browser (`speechSynthesis`) | **no** — the sound never passes through the app; the volume setting can only lower it |

**Limits, stated plainly**
- The device's own voice cannot be boosted by any app code. Read-aloud prefers the device voice when the device has one for the language (free and unlimited), so on a phone browser with a Khmer voice installed, read-aloud may not be boosted; the picker and Diagnostics say so when it happens. Use the device's volume buttons, or the natural (Azure) voice.
- Headphone safety (+9 dB held at +6 dB): Android knows the real output. A website does not: the limit applies when the browser reveals a headset or you set the output on the home screen. Otherwise +9 dB stays +9 dB — choose +6 dB when using headphones on a computer.
- "Media channel" playback is an Android matter; a browser decides its own channel.
- A boost cannot make a phone louder than its hardware allows: once the voice is at the limiter's ceiling, a higher step makes it denser, not higher in peak level.
- iPhone/iPad native code has the same stage in source, never compiled or run.

**Not verified:** nothing in this section was heard. Unit tests prove the arithmetic on synthetic signals (levels equalised, +3/+6/+9 dB, ceiling never passed at 150 % volume + 9 dB, no gain steps); a browser run proves the setting, its persistence, the Android hand-over and the Diagnostics rows. Whether +6 dB sounds right on your Samsung in a conversation is for you to judge.

**Add to the device checklist:** (1) Settings → Voice → +6 dB → two-way conversation: clearly louder, no distortion? (2) Open a saved document → read aloud: louder? Diagnostics → "Last sentence was played by" says *the app* or *the device's own voice*. (3) Live Media shows the same +6 dB without setting it again. (4) Headphones + 9 dB on Android: not painfully loud. (5) Restart the app: the choice is still there.
