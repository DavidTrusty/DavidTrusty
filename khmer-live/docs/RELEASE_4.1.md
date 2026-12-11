# Khmer Live 4.1.0 — Prism Liquid Glass and motion overhaul

Status: **built and tested automatically with simulated engines and fake devices; NOT deployed; NOT tested on any real device or with a real provider.** Waiting for the owner's visual review. Deployment happens only after the owner's explicit approval, through the separate deployment chat.

## 1. What 4.1 contains, by the owner's sections

| # | Request | Done |
|---|---|---|
| 1 | Prism Liquid Glass design system | `theme.ts` Prism Light / Prism Dark, frosted glass, soft light, depth, gradient actions; composition, hierarchy and spacing reworked on every main screen — `docs/DESIGN_SYSTEM_4.1.md` |
| 2 | Palette | Frost White, Midnight, Electric Blue, Aqua, Violet (+ calm amber for reconnecting only). Light and dark designed separately. AA contrast and "no pink/magenta" enforced by `theme.test.ts` |
| 3 | Liquid glass orb on real states and levels | idle, listening (microphone level), translating, speaking (translated-voice level from a passive meter), reconnecting, waiting, paused/stopped, error; no fake level; sized so it never covers controls |
| 4 | Real-time waveforms | microphone or voice level only; calm in silence; separate three-dot processing sign; nothing animates when off or hidden |
| 5 | Home redesign | brand row, language switch, interpreter stage, **quick text box** (approved), Live media first and largest, bento sections, six secondary tiles; wide layout on tablets/desktop |
| 6 | Floating glass navigation | gliding gradient indicator; bottom bar on phones / portrait, side rail on landscape ≥ 900 px; safe areas |
| 7 | Every screen | text (glass input, animated swap, source badges, reveal), conversation (orb dock, gradient bubbles, segmented indicator), Live media web + Android page (session time, orb, engine/boost/transcript unchanged), camera (viewfinder, scan line, rimmed overlays), library, activity, offline (status icon; no invented packs), profile/appearance (orb tour, reduced effects), sign-in/onboarding (animated background, shake on a wrong code) |
| 8 | Android native UI | Live media, capture guidance, floating controller, floating subtitles, voice/advanced settings, connection status, update screen restyled natively; capture untouched — `docs/ANDROID_PRISM_4.1.md` |
| 9 | Floating subtitles and desktop mini window | opacity, rounded panel, compact/expanded, original + Khmer, soft fade after the text is set (timing unchanged) |
| 10 | Motion system | `motion.tsx`: durations, curves, springs; page transitions, swaps, tabs, segmented control, press, panels, reveals, scanning, toasts, shake; optional haptics unchanged |
| 11 | Performance and battery | transform/opacity only, CSS loops, no JS frame loop when idle, pause when hidden, reduced motion, **Reduced effects** setting + automatic on weak devices; measured against 4.0.0 in the same session — `docs/PERFORMANCE_4.1.md` (no battery claim: needs a phone) |
| 12 | Accessibility and Khmer typography | AA tokens, ≥ 56 px main targets, tabs/switches/expanders now announce their state on the website (`aria-selected` / `aria-checked` / `aria-expanded`, a 4.0 gap found by the new tests), reduced motion, instant km/en, no clipped Khmer (checked at 360/390 px) |
| 13 | Rollback + all features kept | `release/rollback-4.0.0/`; no feature removed, no five-minute stop, no Simple/Full mode; all earlier suites pass unchanged except the one default-appearance check (§3) |
| 14 | Strictly free | no new library, font, asset, API or service; ChandyDocument and other apps untouched |
| 15 | Rendered previews | `docs/screenshots/4.1/` (simulated preview build + Android JVM renders) and the interactive preview |
| 16 | Tests | §3 |

## 2. Changes in the code

- **Web app (`app/`).**
  - New: `ui/motion.tsx`, `ui/liveState.ts` (+ test), `ui/ViaBadge.tsx`.
  - Rewritten: `ui/Orb.tsx`, `ui/Waveform.tsx`, `ui/Nav.tsx`, `screens/Hub.tsx`.
  - Prism branches in `ui/kit.tsx` and `theme.ts`.
  - Restyled: `Home`, `Conversation`, `NativeMedia`, `TextTranslate`, `CameraTranslate`, `Gate`, `Settings`, `Profile`, `OfflineLanguages`, `miniPlayer.ts`.
  - `AudioIO.web.ts` gets a passive output meter (`outputLevel`). It is read-only: it does not change the voice chain of rule 21.
  - Settings gain `prismSeen` and `effects`. i18n has new km + en keys.
- **Android (`android/`).** `Prism.kt`, `core/LiveLook.kt`, `core/Subtitles.kt` `SubtitleLook`, layouts, drawables, colours, strings (km/en). versionCode 41000. Bridge 8 is unchanged; no new permission.
- **Unchanged.** Server (`server-php/`, `server-node/`), protocol 8, the engine and pipeline logic, prompts.

## 3. Test results (automated / simulated / fake only)

| Kind | Result |
|---|---|
| App unit (vitest) | **373 passed** (9 new: Prism themes, migration, contrast, palette hue, effects; `liveState`), typecheck clean |
| Server / PHP (real `php`, fake providers) | **149 passed** |
| Android JVM / Robolectric | **304 passed** (31 new), lint 0 errors; 17 preview renders |
| `e2e-41.mjs` (new; SIMULATED preview, fake mic/camera, FAKE PiP) | **66 passed**: themes and migration, km/en, orb state transitions with real-level source, speaking from the voice meter, waveform source, session time, reduced motion (system + app), reduced effects, weak-device fallback, hidden page, no JS frame loop when idle, phone / tablet portrait + landscape / Fold / desktop layouts, nav indicator, segmented indicator, quick text, camera layers, mini window theme, wrong/right access code |
| Regression | `e2e.mjs` **115** · `e2e-33.mjs` **79** · `e2e-35.mjs` **47** · `e2e-lang.mjs` **20** · `e2e-37.mjs` **25** · `e2e-38.mjs` **36** · `e2e-39.mjs` **41** · `e2e-40.mjs` **32** — all on the final build |
| Real services | **none** |
| Physical devices | **none** — `docs/ACCEPTANCE_CHECKLIST_4.1.md` |

**Failures found on the way, and how they were fixed (no test was weakened):**
- Aqua icon contrast was 4.45 : 1. The token was darkened.
- "Khmer Live" was clipped in the header at 360/390 px. The brand mark is now smaller under 430 px and hidden under 380 px.
- The page spilled 10 px below the window during a page transition. The transition container now clips.
- Tabs and switches did not announce their state on the website (React Native Web ignores `accessibilityState`). Explicit ARIA attributes were added.
- Performance: the first 4.1 build opened Camera and Live media 2–3× more slowly than 4.0 and used ≈ 50 % more main-thread time live. Fixed by memoising the home, CSS keyframes for page/reveal animations, and an isolated session timer. Now Camera/Live media open as fast as in 4.0, live JavaScript equals 4.0, and the remaining live cost is ≈ +20 % (≈ +8 % with Reduced effects) — `docs/PERFORMANCE_4.1.md`.
- `e2e.mjs` expected Monochrome Light as the default appearance. The owner made Prism Light the default in 4.1, so that check now verifies Prism Light/Dark (Monochrome is still checked as selectable).

## 4. Delivery

| File | What |
|---|---|
| `release/khmer-live-android-debug.apk` | 4.1.0 / 41000, 34 458 580 B, sha256 `3984f75d…43cf5`, cert `05d3eef2…b2c30c` (same application ID and certificate), same 14 permissions as 4.0.0 |
| `release/android-4.1.0.json` | update manifest (km/en notes); `apkUrl` `khmer-live-4.1.0.apk` |
| `release/khmer-live-cpanel.zip` | website 4.1.0 |
| `release/preview/` | simulated preview, also published as the interactive preview |
| `docs/screenshots/4.1/` | rendered previews |

## 5. Rollback to 4.0.0

- **Code:** `git checkout 3cfd3da -- khmer-live`, or revert the 4.1 commit on the branch.
- **Website:** upload `release/rollback-4.0.0/khmer-live-4.0.0-cpanel.zip` (sha256 `97058fb7…6afb`). Manifest: `release/rollback-4.0.0/android-4.0.0.json`.
- **Phone:** `release/rollback-4.0.0/khmer-live-4.0.0.apk` (sha256 `1f5fd59d…3f1a`; kept locally and in commit `3cfd3da`, not in git as a file of this commit). Android refuses a lower versionCode over 41000, so either:
  - uninstall first (settings and the on-device library are lost); or
  - build 4.0.0 again from `3cfd3da` with a higher code (`-PklVersionCode=41001 -PklVersionName=4.0.0-rollback`) and publish it through the normal update manifest.
- **Website only:** rolling back just the website is safe for a 4.1.0 APK (same bridge 8).
- **Appearance after rollback:** the stored appearance `prism` / `prismDark` is unknown to 4.0, which falls back to its default (Monochrome Light). Nothing else in the settings changes.

## 6. Limitations (honest)

- No real device was used:
  - the look on real screens (OLED, sunlight, Samsung/Xiaomi WebView), smoothness on a mid-range phone, battery use and temperature are **unmeasured**;
  - the Chromium figures in `PERFORMANCE_4.1.md` are a rough stand-in.
- Android previews are Robolectric renders on the JVM, not phone screenshots. Fonts and blur may differ on a device.
- The website's backdrop blur depends on the browser. Older Android WebViews may show the solid fallback.
- Android native capture and the device voice have no level signal, so the orb shows the state only there (by design: no fake level).
- The voice meter measures what the web engine plays. Voices the device speaks by itself are not measured (same rule as boost).
- Camera scan and overlay animations are page layers. That OCR quality is unchanged on a real phone still needs checking (checklist E-1).
