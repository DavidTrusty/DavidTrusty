# API configuration and costs

All keys go in **`config.php` on the server** (see `INSTALL_CPANEL.txt`). The phone never receives a provider key: it receives its own signed device token, and — for Azure — an authorization token that expires after 10 minutes.

Nothing in this file was measured against live services: no API keys were available while the project was built. Prices are list prices found during research and are marked with how they were confirmed. **Check each provider's price page before relying on them**, and put the real numbers in `config.php` → `prices`.

## 1. Speech recognition + Khmer voice: Azure AI Speech (recommended)

One key covers both. Why Azure: it is the only service for which research found all three of — streaming recognition with automatic language detection, Khmer (`km-KH`) recognition for conversation mode, and dedicated Khmer neural voices (`km-KH-SreymomNeural` female, `km-KH-PisethNeural` male).

1. <https://portal.azure.com> → *Create a resource* → **Speech** → region **Southeast Asia** (closest to Cambodia) → pricing tier **Free F0** to start.
2. Open the resource → *Keys and Endpoint* → copy **KEY 1** and the **region** (e.g. `southeastasia`).
3. `config.php`: `'stt' => 'azure', 'tts' => 'azure', 'azure' => ['key' => '…', 'region' => 'southeastasia']`.

| | Free F0 tier (per month) | Standard S0 |
|---|---|---|
| Speech recognition | 5 audio hours | about $1.00 per audio hour, plus about $0.30/hour for continuous language detection (third-party sources; Microsoft's page did not load) |
| Khmer neural voice | 0.5 million characters (roughly 9 hours of speech) | about $15 per million characters (from memory, unconfirmed) |

F0 is hard-capped by Azure: when the quota is used up it stops, it never bills. **5 hours of recognition per month is about 10 minutes a day** — enough to evaluate, not enough for daily television. For daily use you will need S0 or the free transcription option below.

The app listens for these languages (Azure allows at most 10 candidates for continuous detection): French, English, Chinese, Vietnamese, Thai, Japanese, Korean, Russian, German, Spanish. In conversation mode it listens for Khmer + the partner's language only. The list is in `app/src/core/languages.ts`.

## 2. Translation: any OpenAI-compatible chat service (free tiers work)

`config.php` → `llm` is a list tried **in order**. If a service answers with an error or a rate limit before producing text, the next one is used for that sentence. This is the same idea as FreeLLMAPI (pooling several free tiers behind one endpoint), done directly in PHP.

```php
'llm' => [
    ['name' => 'first',  'base_url' => 'https://…/v1', 'api_key' => '…', 'model' => '…'],
    ['name' => 'backup', 'base_url' => 'https://…/v1', 'api_key' => '…', 'model' => '…'],
],
```

Copy `base_url` and the model name from the provider's own documentation — model names change often and none is hard-coded in this project. Candidates found in research (all unconfirmed limits; check each console):

| Service | Base URL | Notes |
|---|---|---|
| Google Gemini API (free tier) | `https://generativelanguage.googleapis.com/v1beta/openai` | Use a current *Flash* / *Flash-Lite* model. Strong Khmer. Free limits are shown in AI Studio (community reports: 5–15 requests/minute — **too low for continuous TV on its own**, fine as one of several). |
| Groq (free tier) | `https://api.groq.com/openai/v1` | Very fast open models; about 30 requests/minute. Khmer quality of small open models is the weak point — test it. |
| OpenRouter (`:free` models) | `https://openrouter.ai/api/v1` | 50 requests/day free (1,000 after a one-time credit purchase). |
| A paid fast model | provider's URL | For reference: Claude Haiku 5.5 is $0.10 / $0.50 per million tokens — about **$0.03–0.05 per hour** of translated speech. A paid key removes rate-limit pauses. |

**Rate limits matter more than price.** Continuous speech produces roughly 8–15 translation requests per minute. A free tier with 10 requests/minute will fall behind; list two or three services, or use one inexpensive paid model.

**About FreeLLMAPI** (<https://github.com/tashfeenahmed/freellmapi>): it is a self-hosted router that needs a continuously running Node.js (or Docker) process, so it **cannot run on PHP shared hosting**. If you run it somewhere else (a home PC, a small VPS), give its address as one `llm` entry: `'base_url' => 'https://your-freellmapi-host/v1'`, `'api_key' => 'freellmapi-…'`. Its `/v1/audio/transcriptions` endpoint can likewise be used for the `whisper` option below. This repository does not include or depend on it.

Optional per-provider extras: `'extra' => ['temperature' => 0.2]` is merged into the request body.

## 3. Free speech recognition alternative: `'stt' => 'whisper'`

Any OpenAI-compatible `/audio/transcriptions` endpoint (for example Groq's free Whisper tier, reported as 2,000 requests/day and 7,200 audio seconds/hour).

```php
'stt' => 'whisper',
'whisper' => ['base_url' => 'https://api.groq.com/openai/v1', 'api_key' => '…', 'model' => '…'],
```

It is not streaming: the app records until the speaker pauses (or 7 seconds pass) and sends that recording. Expect the Khmer voice **4–9 seconds** behind the speaker instead of 2–4. Language is detected per recording. Whether it recognises Khmer well enough for conversation mode is untested.

## 4. Estimated running cost

Assumes one hour of continuous speech ≈ 9,000 source words ≈ 55,000 Khmer characters ≈ 600 translation requests. **Estimates, not measurements.**

| Setup | Per hour | Per minute |
|---|---|---|
| Azure F0 + free translation tiers | $0 until the monthly free quota ends, then it stops | $0 |
| Azure S0 recognition + voice, free translation | ≈ $1.30 + $0.85 = **$2.15** | ≈ $0.036 |
| Azure S0 + paid fast model | ≈ **$2.20** | ≈ $0.037 |
| Whisper free tier + Azure voice (S0) + free translation | ≈ **$0.85** | ≈ $0.014 |
| Subtitles only (`'tts' => 'none'`), Whisper + free translation | **$0** | $0 |

Three hours of television a day on the Azure S0 setup is roughly **$190 a month**; with free Whisper recognition and the Azure voice about **$75**; with subtitles only, nothing. The voice is the part with no free alternative of comparable quality.

## 5. Spending limits and monitoring

`config.php` → `limits`: `daily_usd`, `monthly_usd`, `daily_minutes`. When one is reached the server refuses new speech tokens, translations and transcriptions until the next day/month (UTC) and the app shows a Khmer message.

- Translation and Whisper usage is counted on the server.
- Azure recognition seconds and voice characters are reported by the app (it talks to Azure directly), so that part of the estimate depends on the app's own reports. For a guarantee use the F0 tier, or set a budget alert in the Azure portal (*Cost Management → Budgets*).
- `api/check.php` shows today's and this month's estimate. Raw counters: `data/usage.json` (counters only — never audio or text).

## 6. Not selected, and why

| Option | Finding |
|---|---|
| OpenAI `gpt-realtime-translate` (speech-to-speech) | Khmer is **not** an output language (13 languages; confirmed in OpenAI's cookbook). |
| Google Gemini Live Translate (speech-to-speech, preview) | Lists Khmer; the only single-model candidate. Preview, price unconfirmed, no custom terminology. Worth a future prototype — it would replace all three stages. |
| Soniox streaming recognition | Cheapest streaming recogniser (~$0.12/h) but appears not to recognise Khmer. An adapter exists in `server-node` (unverified against the live service). |
| ElevenLabs / OpenAI voices | Khmer not officially supported. |
| Google Cloud TTS (classic / Chirp 3 HD) | No Khmer voice found. Gemini TTS lists Khmer (unconfirmed, preview). |
| Browser built-in recognition / voices (Web Speech API) | Free, but no language detection, cannot share the microphone with the app's own capture, stops every minute on Android, and iPhones have no Khmer voice. |
