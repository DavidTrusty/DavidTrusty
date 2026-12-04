# Khmer Live 3.3 — what works, what is limited, what still needs a real device

Three levels are used throughout, and they are not interchangeable:

- **Built and tested here** = code exists and passes automated tests, with *simulated or fake* speech and translation services, in a desktop browser engine. It has **not** run against a real provider or on a phone.
- **Built, not run** = code exists and compiles (or type-checks) but could not be executed in the build environment.
- **Not built** = investigated or designed only.

No feature in this project has yet been used with real speech, a real API key or a physical device.

## 00. 3.3: intelligence, speed, reliability (3.3.1: one unified home)

| Change | Level |
|---|---|
| One unified home (3.3.1 removed the Simple/Full modes); the old setting is migrated automatically, nothing else changes | Built and tested here (`tools/e2e-33.mjs`, `store.test.ts`) |
| Guided setup: language, mode, voice preview, microphone permission + level test, headphone check, start | Built and tested here with Chromium's fake microphone; the voice preview uses the simulated/device voice in tests |
| Bounded context (1 600 chars) and refined prompt, identical in app and PHP | Built and tested here (fake translator; prompt parity test). **Translation quality with real models: not measured** |
| Recogniser-repeat filter (streaming recognition only) | Built and tested here |
| Skip / Catch up (voice dropped, subtitles kept, announced), delay indicator | Built and tested here (simulated engine) |
| Voice speed and volume on the media player; per-bubble replay in conversation; voice preview in Settings | Built and tested here (interface); voice quality not judged |
| Pause on headphone unplug; pause/resume around calls; bounded reconnects with Resume | Built and tested here with simulated route/interruption events. **Real headphones, AirPods, Samsung Buds, calls: not tested** |
| Diagnostics: live timing medians, queue delay, source, output, services; in the report | Built and tested here (report content); real numbers only on a phone |
| Android: delay badge + Catch up in the overlay, drop reports, duplicate filter, unplug pause (noisy + device callback), focus policy, retry policy, idle stop, voice preview | Built, JVM-tested (168), **not run on a device** |
| Original-audio ducking (Khmer priority / Mixed / Khmer only) | Unchanged from 3.0: audio focus ducking; Android cannot fully mute another app; not tested on a device |

## 0. 3.2: Monochrome Glass, live.chandyhack.com, interface language

No feature was added or removed in 3.2.

| Change | Level |
|---|---|
| Monochrome Glass on every screen (home, interpreter, conversation, media, meeting, camera, audio, text, travel, language assistant, library, profile, settings, diagnostics); Glass Light / Glass Dark / System, legacy Hybrid / Glacier / Titanium | Built and tested here (unit theme tests, e2e, screenshots in `docs/screenshots/3.2/`) |
| Orb: silver sphere, real states, rings driven by the real microphone level; CSS animations on the web, nothing animates while idle except a slow drift (off with reduced motion) | Built and tested here (fake microphone) |
| Interface language «ខ្មែរ \| English» on the home screen, Profile → Language, Profile → Settings; instant, persistent, independent of the translation languages and voice | Built and tested here (`tools/e2e-lang.mjs`, 20 checks) |
| Interface language passed to the Android shell (`uiLang`, so the floating controller and native screens follow) | Built, not run (no emulator); the Android parser is covered by JVM tests |
| Android floating controller and native screens in monochrome colours | Built (APK 3.2.0), not run |
| Address https://live.chandyhack.com/ everywhere | Built; not deployed |

## 0a. 3.1: a specialised translator

| Requirement | Status |
|---|---|
| Calendar, appointments, tasks, deadline reminders, briefings, meeting Q&A, general assistant, admin reports, action-items template removed from the interface | Done: archived behind feature flags; saved data kept; checked by e2e (no tiles) and server tests (archived modes refused) |
| AI **language** assistant: explain words/sentences, improve Khmer, formal terms, pronunciation, alternatives, formal vs everyday | Built and tested here against a fake provider; SIMULATED in the preview |
| Meeting translator: live interpretation, silent transcription, auto-save, original + Khmer transcript, speaker labels, timestamps, basic minutes/summary, Word/PDF/TXT, history | Kept unchanged |
| Send to PDF Meeting Assistant (manual share of the PDF; asks first when confidential) | Built and tested here (button present); the share sheet itself needs a phone |
| Which keys a real voice pipeline needs; compiled vs tested for the priority requirements | `VOICE_PIPELINE_KEYS.md` |

## 0. New in 3.0 (Hybrid Glass Edition)

| Requirement | Status |
|---|---|
| Hybrid Glass design, approved palette only; appearances Hybrid / Glacier / Titanium / System; solid-surface fallback, reduced motion, large text | Built and tested here (e2e checks Titanium persistence, every appearance renders) |
| Home (3.1): branding, heading, orb driven by the real microphone level, language indicator, one big Start, six translation sections + six secondary tiles | Built and tested here |
| Floating navigation Home / Activity / Library / Profile | Built and tested here |
| Push-to-talk and face-to-face split screen in Conversation; Travel phrase book | Built and tested here with simulated engines |
| Instant replay and bookmarks (transcript, media screen, Android floating controller) | Built and tested here (PWA); Android part built, not run |
| Camera / photo / screenshot translation, voice-message and audio-file translation, text translation (Paste only on request) | Built and tested here against fake providers (`CAMERA_AUDIO_TEXT.md`) |
| AI assistant with meeting memory and citations; daily / weekly briefings; calendar and tasks with confirmation | **Archived in 3.1** (overlaps the PDF Meeting Assistant): code and tests kept, not shown, nothing runs in the background (`ASSISTANT_CALENDAR.md`, `app/src/features.ts`) |
| Speaker names per meeting (typed by the user, no voice biometrics) | Built and tested here |
| Real PDF export (HarfBuzz-shaped Khmer), owner's own Word templates, read-aloud | Built and tested here; PDF never opened on a phone, read-aloud never heard on a device (`DOCUMENTS.md`) |
| Library: folders, tags, favourites, search, filters, rename, duplicate, versions, recycle bin, backup | Built and tested here |
| Terminology dictionary (CSV import/export) feeding the server glossary | Built and tested here |
| Voice commands after a tap, with confirmation for destructive ones | Built and tested here with simulated phrases |
| App lock: WebAuthn (PWA) / BiometricPrompt (Android) | Built; WebAuthn exercised only as far as the browser API in headless Chromium; biometrics never used on a device |
| Accounts, device list, revocation, end-to-end encrypted sync (optional isolated MySQL) | Built and tested here: real PHP against a throwaway local MariaDB (skipped when MariaDB is absent) (`ACCOUNTS_SYNC.md`, `DATABASE.md`); never run on the real host |
| Android: share intake, verified APK updates, release-signing workflow, meeting foreground service | Built; JVM/Robolectric tests only, **never run on a device or emulator** (`ANDROID_RELEASE.md`) |
| iOS native project and Windows build workflow | Built as source; **never compiled** (`IOS_BUILD_WINDOWS.md`) |
| 1–2 s voice delay | A target only; free recognition is estimated at 3–7 s; nothing measured (`RELEASE_REPORT_3.0.md`) |

## 1. Two-way conversation (ការសន្ទនា)

| Requirement | Status |
|---|---|
| Khmer ↔ foreign language without pressing anything while talking | Built and tested here |
| Detects and remembers the other person's language; the reply goes back in it | Built and tested here |
| Manual language choice, and "I speak / They speak" override when detection is wrong | Built and tested here |
| Original and translation in separate bubbles, left/right by speaker | Built and tested here |
| A voice for both languages (Azure voices; the phone's own voices for foreign languages) | Built and tested here with stand-in voices |
| Khmer, English, French, Mandarin, Cantonese, Vietnamese, Thai, Japanese, Korean, Russian (+ German, Spanish) | Built; Cantonese is new. None verified with real speech |
| Its own voice is not translated again | Built and tested here (microphone closed while the voice plays on a loudspeaker) |
| **Needs Azure for good results:** free Whisper recognisers understand spoken Khmer poorly. With an Azure key (free plan: 5 hours a month) conversation uses Azure automatically; without one the app warns and the "I speak" button helps | Limit |
| Identifying speakers by voice to decide direction | Not built. Investigated: the language itself (Khmer or not) is the reliable signal; voice identification adds delay and errors |

## 2. Live media translation (បកប្រែវីដេអូផ្ទាល់)

| Requirement | Status |
|---|---|
| **Android: translate YouTube / TikTok / Facebook / Instagram audio in the background** | See `ANDROID_APP.md` — native app, built, **not run on any device** |
| iPhone / iPad: the same | Native iOS project in `ios/` (XcodeGen + WKWebView shell; live capture of other apps only with ScreenCaptureKit on iOS/iPadOS 27.2+). **Never compiled by Xcode, never run.** Built through GitHub Actions (`IOS_BUILD_WINDOWS.md`); report in `IOS_FEASIBILITY.md` |
| A website/PWA hearing other apps | **Impossible**, on every phone. The app says so on the media screen |
| Physical television through the microphone | Built and tested here |
| An audio or video file from the device | Built and tested here (new) |
| A browser tab's sound on desktop computers | Built, not run (needs a real screen-share dialog) |
| Embedding media / translating existing captions | Not built |
| Khmer priority / mixed / Khmer only audio modes | Android app only; see `ANDROID_APP.md` for what is and is not verified |

## 3. Meeting assistant (ការប្រជុំ)

| Requirement | Status |
|---|---|
| Live translation with voice / silent transcription / silent + automatic minutes | Built and tested here |
| Formal Khmer, automatic language detection | Built (prompt); quality unverified |
| Saved continuously; survives an accidental close; continue or finish afterwards | Built and tested here |
| Recovery after network interruptions | Built and tested here |
| Pause / resume, elapsed time, clear "being transcribed" indicator, user notes | Built and tested here |
| Title, date, time, duration, location, participants | Built and tested here |
| Editable transcript, speaker label typed by the user, search | Built and tested here |
| Minutes: summary, objectives, key points, statements, decisions, agreements, action items with owner and deadline, unresolved issues, follow-up, recommendations kept apart | Built and tested here with a stand-in model. The server reduces any model answer to this fixed shape; empty stays empty ("not stated") |
| Never inventing names, decisions, deadlines | Enforced as far as software can: strict prompt, fixed shape, "not stated" for gaps, a disclaimer on every document. **A language model can still be wrong — minutes must be read before official use** |
| Meetings of several hours | Built (long transcripts are summarised in parts); not run for hours |
| Automatic speaker identification (diarisation), timestamps per speaker | Not built: the free recognisers do not provide it. Speaker names can be typed per line |
| Listening with the screen locked or another app open | Not possible in a PWA. The screen is kept on instead |
| Raw audio recording | Deliberately not built (see `SECURITY.md`) |

## 4. Documents (Word, PDF, text)

| Requirement | Status |
|---|---|
| Word (.docx), editable: A4, 12 pt, Khmer font declared, justified for Khmer, margins, headings, bullets, tables, page numbers | Built and tested: valid against the Office schema, opens in python-docx and LibreOffice. **Not opened in Microsoft Word or on a phone** |
| PDF | Through the browser's print dialog ("Save as PDF"). Layout checked in Chromium. Page numbers need a recent Chrome; Safari prints none |
| Text (.txt) | Built and tested here |
| Templates: Khmer transcript, bilingual, summary, minutes, action items | Built and tested here. "Custom" (choose sections) exists in the generator but has no screen yet |
| Khmer words never split across lines | Word boundaries are marked with invisible break points (uses the browser's Khmer dictionary) |
| Preview, rename, edit, download, print | Built and tested here |
| Share to Telegram / e-mail / Files | Through the phone's share sheet where the browser allows sharing files; otherwise a download. Not run on a phone |
| **Fonts:** documents name "Khmer OS Siemreap" / "Khmer OS Muol Light" but do not embed them. A device without them substitutes another Khmer font | Limit |
| Optional organisation line at the top (Settings) — nothing is invented | Built |
| User-supplied official Word templates | Not built |
| Examples | `docs/examples/` (fictional meeting) |

## 5. Saved documents (ឯកសាររក្សាទុក)

| Requirement | Status |
|---|---|
| Library with search, favourites, last 7 / 30 days, rename, delete, reopen, edit, regenerate minutes, export | Built and tested here |
| Private local storage, encrypted | Built and tested here |
| Encrypted backup file and restore | Built and tested here |
| Conversations and media saved only if switched on (off by default) | Built and tested here |
| Synchronisation between devices, user accounts | Not built (see `SECURITY.md`) |

## 6. Speed

See `PERFORMANCE.md`. Sentence-by-sentence voice start is new and tested. **No real measurement exists.** The 1–2 second target is not reachable with free recognition; estimated 2.5–7.5 s free, 2–4 s with Azure streaming.

## 7. Khmer quality

| Requirement | Status |
|---|---|
| Formal and everyday registers; names, titles, numbers kept; no summarising in live translation | Built (prompt); unverified with a real model |
| Personal terminology dictionary (Settings → វចនានុក្រមផ្ទាល់ខ្លួន) on top of the server's | Built and tested here |
| Numbers read as Khmer words by the voice | Built and tested here |
| Actual translation quality per provider | **Unknown.** Needs a native speaker comparing providers |

## 8. Interface

Four-section home in Khmer, large targets, dark and light themes, phone and tablet layouts, settings remembered: built and tested here in emulated screen sizes. Not seen on a real phone.

## 9. Cost protection

FREE / AUTOMATIC / PREMIUM, provider switching, allowance dashboard with "estimated" vs "reported by the provider", current provider, speed figures: built and tested here. Silent meetings use no voice allowance at all — the cheapest way to run a meeting.

## 10. Security

See `SECURITY.md`.

## Needs a physical device before anyone relies on it

1. Everything in the Android app (capture per app, background running, audio modes, Bluetooth).
2. iPhone: microphone + AirPods behaviour, home-screen app audio, Khmer voice availability.
3. Samsung: whether the phone has a Khmer voice; whether the "Speakerphone" microphone choice keeps Bluetooth quality.
4. Word documents in Microsoft Word (phone and PC) with and without Khmer OS fonts; the share sheet.
5. Real providers: recognition accuracy per language, Khmer translation quality, minutes quality, delay, allowance figures.
6. Hours-long sessions, battery, data.
