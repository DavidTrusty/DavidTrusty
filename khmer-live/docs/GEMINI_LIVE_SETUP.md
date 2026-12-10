# Gemini Live (Experimental) — setup, free-tier verification, limits (3.5)

**Status, read first.** The engine is written, unit-tested against fake Google endpoints and built into the
website and the APK. **It has never been connected to Google.** No API key was available in the build
environment, so nothing below about Google's behaviour was observed: it comes from Google's documentation
pages read on 4 December 2026 ("[R]" = read, not run). In particular, **that the model speaks Khmer has not
been heard by anyone on this project.** Until you do the test in section 5, treat the engine as unproven.
It is **off** on the server and **Standard** is the default in the app.

## 1. What it is

| | Standard (Reliable) | Gemini Live (Experimental) |
|---|---|---|
| Path | recognition → translation → Khmer voice (three services) | one speech-to-speech model |
| Model | Groq Whisper → your `llm` list (sample: `gemini-3.5-flash-lite`, Groq, …) → Azure Sreymom/Piseth or the phone voice | `gemini-4-live-translate` [R] |
| Sound goes | to your server, then to the providers | **straight from the phone/browser to Google**, with a short-lived token |
| Used for | everything | **Live Media only** (public video/news). Never meetings, conversations or confidential sessions |
| When it fails or the free allowance ends | stops and says so | visible notice, continues with **Standard** |

## 2. What Google's pages say [R] — and what they do not say

- Model id `gemini-4-live-translate`, listed as Stable (December 2026). Input: audio only, 16-bit PCM 16 kHz mono. Output: 24 kHz audio plus transcripts of both sides. Source language detected automatically.
- Khmer (`km`) is in the language table. **The table does not say whether each language is supported as speech OUTPUT.**
- "Starting in under two seconds" describes the first wait only. No figure for the ongoing delay.
- Free tier: listed as free of charge, 20,000 tokens per minute; requests per minute and per day "not set". Audio counts 25 tokens per second → about 13 minutes of input audio per minute, so one listener fits; output tokens also count and are not published per second. **Google exposes no "remaining free minutes" figure**, so the app shows none: Diagnostics shows this server's own estimate of minutes used, labelled as an estimate.
- Free-tier content **may be used by Google to improve its products**. This is why the engine is restricted to public media.
- Paid tier price ≈ $0.037 per minute of audio. It applies **only if the key's project has billing enabled**.
- Short-lived tokens: `POST …/v1beta/auth_tokens` with the permanent key; single use; a new connection must start within about a minute; the token can lock the model and settings. The exact WebSocket address for token connections is **not shown** in the pages: the app tries two addresses in order (both can be changed in `config.php` → `ws_urls`).
- Connections last about 10 minutes and are then replaced; "session resumption" is documented for Live models in general but **not confirmed for the translate model**. The app asks for it and drops it by itself if Google rejects it; without it, each new connection starts fresh (a sentence being spoken at that moment may be cut).
- Preset voices: Google says there are many; the only name shown in the guide is **Kore**. There is no endpoint to preview a voice without running a session, so the app cannot offer Gemini voice previews. Which preset sounds best in Khmer is unknown.

## 3. Free-tier verification report

| Question | Answer | How it is known |
|---|---|---|
| Is the model free on the free tier? | Listed as free of charge | [R] pricing table, 4 Dec 2026. Not confirmed with a real account |
| Can this app be charged? | Only if the key belongs to a project **with a billing account linked** | [R] Google: tier is decided by the billing account; new accounts start on the free tier |
| Can the server see whether billing is off? | **No.** The API gives no such answer | — therefore the server requires your explicit confirmation (`billing_disabled => true`) and stays off without it |
| Does an existing key that "works" prove it is free? | **No** | A key on a paid project works identically and is billed |
| Does the app ever choose something paid when the allowance ends? | No. Google's "quota exhausted" answer → 15-minute cool-down → Standard engine (itself free-only). If Standard is also exhausted, translation stops with a message | Unit and PHP tests (simulated) |
| Own protection | Server-side cap `daily_minutes_cap` (default 120 min/day, all devices; **this server's own spending safeguard, not a Google limit** — see `docs/LIVE_MEDIA_CONTINUITY_3.6.1.md` §3; when reached, Live Media continues on Standard), one single-use token per connection, at most 30 tokens per 10 minutes per network address | PHP tests |

## 4. Setup (about 5 minutes; your deployment chat can do steps 4–5)

1. Open <https://aistudio.google.com> with a Google account. **Create a new project** only for this (do not reuse a project that has a billing account).
2. In that project create an API key. Do **not** press "Set up billing" / "Upgrade".
3. Check: AI Studio → API keys → the key's project must show plan **Free** (no billing account). If it shows a paid tier, stop and use another project.
4. In `config.php` add (the section is in `config.sample.php`):
   ```php
   'gemini_live' => [
       'enabled' => true,
       'api_key' => 'PASTE-THE-KEY-HERE',   // stays on the server; never sent to a phone or browser
       'billing_disabled' => true,          // YOUR confirmation of step 3. Leave false if unsure: the engine stays off
       'voice' => 'Kore',
       'daily_minutes_cap' => 120,
   ],
   ```
5. Open `https://live.chandyhack.com/api/check.php` → the row "Gemini Live" shows `on`. (The check does not contact Google for this row.)
6. In the app: Live Media → engine **Gemini Live (Experimental)** → Start.

Never paste the key into a chat, the app, or the APK. Google's "billing alerts" are not spending limits; the only hard guarantee of $0 is a project without a billing account.

## 5. First real test (decides whether the engine is usable at all)

1. Play a public English news video, engine Gemini Live, press Start.
2. **Do you hear Khmer speech?** If you hear nothing, English, or the app says "Gemini Live is not available — continuing with Standard": open Account → Diagnostics → "Translation engine", press **Copy report** and send it. The rows "Connection", "Last close" and "Engine changes" say what Google answered.
3. If Khmer is spoken: continue with the comparison in `docs/RELEASE_3.5.md` section 3.

Possible first-contact failures that only a real key can reveal: wrong WebSocket address for tokens, a field name Google rejects, Khmer accepted as input but not spoken, the preset voice refused for Khmer. Each produces a fallback to Standard with the reason in Diagnostics; none can cost money.

## 6. Switching it off

Set `'enabled' => false` (or remove the section). The app then shows "not set up" if someone chooses Gemini Live and uses Standard.

## 7. Voice matching (3.6)

`live_token.php` now receives the app's Voice Matching choice. Automatic and Original Voice Style request **no preset voice**, so Google's model imitates each speaker (its documented default; untested in Khmer). Male Voice / Female Voice use `live.voice_male` / `live.voice_female` from `config.php` when you have set them (listen to Google's presets first: Google does not label them male or female), otherwise the ordinary `voice` with a note. `live.voice_matching => false` disables the imitation for everyone. Details: `docs/SMART_DUBBING.md` §4.
