# Smart Voice Manager 4.2 — design contract

This is the shared contract for the server (`server-php`), the Android app (`android/`) and the website (`app/`). The design goals are:

- The father keeps hearing natural Khmer for hours.
- Nobody has to manage keys or switch providers by hand.
- Live Media is never restarted because the voice provider changed.

## 1. Providers and default order

| # | Provider id | What | Where it runs | Male / female |
|---|---|---|---|---|
| 1 | `azure` | Azure Speech neural voices `km-KH-PisethNeural` (male) / `km-KH-SreymomNeural` (female), one or more Azure resources chosen by the server | The phone talks to Azure with a 10-minute token from `api/token.php` | Piseth / Sreymom |
| 2 | `gemini` | Gemini TTS (`gemini-3.8-flash-tts`, then `gemini-3.8-flash-lite-tts`), free tier only, **Live media only** by default | Through `api/voice.php` (the key stays on the server) | Preset chosen by the user in Compare voices, or the owner's `voice_male` / `voice_female`; Google gives no gender, so we never assign one |
| 3 | `local` | Reserved for downloadable on-device Khmer voices. **Not shipped in 4.2**: the measured candidates mispronounce too much (`docs/VOICE_QUALITY_4.2.md`) | — | — |
| 4 | `device` | The phone's own text-to-speech | On the device | One voice: matching is reported as not active |

- The user may reorder 1, 2 and 4 in Settings → Voice. The setting is `voiceOrder`: an array of provider ids, default `['azure','gemini','device']`.
- `device` is always the last resort, even when the user puts it earlier, unless they put it first on purpose.
- The server still decides what is available. `session.php` returns `tts`: the providers allowed for this session, in the server's order. The client intersects that list with `voiceOrder`.

## 2. Provider states (identical in Kotlin `core/VoiceRouter.kt` and TypeScript `app/src/core/voiceRouter.ts`)

| State | Entered when | Left when |
|---|---|---|
| `ready` | At start; after any success | — |
| `resting(until)` | Network failure (NetCause `offline` / `unreachable`), server or provider error (`server` / `provider`, 5xx). `until = max(now + 60 s, the server's Retry-After)`, at most 15 min (a shorter Retry-After never shortens the minute's rest) | `now ≥ until`: tried again at the next sentence |
| `limited(until)` | NetCause `rate_limit` (429 `rate_limited`). `until = Retry-After / resetAt`, at least 2 s, at most 15 min | `now ≥ until` |
| `exhausted(resetAt)` | NetCause `quota` (402 `free_exhausted`). `resetAt` comes from the server (next day / next month) | `now ≥ resetAt` (the app may be running across midnight or the 1st of the month) |
| `off` | NetCause `auth`, `not_approved` or `config` (e.g. Gemini not set up) | End of session (a new session asks again) |

Rules:

- Each sentence is spoken by the **first `ready` provider** in the order.
- A failed sentence tries the next provider **once** (at most one attempt per provider per sentence), so a sentence is never lost and never retried in a loop.
- No background polling. A provider in `resting`, `limited` or `exhausted` is tried again only when a later sentence finds its time has passed. That is the "automatic recovery". It costs no extra requests.
- **Switching** = the provider that spoke changed since the previous sentence. Each switch is:
  - counted (`voiceSwitches`, reported in `usage.php`);
  - logged in Diagnostics, with no text;
  - announced once with a notice: «សំឡេង Azure អស់កូតាសម្រាប់ខែនេះ — ប្រើសំឡេង Gemini» / "Azure voice used up for this month — using Gemini voice". The notice names both providers and the reason class (quota / limit / outage / not set up).
- **Gender consistency.** The sentence's voice choice (`male` / `female`, from Smart Dubbing or the fixed setting) is passed to whichever provider speaks. Each provider maps it to its own voice. The device voice cannot follow it; this is reported, never hidden.
- **Live Media is never restarted** for a voice change: capture, recognition, translation, subtitles and the session thread are untouched. Only the voice stage changes.
- Azure with several resources: a synthesis refused by Azure is classified:
  - quota → `quota`;
  - 429 without quota → `rate`;
  - 401/403 → `auth`;
  - connection or 5xx → `error`.

  It is reported to `usage.php` as `azureRefused: {res, kind}`. The token is dropped and a new one asked for with `avoid: res`; the server then picks the next resource. The `azure` provider leaves `ready` only when `token.php` itself refuses (402 / 429 / 503).

## 3. Server API (implemented and tested in `server-node/test/php-voice42.test.ts`)

- `POST api/token.php {purpose:'tts'|'stt', mode, confidential, avoid?}`
  - Success: `{token, region, expiresIn, res, resName, plan}`.
  - Refusals:
    - 402 `free_exhausted` (every free allowance used up, `resetAt`);
    - 429 `rate_limited` + Retry-After;
    - 503 `provider_unavailable` + Retry-After (`cause: provider_error`);
    - 403 `not_approved`.
- `POST api/voice.php {text (≤ 500 chars), voice:'female'|'male'|<preset>, style?: natural|calm|lively|serious|gentle, rate?: 0.8–1.3, kind:'tv'|'preview'|…, confidential?}`
  - Success: 200 `audio/L16; rate=24000` (raw PCM16LE mono) with headers `X-KL-Provider` (model) and `X-KL-Voice` (preset).
  - Refusals: JSON, as above. 503 with `cause:'config'` means not set up (→ `off`). Confidential or a kind other than Live media/preview → 403 `not_approved`.
- `GET api/session.php` adds `geminiVoice: {available, reason, models?, voices?, voiceFemale?, voiceMale?, genderSet?}`. `tts` may now contain `'gemini'`.
- `POST api/usage.php` adds:
  - `azureRes` (the `res` of the token used);
  - `azureRefused: {res, kind, use?}`;
  - `voiceChars: {azure, gemini, local, device}` (characters each provider spoke);
  - `voiceSwitches` (count).

  `gemini` characters are counted on the server as well; the client reports them for the per-provider total.
- `GET api/dashboard.php` → `voice` gains:
  - `azureResources: {resources:[{id,name,region,plan,tier,priority,enabled,quotaGroup,state,availableAt,usedChars,limitChars,remainingChars,refusedForQuota,source,resetAt,lastOkAt,lastFailAt,sharedSuspect}], allowances}`;
  - `gemini: {available, reason, models:[router rows], todayChars, todayRequests, dailyCharsCap, limitsSource}`;
  - `byProvider: {today, month}`;
  - `switches: {today, month}`;
  - `capacity: {charsPerHour, charsPerHourSource: measured|assumed, listenedHoursThisMonth, azureHoursLeft, azureHoursPerDayLeft, charsFor150Hours, charsFor180Hours, freeAzureChars}`.

## 4. Voice efficiency

- **Replay reuse.** Audio made for a sentence is kept **in memory only, for the running session**: at most 40 sentences and 8 MB (LRU), cleared when the session ends. Replaying a transcript line, or the same sentence said again, plays the kept audio without a new request.
  - The cache key is (provider, voice, rate, style, boost-independent text). Boost is applied at playback, so a boost change does not invalidate the audio.
  - Never written to disk (rule 5). Never kept for a confidential session. Azure's and Google's terms let the customer use generated audio, but we keep nothing beyond the session anyway.
- **No duplicate requests.** One request in flight per sentence. The same text queued twice in a row is spoken from the first result.
- **No voice for non-speech.** Nothing is synthesised for a sentence that is empty, only punctuation, only a music sign (♪) or bracketed noise such as "[music]" / "(applause)" — that is, text with no letters after removing those.
- The existing rules stay: `liveOutput: 'subtitles'` sends no voice request; there is no voice for skipped sentences.

## 5. Settings → Voice → Compare voices

- The same eight sample sentences for every engine (`app/src/voice/samples.ts`): everyday ×2, news ×2, film dialogue ×2, formal ×2.
- Rows: Azure male (Piseth), Azure female (Sreymom), each Gemini preset offered by the server, and the device voice. A local-voice row is shown only if a pack is installed (none in 4.2).
- Each play shows **the provider that actually spoke**, from the response (`X-KL-Voice`, the Azure voice name, "device"). If a provider is unavailable the row says why (allowance used up until …, not set up, needs internet), and no other voice is substituted.
- The user picks:
  - the voice used for "male" and for "female" for Gemini (stored as `geminiMale` / `geminiFemale`; the server only accepts presets on its list);
  - the provider order (`voiceOrder`).
- Inside the Android app, the preview is played by the app itself (bridge `previewVoice`), so it is the same voice the service will use.

## 6. What is never done

- No paid model or resource without the owner's spending mode.
- No new Azure or Google account to get more free allowance.
- No key in the app, the APK, Diagnostics or GitHub.
- No Gemini voice for confidential sessions or (by default) anything but Live media.
- No background retry loop.
- No restart of Live Media for a voice change.
- No silent switch to the microphone (unrelated to voice, but restated because the voice stage must not touch capture).
