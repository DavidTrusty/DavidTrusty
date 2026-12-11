# Khmer Live 4.1 — performance comparison with 4.0.0 (11 December 2026)

**How it was measured.**
- Tool: `tools/perf-41.mjs` (= `perf-40.mjs` plus main-thread CPU time while idle, hidden and live).
- Machine: headless Chromium on this cloud build machine, with Pixel 7 emulation.
- Start-up, navigation and idle figures use a **4× CPU slow-down** as a rough stand-in for a mid-range phone. The live-session figures do not (same as 4.0).
- Builds: the 4.0.0 build was made from commit `3cfd3da` in the same session, and both versions were measured alternately (two rounds each), so the machine was the same.
- Raw results: `docs/perf-results-4.1.json`.

**Nothing here was measured on a phone, in Android WebView or on a mobile network. Battery and temperature were not measured, and no battery claim is made.** The phone measurements are in `docs/ACCEPTANCE_CHECKLIST_4.1.md` §F.

## 1. Results

"Main-thread work" = Chromium's `TaskDuration`: script, style, layout and paint work on the page's main thread. CSS animations that run on the compositor are not included.

| Measure | 4.0.0 (2 runs) | 4.1.0 before the fix (2 runs) | **4.1.0 final** (2 runs) |
|---|---|---|---|
| App JavaScript, raw | 2 067 215 B | 2 109 198 B | **2 109 669 B** (+42 KB, +2.1 %) |
| App JavaScript, gzip | 583 017 B | 594 488 B | **594 619 B** (+11.6 KB, +2.0 %) |
| First visit → first screen | 694 / 622 ms | 675 / 662 ms | **643 / 678 ms** (within noise) |
| Repeat visit (median of 3) | 436 / 398 ms | 440 / 432 ms | **480 / 470 ms** (≈ +10 %, ≈ +50 ms) |
| JS heap after start | 6.7 / 6.6 MB | 6.9 / 6.9 MB | **7.0 / 7.0 MB** |
| Home → Text translation | 176 / 190 ms | 184 / 217 ms | **196 / 196 ms** |
| Home → Camera | 125 / 127 ms | **371 / 354 ms** ✗ | **125 / 124 ms** |
| Home → Live media (website on Android) | 248 / 240 ms | **456 / 402 ms** ✗ | **201 / 209 ms** |
| Home → Profile | 181 / 198 ms | 196 / 192 ms | **171 / 165 ms** |
| DOM nodes on the home | 1 551 / 1 881 | 1 757 / 1 758 | **1 787 / 1 763** |
| **Idle home, main-thread work in 10 s** | 16 / 13 ms | 18 / 12 ms | **14 / 14 ms** (idle orb breathing is CSS only; no animation frame requested — `e2e-41`) |
| **Hidden page, 10 s** | 7 / 6 ms | 14 / 15 ms | **24 / 18 ms** in the window that includes going hidden; **0–1 ms** in a second 10 s window (one re-render at the moment of hiding, then nothing) |
| **Live session, main-thread work in 30 s** (simulated engines) | 1 430 / 1 597 ms | **2 330 / 2 298 ms** ✗ | **1 901 / 1 830 ms** (≈ +20 %) |
| …of which JavaScript | 834 / 933 ms | 1 310 / 1 289 ms | **894 / 868 ms** (same as 4.0) |
| …with **Reduced effects** | — | — | **1 668 ms** (≈ +8 %) |
| 5-minute live session heap (after GC, per minute) | 8.5 → 9.0 → 9.1 → 9.2 → 9.7 → 9.1 MB | 9.4 → 9.9 → 10.0 → 10.1 → 9.9 → 9.9 MB | **8.9 → 9.5 → 9.6 → 9.6 → 9.5 → 9.5 MB**, DOM constant (383), still running |
| APK | 34 418 182 B | — | **34 458 580 B** (+40 KB), same 14 permissions |

## 2. A regression was found and fixed

The first 4.1 build opened Camera and Live media **2–3× more slowly** than 4.0, and used **≈ 50 % more main-thread time** during a live session. It was investigated, not accepted:

1. **Every engine update re-rendered the whole new home.** The new home is larger (quick text box, bento, glows), and engine updates arrive several times per spoken sentence. Fix in `screens/Hub.tsx`:
   - the sections below the stage and the quick text box are memoised;
   - the navigation callbacks are read through refs;
   - during a session only the stage re-renders.
2. **The page and reveal animations were JavaScript-driven on the web.** Each frame of the 260 ms fade competed with building the new screen. Fix in `ui/motion.tsx`: on the web, `PageTransition` and `Reveal` are CSS keyframes (same curve, distance and duration; no JavaScript per frame). Native keeps the Animated driver.
3. **The session timer re-rendered the whole Live media screen every second.** It is now its own small component (`SessionTime`).

After the fix:
- Camera and Live media open as fast as in 4.0 or slightly faster.
- JavaScript during a live session equals 4.0.

## 3. What 4.1 still costs (honest)

- **Live session ≈ +20 % main-thread work** (≈ +8 % with Reduced effects). The JavaScript is equal to 4.0. The extra is style recalculation and painting from the orb following the real microphone level: rings, aura and sphere are updated about 10 times a second (`RecalcStyleCount` 745 → 1 062 in 30 s).
  - This is the price of the requested real-level visualisation.
  - Reduced effects (in Appearance; automatic on a weak device) removes most of it.
  - Whether it matters for battery on a phone is **unknown until measured** (checklist F-2/F-3).
- **Repeat start ≈ +50 ms** (480/470 vs 436/398 ms): a larger home and 2 % more code.
- **+42 KB JavaScript** (+11.6 KB compressed): the motion system, orb, waveform, quick text and Prism tokens. No new library, font or image.
- **Android:** no measurement was possible here. The native screens changed only their drawables and colours. Capture, pipeline and voice code are untouched, and the floating subtitles add one 120 ms alpha fade after the text is set.

## 4. Built-in safeguards (all tested in `tools/e2e-41.mjs`)

- Only transform and opacity animate. Web loops are CSS keyframes, never a JavaScript frame loop. The idle home requests **0 animation frames in 3 s**.
- Looping visuals stop when the page is hidden (`useVisible`). The orb reports `data-orb-motion="still"` when hidden.
- System or app reduced motion: nothing loops (0 running infinite animations on the home).
- Reduced effects: no blur, no liquid layers. Automatic when the browser reports ≤ 4 cores and ≤ 2 GB.
- The voice meter (`AudioIO.outputLevel`) is read only while speaking and visible (15 Hz). It is a passive `AnalyserNode` after the existing voice chain and changes nothing in the sound.
- Camera scan line and overlays are page layers. The image that is read comes from the video element, not from the page.
