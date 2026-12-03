# Khmer Live 2.0 — what works, what is limited, what still needs a real device

Three levels are used throughout, and they are not interchangeable:

- **Built and tested here** = code exists and passes automated tests, with *simulated or fake* speech and translation services, in a desktop browser engine. It has **not** run against a real provider or on a phone.
- **Built, not run** = code exists and compiles (or type-checks) but could not be executed in the build environment.
- **Not built** = investigated or designed only.

No feature in this project has yet been used with real speech, a real API key or a physical device.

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
| iPhone / iPad: the same | Not built as an app. Feasibility report and uncompiled proof-of-concept source: `IOS_FEASIBILITY.md`, `ios-poc/` |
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
