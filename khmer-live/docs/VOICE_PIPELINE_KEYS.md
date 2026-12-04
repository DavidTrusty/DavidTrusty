# Which keys a real voice translation needs (3.1, 4 December 2026)

**Short answer: Groq + Gemini alone do not make a complete voice translator for Khmer.** They cover *foreign speech → Khmer text*. For **Khmer speech recognition** (needed for two-way conversation and Khmer → foreign) and for a **natural Khmer voice on every phone**, you also need an **Azure AI Speech key on the free F0 plan**.

How this was checked: on 4 December 2026 the providers' official pages were read directly (the earlier search-extract facts are now confirmed): console.groq.com/docs/rate-limits and /docs/speech-to-text; ai.google.dev/gemini-api/docs/rate-limits, /pricing, /terms and /available-regions; azure.microsoft.com/pricing/details/cognitive-services/speech-services; learn.microsoft.com/azure/ai-services/speech-service/language-support and speech-services-quotas-and-limits. Facts marked [S] are from those pages. Nothing here was run with a real key. The owner's step-by-step key guide is `GO_LIVE.md` Part 3.

Verified details that matter for real use:
- **Groq** (free plan, no card): per Whisper model 20 requests/min, 2,000/day, 28,800 audio-seconds/day; every request counts at least 10 s.
- **Gemini** (free tier, no billing linked): Google no longer publishes fixed free numbers. The project's own limits are at aistudio.google.com/rate-limit; copy them into `config.php`. Free-tier input may be used to improve Google's products and read by humans, so it is never used for confidential sessions. The terms describe the API as for professional or business use, not consumer use, and require users to be 18+: the owner's decision. Cambodia is an available region.
- **Azure Speech F0**: 5 recognition hours and 0.5 M voice characters a month; **1 concurrent recognition**; **20 voice (TTS) requests per 60 s**. `km-KH` is supported for recognition and for the Sreymom/Piseth voices. The Azure free account needs a card; it is **disabled after 30 days unless upgraded to pay-as-you-go**. After the upgrade F0 stays free and only paid resources bill. Set a budget alert.
- `config.php` → `azure.recognition` must be `true` for Khmer recognition (the 3.1 sample now ships it on). FREE mode uses Azure recognition only for two-way conversation; TV and meetings use Groq Whisper first.

## 1. What each stage needs

| Stage | What the app uses | Key needed | Khmer support | Free amount |
|---|---|---|---|---|
| Foreign speech → text (TV, media, meetings in English/French/…) | Groq Whisper (`transcribe.php`) | **Groq** (no card) | Not needed here | 20 req/min, 2,000/day, 8 audio-h/day per model [S] |
| **Khmer speech → text** (two-way conversation, Khmer → foreign, Khmer meetings) | **Azure Speech** streaming recognition | **Azure Speech, F0** | `km-KH` listed for speech to text [S] | 5 recognition hours a month on F0; 1 at a time [S] |
| ↳ why not Whisper | Whisper recognises Khmer speech poorly [S]; the app already warns (`weak_khmer_recognition`) | — | poor | — |
| ↳ alternative, not integrated | Google Cloud Speech-to-Text, Chirp 3 | Google Cloud project **with a billing account** | `km-KH` listed as **Preview** [S] | unverified |
| Text → translation (both directions) | Gemini / Groq / other free LLMs (`translate.php`) | **Gemini** and/or **Groq** (no card) | good for Gemini [S] | free limits shown per project in AI Studio [S] |
| **Khmer voice** (natural) | Azure neural voices `km-KH-SreymomNeural` (female), `km-KH-PisethNeural` (male) | **Azure Speech, F0** | yes [S] | 500,000 characters a month ≈ 9 hours of speech; 20 requests/60 s [S] |
| Khmer voice (fallback) | The phone's own voice (Web Speech / Android TTS) | none | Android with Google's speech engine only; **iPhone/iPad have no Khmer voice** [S] | free |
| ↳ alternative, not integrated | Gemini text-to-speech (newest Flash TTS model lists Khmer [S]) | Gemini | listed [S] | free-tier status and speed **unverified**; not a streaming voice |
| Foreign-language voice (in conversation, the reply to the guest) | Azure voices, or the phone's voices | Azure F0 (optional) | — | shares the 500,000 characters |

## 2. What you get with which keys

| Keys | Works | Does not work |
|---|---|---|
| Groq + Gemini | Foreign speech → Khmer **subtitles**; Khmer voice **only on Android phones that have Google's Khmer voice**; text, camera and voice-message translation | Reliable Khmer speech recognition, so no dependable two-way conversation and no Khmer → foreign by voice. No Khmer voice on iPhone |
| **Groq + Gemini + Azure F0** (recommended minimum) | Everything above, plus Khmer recognition (5 h/month), the natural Khmer voice on every phone (≈ 9 h/month), two-way conversation | Beyond the monthly F0 allowance: recognition stops (FREE mode says so), the voice falls back to the phone |
| Plus Azure S0 (paid) | No monthly cap | **Costs money**; needs your explicit approval and a raised `spending_mode` (not done) |

Azure needs a card to open the account (identity check), but the **F0 plan itself cannot bill** [S]. Confidential meetings still need a provider you mark `confidential_ok` (none is approved by default).

## 3. Priority requirements — compiled vs tested (3.1)

Legend: **Code** = written and compiles / type-checks. **Auto** = automated tests with fake services. **Real** = run with a real key, device or app. Nothing below is **Real** yet.

| Requirement | Code | Auto | Real | What it takes to test it |
|---|---|---|---|---|
| Genuine Khmer voice (Azure Sreymom/Piseth) | yes (`AzureTts`, `token.php`) | token flow only | **no** | Azure F0 key, then the Device test page |
| Real speech recognition (Whisper, Azure) | yes | fake upstreams | **no** | Groq key (foreign), Azure key (Khmer) |
| Real two-way translation | yes (`session.ts` direction by language) | scripted recognisers | **no** | Azure key + two people |
| YouTube / TikTok internal audio capture (Android) | yes (MediaProjection + AudioPlaybackCapture) | JVM logic only | **no** — no device, no emulator here | Samsung phone, the APK, the checklist in `RELEASE_REPORT_3.0.md` §5 |
| Original and Khmer voice together | yes (Android audio modes; PWA plays Khmer over the room sound) | JVM logic only | **no** | same phone test |
| Original audio ducking | yes (audio focus `MAY_DUCK`; "Khmer only" = lowered, not muted) | JVM logic only | **no** | same phone test |
| Bluetooth headphones / AirPods | route detection + Device test page | headless Chromium only | **no** | each headphone on each phone |
| Translation speed (1–2 s target) | timing panel (Profile → Usage) | — | **no** — estimated 3–7 s with free batch recognition, 2–4 s with Azure streaming | real keys, `PERFORMANCE.md` procedure |
| Long-session stability | bounded memory: 200 lines on screen, 12-sentence replay buffer; meetings saved line by line with crash recovery; wake lock | unit tests of saving/recovery | **no** — no multi-hour real run | a 2-hour meeting and a 2-hour TV session on a phone |

## 4. Recommended next step

Follow `GO_LIVE.md` (subdomain, HTTPS, the three keys, upload after approval, `config.php`, `check.php`), then on the phone **Profile → Diagnostics**, then `REAL_WORLD_TEST_PLAN.md`. The timing panel's numbers and the Diagnostics report become the first real measurements in `TESTING_REPORT.md`.
