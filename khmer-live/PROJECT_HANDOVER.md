# Khmer Live — project handover

Version 0.2.0 · 2 December 2026

## What it is

A PWA that translates live foreign speech into spoken and written Khmer, for an older user who finds general translation apps too complicated. Guiding rule: **open → press Start → listen in Khmer.** Hosted on the owner's existing GoDaddy cPanel PHP hosting.

## Owner's standing requirements (do not lose these)

1. **Cost:** minimise recurring cost; target **$0 a month** for personal television use. No VPS, no Docker, no computer left on. Hosting is the existing GoDaddy cPanel (PHP 8.3, HTTPS).
2. **Free API architecture:** a FreeLLMAPI-style provider-switching system implemented in PHP (FreeLLMAPI itself needs a persistent Node process and cannot be used). Use free tiers — Groq, Google Gemini, OpenRouter, others that handle Khmer and permit the use; Cerebras no longer has a usable free tier. Switch automatically between providers when an allowance is exhausted, **within their terms** (one account per provider).
3. **Recognition:** Groq Whisper is the primary free option; keep optimising recording length, silence detection, request frequency and delay; Azure streaming stays as the optional premium mode.
4. **Voice:** free Khmer voice options in order — Azure free plan, the device's own Khmer voice, subtitles only. Keep evaluating open-source / on-device Khmer voices.
5. **Spending protection:** three modes — FREE (default: never incur paid charges), AUTOMATIC (best available within the approved budget), PREMIUM (speed and accuracy with explicitly authorised paid services). When free allowances are exhausted, say so clearly **in Khmer**. **Never switch to a paid service without the owner's permission.**
6. **Usage dashboard** in Settings: remaining daily recognition allowance, remaining monthly voice allowance, available translation providers, estimated remaining translation minutes, daily and monthly usage, reset dates — distinguishing estimates from provider-reported figures.
7. **Device compatibility:** a test mode for iPhone + AirPods, Samsung phones + Bluetooth headphones, Samsung tablets, iPad. Keep investigating microphone routing. **Never claim hardware compatibility without a real device test.**
8. **Privacy:** confidential government meeting audio and transcripts must not go to unapproved free providers; public television translation is kept separate from confidential meeting translation. All permanent credentials stay on the PHP backend.
9. **Do not deploy** to the owner's websites; deliver the cPanel ZIP and an interactive preview. Keep the PWA interface, the PHP architecture and all earlier features.
10. The product rule: **open → press Start → listen in Khmer**, usable by an older person without instruction.

## Current state

| Part | State |
|---|---|
| App UI (Khmer/English, dark/light, phone/tablet, 3 modes, settings, transcript, full-screen subtitles) | Complete; exercised in headless Chromium |
| Translation engine (`app/src/core`) | Complete; 40 tests with scripted providers |
| Free-tier operation: PHP provider router, spending modes, usage dashboard, confidential handling | Complete; tested against fake providers only |
| Free recognition (Whisper-style) and voice fallback chain | Complete; never run against Groq, never run on a phone with a Khmer voice |
| Device test page | Complete; exercised in headless Chromium only |
| PHP backend (`server-php`) | Complete; 18 tests against real PHP with fake upstreams |
| PWA install (manifest, icons, launch images, service worker, wake lock) | Complete; checked in Chromium only |
| Azure recognition / voice in the browser | Written; verified only up to "opens the right WebSocket with a server-issued token" |
| Real services, real phones, real headphones | **Never tested.** No API keys or devices were available |
| Native app (`AudioIO.native.ts`, `server-node` relay) | Written, type-checks, never built |

See `docs/TESTING_REPORT.md` for the detail and the first real-test checklist.

## Architecture

```
app/src/
  core/            platform-neutral engine (runs in browser and Node)
    protocol.ts      messages between screen and engine (ClientMsg / ServerMsg / AudioHeader)
    session.ts       one listening session: recognition → segmenter → translation → voice → ordered audio
    segmenter.ts     cuts stable sentence/clause units out of partial recognition results
    prompt.ts        the interpreter prompt (ported 1:1 to server-php/api/_prompt.php)
    khmerNumbers.ts  digits → Khmer words for the voice
    languages.ts     source languages, Azure locales and voices
    providers/       types, azure-stt, azure-tts (SDK injected), mock (SIMULATED)
  engine/
    TranslatorClient.ts  UI-facing state machine: start/stop/pause, voice gate, reconnect, replay
    link.ts              Link interface + WebSocket link (Node relay)
    localLink.ts         engine in the app, backed by the PHP API  ← the PWA uses this
    phpProviders.ts      Api, PhpTranslator, WhisperHttpStt (recording-based recognition), PhpMeter, Azure token cache
    deviceVoice.ts       the phone's own voice (Web Speech) and FallbackTts (cloud voice → device voice → none)
    dashboard.ts         Usage page data (and example data for the preview)
    sdkLoader.ts         loads vendor/speech-sdk.js on demand
  audio/               AudioIO.web.ts (PWA), AudioIO.native.ts (future), pcm.ts (gate, resampler)
  screens/, ui/        Home, Settings, Usage, DeviceTest, Transcript, Fullscreen; kit, BigButton, Waveform, Subtitles
  store.ts, i18n.ts, theme.ts, wakeLock.ts, exporter.ts
app/pwa/             manifest, service worker template, head/body snippets, icons, launch images
server-php/api/      auth, session, token, translate, transcribe, usage, dashboard, ping, health, check, _lib, _router, _prompt
server-node/         optional relay (Fastify + ws) running core/session.ts; all engine + PHP tests
tools/               build-pwa.mjs, e2e.mjs, make-icons.mjs
```

### Data flow (PWA, FREE mode — the default)

1. Start → `GET api/session.php?mode=…&confidential=…`. The **server** decides the engines for this session from its `spending_mode` ceiling, the requested mode, whether the session is confidential, and what allowance is left: recognition (`whisper` or `azure`), translation, and the permitted voice engines in order.
2. Microphone → 100 ms PCM frames → own gain → voice gate (silence is not sent) → `Session.onAudio`.
3. `WhisperHttpStt` cuts recordings (pause, or pace limit) → `POST api/transcribe.php` → router picks a free Whisper provider → text + language. One recording = one recognition result.
4. `Session` translates each recording in one request (`wholeFinals`): `POST api/translate.php` → PHP builds the prompt → router picks a translation provider → Khmer text streamed back.
5. Subtitle updates; the sentence goes to the first available voice: Azure (token from `api/token.php?purpose=tts`, refused when the free monthly characters are used) → device voice → none. A change is announced.
6. Every 20 s the app reports listening time and its Azure use to `api/usage.php`.
7. `api/dashboard.php` serves the Usage page from the router's state.

Premium path (`azure.recognition` + mode `premium`, or no Whisper provider): the Azure Speech SDK streams from the browser with a token from `api/token.php?purpose=stt`, and the segmenter cuts units from partial results.

### The router (`server-php/api/_router.php`)

- State in `data/router.json` (one locked file): per provider — today's requests / tokens / audio seconds (day boundary in the provider's own reset time zone), a 60-second window, `cooldown` time, strikes, last latency, and the last **reported** rate-limit headers; per day and month — listening seconds, request counts, Azure use, paid dollars.
- `kl_candidates(kind, mode, confidential)` → ordered providers usable now. FREE: free tier only. AUTOMATIC: free then paid (if budget allows). PREMIUM: paid then free. Confidential: only `confidential_ok`.
- `kl_record()` after every call: success resets strikes; 429/402 → hold for `retry-after`, else 1 min / 5 min / 30 min, then until the daily reset; 401/403 → "bad key" for an hour; 5xx/timeouts → 30 s.
- Empty candidate list → `free_exhausted` (with `resetAt`), `limit_reached` (budget), `not_approved` (confidential) — the app shows each in Khmer and stops. **There is no code path from FREE to a paid provider.**
- Azure is handled alongside: plan F0 = free tier with a monthly allowance counted from the phones' reports (stopping at 97 %), S0 = paid.

### Key decisions

| Decision | Why |
|---|---|
| Browser talks to Azure directly with server-issued tokens | Shared PHP hosting cannot hold streaming connections; also removes a network hop. Microsoft's documented pattern for web apps. |
| Cascade (recognition → LLM → voice) rather than one speech-to-speech model | The only speech-to-speech model listing Khmer is a preview; the cascade allows formal/everyday register, terminology, subtitles and provider choice. |
| Translation from stable partial results | Presenters speak 20–30 s without pausing; waiting for final results would make the voice hopelessly late. |
| Prompt built on the server | The endpoint cannot be used as a general chatbot; terminology (glossary) lives with the keys. |
| Provider router in PHP | Free tiers rate-limit; this gives FreeLLMAPI-style pooling without a Node process. |
| Server decides engines and spending per session; the phone can only ask for less | Spending protection cannot be bypassed from a phone. |
| FREE is the default everywhere; paid needs both a `paid` provider and a raised `spending_mode` | The owner's explicit authorisation is a deliberate edit of `config.php`. |
| Meeting mode confidential by default; providers opt in with `confidential_ok` | Free tiers may use data for training; safe unless the owner says otherwise. |
| One translation request per recording in free mode | Free allowances count requests. |
| All browser audio processing off + own gain | Keeps Android out of call mode (Bluetooth quality) and keeps a distant TV audible. Unverified on devices. |
| Khmer-as-source is ignored in TV/meeting mode | A routing-independent guarantee that the app never translates its own voice. |
| No database, JSON files with locks | Nothing to set up, nothing shared with the owner's other sites. |
| React Native + Expo web export as the PWA | One codebase for the PWA today and a native app later. |
| Raw PCM both ways by default | Simplest and lowest delay; costs mobile data (≈115 MB/h up). "Save mobile data" switches the voice to MP3. |

### Security and privacy

- Provider keys exist only in `config.php` on the server (blocked by `.htaccess`, and PHP source is never served).
- Access code → HMAC-signed device token (`data/secret.json` holds the generated secret). Removing a code from `config.php` invalidates its tokens. Wrong codes are rate-limited (8 per 5 minutes per address).
- HTTPS enforced by `.htaccess` and by the API.
- Stored on the server: usage counters, rate-limit timestamps keyed by a hash of the address, the signing secret. **No audio, no text.**
- Stored on the phone: settings, device token, and — only if the user turns it on — text history.
- The speech provider and the translation provider receive the audio/text; their retention policies apply. For confidential meetings check those policies (Azure does not store real-time audio by default).

## Known limitations

- iPhone PWA: no phone-microphone + AirPods combination; no operation with the screen locked (`docs/BROWSER_LIMITS.md`).
- Azure continuous language detection: 10 candidate languages, and it cannot switch language inside one sentence.
- Verb-final languages (Japanese, Korean, German) are translated sentence by sentence, so they lag more.
- Azure use is self-reported by the app; the hard guarantee is Azure's F0 plan itself (it cannot bill).
- Free limits in `config.sample.php` are from public sources of 2 December 2026 and unverified; one source says Groq's free tier shrinks on 14 December 2026.
- The natural Khmer voice is free for about 9 hours a month only; beyond that the device voice (Android) or subtitles (iPhone, which has no Khmer voice).
- Whisper recognises *Khmer* speech poorly, so conversation mode needs Azure recognition.
- Gemini's terms describe the API as not for consumer use; the owner decides whether to use it.
- Free recognition is not streaming: estimated 2.5–10.5 s delay depending on pace (unmeasured).
- Uplink audio is uncompressed.
- `.htaccess` behaviour on the real host is assumed, not verified.

## Next steps, in order

1. Owner: get the Groq and Gemini keys (no card), install, run `check.php`.
2. Device test page on each phone/headphone combination → reports back → update `BROWSER_LIMITS.md` and `TESTING_REPORT.md` with real results; fix what they show (Android "Speakerphone" selection, iPhone audio session).
3. First real sessions: measure delay per pace, check the Usage page against the providers' consoles, correct limits and model names in `config.sample.php`.
4. Native-speaker review of translation quality per provider; order the `llm` list by Khmer quality; tune the prompt (both copies) and glossary.
5. Decide on the voice: Azure free allowance + device voice, or authorise the paid Azure plan.
6. Decide on the native app from the iPhone + headphone results (`docs/NATIVE_APP.md`).
7. Candidates: Cloudflare Whisper adapter (more free recognition), Gemini Live Translate prototype, on-device Khmer voice (licence and speed permitting), compressed uplink.

## Commands

See `README.md`. In short: `npm run setup`, `npm run build`, `npm run build:preview`, `npm run preview`, `npm test`, `npm run e2e`.
