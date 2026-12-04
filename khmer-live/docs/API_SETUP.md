# API keys, free tiers and costs

Goal: **$0 a month for personal television use.** All keys go in `config.php` on the server; the phone never receives one.

**How to read this page.** No provider was reachable from the build environment and no API key was available, so nothing here was measured. Limits and model names were collected on 2 December 2026 from public sources (search results, the FreeLLMAPI repository, provider repositories) and are marked: **[R]** read in a primary file, **[S]** search summary only, **[?]** sources disagree or unconfirmed. Free tiers change without notice — the app's **Usage** page shows what each provider actually reports once you use it, and `api/check.php` tests every key.

## 1. What you need

| # | Key | Used for | Sign up | Bank card? | Free allowance | Resets |
|---|---|---|---|---|---|---|
| 1 | **Groq** API key | Speech recognition (Whisper) — *required*; also one translation provider | <https://console.groq.com/keys> | No | Whisper: 20 requests/min, 2,000 requests/day, 28,800 audio-seconds/day **per model** (two models) [S]. Chat: 30/min, 1,000/day per model [S] | Daily, midnight UTC [S] |
| 2 | **Google Gemini** API key (AI Studio) | Translation (best Khmer of the free options) | <https://aistudio.google.com/apikey> | No | Flash-Lite: 15 requests/min, 500/day [S] | Daily, midnight Pacific time [S] |
| 3 | **Azure AI Speech** key, plan **F0** | Natural Khmer voice (Sreymom / Piseth) | <https://portal.azure.com> → Create a resource → Speech → pricing tier **Free F0** | **Yes** — an Azure account needs a card for identity, even for the free plan. F0 itself cannot bill | 500,000 voice characters/month (about 9 hours of speech) and 5 recognition hours/month [S] | Monthly [?] (calendar month assumed) |
| 4 | **SEA-LION** API key (AI Singapore) — optional | Extra translation provider tuned for Southeast Asian languages | <https://playground.sea-lion.ai> (Google sign-in) | No | 10 requests/min, no published daily cap [R] | — |
| 5 | **Cloudflare Workers AI** token + account id — optional | Extra translation provider | <https://dash.cloudflare.com> → AI → Workers AI | No | 10,000 "neurons"/day, roughly 3,000 short translations [R] | Daily, midnight UTC [R] |
| 6 | **OpenRouter** key — optional | Last-resort translation provider | <https://openrouter.ai/settings/keys> | No | 50 requests/day on `:free` models (1,000/day after a one-time $10 credit purchase) [S] | Daily, UTC [S] |

Minimum to start: **keys 1 and 2** (no card). Add key 3 for the natural voice. Keys 4–6 only matter above about two hours a day.

Not usable for $0 any more: **Cerebras** (free tier ended July 2026; needs a card for a one-time $5 trial) [S], **SambaNova** (trial only) [R], **GitHub Models** (retired July 2026) [R]. **Mistral**'s free plan requires agreeing that your text trains their models [S]; **Cohere**'s terms exclude personal use [R] — both left out.

⚠ One source says Groq will cut its free tier on 14 December 2026 to 100 requests/day per model and two hours of Whisper per day [?]. No other source confirms it. If it happens, the Usage page will show it on the first day, and section 5 lists the fallbacks.

## 2. How much it covers

Assumptions: continuous speech, "balanced" pace (one recording about every 6 seconds → about 9 recognition requests and 9 translation requests per minute, 540 per hour), about 55,000 Khmer characters of voice per hour. **Estimates.**

| Daily use | Recognition (Groq Whisper) | Translation | Natural Khmer voice (Azure F0) | Cost |
|---|---|---|---|---|
| **1 hour** | 540 of 2,000 requests — first model alone | 540: Gemini (500) + Groq (40) | 30 h/month needed, 9 h free → **about 18 minutes a day** with the natural voice; the rest with the phone's own voice (Android) or subtitles only (iPhone) | $0 |
| **3 hours** | 1,620 of 2,000 — first model alone | 1,620: Gemini 500 + Groq 1,000 + SEA-LION or Cloudflare 120 | as above: 9 h/month of natural voice, about 6 minutes a day | $0 |
| **5 hours** | 2,700: both Whisper models (4,000) | 2,700: Gemini 500 + Groq 1,000 + Cloudflare/SEA-LION 1,200 | as above | $0 |

**The voice is the only part without a generous free tier.** Options, in the order the app uses them:

1. Azure F0 until the monthly 500,000 characters are used (then Azure itself stops — the plan cannot bill).
2. The phone's own Khmer voice, if it has one — free and unlimited.
3. Subtitles only.

If you later want the natural voice all day, Azure's paid plan costs about $15 per million characters [?], i.e. roughly **$0.80 per hour of speech**: about $25/month for 1 hour a day, $75 for 3, $125 for 5. That needs `'plan' => 'S0'` **and** `'spending_mode' => 'automatic'` — it never happens by itself.

### What each part of 2.0 uses

| Use | Recognition | Translation | Voice | Notes |
|---|---|---|---|---|
| Video / TV | free Whisper | free models | Azure free → phone voice → none | as in the table above |
| **Silent meeting** | free Whisper | free models | **none** | no voice allowance used at all; the cheapest mode |
| Meeting minutes | — | 1 request per ~9,000 characters of transcript, plus one to combine | — | a 1-hour meeting ≈ 4–6 requests |
| **Two-way conversation** | **Azure** (free plan: 5 hours a month) when a key is configured — free Whisper cannot understand Khmer speech well | free models | both languages: Azure, or the phone's own voices | without Azure the app warns and offers "I speak / They speak" |
| Confidential meeting | approved providers only | approved providers only | approved only | nothing is approved by default; see section 6 |

## 3. Expected delay

From the moment words are spoken to the Khmer voice starting. **Design estimates — not measured.**

| Recognition | Setting | Delay | Free hours/day (one Whisper model) |
|---|---|---|---|
| Groq Whisper (free) | Pace **Fast** (recordings ≤ 4 s) | about 2.5–5.5 s | about 2.2 |
| Groq Whisper (free) | Pace **Balanced** (≤ 6 s) — default | about 3–7.5 s | about 3.3 |
| Groq Whisper (free) | Pace **Saver** (≤ 9 s) | about 4–10.5 s | about 5 |
| Azure streaming (premium) | — | about 2–4 s | 5 h per *month* on F0; paid about $1.30/h on S0 |

Why free recognition is slower: a free Whisper service transcribes finished recordings, not a live stream, and counts **requests** (2,000 a day), so recordings cannot be made arbitrarily short. What the app does to keep the delay down without losing accuracy:

- ends a recording at the first pause (0.3–0.5 s of quiet) instead of waiting for the maximum length;
- when nobody pauses, cuts at the quietest moment near the limit, never through a loud syllable;
- transcribes two recordings at once and still delivers them in order;
- sends the previous words as context (keeps names and spelling consistent across cuts) and, once the language is clear, a language hint (faster, fewer wrong guesses), re-checked regularly;
- drops segments the recogniser itself marks as "probably not speech" (music, applause) — a known source of invented sentences;
- translates each recording in one request and starts the voice as soon as the first sentence is ready;
- lengthens recordings by itself when the day's remaining requests run low, so the allowance lasts the evening.

What would lower it further, and why it is not done: shorter recordings (uses the daily requests faster — that is the Fast setting); overlapping recordings (doubles requests); translating half-finished recordings (lower accuracy, repeated corrections in the voice). True 2–4 s needs a streaming recogniser, which no free tier offers; Azure streaming remains available as the premium option.

## 4. Free Khmer voices compared

| Option | Naturalness | Delay | Works on | Cost | Status in the app |
|---|---|---|---|---|---|
| **Azure neural** (Sreymom, Piseth) | Natural — the only dedicated Khmer neural voices found [S] | about 0.3–0.6 s [?] | every phone | Free 500,000 characters/month (≈ 9 h), then stops | **Used first** |
| **Phone's own voice** (Web Speech) | Android (Google speech engine): intelligible but robotic [?]. Samsung's own engine has no Khmer — set *Preferred engine* to Google in Android settings [?]. iPhone/iPad: **no Khmer voice** [S] | instant | Android with Google's engine | Free, unlimited | **Automatic fallback.** The Device test page shows whether your phone has one |
| Google Gemini speech models | Likely natural; Khmer listed [S] | 1–3 s or more [?] | every phone | Free-tier limits unknown [?] | Not integrated: unconfirmed limits and too slow for live use |
| Meta MMS-TTS Khmer (open source, runs in the browser) | Flat, mediocre [?] | unknown on phones | would be all | Free; licence is non-commercial (fine for personal use) | Not integrated: about 145 MB to download, speed on phones unmeasured |
| Community Khmer models (e.g. `zio-tts`) | Unknown | unknown | browser possible (ONNX) | Free; licence unclear | Not integrated: licence and quality unverified |
| Piper, Coqui XTTS, ElevenLabs, OpenAI | No Khmer voice | — | — | — | Not applicable |
| Unofficial "Edge Read Aloud" / Google Translate audio endpoints | — | — | — | — | **Not used: against those services' terms** |

Known problem to check on a device: on iPhone the system voice mutes the microphone while it speaks [S]; iPhones have no Khmer voice anyway.

## 5. Spending modes

Set the ceiling on the server (`config.php` → `'spending_mode'`); the app's Settings can choose that or lower.

| Mode | What it may use | When allowances run out |
|---|---|---|
| **FREE** (default) | Only providers marked `'tier' => 'free'`, and Azure only on plan F0 | Stops and says so in Khmer, with the time it becomes available again. **Never switches to a paid service.** |
| **AUTOMATIC** | Free first; paid providers only inside `'budget'` | Uses paid within the budget; at the budget, back to free; then stops |
| **PREMIUM** | Paid first (Azure streaming recognition, paid models) inside `'budget'` | At the budget, falls back to free |

The only ways a paid service is ever used: you add a provider with `'tier' => 'paid'` (or Azure plan S0) **and** raise `'spending_mode'` in `config.php`. A phone asking for "premium" on a server set to "free" gets "free".

Switching between providers happens inside one mode: when a provider refuses (rate limit, daily allowance), it is put on hold for as long as it says (or until its daily reset) and the next one is used. One account per provider — the app rotates between *different* services, it does not multiply an allowance with duplicate accounts.

## 6. Confidential meetings

Free tiers are not private: Google's free Gemini tier may use text to improve its products, with human review [S]; other free services vary. Therefore:

- **Meeting mode is confidential by default** (Settings → ការប្រជុំសម្ងាត់). A confidential session only uses providers you marked `'confidential_ok' => true` in `config.php`, for recognition, translation **and** voice. If none is approved, the app refuses to start and sends nothing.
- Nothing is approved in the sample configuration. Approve a provider only after reading its data terms (a paid plan with a no-retention commitment is the usual candidate) and after the meeting's owner agrees.
- Confidential sessions are never written to the history, whatever the history setting.
- TV and Conversation mode are treated as public and use the free providers.

## 7. Terms of use worth knowing

- Personal use of the free tiers of Groq and OpenRouter appears acceptable; **Gemini's terms describe the API as for professional or business use, not consumer use** [R, from FreeLLMAPI's May 2026 review] — read them and decide; removing Gemini from `config.php` costs translation quality and 500 requests a day.
- Using several providers as fallbacks is not prohibited by any terms reviewed [R].
- Do not create several accounts with one provider to multiply its allowance.

## 8. About FreeLLMAPI

<https://github.com/tashfeenahmed/freellmapi> pools free tiers behind one OpenAI-compatible endpoint, but needs a continuously running Node.js process, so it cannot run on PHP shared hosting, and you do not want a VPS or a computer left on. Its idea is implemented here directly in PHP (`server-php/api/_router.php`): ordered providers, per-provider daily and per-minute counters, hold-off after a refusal using the provider's own retry time, reading the provider's rate-limit headers, and automatic return when the allowance resets. If you ever do run FreeLLMAPI somewhere, add it as one `llm` (and `whisper`) entry — it speaks the same protocol.

## 9. Not selected

| Option | Finding |
|---|---|
| OpenAI realtime translation | Khmer is not an output language [R] |
| Gemini Live Translate (`gemini-4-live-translate`) | 3.5: built in as the optional *Gemini Live (Experimental)* engine for Live Media; off until configured with a no-billing key — `docs/GEMINI_LIVE_SETUP.md`. Never tested against Google |
| Cloudflare Whisper | Free, but not an OpenAI-compatible endpoint; would need its own adapter |
| Browser speech recognition | No language detection, cannot share the microphone, stops every minute on Android |
| Whisper for *Khmer* speech (conversation mode) | Whisper recognises Khmer poorly [S]; two-way conversation needs Azure recognition |
