# Khmer Live 3.6.1 — Continuous Live Media (reliability hotfix)

**Status: built and tested with SIMULATED services, a SIMULATED clock and a SIMULATED Android bridge only.**
No real provider, no real Gemini Live connection, no phone, tablet or emulator was used. Nothing here is
confirmed on the owner's devices until the physical checklist at the end has been run.

Report: "Live Media stops by itself after about five minutes." Goal: start Live Media once, watch a whole film or
several hours of television, and never press Start again unless Android or the daily free allowance makes it unavoidable.

## 1. Root cause (from the code; the exact message on the phone was not seen)

### Main cause — the Standard engine stopped on a *per-minute* limit as if the *daily* allowance were gone

1. The free recognisers (Groq Whisper) and translators allow only so many requests **per minute**. A continuous
   film sends a recording every few seconds, so after a few minutes a provider answers 429 "slow down"
   (or the server's own per-minute gate `rpm` is reached).
2. `server-php/api/_router.php` put the provider into a cooldown. When every provider was in a cooldown,
   `kl_candidates()` reported the reason **`exhausted`**, and the endpoint answered **HTTP 402 `free_exhausted`** —
   the same answer as "the daily free allowance is used up", only with a reset time seconds or minutes away.
3. Google's 429 answers carry the wait in the body (`retryDelay`), not in a `Retry-After` header, so the server
   escalated them through 60 s → 5 min → 30 min and, after four strikes, **blocked the provider until the next day**.
4. The Android app treated every 402 as fatal (`ApiException.fatal`): `Pipeline.fail` → `onFatal` →
   `TranslateService.fatal` → `end()`. **The whole session stopped** with "free allowance used up".
   The web engine did the same (`phpProviders` stop codes, and a hard stop after 6 failed recordings).

This matches "about five minutes": the time a continuous film takes to reach a per-minute limit on the free tier.

### Other causes that would have stopped a long session later

| Where | What happened | Effect |
|---|---|---|
| Gemini Live (Android `GeminiLive.kt`, web `live/session.ts`) | The failure counter was reset only on the **first** connection; three hiccups spread over hours added up | Gemini ended after the third interruption of the evening |
| Gemini Live | A lost network counted as a failure (3 quick tries) | Short network loss ended Gemini |
| Gemini Live | Google closes an **idle** connection after about 120 s without audio (close 1008, no GoAway); the app sends no audio during silence | A quiet scene caused a reconnect storm → 3 failures → stop |
| Gemini Live | At Google's session time limit the app tried to *resume* the expired session, was refused, and counted it as a failure | Stop after about an hour |
| Android `IdlePolicy` | **15 minutes** without sound stopped the session | A paused video or a long quiet scene ended translation |
| Android | No wake lock during the session | Processor and network could sleep under the capture with the screen off on some phones |
| Android 15 QPR1 and later | Android **ends every screen sharing when the screen locks** (documented OS behaviour) | Translation ends; this cannot be bypassed |

Ruled out or not a cause: foreground-service time limits (they apply only to `dataSync` / `mediaProcessing`, not to
`mediaProjection` or `microphone`); the ephemeral token (a fresh single-use token is requested for every connection);
the server's PHP time limits (every request is short).

## 2. What changed

### Server (PHP)
- A provider that is **only briefly** blocked (per-minute limit, short cooldown, ≤ 15 minutes) no longer makes the
  server say "allowance used up". It answers **HTTP 429 `rate_limited`** with `Retry-After` and `resetAt`.
- Google's `retryDelay` (in the body) is honoured. A provider is blocked until the next day only when it says so
  (a `PerDay` quota) or when its own daily counter says nothing is left. Otherwise the wait climbs 30 s → 60 s →
  2 min → 5 min → 10 min at most.
- The real daily allowance used up is still **402 `free_exhausted`** and still stops with the reset time. Nothing paid
  is ever tried (rule 9 unchanged; tests prove it).

### Android app
- `ApiException.temporary`: 429, or a 402 whose reset is at most 15 minutes away → **not fatal**. The pipeline waits
  what the server asked and probes again; translation resumes by itself. Status **"Free service asked to wait —
  continuing shortly"** (`WAITING`).
- No network → status **"No internet — will continue by itself"** (`OFFLINE`), retried with back-off for as long as the
  user lets it run.
- Gemini Live:
  - the failure count starts again after 30 s of stable connection;
  - no network → wait (1 s doubling to 15 s), never a stop, state `offline`;
  - Google's GoAway or its time limit → a **new session** with a fresh single-use token, not resumption of the expired one;
  - resumption refused → new session at once;
  - idle close after silence → **dormant**, reopened by the first sound;
  - a connection that fails while the phone **is online** still counts: 3 in a row → Standard with a visible notice.
- **Silence stop raised from 15 minutes to 2 hours** of total silence (nothing playing at all), only to save the battery.
- **Partial wake lock** (and on Android 13 and older a Wi-Fi lock) for the length of the session; released on every end.
- **Screen locked on Android 15+:** the app tells the user exactly that ("Android stopped screen sharing when the screen
  locked …") and the notification has **Continue**. Continue opens Live Media and shows **Android's own sharing dialog
  again**; the user still confirms it. Nothing is restarted without that consent. While the floating controller is
  shown on Android 15+, it keeps the screen on, so the screen does not lock by itself during a film.
- Status is honest: `Translating`, `Listening`, `Reconnecting` (Gemini), `No internet`, `Waiting`, `Paused`, plus
  "Translation resumed" when it comes back, "Switched to Standard" (with reason), "Free allowance used up" (daily, with
  reset time), "Screen-sharing permission required" (screen locked / sharing ended), "Stopped" (by the user).
  None of the active states is shown after the session ended.
- Diagnostics: session length, number of interruptions, recoveries, longest interruption, current interruption,
  last events (`HH:mm:ss interrupted: no network | … recovered after 1 min 35 s`), Gemini new sessions / outages, and
  **why the last session ended** (kept across a restart of the app: `user`, `screen_locked`, `projection_ended`,
  `quota`, `silence`, `offline`, `unauthorized`, `capture_failed`, `system`, `error`). Reasons, times and counts only —
  never a key, a token or a word that was heard or translated.
- New install-time permission `ACCESS_NETWORK_STATE` (no dialog): needed to tell "no network" from "Gemini refused".

### Website (PWA / Windows)
- The same rules in the web engine: temporary refusals are waited out; no stop after 6 failed recordings; Gemini Live
  reconnects the same way (offline / dormant / new session). Notices: "Free service asked to wait", "No internet",
  "Gemini Live is reconnecting", "Translation resumed".
- The Android Live Media screen shows the native state (waiting, no internet, reconnecting) and never says
  "listening" while it is not.

Unchanged: Smart Dubbing and voice matching, both engines, boost / normalisation / limiter, ducking, internal capture
(never the microphone in Live Media), Windows computer sound, Bluetooth, floating controls, Khmer/English interface,
settings and saved data, application ID and signing key.

## 3. The 120-minute Gemini Live limit

The **120 minutes per day** is **this server's own safety cap** (`gemini_live.daily_minutes_cap`, default 120, in
`config.php`), not a Google limit. Google's documentation for the free tier lists per-minute token limits and the
session lengths above. It does not show a daily minute limit for this model. Those are Google's published figures,
not measured here. When the cap is reached, Live Media continues with the Standard engine and says so. **Raising it**
is the owner's decision: it is a spending safeguard, and 3.6.1 does not change it. The free tier's rate limits can
still refuse Gemini at any time; then Live Media also falls back to Standard. Nothing paid is ever used.

## 4. Device guidance (shown in the app where it applies)

- **All phones:** Android → Settings → Apps → Khmer Live → Battery → **Unrestricted** (Samsung: "Unrestricted";
  Xiaomi/HyperOS: "No restrictions" + Autostart on; OPPO/realme/OnePlus: "Allow background activity").
  Diagnostics → Device and app shows whether this is still needed.
- **Android 15 and later:** do not lock the screen during Live Media (Android ends sharing on lock). Keep the floating
  controller on: it keeps the screen on. If it ends, tap **Continue** in the notification and allow sharing again.
- Samsung One UI: also remove Khmer Live from "Sleeping apps" / "Deep sleeping apps".

## 5. Test results (all SIMULATED; run 2026-12-10 in the build container)

| Suite | Result | What it covers |
|---|---|---|
| Android JVM / Robolectric | **239 passed** (14 new) | five-minute regression: 6 minutes of per-minute refusals (429 and the older 402 form) → never a stop, resumes by itself; daily allowance still stops; Gemini: hiccups spread over a session, no network for 10 minutes, offline vs Google refusing, idle close 1008 → dormant → new session on sound, refused resumption, time limit → new session; **simulated 4-hour session** (GoAway every 10 min, drops every 37 min, a 2-minute outage, a 20-minute silence) → 0 stops; fewer than 200 of the 14 400 simulated sound frames lost (during the outage only), none repeated; continuity log; silence rule; bridge state and diagnostics |
| App (vitest) | **323 passed** (8 new) | the same Gemini cases and 4-hour simulation in the web engine, temporary refusal rules, Diagnostics rows |
| Server / PHP (vitest + php) | **143 passed** (6 new) | per-minute gate → 429 with Retry-After; provider Retry-After honoured and not re-asked; escalation capped at 10 min; Google `retryDelay` honoured, `PerDay` → 402; own daily cap → 402; web session waits out a per-minute limit |
| `tools/e2e.mjs` | 114 passed | built package and preview |
| `tools/e2e-33.mjs` | **78 passed** (1 new) | simulated Android bridge: waiting / no-internet shown and cleared |
| `tools/e2e-35.mjs` | 47 passed | |
| `tools/e2e-lang.mjs` | 20 passed | |
| Lint, debug APK | passed | APK 3.6.1 / 30601, same signing certificate |

The 5 min / 15 min / 30 min / 1 h / 2 h / 4 h durations were run **only on a simulated clock** (the 4-hour test
covers them all in one run). **No real-time run, no real API, no device.** Google's real limits (session length,
idle close, GoAway timing, free-tier refusals) are taken from Google's documentation and were not exercised.

## 6. Physical verification still owed (owner)

1. Install APK 3.6.1 over 3.6.0 (same signature; updates in place). Deploy the 3.6.1 ZIP (the server change matters).
2. Standard engine, a film on YouTube or a TV app: let it run **2 hours** without touching the phone (screen on,
   floating controller on). Expect: no stop; brief "Waiting" or "No internet" notices may appear and clear by themselves.
3. Same with the screen **off** (Android 14 and older) and with Bluetooth headphones.
4. Android 15+: lock the screen → expect the clear message and **Continue**; tap it, allow sharing, translation resumes.
5. Turn Wi-Fi off for 1 minute mid-film → "No internet", then "Translation resumed".
6. Gemini Live (only if the key is set): run 1 hour; expect reconnects to be invisible or brief, never a stop; when the
   daily cap is reached → "Switched to Standard".
7. After any stop: Diagnostics → Copy report, and send the "Why the last session ended", "Interruptions" and "Last
   events" lines. These show the real cause on the device.

Do not consider the five-minute stop fixed on Samsung (or any phone) until step 2 has passed on that phone.

## 7. Rollback

`release/rollback-3.6.0/`: `khmer-live-3.6.0.apk`, `khmer-live-3.6.0-cpanel.zip`, `android-3.6.0.json`; git commit
`02aea5a`. Android does not install a lower versionCode over a higher one: going back on a phone means uninstalling
3.6.1 first (settings and history on the phone are lost); the website can be rolled back by re-uploading the 3.6.0 ZIP
(keep `config.php`).
