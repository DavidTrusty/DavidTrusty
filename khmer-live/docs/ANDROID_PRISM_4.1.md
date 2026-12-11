# Android shell 4.1 "Prism Liquid Glass" — notes

Version: `versionCode 41000`, `versionName "4.1.0"` (defaults in `android/app/build.gradle.kts`; applicationId and signing unchanged). Bridge version stays **8**: no bridge field was added.

**What was verified and how.** JVM/Robolectric tests on this computer (Robolectric is a simulated Android, not a phone), Android lint, a debug build, `aapt` and `apksigner`. The pictures in `docs/screenshots/4.1/android-*.png` were **rendered by Robolectric on the JVM, not phone screenshots**. **Nothing here was tried on a phone or tablet.** Fonts, shadows, translucency and Khmer shaping on a real device may look a little different.

## What changed (visual only)

Audio capture, MediaProjection consent, the pipeline, ducking, voice levelling, the Gemini runner, SubtitleTimeline timing, the permission queue, update verification and what the bridge means are **not changed**. Every existing button, id and behaviour is kept.

| Screen / part | Files | Now |
|---|---|---|
| Tokens | `res/values/colors.xml`, `res/values-night/colors.xml`, `res/drawable/page.xml` | The web's Prism palette (Frost White, Midnight, Electric Blue, Aqua, Violet). Light: page #E6EEFF → #F0F5FF, glass #FFFFFF at 80 % with a 1 dp #24427BFF border and a soft shadow, text #101827 / #4A5670, accent #2F5BDB. Dark: page #0B1222 → #101827, glass #172036 at 85 % with a #1FFFFFFF border, text #F0F5FF / #A9B4CC, accent #6FE7DF. The old resource names are kept, so other code did not need to change. |
| Buttons, cards, dialogs | `drawable/btn_start.xml`, `btn_stop.xml`, `btn_soft.xml`, `card*.xml`, `hero.xml`, `progress.xml`, `dialog_bg.xml`, `color/btn_soft_text.xml`, `values*/styles.xml` | Main action: a fully rounded pill with a 135° gradient (#3563E9 → #7552E8, white text; dark #5A8BFF → #A58BFF, Midnight text). Stop keeps its red. Secondary buttons are glass pills, and disabled ones look disabled. Cards have 26 dp corners. Dialogs (the capture explanation, permission guidance, access code) have a rounded glass surface and accent-coloured buttons. |
| Native Live Media (`MediaActivity`) | `layout/activity_media.xml`, `MediaActivity.kt`, `Prism.kt`, `core/LiveLook.kt` | Glass interpreter panel with: a **state chip** in the colour of the real state (listening blue→aqua, translating blue→violet, speaking aqua→cyan, reconnecting/no internet amber, waiting calm violet, paused/stopped grey); the **session time** (from `LiveMetrics.startedAt`, updated every 0.5 s only while a session runs and the screen is visible, hidden when the session ends); a **connection line** (Connecting… / Online / Reconnecting… / No internet / Waiting for the free service, taken straight from the service status) with the delay badge; the language heard; a **full-width waveform of fixed height** (it never shrinks the subtitles); then the subtitles. Big gradient Start pill, red Stop pill. The control row no longer drops one button lower when a label wraps. "Speaking" means only that the app's own player reports sound (or the phone's own voice is playing), held for 0.7 s to cover the gaps between words. |
| Waveform | `WaveformView.kt`, `core/LiveLook.kt` (`WaveModel`) | Driven only by `AppState.voiceLevel`. Real level → gradient bars (aqua → cyan). Silence → the bars fade out within 18 samples to a calm flat line (blue → aqua while running, faint when stopped). Level unknown (−1, the phone's own voice) → three dots that do not move. The old moving "speaking" pattern is gone. The level is read only while a session runs. The view redraws only when something visible changed: no constant redrawing when idle or silent. |
| Floating controller | `layout/overlay.xml`, `Overlay.kt`, `drawable/pill.xml`, `ov_button.xml`, `ov_chip.xml` | See-through Midnight glass with a faint blue→violet sheen, a thin Frost border and 26 dp corners. Round icon buttons sit on faint discs with a soft aqua ripple when pressed. The state dot uses the real state's gradient. Replay and Skip are dimmed while they are disabled. "Catch up" is an amber chip. Same buttons, ids and behaviour as before. |
| Floating subtitles | `SubtitleOverlay.kt`, `core/Subtitles.kt` (`SubtitleLook`) | Rounded glass box: Midnight #101827 (dark) or Frost White (light) at the chosen opacity, with a thin edge. Compact = pill-shaped and tighter; expanded = a roomier 26 dp card. Khmer line spacing raised from 1.25 to 1.30. The original-language line is smaller, in a quieter colour that still passes AA. When the line changes, the new text is set **first**; then only its alpha rises from 0.35 to 1 in 120 ms, so the text is never delayed. The timing is still SubtitleTimeline's. |
| Update interface, offline page, splash, advanced/voice settings | `layout/activity_web.xml`, `layout/activity_advanced.xml` | Same cards, buttons, gradient progress bar and page background in light and dark. `Updater.kt` has no UI of its own and is unchanged. |
| Reduced motion | `Prism.animations()` | When Android's animator duration scale is 0 ("Remove animations"), every fade and the controller's snap animation are off. |

## Subtitle options — no new bridge or Prefs fields

Opacity, layout and show-original **already existed** (3.9) in Prefs, in the bridge's existing settings call (`setSession` / `startMedia`, parsed by `BridgeJson.settings`) and on the web screen `SubtitleSettings.tsx`. Nothing new was added. For reference:

| JSON field | Values | Default | Prefs key |
|---|---|---|---|
| `subOpacity` | number 0–100 (clamped; a non-number is ignored) | 75 | `subOpacity39` |
| `subLayout` | `"compact"` \| `"expanded"` | `"compact"` | `subLayout39` |
| `subDual` | boolean (show the original words above the Khmer) | false | `subDual39` |
| `subBg` | `"dark"` \| `"light"` \| `"none"` | `"dark"` | `subBg39` |
| `subSize` | `"s"` \| `"m"` \| `"l"` \| `"xl"` | `"m"` | `subSize39` |

An older page that sends none of these keeps today's behaviour (tested in `Prism41Test.subtitleOptionsStayOptionalOnTheBridge`). The default opacity gives the same alpha (191) as before.

## Deviations from the brief (and why)

- **Reconnecting text on light:** the brief's #9A6400 measures only **4.30:1** on the #E6EEFF page top, below AA. The existing warning amber **#8A5B00** is used instead: at least 4.8:1 everywhere it appears. Dark mode uses #F5B547 as briefed.
- **State text size** in the chip is 24 sp (it was a 28 sp heading), so the chip fits next to the session time. Subtitles, buttons and the other text sizes are unchanged.
- **Original-line colours** in the floating subtitles are #2B3550 (light box) and #D5DCEA (dark box), so they pass AA at the default 75 % opacity over both a white and a black video frame.

## Tests

`./gradlew clean testDebugUnitTest lintDebug assembleDebug` → **304 tests, 0 failures**: the 273 existing tests, 14 new tests, and 17 preview renders that are skipped in a normal run. Lint: **0 errors** (74 warnings, all of them non-blocking).

New tests:
- `core/Prism41Test` (10, JVM): state chip mapping (nothing active after the end, "speaking" never hides an interruption), connection line, speaking hold, session time formatting (`0:05`, `12:34`, `1:02:03`, nothing shown without a session), waveform redraws only for new levels and during the decay, unknown level drawn as a still mark, dB scale, "Remove animations" (scale 0 means no animation) and fade ≤ 150 ms, subtitle look (opacity clamp, default alpha unchanged, compact/expanded), subtitle bridge options optional, clamped and validated.
- `core/PrismTokensTest` (3, JVM): the token values in `colors.xml` equal the web tokens. Every text colour passes WCAG AA on the page, page top, glass cards (blended) and state-chip tints in light and dark. The primary pill text passes on both gradient ends and the Stop text on red. The controller text passes over a white frame, and the subtitle text and original line pass at the default opacity over white and black frames.
- `android/WaveformViewRobolectricTest` (1, Robolectric): no level reading while idle; reading while a session runs; it stops by itself when the session ends.

## Preview pictures (rendered by Robolectric on the JVM, not phone screenshots)

`PreviewRenderTest` uses Robolectric native graphics (`@GraphicsMode(NATIVE)`). It inflates the real layouts at 412 × 915 dp (xhdpi, 824 × 1830 px) with sample state: listening, session time 12:34, Khmer «សួស្តី តើអ្នកសុខសប្បាយជាទេ?», English "Hello, how are you?". It writes files only when asked:

```
cd android && KL_RENDER_PREVIEWS=1 ./gradlew testDebugUnitTest --tests '*PreviewRenderTest*'
# or: ./gradlew testDebugUnitTest --tests '*PreviewRenderTest*' -PrenderPreviews
```

Files in `docs/screenshots/4.1/`:
- `android-media-light.png`, `android-media-dark.png`, `android-media-light-en.png`: Live Media while listening.
- `android-media-speaking-sample-light.png`: while the voice plays. The bars come from **sample levels fed to `AppState.voiceLevel`**, not from real audio.
- `android-media-reconnecting-dark.png`, `android-media-stopped-light.png`
- `android-floating-controller.png`: on a plain gradient that stands in for a video, not a real video.
- `android-subtitles-compact.png`, `android-subtitles-compact-long.png`, `android-subtitles-expanded.png`, `android-subtitles-expanded-lightbg.png`: original + Khmer, over the same stand-in backdrop.
- `android-update-light.png`, `android-update-dark.png`: the web shell's native update card, a static layout filled with a sample update (no WebView, no real download).
- `android-capture-guidance-light.png`, `android-capture-guidance-dark.png`: the explanation shown before Android's own capture dialog.
- `android-advanced-light.png`, `android-advanced-dark.png`: the advanced screen with the update card.

Khmer shaping rendered correctly in these JVM renders. Robolectric does not draw elevation shadows the way a phone does.
