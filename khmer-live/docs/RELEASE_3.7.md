# Khmer Live 3.7.0 — translation intelligence, text translation, personal dictionary

11 December 2026 · APK 3.7.0 / 30700 (same application ID `com.chandyhack.khmerlive`, same signing certificate, updates 3.6.1 in place) · new cPanel ZIP · protocol 7 · Android bridge 6 (additive options only).

**Status: built and tested automatically, with simulated and fake services only. No real AI provider, no phone, no tablet and no Windows PC was used. Not deployed.** The remaining roadmap (3.8 camera and Translate Anywhere, 3.9 floating subtitles and Smart Dubbing 2.0, 4.0 offline) is in [`ROADMAP_3.8-4.0.md`](ROADMAP_3.8-4.0.md).

## 1. Audit first: what already existed and was improved instead of duplicated

| Requested in 3.7 | Already in 3.6.1 | What 3.7 changed |
|---|---|---|
| Translation styles | Two registers: *Formal* and *Everyday* | Four styles **Natural (default)**, Formal, Casual, Literal. Natural follows the speaker's own level; films, shows and chats are never turned formal by themselves. The wire value of Natural stays `everyday`, so saved settings and older servers keep working. |
| Context, idioms, slang, humour, emotion, names, technical terms, numbers | Bounded context (1 600 chars), names and number rules, formal terminology | New shared rules in the prompt (TS `core/prompt.ts` = PHP `_prompt.php`, enforced by a test): idioms/proverbs/slang/jokes by meaning, emotion and intent kept, technical terms, numbers/dates/currencies/units never converted. Same rules in the text and image prompts (`_tools_prompt.php`). Nothing invented: "say plainly what is meant" when no Khmer equivalent exists. |
| Text translation | `screens/TextTranslate.tsx`: auto-detect, swap, paste, clear, copy, share, save, read aloud, explanations, confidential switch, in-memory recent list; reachable from the home tile *Text* | Searchable language list with *Recently used*; frequent/recent languages as pills; 26 languages (7 new: Burmese, Filipino, Dutch, Turkish, Polish, Ukrainian, Bengali); **translate while typing** (1.2 s pause, on by default, can be switched off); in-memory answer cache (repeats cost no request); **alternatives and alternative meanings** for a short one-line phrase; **romanisation** for Chinese, Cantonese, Japanese, Korean, Russian, Ukrainian, Thai, Arabic, Hindi, Bengali; read the original aloud. Alternatives and romanisation come in the **same request**, never an extra one. |
| Two-way conversation | Auto direction by language, partner language, recogniser restricted to Khmer + partner, face-to-face layout, optional push-to-talk, auto playback, per-bubble replay, half-duplex feedback guard (no microphone frames while the app's own voice plays + 350 ms), reconnects, Bluetooth routing, confidential = approved providers only | Verified and kept as is (it already meets the request). It now also benefits from the styles and the per-sentence dictionary. Voice matching stays Live-media-only (rule 23). |
| Personal dictionary | Profile → Dictionary: add, delete, CSV import/export, categories, up to 500 terms; flattened into the glossary | **Edit** (tap a term), **search**, count; **only the terms that occur in a sentence are sent** (both directions, whole words for Latin scripts, as written for Khmer/Chinese/Thai), at most 2 000 characters per request. The old ~60-term ceiling is gone (500 terms kept on the device). **Android native Live Media now uses the dictionary and the style** (it sent neither before). |

## 2. Privacy and free-tier verification

- **Nothing new is paid, and no new provider exists.** All requests use the existing endpoints (`translate.php`, `text.php`) and the existing router (`kl_candidates`), so the FREE default, the 402 `free_exhausted` stop and the confidential rule apply unchanged. Proven again by the existing `php-tools` tests (FREE never calls a paid provider; confidential uses only approved providers or sends nothing).
- **Fewer tokens, not more:** the dictionary filter sends only matching terms (before 3.7 the whole glossary went with every live sentence); the typing debounce and the cache avoid repeat requests; alternatives and romanisation ride in the same request and only for short phrases / supported targets.
- **The dictionary never goes anywhere new.** It stays in the app settings on the device (and in the Android app's private preferences for Live Media). A term is sent only with a translation request that already goes to the same provider; in a confidential session that is an approved provider only, otherwise nothing is sent.
- **Text preferences** (`kl.textPrefs.v1`) hold language codes, counts and one switch only, never text (checked by `e2e-37`).
- Gemini billing-disabled requirement untouched; no key in the app, APK or diagnostics; no new permission in the APK.

## 3. Changed files (summary)

- Prompts: `app/src/core/prompt.ts`, `server-php/api/_prompt.php`, `_tools_prompt.php`; `_lib.php` (`kl_register`); `translate.php`, `text.php`, `vision.php`.
- Protocol: `core/protocol.ts` (`Register` = everyday | formal | casual | literal, `isRegister`, protocol 7).
- Dictionary: `core/glossary.ts` (new), `core/session.ts`, `store.ts`, `screens/Profile.tsx`, `screens/Settings.tsx`, `tools/client.ts`; Android `core/Glossary.kt` (new, identical rules), `core/Api.kt`, `Prefs.kt`, `web/BridgeJson.kt`, `web/NativeBridge.kt`, `TranslateService.kt`, `MediaActivity.kt`; `useApp.ts` passes `{register, glossary}` through `setMediaOptions`.
- Text: `screens/TextTranslate.tsx`, `tools/langPrefs.ts` (new), `tools/strings.ts`, `i18n.ts` (language names, dictionary strings).
- Versions: `app/src/version.ts`, `app/app.json`, `app/package.json`, `android/app/build.gradle.kts`.

## 4. Test results (11 Dec 2026)

| Kind | Suite | Result |
|---|---|---|
| Automated | App unit tests (11 new: `core/glossary.test.ts`, `tools/langPrefs.test.ts`) | **334 / 334** |
| Automated, real `php` with fake providers | Engine, relay and PHP backend (3 new: the four styles give identical TS/PHP prompts and films never become formal; alternatives/romanisation in one request; app and server language lists equal; 1 updated: only used terms sent) | **146 / 146** (the eSpeak pitch test once timed out while Gradle was running in parallel; alone it passed 2/2) |
| Automated (JVM/Robolectric) | Android (7 new: `GlossaryTest`, style + dictionary in `ApiClientTest`, `BridgeJsonTest`) | **246 / 246**, lint passed, debug APK built |
| Automated browser + FAKE text service | `tools/e2e-37.mjs` (new): dictionary add/edit/search, four styles, debounce, one request per pause, only used terms sent, alternatives, searchable picker, romanisation, cache, typing switch, preferences persisted without text | **24 / 24** (§4a) |
| Regression, automated browser (simulated) | `tools/e2e.mjs`, `e2e-33.mjs` (incl. the 3.6.1 continuity checks), `e2e-35.mjs`, `e2e-lang.mjs` | all pass (§4a) |
| Real AI providers | — | **not run** (no keys here). Translation quality of the new styles has not been judged by a person. |
| Physical devices | — | **not run** |

### 4a. Browser suites

| Suite | Result |
|---|---|
| `tools/e2e-37.mjs` (new; FAKE `text.php` answered inside the script, no provider) | **24 / 24** |
| `tools/e2e.mjs` (built package + preview) | **114 / 114** |
| `tools/e2e-33.mjs` (simulated Android bridge; incl. the 3.6.1 waiting/no-internet checks; 1 new: style and dictionary passed to the Android service at start; 1 adjusted to ignore that start message) | **79 / 79** |
| `tools/e2e-35.mjs` (fake sharing dialog, engines, voice matching) | **47 / 47** |
| `tools/e2e-lang.mjs` (interface language, layout) | **20 / 20** |

Screenshots of the new screens (headless Chromium, Pixel 7 profile): `docs/screenshots/3.7/` (dictionary, language picker, text result with fake data).

## 5. Physical-device checklist (owed by the owner)

1. Install APK 3.7.0 over 3.6.1 on the Samsung (and the Xiaomi): it must update in place, signed in, settings kept.
2. Live Media, 20 minutes of a film: the voice is still natural, never official-sounding; no stop (the 3.6.1 continuity behaviour must be unchanged).
3. Add «Hun Manet = ហ៊ុន ម៉ាណែត» (or another name in the video) to the dictionary; play a clip that says it; the Khmer must use your spelling — in the app (Android Live Media) and on the website.
4. Settings → style *Formal*: a news clip sounds official; back to *Natural*.
5. Text: type an English sentence and stop typing — the translation appears by itself after about a second; type «break a leg» — alternatives with meanings appear; choose Chinese — pinyin appears; search a language («jap»); after closing and reopening, the recent language is still offered.
6. Conversation face to face with a French or English speaker for 5 minutes: no echo of the app's own voice translated back, direction always right.
7. Note any wrong idiom, mistranslated number/currency, or slow answer, with Diagnostics.

## 6. Rollback

`release/rollback-3.6.1/` holds the 3.6.1 cPanel ZIP and update manifest (the 3.6.1 APK is local there and in git at commit `e1c98af`, file `release/khmer-live-android-debug.apk`).
- Website: upload `khmer-live-3.6.1-cpanel.zip` exactly as for an update (`config.php` and `data/` are never in the ZIP, so keys and counters stay).
- Android: Android refuses a lower versionCode over 30700; uninstall 3.7.0, then install the 3.6.1 APK (the app asks for the access code again; settings on the phone are lost, the dictionary on the website stays in the browser).
- Saved settings with a 3.7 style (*Casual* / *Literal*) are read by 3.6.1 as Everyday; nothing breaks.

## 7. Outstanding limitations

- Quality of the four styles, idioms and humour is the model's: no person has compared outputs yet; real-provider tests owed.
- Romanisation is written by the AI model (labelled *automatic*); Khmer romanisation is deliberately not offered (no reliable system).
- Alternatives only for one-line phrases up to 60 characters.
- The free-text glossary box in Settings and the structured dictionary are the same list underneath (as before).
- Gemini Live does not use the text prompt, so the dictionary and styles do not apply to Gemini Live voices (unchanged; it is Google's own speech-to-speech model).
- Smart Dubbing remains Live-media-only and not the default.
