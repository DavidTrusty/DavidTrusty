# Khmer Live 4.0 — physical-device acceptance checklist (whole application)

**Nothing in this list has been done yet.** Every item needs a real phone, a real computer and the real server
(`live.chandyhack.com` after the deployment chat installs the 4.0 ZIP and APK). Khmer Live 4.0 must not be called
production-verified until this list is complete. Write *pass / fail / note* in the last column; a failure with a
short note (what you did, what you saw, Diagnostics screenshot) is the most useful thing to send back.

Suggested devices: the owner's **Samsung** (Android 14/15), the **Xiaomi/Redmi**, the **Galaxy Z Fold** (split screen),
a **Windows PC** with Chrome or Edge, Bluetooth headphones, a wired headset.

## A. Install, update and start

| # | Check | Result |
|---|---|---|
| A-1 | Website: open https://live.chandyhack.com/ — Profile → Updates shows **4.0.0** | |
| A-2 | Android: from 3.9.0, the app offers the update (signed manifest); it installs **only** after you confirm in Android's installer; no uninstall needed | |
| A-3 | After the update: still signed in, settings, appearance, dictionary, Library and app lock kept | |
| A-4 | First start after a fresh install: short guided setup (language → voice → microphone → headphones → ready), skippable, no key asked | |
| A-5 | Cold start time (tap icon → home visible): note seconds on each phone | |
| A-6 | Light, dark and System appearance; solid surfaces; large text; reduced motion | |
| A-7 | Interface switch «ខ្មែរ \| English» on home, Profile and Settings changes only the interface, never the voice or languages | |
| A-8 | Website on an Android phone says it is the **website, not the app** where native Live Media would be needed | |
| A-9 | APK opens no external browser by itself | |
| A-10 | APK size on the phone (Settings → Apps) — note it; 4.0 is ≈ 4.6 MB smaller | |
| A-11 | Permissions: nothing is asked at start; each permission is asked only when its feature is used, one dialog at a time | |
| A-12 | **4.0 change:** natural Azure Khmer voice and Azure recognition still work (the unused wake-word libraries were removed) | |

## B. Home and navigation

| # | Check | Result |
|---|---|---|
| B-1 | Home layout as approved: Start button, six sections, six tiles; **Live media** wide card easy to find | |
| B-2 | Start button: listens, detects the language, speaks Khmer | |
| B-3 | Voice command button works only after a tap | |
| B-4 | Bottom navigation Home / Activity / Library / Profile responsive (no noticeable delay) | |
| B-5 | Proposal to review: `docs/proposals/home-quick-text-4.0.png` (a "type to translate" bar) — approve or reject | |

## C. Live interpreter, two-way conversation, meeting

| # | Check | Result |
|---|---|---|
| C-1 | Live interpreter: English, Chinese, Thai speakers → Khmer voice and text, in order, no duplicates | |
| C-2 | Two-way conversation: Khmer ↔ partner language, direction chosen automatically; face-to-face view | |
| C-3 | Meeting translator: confidential switch on by default; transcript with timestamps; summary/minutes "not stated" when not said; Word/PDF/TXT export | |
| C-4 | Confidential meeting: Diagnostics shows only approved providers; refused when none | |
| C-5 | Styles (Natural default, Formal, Casual, Literal) change the Khmer as expected; nothing becomes formal by itself | |
| C-6 | Personal dictionary: add a name, say it → the Khmer uses your term | |
| C-7 | **4.0 prompt:** a name repeated over several minutes keeps the same Khmer spelling; film lines use natural forms of address (បង, អូន, លោក …) | |

## D. Live media — Android (most used)

| # | Check | Result |
|---|---|---|
| D-1 | Live media → Start → Android's own "start recording or casting" consent; **no microphone** used | |
| D-2 | YouTube, Facebook, TikTok, Netflix-style app: Khmer voice + subtitles; apps that block capture are explained, not silently replaced by the microphone | |
| D-3 | The original is lowered (ducked) while Khmer speaks, then comes back | |
| D-4 | Delay: Diagnostics → "Live media: speed and voice" — note the median delay (target ≈ 1–2 s where possible; do not judge by feel only) | |
| D-5 | **60–120 minutes** without the app stopping by itself (the old five-minute shutdown must not return); screen off/on | |
| D-6 | Network off for 30 s, then on: visible "no internet / reconnecting", then continues; nothing lost silently | |
| D-7 | Temporary limit (busy free service): "waiting" shown, continues by itself; only the real daily allowance stops it, with the reset time | |
| D-8 | Android 15+ screen lock: the app says capture ended and offers Continue through Android's consent | |
| D-9 | Bluetooth headphones: voice in the headphones; unplug/disconnect → pause; reconnect → resume (automatic pause only) | |
| D-10 | Global voice boost Normal / +3 / +6 / +9 dB (held at +6 on headphones); no distortion; device voice marked as not amplifiable | |
| D-11 | Volume keys change the Khmer voice; Khmer voice not captured back into the translation | |
| D-12 | Gemini Live (only if the owner enabled it with billing disabled): connects, reconnects after GoAway/time limit, falls back to Standard with a notice on quota | |
| D-13 | Floating controller over other apps: pause, skip, catch-up, subtitles toggle | |
| D-14 | Xiaomi (MIUI/HyperOS) and Samsung: background running and autostart instructions shown for that brand; no feature blocked by brand | |
| D-15 | Galaxy Z Fold split screen and unfold: permissions re-read on focus; layout readable | |

## E. Smart Dubbing 2.0 and voices

| # | Check | Result |
|---|---|---|
| E-1 | Voice matching Automatic: Chinese drama with a man and a woman → low-pitched voices get the male Khmer voice, high-pitched the female, more often than not | |
| E-2 | Rapid dialogue: Diagnostics "Cuts at speaker changes" > 0 and ≤ 6 per minute | |
| E-3 | Shout / whisper scenes: slightly more urgent / softer delivery, not louder | |
| E-4 | Male and female Khmer voices sound equally loud (speaker and headphones) | |
| E-5 | Original voice style (Gemini Automatic/Original) unchanged | |
| E-6 | Fixed voice remains the default until you decide otherwise | |

## F. Floating subtitles, output modes, transcript

| # | Check | Result |
|---|---|---|
| F-1 | Output voice + subtitles / voice only / subtitles only; subtitles only: no Khmer voice, original not lowered, voice requests in Diagnostics do not increase | |
| F-2 | Floating subtitle window over YouTube/TikTok: readable Khmer, no cut vowel signs; size, background, opacity, compact/expanded, drag, double-tap, hide/show, rotation | |
| F-3 | Original + Khmer (bilingual) subtitles | |
| F-4 | Session transcript: search, copy a line, replay a line, select → Save → Library; cleared at the next session | |

## G. Live media — Windows computer

| # | Check | Result |
|---|---|---|
| G-1 | Chrome/Edge: Live media → computer sound via the browser's own sharing dialog (audio only) | |
| G-2 | Mini window (picture-in-picture): Khmer + original, A−/A+, stays on top of the player | |
| G-3 | A tab with DRM video: explained honestly when no sound arrives | |

## H. Camera and pictures

| # | Check | Result |
|---|---|---|
| H-1 | Android camera, live mode over an English sign: Khmer labels over the text within ~2 s; tap to hear | |
| H-2 | Freeze keeps the labels without new requests; request counter stays low over 2 minutes | |
| H-3 | Chinese / Japanese / Korean / Hindi script: Google Play model download message the first time, then works | |
| H-4 | Khmer or Thai sign: *Other languages (AI)* → approximate positions, labelled | |
| H-5 | Poor light + flashlight; zoom 2–3× | |
| H-6 | Screenshot / photo from gallery; crop keeps labels aligned | |

## I. Text translation and offline (4.0)

| # | Check | Result |
|---|---|---|
| I-1 | Text: type → translated after a short pause; language pills; searchable list; swap; detect language | |
| I-2 | Options are folded under the result (style, typing, explanation, confidential) and their summary is correct | |
| I-3 | Each result shows where it came from: **Online AI** | |
| I-4 | Turn on Settings → Translation history. Translate three phrases online. Switch on aeroplane mode. Type one of them again → **Cached translation** + "earlier translation" note | |
| I-5 | In aeroplane mode, a new sentence → "not on this device yet; will be translated when the internet is back"; nothing invented | |
| I-6 | Switch aeroplane mode off → that sentence is translated by itself, labelled Online AI, note "Internet is back" | |
| I-7 | Save a translation (Save), aeroplane mode, type it again → **Saved phrase** | |
| I-8 | Travel phrases used once work in aeroplane mode | |
| I-9 | With history off (default) nothing is kept; with confidential on nothing is kept | |
| I-10 | Profile → Offline languages: online/offline status, counts and size of cached translations, Delete, storage used, the seven languages, the explanation why there is no offline Khmer model | |
| I-11 | Weak signal (not fully offline): a failed connection falls back to the device answer, no endless retry | |

## J. Translate Anywhere, voice messages, travel, language assistant

| # | Check | Result |
|---|---|---|
| J-1 | Select text in Chrome/Telegram → **Translate with Khmer Live** (Samsung: under ⋮) → Text screen | |
| J-2 | Long-press icon → **Translate copied text** (clipboard read only on that tap) | |
| J-3 | Share an audio file / voice message → transcript + Khmer | |
| J-4 | Travel: tap a phrase → shown large and spoken | |
| J-5 | Language assistant answers only language questions | |

## K. Library, history, sync, security

| # | Check | Result |
|---|---|---|
| K-1 | Library: saved items, search, export, recycle bin | |
| K-2 | App lock with the phone's fingerprint/PIN | |
| K-3 | Sync (only if you set a passphrase): items appear on a second device; cached translations do **not** sync | |
| K-4 | Backup export/import with passphrase | |

## L. Free operation and privacy (on the server, by the deployment chat or owner)

| # | Check | Result |
|---|---|---|
| L-1 | `config.php` spending mode `free`; Usage page shows provider reports/estimates labelled | |
| L-2 | Gemini `billing_disabled => true` only if true in Google AI Studio | |
| L-3 | `curl -sI -H 'Accept-Encoding: gzip' https://live.chandyhack.com/app/app.js` → `Content-Encoding: gzip` (4.0 compression) | |
| L-4 | Diagnostics and reports contain no key, no transcript | |
| L-5 | Battery: one hour of Live media — note battery % used and phone temperature; compare with 3.9 | |
