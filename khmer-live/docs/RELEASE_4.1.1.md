# Khmer Live 4.1.1 — connection, the false "No internet", and continuous Live Media

Status: **built and tested automatically with scripted servers, fake networks and a fake clock; NOT deployed; NOT tested on any real phone, emulator or real provider.** No production fix is claimed: only the owner's phone (`docs/ACCEPTANCE_CHECKLIST_4.1.1.md`) can show that the reported problem is gone. Deployment happens only after the owner's explicit approval, through the separate deployment chat.

Reported: "No internet" about six seconds into a Standard-engine Live Media session while the device was online; Live Media sometimes stops or disconnects by itself.

## 1. Root causes found (in the code, not guessed from symptoms)

The production server and the owner's phone were not available to this work (no cPanel access, no device), so the exact failure behind the owner's six-second message cannot be named with certainty. The code shows that **every** plausible failure at that moment produced the same false message. These were the causes:

| # | Where | What was wrong | Effect the owner saw |
|---|---|---|---|
| 1 | Android `core/Pipeline.kt` (`sttLoop` → `wentOffline`) | **Every failed recognition request that was not a stop was reported as "offline"**: a provider's HTTP 500, a 502 `stt_failed` from the server, a 503, a timeout, a DNS hiccup, or a PHP warning printed before the JSON ("the server did not answer with JSON"). The first recordings are sent 3–6 s after Start, so any of these failed right then and showed "No internet". | **"No internet" ~6 s after Start while online.** |
| 2 | Android `TranslateService.runSession` + `core/IdlePolicy.offlineBudgetMs` | If `session.php` failed at Start for **any** reason (server 5xx, a provider cooling down, a slow host), the app retried for 5 minutes, then **ended the session** with "No internet connection for 5 minutes". | Live Media stopping by itself, blamed on the internet. |
| 3 | Server `api/session.php` | When the recogniser was only cooling down for ~30 s after one provider error (`kl_record` puts a provider on a 30 s cool-down after a 5xx/timeout), Start/restart answered **402 `free_exhausted`** ("free allowance used up") instead of "busy for a moment". The app took that as the daily allowance and **stopped**. | Stops with a false "free allowance used up". |
| 4 | Server `api/_router.php` `kl_candidates` | A provider in a 1-hour **bad-key** cool-down (the provider answered 401/403), or any cool-down longer than 15 minutes, made the whole answer 402 `free_exhausted` even though no allowance was used. A cool-down after a provider **error** was reported as a per-minute **rate limit**. | False "allowance used up" stops; wrong "free service asked to wait" messages. |
| 5 | Android `ApiException.fatal` | `provider_unavailable` (a provider outage) always **ended the session**, even when it would pass in seconds. | Stops during short provider outages. |
| 6 | Android `IdlePolicy.quietStopMs` | Two hours of silence **ended** the session (a long pause in a film). | Stops after long pauses. |
| 7 | Android `core/Voice.kt` `VoiceChain` | Three sentences that failed during a network outage **retired the natural Khmer voice for the rest of the session**; it never came back after the network did. | The voice changed to the phone's voice for hours after a short outage. |
| 8 | Android `core/GeminiLive.kt` | A token request that got no answer was always "offline", even with a working network; a 429 for the token counted as one of three failures, so the engine fell back to Standard after a few per-minute limits. | Wrong "No internet" in Gemini Live; needless fall-backs. |
| 9 | Website `engine/TranslatorClient.ts` / `localLink.ts` | Before the first connection, 4 failures of **any** kind gave "server not found" (wrong address); after ~2½ minutes of reconnecting, Live media paused. Recognition failures had no cause. | Wrong messages; pauses during longer outages. |

There was no hidden inactivity or 5-minute timer left beyond #2 and #6. The wake lock (12 h timeout) is now renewed every hour.

## 2. What changed

### 2.1 One honest classification (Android `core/NetCause.kt` = website `app/src/core/netCause.ts`)

Each failure gets one cause. Only the last four end a session.

| Cause | Meaning | Shown (km / en) |
|---|---|---|
| `offline` | **Proved**: Android reports no validated network **and** the server's `ping.php` did not answer (website: the browser says offline) | គ្មានអ៊ីនធឺណិត — នឹងបន្តដោយខ្លួនឯង / No internet — will continue by itself |
| `unreachable` | The network is there but the Khmer Live server was not reached (DNS, refused, timeout, TLS) | មិនអាចភ្ជាប់ម៉ាស៊ីនមេ — នឹងបន្តដោយខ្លួនឯង / Cannot reach the server — will continue by itself |
| `server` | The server answered badly (5xx, not JSON, a cut stream) | សេវាបកប្រែមានបញ្ហាបន្តិច … / Translation service is having trouble … |
| `provider` | The free recognition/translation service failed or is cooling down after an error | (same as server) |
| `rate_limit` | A free service's per-minute limit | Free service asked to wait — continuing shortly |
| `quota` · `auth` · `not_approved` · `config` | Allowance used up for the day · signed out / code removed · not approved · not set up | Stop, with their own message |

"Verified reachability" (`Reachability`): Android's own VALIDATED flag plus a GET of the public `ping.php` with 5–7 s timeouts, **at most once per 10 s** and only for a request that got no HTTP answer. No third-party host is contacted. A network that Android did not validate but that reaches the server is never called offline.

### 2.2 Continuous Live Media (Android)

- **No start time limit.** `session.php` failures are retried with back-off 1 → 30 s (or the server's Retry-After, ≤ 15 min), shown with their real cause, until the user stops.
- **No silence stop.** After 15 minutes of silence the wake lock is given back ("low-power waiting"); it is taken again the moment sound returns. The capture, the transcript and every setting stay as they are.
- **Network changes** (Wi-Fi ↔ mobile, lost, back) are watched with Android's default-network callback while a session runs. An interruption is retried **at once** instead of waiting out its back-off.
- **Retry-After** is honoured from the header **or** the body (some hosts drop the header).
- **No stale audio.** As before, recordings made during an interruption are not queued; the first recording after recovery is the current dialogue. Nothing is sent twice, and no capture or engine is started twice (one session thread, one capture thread, one retry timer).
- **`provider_unavailable` with a time** → wait; without one (not configured) → stop as before.
- **Natural voice.** A network failure or 5xx rests the Azure voice for one minute (the phone's voice speaks meanwhile); a real refusal (402/401/403) still retires it with a notice.
- **Gemini Live.** No answer from our server → `unreachable` (or `offline` only without a network), waited out and not counted as a Gemini failure; a token 429 waits as asked. GoAway and session renewal are unchanged (3.6.1).
- **Sign-in.** `session.php` returns `renewToken` when the device token expires within 30 days; the phone stores it in the Keystore-encrypted store. A token that is really invalid (code removed, device revoked) still stops with "sign in again", never "no internet".
- **Capture consent.** Unchanged and never bypassed: when Android ends MediaProjection (stop-sharing chip, Android 15+ screen lock) the app says so and offers **Continue**, which opens Android's own dialog. It never switches to the microphone.
- **New states.** `UNREACHABLE` and `SERVICE`, published to the bridge as `unreachable` / `service` with the time of the next try. They use the existing amber "reconnecting" look (no redesign).

### 2.3 Server (`server-php/api`)

- **`kl_candidates` says why nothing can serve** (`kl_block_class`). `kl_record` now remembers why a provider is cooling down (`coolWhy`: `limit`, `error`, `key`). Each blocked service is one of three things:
  - *quota*: the daily allowance is really gone;
  - *brief*: a per-minute limit or a short refusal of 15 minutes or less;
  - *fault*: a 5xx or timeout, or the provider refused our key.
- The answer follows from that:
  - `exhausted` (402 `free_exhausted`) only when **every** blocked service is out of quota;
  - `busy` (429 `rate_limited`, `cause: rate_limit`, Retry-After) for brief limits;
  - **new** `unavailable` (503 `provider_unavailable`, `cause: provider_error`, `resetAt` + Retry-After ≤ 15 min) for faults.
- **`session.php`** passes `busy` / `unavailable` / `budget` on instead of turning them into 402 (root cause 3). It also returns `renewToken` (same payload, fresh expiry) when a verified device token expires within 30 days. The token is never logged.
- **`transcribe.php`**: when every recogniser failed just now, the 502 `stt_failed` carries `cause: provider_error` and `Retry-After: 5`.
- `translate.php`, `text.php`, `assistant.php`, `summarize.php` and `vision.php` mark provider failures with `cause: provider_error`. `kl_fail` accepts extra fields.
- No new endpoint, provider, model, configuration key or database change. `ping.php` is unchanged and still public.

### 2.4 Website

- **`core/netCause.ts`**: the same classification as Android (`classifyApi`, `isStop`, `askedWaitMs`), shared by `phpProviders.ts`, `localLink.ts`, `geminiLink.ts`, `live/session.ts` and the text/camera/voice tools.
- **`TranslatorClient`** says why an interruption happened:
  - "No internet" only when `navigator.onLine === false`;
  - otherwise *cannot reach the server*, *server trouble* or *the free service is not answering*, with the time of the next try when the server gave one.
  - Each notice stays until the recovery notice replaces it, and disappears when the session ends.
- **Live media (tv mode) never pauses by itself.** Back-off is 0.5 s → 30 s, and the server's Retry-After is honoured. The browser's `online` event or the page becoming visible again retries at once. There is one retry timer and one `connect()` at a time, so nothing runs twice.
- Microphone sessions (interpreter, meeting, conversation) keep their ~2½-minute bound, then wait for Resume. The transcript is kept.
- Before the first connection, only an address that is not a Khmer Live server (404, or a page that is not JSON) gives "server not found". A provider error, a 429 or a short outage is waited out (root cause 9).
- The engine reports recognition interruptions inside a working connection with their cause, and `resumed` when they end.
- **Inside the Android app**, the Live media page (`NativeMedia`, `ui/liveState.ts`) shows the native states `unreachable` / `service` / `waiting` with the time of the next try, using the existing amber look.
- **Sign-in renewal:** `useApp` stores `renewToken` (`onRenewToken`).

### 2.5 Diagnostics → Connection and continuity

A new section in Diagnostics (website and app; `engine/connDiag.ts`, `engine/netLog.ts`, Android `OutageLog` + `BridgeJson.diagnostics`) shows:

- versions: website, APK version and code, bridge;
- network: the browser's online flag; Android's network type, validated and metered flags;
- whether the Khmer Live server was reached, the last `ping.php` time and when it was checked;
- the session: providers in use, the last successful translation, the last error (cause, HTTP status, code), and counts of reconnect attempts, interruptions and recoveries;
- the Android service: foreground service running, capture consent held, low-power waiting;
- battery facts: optimisation exemption, Power Saver, background restriction, standby bucket;
- **the interruption log**: when, cause, how long. It is kept across restarts: website `kl_netlog` and Android `OutageLog`, at most 40 entries each.

**Copy** and **Share** produce the same text report. The report contains only causes, statuses, error codes, service names, times and counts. **Never** a token, access code, URL, key, transcript or translation:

- the Android log stores no text and strips URLs and long strings;
- the website keeps only known technical words in event details (`safe`) and turns every other word into "…".

Tests check this with planted secrets.

## 3. Android background reliability (audit)

- **Foreground service:** type `mediaProjection` (+ `microphone` when allowed), started only after Android's consent dialog (Android 14+ rule). `START_NOT_STICKY`: a process killed by the system cannot reuse the consent, so it is not silently restarted. The notification shows the real state, including the new causes.
- **Wake lock:** partial, for the session only, renewed hourly. Released in low-power waiting and at the end, whatever the reason. Wi-Fi lock only below Android 14, where it still has an effect.
- **WebView bridge:** read-only diagnostics plus the same commands as before; bridge version 8 unchanged. The new fields are additive, so an older website ignores them and the 4.1.1 website handles an older APK.
- **Battery:** Diagnostics now shows what Android reports: battery-optimisation exemption, Power Saver, background restriction and app standby bucket. "Open battery settings" opens Android's own page; nothing is changed automatically. No new permission: the APK has the same 14 permissions as 4.1.0, verified with `aapt`.
- **Manufacturers:** nothing is gated or special-cased by maker (rule 22). Samsung, Xiaomi/Redmi/POCO, OPPO/realme/OnePlus and vivo add their own background limits on top of Android's. Their effect on 4.1.1 is **unknown until tested** on those phones; the report's battery facts are there to show it.

## 4. Free providers

No provider, model or tier was added or changed; nothing paid can be selected (rule 9). A temporary refusal still cools a provider down for seconds to minutes, as the provider asked; the whole day only when the provider **says** the daily quota is gone. When all free services are briefly unavailable, the session stays open and says when it will try again. Keys stay on the server; the confidential-session rules are unchanged.

## 5. Delivery

| File | What |
|---|---|
| `release/khmer-live-android-debug.apk` | 4.1.1 / versionCode 41001, application ID `com.chandyhack.khmerlive`, signing certificate SHA-256 `05d3eef2…b0b2c30c` (unchanged), same 14 permissions; sha256 `842ebb8b89f22765c3dab8822a2a5583969d1418c8c4e931bd8cacb22cefd437`, 34 494 068 bytes |
| `release/android-4.1.1.json` | update manifest (upload as `updates/android.json` with the APK named `khmer-live-4.1.1.apk`) |
| `release/khmer-live-cpanel.zip` | website + PHP backend 4.1.1 (`config.php` never included) |
| `release/preview/` | simulated browser preview |

Deploy the ZIP **before or together with** the APK. A 4.1.0 APK works with the 4.1.1 server: it benefits from fix 3 (a brief cool-down at Start is now a 429 it waits out), but it still stops on the new 503 `provider_unavailable` (fix 4), only with a truer message. The 4.1.1 APK works with a 4.1.0 server but still meets the false "allowance used up" stops of fixes 3–4 until the server is updated.

## 6. Tests (automated, simulated, fake — nothing real)

| Kind | Result |
|---|---|
| Automated, JVM/Robolectric (Android) | **320 passed, 0 failures** (16 new; 17 preview renders skipped by default), lint 0 errors, debug APK assembled. New `Connectivity411Test`: the six-second regression (a 500, a 502 `stt_failed`, a timeout and a non-JSON answer while online → never "offline"), a proved offline, ping rate-limit, Retry-After from header/body, Wi-Fi drop and return (retry at once), cause changes, **4 simulated hours** of repeated interruptions with no stop, no give-up at start, OutageLog persistence and secret stripping, VoiceChain rest, 401 still stops. Updated on purpose (old behaviour was the bug): `PolicyUnitsTest`, `Continuity361Test`, `GeminiLiveTest`, `VoiceChainTest`, `BridgeJsonTest`. |
| Automated (app, TypeScript) | **398 passed** (25 new: `netCause`, `connDiag` incl. planted secrets, `continuity411`: Live media never pauses, Retry-After, online/visibility retry, one retry timer only), `tsc` clean |
| Automated, real `php` with fake providers | **157 passed** (8 new `php-continuity411`: a 5xx cool-down → 503 `provider_unavailable` + Retry-After, never 402; a refused key → 503; a per-minute block → 429; a real daily quota → still 402; `transcribe.php` cause; `renewToken`). Note: on this 4-CPU build machine single runs sometimes hit a 5-second test timeout or "php did not start" under load; the **4.1.0 code shows the same** (measured in the same session), and serial runs pass. Not a 4.1.1 regression; tests were not weakened. |
| Automated browser, SIMULATED engines / bridges, FAKE devices and services | `e2e.mjs` 115, `e2e-33.mjs` 79, `e2e-35.mjs` 47, `e2e-lang.mjs` 20, `e2e-37.mjs` 25, `e2e-38.mjs` 36, `e2e-39.mjs` 41, `e2e-40.mjs` 32, `e2e-41.mjs` 66 — all against the final build, no failure |
| APK checks | `aapt`: versionCode 41001, versionName 4.1.1, same application ID, the same 14 permissions as 4.1.0; `apksigner`: same certificate |
| Real services | **none** |
| Physical devices / emulator | **none** |

**Not done:** no real Android phone or emulator (none is available in this environment), no real provider, no real network change, no 2–4-hour real session, no battery measurement. "30-minute / 2-hour / 4-hour" sessions and "Android background" were reproduced only as scripted, fake-clock simulations of the app's own logic, so they say nothing about how a particular phone's battery manager behaves.

## 7. Rollback to 4.1.0

`release/rollback-4.1.0/`: `khmer-live-4.1.0-cpanel.zip`, `android-4.1.0.json` and (local, not in git) `khmer-live-4.1.0.apk` (sha256 `3984f75d…43cf5`, also in commit `b7040b3`). Website: upload the 4.1.0 ZIP over the folder (`config.php` and `data/` are kept). Android cannot downgrade in place: to go back, uninstall and install the 4.1.0 APK (settings on the phone are lost; the Library can be restored from sync if it was on). Code: `git checkout b7040b3 -- khmer-live`.

## 8. Limitations (honest)

- The exact production failure behind the owner's report is unknown; the fix removes **every** path that could produce a false "No internet" or a false stop, and the new report will name the real one on the next occurrence.
- `offline` depends on Android's VALIDATED flag and our `ping.php`. A captive portal (hotel Wi-Fi login) answers neither, so it shows as "No internet", which is fair.
- Low-power waiting relies on the playing app keeping the processor awake while it plays (media apps do). It was not measured on a phone.
- Manufacturer battery managers can still stop a foreground service. That is outside the app's control; Diagnostics shows the restriction.
