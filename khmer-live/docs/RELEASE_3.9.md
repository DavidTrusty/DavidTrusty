# Khmer Live 3.9.0 — Advanced Live Media & Smart Dubbing 2.0

Built on 11 Dec 2026 from 3.8.0 (commit `fa92c80`, kept as the rollback checkpoint `release/rollback-3.8.0/`).
APK 3.9.0 / versionCode 30900, same application ID and signing certificate (SHA-256 `05d3eef2…b2c30c`), so it updates
3.8.0 in place. **Bridge 8**, **protocol 8**. No new Android permission (checked with `aapt`), no new provider, nothing paid.

**What was tested:** automated unit tests (JVM, Robolectric, Vitest), PHP tests with fake providers, browser tests with a
**simulated Android bridge, a fake sharing dialog and a fake Picture-in-Picture window**, and a separation benchmark on
the build container's CPU with **synthetic** speech and music. **Not tested:** any physical phone, tablet or Windows PC;
any real provider; real films. Nothing here says floating subtitles, Smart Dubbing 2.0 or any latency works on a device:
that is the owner's checklist in §7.

## 1. Audit first: what existed and what 3.9 changed

| Area | Before 3.9 (3.8.0) | 3.9.0 |
|---|---|---|
| Android floating controller | Pill with pause/replay/skip/catch-up/bookmark/stop/hide/minimise and an optional **one-line** subtitle | Unchanged, reused. Its subtitle button now shows/hides the new subtitle window when that is on (the line in the pill is then not repeated) |
| Floating subtitles (Android) | — | **New optional window** (off by default; same "display over other apps" permission as the controller): Khmer line, optional original words above it, size S/M/L/XL, background dark/light/none, opacity 40–90 %, compact (2 lines) / expanded (4 lines), drag up/down, double-tap to switch layout, hide/show. Khmer locale + balanced line breaking; compact shows the newest words, never starting on a Khmer vowel sign or coeng. It draws its own window only and passes every other touch to the app below |
| Subtitle timing | The pill showed the last translation as soon as it arrived | A line that will be spoken appears **when its voice starts**; if the voice is late (4 s), dropped by catch-up, a duplicate or has no voice, it appears anyway (rule 4). Reading time 2.5–9 s from its length; a newer line replaces it |
| Output modes | Voice + subtitles; the web app had a "speak" switch | **Voice and subtitles** (default), **Voice only**, **Subtitles only**; *original and translated together* is the dual option. Subtitles only with the Standard engine makes **no voice request** (and the original sound is not lowered). With Gemini Live the voice is produced by Google anyway: the app mutes it and **says that no allowance is saved** |
| Windows / desktop | Document PiP mini window (3.5): Khmer line + pause/stop | + optional original words, text size A−/A+ (3 sizes), Khmer line breaking (`lang="km"`, balanced lines), newest words kept in view; both choices remembered in the browser only |
| Smart Dubbing | One voice per recording (several speakers in one recording got one voice — the main cause of wrong voices in quick dialogue) | **Speaker-turn cuts:** at a pause ≥ 0.2 s inside speech, the 2.5 s before and after are compared (pitch class or ≥ 5 semitones, both reliable); a change cuts the recording there, so each side gets its own voice. Capped at 6 cuts/minute (free per-minute limits); only with Automatic matching in Live media; minimum recording rules otherwise unchanged. Web (`WhisperHttpStt`) and Android (`RecordingChunker`) identical |
| Expression | — | Loudness relative to the scene: clearly raised (≥ 6 dB) → rate +6 %, pitch +4 %; soft/whisper (≤ −8 dB) → rate −6 %, pitch −3 %. Small SSML changes on the **same two Khmer voices**; loudness is still normalised |
| Male/female loudness (Android) | One shared loudness measurement for both voices | Measured **per voice** (`VoiceLeveler.useVoice`); JVM test: < 1 dB apart on synthetic voices |
| Session history | Android: last 4 lines in memory. Web: Transcript screen (copy/share/TXT/PDF, per-line replay, bookmarks, save moments) | **Android: session transcript** (≤ 300 lines, **memory only**, no audio; kept after Stop until the next session starts) with search, copy one line, replay one line while running, choose lines and Save (encrypted library on the device, user action only). **Web Transcript:** + search, + copy one line |
| Separation | Ducking | **Ducking kept.** Free local methods measured (§3); none enabled |
| Diagnostics | Speaker, switches, confidence | + cuts at speaker changes, expression of the last sentence, output mode, subtitle window shown, Gemini voice muted |

Kept unchanged and covered by the regression suites: Gemini Live and Standard engines, Automatic and Original Voice Style,
continuous Live Media (3.6.1 rules), Android internal capture and MediaProjection consent, Windows computer-sound capture,
four styles, personal dictionary, camera/OCR/overlays, photo/screenshot translation, Translate Anywhere, two-way
conversation, global boost (Normal/+3/+6/+9 dB) and headphone hold, APK update checks, authentication, settings,
Monochrome Glass and the Khmer/English interface.

## 2. Smart Dubbing 2.0 details

- Files: `app/src/core/speaker.ts` (`turnChange`, `TurnBudget`, `exprProsody`), `engine/phpProviders.ts` (turn cuts),
  Android `core/SpeakerMatch.kt` (`Turns`, `TurnBudget`), `core/RecordingChunker.kt`, `core/Ssml.kt`, `core/Loudness.kt`.
- Rule 23 holds: a sound is described, never a person; temporary speaker numbers; nothing stored or sent; no extra request
  for the analysis (a cut can add one recognition request; capped). Still two Khmer voices; pitch variants are the same
  voice. The fixed voice stays the default until the owner has verified Smart Dubbing on real media.
- Gemini Live: unchanged — Automatic/Original = Google's own voice replication; the turn cuts belong to the Standard engine.
- Limits: a turn needs a pause of at least 0.2 s and about 0.8 s of the next voice; overlapping speech, two similar
  voices (< 5 semitones, same class), or music under the dialogue can still give the wrong voice or no cut.

## 3. Dialogue vs music (summary of `PERFORMANCE_FEASIBILITY_3.9.md`)

- Android cannot let one app remove or replace part of another app's sound: only the **captured copy** can be cleaned.
  Chrome can stop a **tab's** own playback (`suppressLocalAudioPlayback`), so only there could a processed soundtrack be
  replayed — not implemented.
- Measured on the build CPU (synthetic material): DSP tricks did not help (harmonic/percussive made every case worse);
  **DTLN** (MIT, 4 MB, 32 ms, 17 MB RAM, 6–8 % of one desktop core) raised speech +4 to +10 dB; MDX-Net vocal models
  separate best (+14 to +20 dB) but need 1.1–2.6 GB RAM and a 6 s window (Kim Vocal 2 slower than real time on 4 cores).
- **Decision: keep ducking.** DTLN as an optional pre-filter for recognition is a candidate experiment, only after
  real-film accuracy and battery tests with the owner's approval.

## 4. Speed, continuity, free-tier and privacy

- No latency figure is claimed; the 1–2 s target is not shown to be met. Diagnostics measures it on the device.
- 3.6.1 continuity rules unchanged (temporary refusals waited out, offline never ends a session, visible states).
- Subtitles only (Standard) saves the whole voice request; turn cuts are capped at 6/minute.
- Transcript: memory only on the phone; never written to storage or sent; Save writes chosen lines to the existing
  encrypted on-device library (rule 15) on the user's tap. No audio is kept (rule 5). Confidential meetings are not part
  of Live media.
- No new permission: the subtitle window uses the "display over other apps" permission the controller already used, and
  asks for it only through Android's own settings page when the user turns the window on.

## 5. Test results (automated / simulated only)

| Suite | Result | Kind |
|---|---|---|
| App (Vitest) | **355** passed (14 new: Smart Dubbing 2.0, turn cuts, subtitles/transcript/mini window) | automated |
| Engine, relay, PHP backend | **149** passed | automated, fake providers |
| Android JVM + Robolectric | **273** passed, 0 failures, lint 0 errors (20 new, 253 → 273: `Dubbing39Test` 7, `Subtitles39Test` 12, bridge/transcript origin 1, bridge version updates) | automated |
| `tools/e2e-39.mjs` (new) | **41/41** | SIMULATED bridge 8, FAKE sharing dialog, FAKE PiP window |
| `tools/e2e.mjs` | **114/114** | simulated |
| `tools/e2e-33.mjs` | **79/79** | simulated bridge |
| `tools/e2e-35.mjs` | **47/47** | fake sharing dialog |
| `tools/e2e-lang.mjs` | **20/20** | simulated |
| `tools/e2e-37.mjs` | **24/24** | fake text.php |
| `tools/e2e-38.mjs` | **36/36** | fake camera, simulated bridge |
| Separation benchmark | 16 mixes × 5 methods | build CPU, synthetic speech and music |

Scenarios asked for and how far they were covered:

| Scenario | Covered by | Real-world status |
|---|---|---|
| Chinese drama, male/female dialogue | Synthetic voices (110 Hz / 230 Hz) in turn-cut tests; eSpeak Mandarin in the separation benchmark | **Not tested on real media** |
| Rapid speaker changes | Turn-cut tests (cut, budget cap, same voice not cut) | Not on device |
| Background music | MusicGate tests; separation benchmark | Not on device |
| Long movies | 3.6.1 continuity tests (unchanged) | Not on device |
| Floating subtitles / subtitles only | `Subtitles39Test` (timing, no voice request), e2e-39 (settings, bridge) | Window itself not rendered on a phone |
| Network interruptions / temporary rate limits | 3.6.1 tests (unchanged) | Not on device |
| Android background operation | Unchanged service; not re-tested on a device | Not on device |
| Windows browser capture | e2e-35 and e2e-39 with a fake sharing dialog | Not on Windows |

## 6. Delivery

- APK `release/khmer-live-android-debug.apk` — 3.9.0 / 30900, 39 006 170 bytes, SHA-256 `55e6884ccb1c0310cf92abe8f7575935770f28427629a727592edea99abcbdef`; manifest
  `release/android-3.9.0.json` (publish as `khmer-live-3.9.0.apk`).
- Website ZIP `release/khmer-live-cpanel.zip` (install the APK **and** the ZIP: bridge 8 and protocol 8 go together;
  an older APK keeps working with the new website, which hides the 3.9 options for bridge < 8).
- Browser preview: `release/preview/` (simulated).
- Not deployed anywhere. ChandyDocument and other applications untouched.

## 7. Physical-device checklist (owner)

1. Update 3.8.0 → 3.9.0 over the top (no uninstall); settings, sign-in and dictionary kept.
2. Live media, Standard, YouTube Chinese drama with a man and a woman talking quickly; Automatic voice matching:
   does each speaker get the matching voice more often than in 3.8? Diagnostics → "Cuts at speaker changes" > 0?
3. A shouting scene and a whisper: does the voice sound a little more urgent / softer, without being louder?
4. Male vs female Khmer voice loudness by ear (headphones and speaker; boost Normal and +6 dB).
5. Floating subtitles on: grant "display over other apps"; check over YouTube and TikTok: readable Khmer (no cut vowel
   signs), size/background/opacity/compact/expanded, drag, double-tap, hide/show from the controller, rotation, fold.
6. Subtitles only (Standard): no Khmer voice, original not lowered, Diagnostics voice requests do not increase.
   With Gemini Live: no voice heard, notice says no allowance is saved.
7. Session transcript during and after a session: search, copy a line, replay a line, choose lines → Save → Library.
8. 60-minute film: no stop, battery use, phone temperature; compare with 3.8.
9. Windows Chrome/Edge: Live media → computer sound → mini window: original words, A−/A+, stays on top over the player.
10. Regression spot checks: camera live overlays, Translate Anywhere, two-way conversation, APK update check.

## 8. Rollback

- Code: `git checkout fa92c80 -- khmer-live` (or revert the 3.9 commits on the branch).
- Phone: install `release/rollback-3.8.0/khmer-live-3.8.0.apk` (sha256 `03f61294…bec127f`). Android refuses a lower
  versionCode over 3.9.0: uninstall first (settings and on-device library are lost), or publish 3.8.0 again as a higher
  versionCode build from `fa92c80` (`-PklVersionCode=30901 -PklVersionName=3.8.0-rollback`).
- Website: upload `release/rollback-3.8.0/khmer-live-3.8.0-cpanel.zip`; manifest `release/rollback-3.8.0/android-3.8.0.json`.
- Rolling back the website alone is safe for a 3.9.0 APK (the page then simply does not offer the 3.9 options).

## 9. Limitations (honest)

- Smart Dubbing 2.0 is pitch/energy arithmetic: it reduces one-voice-for-two-speakers cases, it does not understand who
  speaks. Overlapping speech, similar voices and loud music remain hard.
- Expression is a small rate/pitch change, not emotional speech synthesis.
- Subtitles only with Gemini Live saves no allowance.
- The subtitle window shows the newest line; older lines are in the transcript.
- Separation is not enabled; the original soundtrack cannot be modified on Android.
- All figures in §3 come from a desktop CPU and synthetic sound.
