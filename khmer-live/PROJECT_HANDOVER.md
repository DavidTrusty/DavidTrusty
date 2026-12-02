# Khmer Live — project handover

Version 0.1.0 · 2 December 2026

## What it is

A PWA that translates live foreign speech into spoken and written Khmer, for an older user who finds general translation apps too complicated. Guiding rule: **open → press Start → listen in Khmer.** Hosted on the owner's existing GoDaddy cPanel PHP hosting.

## Current state

| Part | State |
|---|---|
| App UI (Khmer/English, dark/light, phone/tablet, 3 modes, settings, transcript, full-screen subtitles) | Complete; exercised in headless Chromium |
| Translation engine (`app/src/core`) | Complete; 38 tests with scripted providers |
| PHP backend (`server-php`) | Complete; 12 tests against real PHP with fake upstreams |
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
    phpProviders.ts      Api, PhpTranslator, WhisperHttpStt, PhpMeter, Azure token cache
    sdkLoader.ts         loads vendor/speech-sdk.js on demand
  audio/               AudioIO.web.ts (PWA), AudioIO.native.ts (future), pcm.ts (gate, resampler)
  screens/, ui/        Home, Settings, Transcript, Fullscreen; kit, BigButton, Waveform, Subtitles
  store.ts, i18n.ts, theme.ts, wakeLock.ts, exporter.ts
app/pwa/             manifest, service worker template, head/body snippets, icons, launch images
server-php/api/      auth, session, token, translate, transcribe, usage, ping, health, check, _lib, _prompt
server-node/         optional relay (Fastify + ws) running core/session.ts; all engine + PHP tests
tools/               build-pwa.mjs, e2e.mjs, make-icons.mjs
```

### Data flow (PWA)

1. Start → `GET api/session.php` (device token) → which engines, Azure region, voices.
2. Microphone → 100 ms PCM frames → voice gate (silence is not sent) → `Session.onAudio`.
3. Azure Speech SDK in the browser, authorised by `POST api/token.php` (10-minute token, refreshed every 8) → partial and final text with the detected language.
4. Segmenter emits a unit as soon as a sentence (or a long clause) has stopped changing.
5. `POST api/translate.php` with the unit, the mode and the last six sentence pairs → PHP builds the prompt, calls the configured services in order, streams Khmer text back.
6. Subtitle updates as text arrives; the finished sentence goes to the Azure Khmer voice; audio chunks are played in sentence order.
7. Every 20 s the app reports recognition seconds and voice characters to `api/usage.php`; the server answers with the limit status.

### Key decisions

| Decision | Why |
|---|---|
| Browser talks to Azure directly with server-issued tokens | Shared PHP hosting cannot hold streaming connections; also removes a network hop. Microsoft's documented pattern for web apps. |
| Cascade (recognition → LLM → voice) rather than one speech-to-speech model | The only speech-to-speech model listing Khmer is a preview; the cascade allows formal/everyday register, terminology, subtitles and provider choice. |
| Translation from stable partial results | Presenters speak 20–30 s without pausing; waiting for final results would make the voice hopelessly late. |
| Prompt built on the server | The endpoint cannot be used as a general chatbot; terminology (glossary) lives with the keys. |
| Provider list with failover in PHP | Free tiers rate-limit; this gives FreeLLMAPI-style pooling without a Node process. |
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
- Usage of Azure is self-reported by the app; hard guarantees come from Azure's F0 tier or an Azure budget.
- The `whisper` engine is not streaming (4–9 s delay) and its Khmer recognition is untested.
- Uplink audio is uncompressed.
- `.htaccess` behaviour on the real host is assumed, not verified.

## Next steps, in order

1. Real keys → `check.php` → the 30-minute checklist in `docs/TESTING_REPORT.md`. Fix what the first real run shows.
2. Native-speaker review of translation and voice; choose the translation model; tune `prompt.ts` (and `_prompt.php` — a test enforces they match) and the glossary.
3. Measure delay and cost per hour; adjust `DEFAULT_SEGMENTER` (`stableMs`, `maxTokens`) for the latency/accuracy balance.
4. Decide on the native app from the iPhone + headphone results (`docs/NATIVE_APP.md`).
5. Later candidates: Gemini Live Translate prototype; Opus uplink; per-device usage; speaker labels in meeting mode.

## Commands

See `README.md`. In short: `npm run setup`, `npm run build`, `npm run preview`, `npm test`, `npm run e2e`.
