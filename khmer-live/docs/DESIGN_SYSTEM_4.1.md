# Prism Liquid Glass — design system 4.1

Khmer Live 4.1 replaces Monochrome Glass (3.2–4.0) with **Prism Liquid Glass** as the primary design (approved by the owner for 4.1). Monochrome Light/Dark and the 3.0 Hybrid, Glacier and Titanium designs remain available under Profile → Appearance → *Other designs*.

What it should feel like: calm and premium. Frosted glass, soft blue/cyan/violet light and motion that responds to what the app is actually doing. It must not look like a dashboard, a game or a children's app. Colour is used for state and focus, not for decoration.

Code: `app/src/theme.ts` (tokens, `PRISM`, `prismTheme`, `prismDarkTheme`, `themeFor`, `migrateAppearance`, `weakDevice`), `app/src/ui/kit.tsx` (glass, buttons, segmented control, `primaryFill`, `pressTransition`), `app/src/ui/motion.tsx` (motion system), `app/src/ui/Orb.tsx`, `app/src/ui/Waveform.tsx`, `app/src/ui/Nav.tsx`. Android: `android/app/src/main/java/.../Prism.kt`, `core/LiveLook.kt`, `core/Subtitles.kt` (`SubtitleLook`), `res/values*/colors.xml` (see `docs/ANDROID_PRISM_4.1.md`).

## 1. Palette

| Token | Value | Use |
|---|---|---|
| Frost White | `#F0F5FF` | light page |
| Midnight | `#101827` | dark page top, light text |
| Electric Blue | `#427BFF` | brand light, listening, primary gradients |
| Aqua | `#20D9CE` | speaking, connection, confirmation |
| Violet | `#9370FF` | translating, secondary light |
| Amber | `#F5B547` | **reconnecting only** (and the SIMULATED banner) |

The gradients run blue → violet (actions) and blue → aqua (listening/speaking). Pink, magenta, rainbows and neon are not used: `theme.test.ts` rejects any token with a hue between 290° and 345°. Red is used only for recording/stop and errors.

### Light (Prism Light, default)
- Page: `#F0F5FF` → `#E6EEFF`, with soft blue (top left) and violet (top right) light, plus a faint aqua glow at the bottom.
- Glass: `rgba(255,255,255,0.62)`, backdrop blur + saturation 165 %, a 1 px white rim, a blue-tinted shadow and a thin top reflection.
- Text `#101827`, secondary text `#4A5670`, faint text `#8A94AB`.
- Primary fill `#3563E9 → #7552E8` with white text; accent text `#2F5BDB`.
- Icon tints: blue `#2F5BDB`, aqua `#08756F`, violet `#6B3FD8`.

### Dark (Prism Dark)
- Page: `#0B1222` → `#101827`, with deep blue and violet light.
- Glass: luminous navy at 55–65 % with a light rim.
- Text `#F0F5FF`, secondary text `#A9B4CC`.
- Primary fill `#5A8BFF → #A58BFF` with Midnight text; accent text `#6FE7DF`.
- Icon tints: `#8FB0FF`, `#6FE7DF`, `#B9A6FF`.

### Contrast
WCAG AA is checked by `theme.test.ts` for both modes:
- text and secondary text on the page and on glass;
- accent text;
- all three icon tints;
- button text against **both ends** of the primary gradient;
- navigation labels.

During the work, aqua icons on Frost White measured 4.45 : 1. The token was changed (`#0B7F78` → `#08756F`); the test was not loosened.

### Appearances and migration
- Appearances: Prism Light (default), Prism Dark and System (follows the device, using the Prism pair).
- `migrateAppearance` moves a Monochrome Light/Dark user to Prism Light/Dark **once** (`prismSeen`). A user who then chooses Monochrome keeps it. Legacy and System choices are kept.

## 2. Surfaces and components

- **Glass** (`Glass`, `glassStyle`). Variants: `hero` (stage), `card`, `chip`. On the web there is one backdrop blur per glass surface and no nested blur. Native apps and *solid surfaces* get an opaque fallback. *Reduced effects* removes blur, reflections and glows.
- **Primary button** (`Button kind="primary"`). Blue → violet gradient, soft coloured glow, scales to 0.97 on press (`pressTransition`), at least 56 px tall.
- **Stop / recording.** Solid red (`th.danger`), never a gradient.
- **Segmented control** (`Segmented`). Its indicator is measured with `onLayout` and glides with the `snappy` spring (`${testID}-indicator`). Labels stay in place.
- **Floating navigation** (`Nav`). Home, Activity, Library and Profile on one glass pill with a gliding gradient indicator.
  - Bottom bar on phones and in portrait.
  - **Side rail** when the window is ≥ 900 px wide and in landscape (tablets, desktop, Fold landscape). Content is inset with `useRailInset()`.
  - Respects safe areas.
- **Language switch** (`LangSwitch`). «ខ្មែរ | English» with a gradient thumb; switches instantly.
- **Source labels** (`ViaBadge`):
  - Online AI: blue sparkles.
  - Saved phrase: violet bookmark.
  - Cached translation: aqua clock.
  - Offline model: grey (reserved).
- **Toast** (`Toast`). A glass pill announced to screen readers (`role=status`).
- **Brand mark** (`BrandMark`). A rounded blue → violet tile with the translate glyph.

### Home (4.1)
1. Brand row: mark, name, connection dot, «ខ្មែរ | English», profile button.
2. Greeting and heading.
3. **Interpreter stage:** language pills, voice command, the orb, state label, latest subtitle, and ONE Start button.
4. **Quick text** (owner-approved):
   - language pair with an animated swap;
   - type or paste (the clipboard is read only on the Paste tap);
   - Translate opens the text translator with that text and pair. The box sends nothing itself.
5. Six translation sections as a bento:
   - **Live media**, first and largest;
   - Live interpreter and Two-way conversation side by side;
   - Camera, Meeting and Voice messages as compact tiles.
6. Six secondary tiles: Travel, History, Language assistant, Saved documents, Offline, Settings.

Layout by window size:
- Phone: one column.
- Tablet: compact tiles become rows.
- Wide (≥ 900 px): the stage sits beside quick text, Live media and the pair row.
- Maximum content width: 1 180 px.

## 3. The orb (`Orb.tsx`)

A glass sphere filled with moving blue, aqua and violet light. It only shows **real** states and **real** levels:

| State | Colours | Motion | Level source |
|---|---|---|---|
| idle | blue/violet | slow breathing (6 s), slow swirl (26 s) | none |
| listening / detecting | blue/aqua | microphone rings scale with the level | **microphone** (engine level) |
| translating / generating | blue/violet | faster internal flow, thin rotating arc (a processing sign) | none |
| speaking | aqua/cyan | ripples, sphere follows the voice | **translated-voice level** (passive `AnalyserNode` meter, `AudioIO.outputLevel`, polled at 15 Hz only while speaking and visible) |
| reconnecting | amber/blue | slow pulse (3 s) | none |
| waiting (temporary limit) | violet | very slow breathing | none |
| paused / stopped | grey-blue | still | none |
| error | red | still | none |

- `data-orb-state`, `data-orb-motion` (`full` / `lite` / `still`) and `data-orb-level` (`mic` / `voice` / `none`) make this testable (`tools/e2e-41.mjs`).
- Android native capture and the device's own voice provide no level. There the orb shows the state only (`nm-orb` on the native Live media screen), never an invented wave.
- Size: 210–250 px on the home stage, 120–190 px on the Live media screen (smaller while running), 60–72 px in the conversation dock. The rings stay inside the orb's box, so they never cover the state label or the controls.
- Profile → Appearance → *Orb states* shows all eight states with a clearly labelled **demonstration** level.

## 4. Waveform (`Waveform.tsx`)

- 31 bars animated with `scaleY` only.
- Listening: blue/aqua bars from the microphone level. Speaking: aqua bars from the voice level.
- Silence relaxes to a calm baseline.
- When a session runs but no level exists, three soft dots appear instead (`wave-processing`), so processing is visibly different from sound.
- `data-wave-source`: `mic` / `voice` / `processing` / `off`.
- Nothing animates when inactive or hidden.

## 5. Motion system (`motion.tsx`)

| Token | Value |
|---|---|
| Durations | tap 120 ms · fast 160 ms · base 240 ms · page 260 ms · slow 380 ms |
| Curves | out `cubic-bezier(0.22,1,0.36,1)` · inOut `(0.65,0,0.35,1)` · emphasis `(0.2,0.9,0.1,1)` · CSS spring `(0.34,1.36,0.64,1)` |
| Springs | snappy (damping 20, stiffness 260) for indicators and toggles · soft (22, 160) for cards and panels |

**Rules**
- Only transform and opacity are animated.
- Content is usable from the first frame: page transitions start at 35 % opacity, and nothing waits for an animation.
- Looping visuals run only while the page is visible (`useVisible`).
- The only idle loop is the orb's slow breathing. The aurora background drifts only on the lock and onboarding screens.
- Web loops are CSS keyframes (compositor), never a JavaScript frame loop. `e2e-41` checks that the idle home requests no animation frames.
- Reduced motion (system preference or the app setting): every helper renders its end state and nothing loops.
- **Reduced effects** (`effects: 'lite'`):
  - set in Profile → Appearance, or automatically on a weak device (≤ 4 cores **and** ≤ 2 GB reported by the browser);
  - removes the liquid layers, glows, moving light and blur.

**Where motion is used**
- Page transitions (`PageTransition`).
- Result reveals (`Reveal`): text result, conversation bubbles, live subtitle, options.
- Expanding panels (`Collapse`).
- Language swap (rotating icon).
- Tab and segmented indicators.
- Button press scale.
- Shake on a wrong access code (`useShake`).
- Camera scan line: only while live and before anything is translated. It is a page layer and never part of the image that is read.
- Toasts.
- Optional haptics (`haptics` setting, unchanged).

## 6. Typography

- Khmer: Kantumruy Pro / Noto Sans Khmer through `Txt`, with a generous line height (≥ 1.5; subtitles 1.75) so vowels above and below are never clipped (`e2e-41` checks the home; `e2e-lang` and `e2e-33` check 360/390 px).
- Latin: the same family's Latin glyphs.
- Headings are bold with slight negative tracking. Section titles are small and calm.
- Large text and interface language switch instantly and change no translation setting.

## 7. Floating subtitles and mini window

- **Android floating subtitles** (`SubtitleOverlay.kt`, `SubtitleLook`):
  - rounded glass panel with opacity 0–100 % (default 75 %);
  - compact or expanded layout; original line above the Khmer line;
  - dark, light or no background; sizes S/M/L/XL;
  - a 120 ms fade after the text is set (timing unchanged, from `SubtitleTimeline`).
- **Desktop mini window** (Document PiP, `miniPlayer.ts`):
  - Prism gradient window (dark or light, following the app), subtitle on a glass panel;
  - status dot (aqua when live, grey when paused), pill controls, gradient Stop;
  - 180 ms fade on a new line (none with reduced motion).

## 8. Android native screens

See `docs/ANDROID_PRISM_4.1.md`:
- Live media, capture guidance, floating controller, floating subtitles, voice settings, connection status, permission guidance and update screen use the same palette with native drawables.
- No bridge change (bridge 8).
- Previews (JVM renders, not phone screenshots) are in `docs/screenshots/4.1/android-*.png`.
