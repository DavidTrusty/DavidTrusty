# v1.9.0 performance notes (emulated: Chromium, Galaxy Tab S4 profile, this container — not a physical device)

Files: `perf-ui-v1.8.2-cpuN.json` and `perf-ui-v1.9.0-cpuN.json` (`tests/perf-ui.cjs`, medians of 3 runs; cpu4 = 4x CPU slowdown).

## Tab switch at 4x CPU (v1.8.2 162 ms, v1.9.0 335 ms): cause
Measured by swapping one thing at a time (3 runs each, after the same scroll and page jumps as perf-ui):

| v1.9.0 variant | ms per switch |
|---|---|
| default (glass effects, Ask AI widens the panel to 46 %) | 295–356 |
| effects "lite" (no blur) | 292–335 |
| Ask AI keeps the normal panel width (30 %) | 142–151 |

The blur is not the cost. The cost is the split screen: opening «សួរ AI» narrows the document, which must
re-fit and redraw its visible pages. Switching between Notes and Answers, which share a width, costs the same
as in v1.8.2. The split screen was asked for in the approved design and is kept. A user who prefers no
re-fit can drag the divider back to the normal width; the app remembers it.

## Changes made in QA
- Blur reduced from 18px with saturation to 12px (cheaper to repaint, no visible loss).
- A pen-bar reserve change and a size change now cause one re-layout instead of two.
- "Automatic" effects now also watch how fast the device really draws frames. If the median frame time stays
  above 22 ms (about 45 fps or slower) while idle, the app switches to solid surfaces for that session. This
  was tested by slowing frames on purpose. CPU throttling alone does not slow idle frames, so it does not trigger it.
