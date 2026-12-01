# Drawing performance — v1.6.0 → v1.7.0

## Read this first
- These are **software measurements inside an emulated browser** (Playwright Chromium, Galaxy Tab S4
  profile, synthetic pointer events, software graphics). They compare the two versions under the same
  conditions; the absolute numbers will differ on a real tablet.
- **Pen-to-ink latency of a physical S Pen or Apple Pencil was not measured and cannot be measured
  here.** It includes the digitiser, the operating system, the browser's compositor and the display.
  No number in this report is a physical latency. The physical checks are in
  [STYLUS-CHECKLIST.md](STYLUS-CHECKLIST.md).
- "Older tablet" below means the same emulated browser with the processor slowed down 4× — a
  stand-in, not a real old device.
- v1.6.0 was measured from the **released package** (`dist/archive/pdf-meeting-assistant-v1.6.0.zip`,
  served by `tests/serve-v16.sh`) with the same script as v1.7.0: `tests/perf-ink.cjs`.

## What the audit of v1.6 found
| Area | Weakness in v1.6 | v1.7 |
|---|---|---|
| Stroke rendering | Straight segments between samples (visible corners on fast strokes) | Curves through every sample (Catmull-Rom); sparse strokes deviate less from the true shape |
| Live ink | Each event redrew only the last 6 points → when more than 5 samples arrived together, part of the stroke was missing until the pen lifted | Every sample is drawn, once |
| Pen-up | Lifting the pen redrew **every** annotation on the page | Annotations are kept in a cached layer; a new stroke is added to it |
| Highlighter | Redrew the whole page every frame while highlighting | Drawn on an overlay; the page is not redrawn |
| Per-event cost | Read the page's computed style and its screen rectangle on every pointer event | Read once per stroke / once per theme |
| Resolution | Ink limited to 2× even on 2.25×–3× screens | Full screen resolution (up to 3×), lowered automatically if the device cannot keep up |
| Pressure / tilt | Ignored | Pressure, tilt (optional) and writing speed shape the line for the pens that use it |
| Prediction | Not used | Predicted points (where the browser offers them) extend the tip of the line; they are never stored |
| Eraser | Acted only when the pen lifted | Erases while moving; one drag = one undo step; precise eraser added |
| Palm rejection | Time window only (0.6 s) plus contact size; a hand that landed before the pen blocked the pen; a hand that drew just before the pen kept its ink | See the testing report: pen pre-empts the hand, retraction, contact size, hover, movement threshold |
| Gestures | See [GESTURE-ACCURACY.md](GESTURE-ACCURACY.md) | |
| Coordinates | Normalised page coordinates — already independent of zoom, scroll and rotation | Unchanged (verified again) |
| Persistence | Annotations saved with the document | Unchanged format; optional per-point width added |

## Measurements (emulated)

| Measure | v1.6.0 | v1.7.0 | v1.6.0, CPU 4× slower | v1.7.0, CPU 4× slower |
|---|---|---|---|---|
| Part of a fast stroke **missing while drawing** (10 samples per event) | 14.6 % | **0 %** | 14.6 % | **0 %** |
| Same with 4 samples per event | 0 % | 0 % | 0 % | 0 % |
| Shape error of a circle given by only 14 samples (mean / max, CSS px; ≈0.7 would be perfect for this line width) | 1.13 / 3.15 | **0.99 / 2.97** | same | same |
| **Lifting the pen** on a page that already has 1,000 strokes (mean / max ms) | 51.8 / 62.2 | **4.1 / 6.0** | 250 / 295 | **33 / 38** |
| Full page ink redraw, 200 strokes (ms) | 10.7 | **3.0** | 49.7 | **28.0** |
| Full page ink redraw, 1,000 strokes (ms) | 47.4 | **3.6** | 226 | **22.1** |
| Full page ink redraw, 3,000 strokes (ms) | 144 | **4.0** | 696 | **24.5** |
| **Highlighter** on a page with 1,000 strokes (ms per frame) | 71.7 | **16.9** | 301 | **51.2** |
| **Frame time while writing** on a page with 1,000 strokes (mean / 95th percentile / worst, ms) | 16.7 / 16.9 / 29.3 | 16.7 / 16.9 / **20.4** | 46.2 / 51.4 / 79.1 | **40.5 / 45.3 / 60.0** |
| Frames longer than 25 ms while writing | 0.6 % | **0 %** | 100 % | 100 % |
| Eraser dragged across 49 of 1,000 strokes (total ms for 60 moves) | 366 | 301 | 1,279 | 1,158 |
| Ink resolution (canvas pixels per CSS pixel; screen is 2.25×) | 2.0 | **2.25** | 2.0 | 2.25, then **1.5** after the automatic step-down |
| Script time per pointer event, Note Pen (mean / 95th / worst, ms) | 0.007 / 0.1 / 2.3 | 0.028 / 0.1 / 2.6 | 0.037 / 0.1 / 5.4 | 0.163 / 0.9 / 6.1 |
| Lifting the pen on a nearly empty page (mean ms) | 0.7 | 2.9 | 3.7 | 14.7 |
| Memory: JS heap with 3,000 strokes (MB) | 11.5 | 12.2 | — | — |
| Memory: all canvases together (megapixels) | 14.8 | 20.9 | 14.8 | 13.9 (after step-down) |
| Saved size of a 40-point stroke without width data (bytes) | 1,191 | 1,191 | — | — |

**Where v1.7 is slower or heavier, and why**
- **Script time per pointer event is about 4× higher** (0.007 → 0.028 ms; 0.04 → 0.16 ms on the slow
  profile) because each sample is now shaped (pressure, speed, smoothing) and drawn as a curve. It
  remains a small fraction of one 16.7 ms frame.
- **Lifting the pen on an almost empty page costs more** (0.7 → 2.9 ms): the page's ink is composed
  again from the cached layer. On pages with many strokes — where v1.6 stalled — it is 8–13× faster.
- **More canvas memory at full resolution** (14.8 → 20.9 megapixels in this test): higher ink
  resolution, a cached layer for pages with 24 or more strokes, and the small pen-tip overlay.
  On the slow profile the automatic step-down brings it below v1.6.
- On the slow profile the better frame time (46 → 40 ms) is reached **by lowering the ink
  resolution to 1.5×** after two slow strokes; at unchanged resolution v1.7 would be slower there
  than v1.6 (55 ms measured before the step-down was added). The ink is then slightly softer.
- The eraser gained little (≈ 10–18 %): each erased stroke still repaints the part of the cached
  layer it covered.

## Other scenarios (functional, emulated — from `tests/e2e-pen.cjs`)
| Scenario | Result |
|---|---|
| 1,500 strokes on a page, then one more 61-point stroke | drawn and committed in ≈ 20–30 ms, cached layer in use, saved |
| Writing while an AI answer is streaming | 6 strokes kept, slowest input event 0.7 ms, answer completed |
| 219-page document, writing on page 150 | 81-point stroke handled in ≈ 6 ms; 8 live canvases, ≈ 26 megapixels in total (pages far from view hold no canvas) |
| Scanned document | handwriting and a marked region work as on text pages |
| Extended session | `tests/e2e-longrun.cjs` (240 cycles of page jumps, strokes, AI questions, notes, document switches, locks) — see the testing report |
| High-refresh-rate displays | **not testable in emulation** (the emulated display runs at 60 Hz). The engine draws on every input event and does not assume a frame rate |

## Settings that affect speed and feel
| Setting | Fast | Balanced (default) | Precision |
|---|---|---|---|
| Wait after a mark before it is recognised | 0.42 s | 0.65 s | 0.95 s |
| Stroke smoothing (handwriting only; AI marks are never smoothed) | 0 % | 12 % | 25 % |
| Pressure sensitivity | 50 % | 60 % | 75 % |
| Palm rejection | low | normal | high |
| Predicted pen tip | on | on | off |
| Ask before sending when the recogniser's confidence is below | 0.45 | 0.60 | 0.80 |

"Fastest ink (experimental)" asks the browser for a low-latency canvas and raw pointer updates.
It is **off by default** because its effect and its side effects can only be judged on the real
device (checklist item 31).

## Reproduce
```
tests/run-local.sh                      # current build on :8099
tests/serve-v16.sh                      # released v1.6.0 on :8098
node tests/perf-ink.cjs --out a.json                                   # v1.7
node tests/perf-ink.cjs --base http://127.0.0.1:8098/ --out b.json     # v1.6
node tests/perf-ink.cjs --cpu 4 ...                                    # slow-CPU profile
```
Raw results: `tests/perf-ink-v1.6-cpu1.json`, `…-v1.7-cpu1.json`, `…-cpu4.json`.
