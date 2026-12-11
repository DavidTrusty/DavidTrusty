# Khmer Live 4.0 — performance optimisation report (11 December 2026)

**How measured:** `tools/perf-40.mjs` — headless Chromium on this cloud build machine, Pixel 7 emulation with a **4× CPU
slow-down** as a rough stand-in for a mid-range phone, the website served by `php -S` on the same machine (no network
delay, no gzip; compressed sizes computed separately), Android build tools for the APK. **Nothing here was measured on
the owner's phones, on Android WebView, or over a mobile network.** Battery was not measured.

## 1. Results: 3.9.0 against 4.0.0

| Measure | 3.9.0 | 4.0.0 | Note |
|---|---|---|---|
| App JavaScript (raw) | 2 035 143 B | 2 065 730 B | +30 KB: offline layer and Offline languages screen |
| App JavaScript (gzip, what a phone downloads where the host compresses) | 575 994 B | 582 802 B | **≈ 72 % smaller than raw** — 4.0 turns compression on in `.htaccess` |
| First visit: tap → first screen | 696 ms | 678 ms | one run each; within noise |
| Repeat visit (service worker warm), median of 3 | 472 ms | 440 ms | within noise |
| JS heap after start | 6.5 MB | 6.7 MB | |
| Home → Text translation | 207 ms | 202 ms | |
| Home → Camera | 137 ms | 130 ms | |
| Home → Live media | 300 ms | 328 ms | website-on-Android notice |
| Home → Profile | 170 ms | 215 ms | one run; within noise of a shared VM |
| DOM nodes on home | 1 508 | 1 504 | |
| **APK size** | 39 006 170 B | **34 418 182 B** | **−4.6 MB**: unused Speech SDK keyword-spotting libraries removed |

**Long session (simulated preview engines, 4.0.0, no CPU slow-down):** 5 minutes of a running live session, heap sampled
every minute after garbage collection: 8.8 → 8.6 → 9.0 → 9.1 → 9.0 → 9.0 MB; DOM nodes constant (321); the session was
still running at the end. No growth trend in this window. (Longer real sessions on a phone: acceptance checklist D-5.)

## 2. What 4.0 changed for performance

| Change | Effect | Risk / check |
|---|---|---|
| `mod_deflate` for HTML/JS/CSS/JSON/SVG/TTF in `.htaccess` | first visit downloads ≈ 0.58 MB of app code instead of ≈ 2.0 MB (only if the host has mod_deflate; the block is ignored otherwise) | checklist L-3 confirms on the real host |
| `jniLibs.excludes` for `libMicrosoft.CognitiveServices.Speech.extension.kws*.so` (arm64 + armv7) | APK −4.6 MB; nothing in the app used keyword spotting | checklist A-12: Azure recognition and voice on a phone |
| Text translation layout (result directly under the input, options folded) | fewer elements above the answer; no scrolling to see it on a phone | — |
| Offline answers | answered locally in milliseconds, 0 requests | — |

## 3. Audit — what was looked at and left as it is

| Area | Finding | Decision |
|---|---|---|
| Startup | one bundle; the service worker caches the shell; fonts and hashed JS cached for a year | fine; code splitting the archived productivity screens could save some of the 2 MB, but Expo's web export splitting was never tested here — not worth the risk for 4.0 |
| Navigation | 130–330 ms with 4× slow-down | fine |
| Memory | 6.7 MB heap at start; flat over 5 minutes of live session | fine |
| Background work | home polls the voice state every 300 ms **only while a session runs**; usage report 15–20 s during a session and only when something was used; transcript poll 1.5 s is a local bridge call; calendar reminders off | no unnecessary background process found |
| Camera | ML Kit read every ≈ 0.9 s, one request in flight, ≤ 8/min, cache (3.8) | unchanged |
| Translation requests | see `FREE_TIER_4.0.md` §3 — no duplicate path found | unchanged |
| Android dex size (≈ 16 MB) | debug build, not shrunk; R8 shrinking was never tested with the Speech SDK's JNI/reflection | left for a release-signing step with device testing |
| Azure Speech native code (≈ 15 MB for two ABIs) | needed for the natural Khmer voice and Azure recognition | kept; splitting the APK per ABI would need the update manifest to serve two APKs — not done |

## 4. Live Media delay — where the remaining time goes (reasoned from the code, not measured)

The Standard path per phrase: capture 0.1 s → wait for a 300 ms pause after at least 2.5 s of speech (or 6 s without
a pause) → recognition request → translation request → voice synthesis (streamed, starts on the first 100 ms) → playback.

| Part | Can it go lower without hurting accuracy or the free limits? |
|---|---|
| Minimum 2.5 s recording | No: shorter recordings mean more recognition requests per minute (free per-minute limits) and incomplete phrases (CLAUDE.md, 3.4 rule) |
| 300 ms pause | Already lowered in 3.4; lower cuts words |
| Two network round trips (recognition, then translation) through the web host | The host reuses TLS connections to the providers (`kl_share_connections`). Merging recognition and translation into one audio→Khmer request (possible with Gemini audio input) would remove one round trip and one request — a change to the most-used path that needs real-provider measurement and the owner's approval. **Not done; proposed.** |
| Voice | Streams already; Gemini Live (experimental) avoids the separate steps altogether |
| Queue | Strict order; catch-up only in TV mode, announced |

**Target (≈ 1–2 s):** not claimed. The figure must come from Diagnostics → "Live media: speed and voice" on the owner's
phone with real providers (checklist D-4).

## 5. Website loading on a phone (estimate)

On a 10 Mbit/s mobile connection, 2.0 MB of uncompressed JavaScript takes ≈ 1.6 s to transfer; 0.58 MB gzip ≈ 0.5 s.
Repeat visits load from the service worker cache. *(Arithmetic estimate, not measured.)*
