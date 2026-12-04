# Khmer Live 3.4 — real-world translation performance update

4 December 2026 · APK 3.4.0 (versionCode 30400) · website 3.4.0 · checkpoint of the working version:
commit `8cf38ca` (3.3.3, local tag `khmer-live-3.3.3-working`).

**Status.** Written after the owner's first successful physical test of Live Media (Samsung device,
YouTube): capture, consent, ducking, accuracy and the spoken voice worked; three problems were found:
2–4 s delay, a robotic voice, a voice that is too quiet. This update addresses those three and nothing
else. **Nothing in it was run on a phone, with a real provider or with real sound.** No latency,
loudness or voice-quality figure is claimed: the app now measures them itself, and the owner's test
below decides.

## 1. What the audit of the native pipeline found

The Android path (`TranslateService` → `RecordingChunker` → `Pipeline` → `SpeechQueue` → voice engine):

| Stage | How it works | Delay it adds (reasoned from the code; NOT measured) |
|---|---|---|
| Capture | AudioPlaybackCapture, 100 ms frames (AudioRecord buffer capacity 1 s, read as it arrives) | ≈ 0.1 s |
| Segmentation | a recording ends at the first pause once it is 2.5 s long (or after 6 s without a pause) | the pause itself: 0.4 s in 3.3 |
| Recognition | one HTTPS request phone → live.chandyhack.com → recognition service → back; two in parallel | service time + the detour through the web host |
| Order | results are handed on strictly in the order heard | 0 unless an earlier recording is slower |
| Translation | one HTTPS request phone → host → model → back; waits for the complete sentence | model time + the detour |
| Voice | 3.3: the **whole** sentence was synthesised before the first sample was played | whole synthesis time |
| Playback | 250 ms AudioTrack buffer, sentences never overlap | waits for the previous sentence |

The 2–4 s the owner measured is the sum of: pause detection, two network round trips that each pass
through the shared web host (which opens a new TLS connection to the AI service for every request),
the model's own time, and the voice being generated completely before it starts.

**Why the voice sounds robotic — most likely:** the server sends the list of voices it permits. The
natural voices (Azure `km-KH-SreymomNeural` / `km-KH-PisethNeural`) are only in that list when an
Azure Speech key is in the server's `config.php`. Without it the list is just `device`, i.e. the
phone's own text-to-speech (Samsung/Google), which is the robotic voice. The app could not show which
one was speaking; 3.4 shows it on the Live media screen and in Diagnostics. **Check this first.**

**Why the voice was quiet — three causes in the code:**
1. The voice was played with the Android usage ASSISTANT. On devices with their own assistant volume
   (Samsung), that does not follow the media volume keys: full media volume does not make it loud.
2. The phone's own voice was played by the text-to-speech engine itself. Its volume parameter stops
   at 100 %, so the app's slider above 100 % did nothing, and the engine's level is what it is.
3. For the natural voice the slider multiplied the samples and hard-clipped them (distortion instead
   of loudness); nothing normalised the level the service delivers.

Audio focus was checked: Khmer Live holds "transient, may duck" focus while it speaks, so Android
lowers the *other* player (YouTube); the focus holder's own voice is not lowered by that.

## 2. What changed

### Faster
- **The natural voice is streamed** (Azure Speech SDK `StartSpeakingSsml` + `AudioDataStream`): it
  starts playing when the first 100 ms have arrived instead of after the whole sentence.
- **The connection to the voice service is opened at session start**, not with the first sentence.
- **A phrase is cut after a 300 ms pause** instead of 400 ms (0.1 s sooner after every phrase). The
  minimum length (2.5 s) is unchanged on purpose: shorter recordings need more requests per minute
  than free recognition services allow, and cut sentences in half.
- **Server:** the endpoints report the service's own time, so the app can separate "service" from
  "network + web host"; on PHP 8.5+ connections to the AI services are reused between requests
  (older PHP: no change; not run on 8.5 here).
- Unchanged and already in place: two recordings recognised in parallel, the next two sentences
  prepared while one is spoken, one reused HTTPS connection from phone to server.

**Investigated, not done (and why):**
- *Streaming recognition with partial results*: Azure offers it, but its free tier is 5 hours a
  month and the current free recognisers accept only finished recordings. Would need the owner's
  decision on quota.
- *Translating before the sentence is complete*: rejected; it changes meaning (the owner's condition).
- *One request for recognition + translation* (saves one round trip, maybe 0.2–0.5 s): a real option,
  but it restructures the working pipeline. Do it only if Diagnostics shows the "network + web host"
  share is large.
- *Region*: the web host's location is fixed by the hosting; the Azure region is in `config.php`
  (`southeastasia` is the nearest to Cambodia).

Target 1–2 s after a segment is complete: **not claimed.** Diagnostics now shows the real number.

### More natural voice
- **The app says which voice is speaking**, and a preview never plays a different voice in place of
  the one asked for.
- **Voice previews** (native Live media settings): natural female (Sreymom), natural male (Piseth),
  the phone's own voice — each tells what actually played, or why it could not.
- Sentences are tidied for the voice (`KhmerSpeech`): a missing final "។" is added (falling tone at
  the end instead of a cut-off), repeated spaces become one natural pause, symbols and emoji a voice
  would read aloud are removed. Words are never changed. Numbers are already spoken as Khmer words.
- **Less hurrying:** when behind, the voice now speeds up only after 4 s (was 2.5 s) and by at most
  15 % (was 30 %).
- The phone's own voice now uses the best Khmer voice the engine has installed.
- Azure's Khmer voices have no speaking styles; rate is the SSML control used. No claim that SSML
  makes them sound like a news presenter: listen to the previews.

### Louder and clearer
- **Voice on the MEDIA channel by default**: it follows the volume keys exactly. (Advanced → Khmer
  voice channel → "Assistant" restores the 3.3 behaviour.)
- **Every voice is now played by the app's own player**, including the phone's voice (synthesised to
  a temporary file that holds only the synthetic voice and is deleted at once). So:
  - **Loudness normalisation**: the speech level is measured and brought to one comfortable level;
  - **Khmer voice boost**: Normal, +3 dB, +6 dB, +9 dB — on the Live media screen and in its settings;
  - **Look-ahead peak limiter**: gain is lowered 5 ms before a peak and released smoothly; nothing clips;
  - the volume slider (20–200 %) now really works for both voices;
  - **Headphones**: Maximum is held at +6 dB.
- The boost changes only Khmer Live's own samples. It cannot and does not raise YouTube.
- Limit: a limiter makes speech denser, not louder than the device's maximum. If the phone engine
  cannot write a file, the old path is used for that voice (Diagnostics says so).

### Preserved
Capture (`AudioPlaybackCapture`, own uid excluded), MediaProjection consent, the foreground service,
the three ducking modes and the focus logic, restore on pause/stop (focus is always abandoned), the
order/exactly-once rules, permissions, authentication, free-only operation, the signing certificate.

## 3. Diagnostics (Profile → Diagnostics → "Live media: speed and voice")

Measured by the Android service during the running (or last) session, medians of the last 30 sentences:
recognition service · translation service · voice in use and its name · fallback and reason · capture
frame/buffer · segment length · recognition time (service + network/host) · translation time (same
split) · time to first playable audio · wait in the playback queue · **total: segment complete →
Khmer voice starts** (median and worst) · voice volume · boost applied · output route and channel.
All of it is in the copyable report. No keys, tokens or spoken text.

## 4. Voice providers

| Voice | Cost | Quality | State |
|---|---|---|---|
| Phone text-to-speech (Google/Samsung Khmer) | free, unlimited | synthetic, "robotic" | what plays when Azure is not configured |
| Azure `km-KH-SreymomNeural` (female), `km-KH-PisethNeural` (male) | F0 tier: 0.5 million characters a month free; the server refuses when used up and never moves to a paid tier by itself | neural; expected clearly more natural | supported since 3.0; **needs an Azure Speech key in `config.php`** (`docs/VOICE_PIPELINE_KEYS.md`); streaming is new and unverified |
| Google Cloud TTS Khmer, others | paid or card-bound free trials | not evaluated | not added: no evidence here that any is better than Azure neural for Khmer |

Creating an Azure account and key is the owner's decision (an Azure account asks for a card even for
F0). Nothing was activated.

## 5. Install

1. Upload `khmer-live-cpanel.zip` (the deployment chat). Needed for the new Live media screen,
   Diagnostics and the server timing.
2. Install `khmer-live-android-debug.apk` over the existing app: same certificate
   (SHA-256 `05d3eef2…b2c30c`), updates in place, data kept. Profile must show **3.4.0**.
3. Optional in-app update: `release/android-3.4.0.json` is the filled manifest (`updates/android.json`),
   with the APK uploaded as `updates/khmer-live-3.4.0.apk`.

## 6. Comparison test (same YouTube video, about 10 minutes in total)

Pick one English video with clear speech; use the same two minutes each time, media volume at the
same step.

**Before (3.3.3, if still installed):** note (a) seconds from the end of a spoken sentence to the
start of the Khmer voice, three times; (b) whether the voice is clearly audible over the video;
(c) how it sounds.

**After (3.4.0):**
1. Live media → note the line "Voice": natural voice or phone voice?
2. Voice settings and voice previews → play all three previews. Which exist? Which sounds best?
3. Start, play the same two minutes with boost Normal: repeat (a), (b), (c).
4. Switch boost to +6 dB while it plays: louder? any distortion? does YouTube stay at its level?
5. Bluetooth headphones: same check; then the loudspeaker.
6. Pause and Stop: does YouTube return to full volume?
7. Profile → Diagnostics → "Live media: speed and voice" → **Copy** and send the report.

The report tells where the time goes (service vs network/host vs voice) and which voice is used;
the next step depends on it.
