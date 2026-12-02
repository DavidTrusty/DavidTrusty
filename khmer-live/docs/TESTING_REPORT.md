# Testing report — Khmer Live 0.1.0 (2 December 2026)

## Summary

| Kind of test | Done? | Result |
|---|---|---|
| **Automated** unit and integration tests | Yes | 72 / 72 pass |
| **Automated** browser tests of the built package (headless Chromium, fake microphone) | Yes | 38 / 38 pass |
| Tests against **real** speech / translation services | **No** — no API keys were available | — |
| **Physical device** tests (iPhone Safari, Android Chrome, iPad, Samsung tablet) | **No** — no devices in the build environment | — |
| AirPods / Galaxy Buds / Bluetooth headphones | **No** | — |
| Real television, speeches, interviews (French, English, Chinese, Vietnamese…) | **No** | — |
| Latency, translation accuracy, voice quality, cost, battery measurements | **No** — these need real services and devices | — |

The request asked for microphone capture, continuous translation, playback, installation and compatibility to be tested **on iPhone Safari and Android Chrome. That has not been done.** What exists is a Chromium emulation with phone-sized screens, which proves the app's logic and layout but says nothing about Safari, about real microphones or about Bluetooth. Everything below is labelled accordingly.

## 1. Automated tests (run with `npm test`)

**Engine — `server-node/test`, 38 tests.** Run in Node against scripted fake providers.

- Segmenter (10): every recognised word is emitted exactly once and in order, including when the recogniser revises its last words; the first sentence is cut before a 40-word phrase ends; long sentences are cut at clause boundaries; text that is still changing is never emitted; verb-final languages wait for the sentence end; Chinese without spaces.
- Khmer numbers (3): `2026` → ពីរពាន់ម្ភៃប្រាំមួយ, ម៉ឺន/សែន/លាន groups, decimals, %, $, Khmer digits.
- Session (15): order and no duplicates with out-of-order voice results; translation starts from stable partial results; context passed to the translator; Khmer ignored in TV mode and translated in conversation mode with the right voice; digits kept in subtitles and spelled for the voice; voice speeds up when behind and (TV only) skips audio but never text when far behind; never skips in meeting mode; subtitles-only; a failed translation or voice is reported, not silently dropped; recogniser reopened after a transient error without losing words; pause/resume; spending limit; mode change restarts recognition with the right languages.
- Relay server (10): access codes, tokens, malformed input, end-to-end stream, resume after a dropped connection, configuration safety.

**PHP backend — `server-node/test/php-backend.test.ts`, 12 tests.** Run against the **real PHP 8.3 code** using PHP's built-in web server, with fake upstream services standing in for Azure and the translation provider.

- Syntax check of every PHP file; health page never reveals keys.
- Access code → device token; wrong codes, forged tokens and missing tokens refused; wrong method refused; too many wrong codes rate-limited.
- `token.php` returns the short-lived token and never the Azure key.
- `translate.php`: the prompt built in PHP is **byte-identical** to the TypeScript one in every mode; streaming; **failover** to the second service when the first is rate-limited; junk input refused; client-supplied `model`/`messages` ignored (it cannot be used as a general chatbot).
- `transcribe.php`: forwards a recording, returns text and language, rejects non-audio.
- Usage counters and the spending limit: tokens, translations and sessions are refused once the limit is reached; the stored file holds counters only.
- No `config.php` → everything simulated.

Not covered: Apache's `.htaccess` rules (PHP's built-in server ignores them). On the real host, confirm that `https://your-site/khmerlive/config.php` shows a blank page or 403 and that `https://your-site/khmerlive/data/usage.json` is refused.

**App — `app/src/engine`, 22 tests.** Client logic with a fake audio device and fake network: one press starts everything; silence is not uploaded; speech during a dropped connection is kept and sent after reconnecting, resuming the same session; on the loudspeaker the microphone closes while the voice plays, with headphones it stays open; pause/resume; each failure produces a specific message; live setting changes; PHP-backed providers (streamed and buffered responses, cut-off responses, token reuse, usage reporting, recording cut at pauses and every 7 s without losing audio).

## 2. Automated browser tests (run with `npm run build && npm run e2e`)

Headless Chromium loading the **built zip contents** served by real PHP, with a synthetic tone as the microphone. Screens emulated: Pixel 7, iPhone 14, iPad Pro landscape (Chromium's engine in all three — **not Safari**).

1. *Fresh upload, simulated mode (26 checks):* Khmer labels and font; manifest (standalone, maskable icons, relative start URL); iPhone icon and 18 launch images declared; pressing Start without a code explains what to do; sign-in; SIMULATED banner; microphone audio → Khmer subtitles; audio scheduled for playback; detected language shown; wake lock requested; no duplicate lines; pause, resume, replay; **network cut → "reconnecting" → recovers by itself**; full-screen subtitles; transcript; settings persist; service worker controls the page; app opens with no connection.
2. *Configured server with free-tier-style engines (4 checks):* microphone → `transcribe.php` → `translate.php` → Khmer subtitle through the real PHP code against fake services; not marked simulated; no audio when the server is subtitles-only.
3. *Azure selected (8 checks):* Speech SDK loads from the app's own folder; the browser obtains a token from PHP and opens `wss://southeastasia.stt.speech.microsoft.com/stt/speech/universal/v2` (the language-detection endpoint); the key never appears in any response or URL; the app stays usable while the service is unreachable; the owner's `check.php` page works and hides keys.

Part 3 stops at the network boundary: **Azure itself was not reachable, so recognition, language detection and the Khmer voices have never produced a result in this project.**

Screenshots from these runs are in `docs/screenshots/`.

## 3. Not tested, and what could go wrong

| Area | Risk | How to find out |
|---|---|---|
| Azure recognition + language detection in the browser | Adapter written against the SDK's type definitions; first real run may need small fixes (event shapes, token refresh after 10 minutes). | `check.php`, then 15 minutes of real use. |
| Khmer translation quality | Depends entirely on the model chosen; free small models may be poor at Khmer. | Native-speaker review of 20 news sentences per model. |
| Khmer voice quality, number/date pronunciation | Sreymom/Piseth quality unknown to me; the number speller is rule-based. | Listen. Turn `spell_numbers` off to compare. |
| End-to-end delay | Design target 2–4 s with Azure streaming; 4–9 s with Whisper. **Unmeasured.** | Stopwatch against a recorded clip; the app records per-sentence timings (`lat` on each line). |
| iPhone Safari: audio start, volume, permission prompts | See `BROWSER_LIMITS.md` §5–6. | Device. |
| iPhone + AirPods | Expected: AirPods switch to call quality and their own microphone. | Device; compare with wired earphones. |
| Android + Bluetooth earbuds | Unknown which microphone Chrome picks. | Device. |
| Sessions of several hours | Token refresh, memory growth (subtitle list is capped at 200 lines), wake lock. | Leave it running on a news channel for 2 hours. |
| Host buffering of streamed translations | Works either way; affects first-word delay only. | Watch whether subtitles grow word by word. |
| `.htaccess` protection on GoDaddy | Assumed Apache/LiteSpeed with overrides on. | The two URL checks above. |
| Fast speech, several speakers, music and noise, weak internet | Handled in design (voice gate, catch-up, reconnect) but only exercised with synthetic input. | Real broadcasts. |
| Battery, mobile data | Uplink is uncompressed 16 kHz audio while someone speaks (≈ 115 MB/hour) — **use Wi-Fi**; "save mobile data" in Settings compresses the returned voice. Unmeasured. | Phone's battery and data statistics after one hour. |

## 4. First real-test checklist (about 30 minutes)

1. Install per `INSTALL_CPANEL.txt`; `check.php` all green.
2. Android phone, Chrome, no headphones: Start, play a French news clip on another device. Expect: language chip shows បារាំង, Khmer subtitles within a few seconds, Khmer voice from the speaker, no feedback loop.
3. Same with Bluetooth earbuds: is the TV still heard? Is the voice clear? Tap the headphone chip so it shows headphones.
4. iPhone, Safari → Add to Home Screen → open from the icon. Repeat 2 with wired earphones, then with AirPods. Note volume and voice quality.
5. Switch Wi-Fi off for 10 seconds while it runs: "កំពុងភ្ជាប់ឡើងវិញ" then recovery.
6. Lock the phone and unlock: translation should continue after unlocking (it cannot continue while locked).
7. Meeting mode with an English speech; Conversation mode with one person speaking Khmer and one English.
8. Open `check.php` again and read today's cost.

Please send back what you observe in steps 2–4; those results decide whether the PWA is enough or the native app is needed.
