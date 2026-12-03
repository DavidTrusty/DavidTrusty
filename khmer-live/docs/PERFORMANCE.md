# Translation performance — what was done, what is measured, what is not

**No benchmark against real providers exists yet.** No API key and no phone were available during development, so every delay figure below is an estimate from the design, not a measurement. The target of the Khmer voice starting 1–2 seconds after enough speech is a goal; with free recognition it is not reachable (see below).

## Where the time goes

| Stage | Free setup (Groq Whisper + free LLM + Azure F0 voice) | Premium setup (Azure streaming recognition) |
|---|---|---|
| Waiting for enough speech | 1.5–6 s: a recording must end (pause, or the pace limit) before it can be sent | about 1 s: text arrives while the person is still speaking |
| Recognition | about 0.3–0.8 s per recording | continuous |
| Translation, first sentence | about 0.4–1 s | about 0.4–1 s |
| Voice, first sound | about 0.3–0.6 s | about 0.3–0.6 s |
| **Total (estimate)** | **about 2.5–7.5 s** (pace Fast → Balanced) | **about 2–4 s** |

The bottleneck in the free setup is the first row. A free service transcribes finished recordings and limits requests per day, so recordings cannot be made much shorter without running out of allowance. Only a streaming recogniser removes that wait, and no free tier offers one for these languages beyond Azure's 5 hours a month.

## What 2.0 changed for speed

- **The voice starts on the first finished sentence.** Previously the whole translation of a recording was awaited; now each sentence is sent to the voice as soon as it is complete, in order, never twice (tested). Saves roughly the translation time of the remaining sentences on multi-sentence recordings.
- Recording cuts at the first pause, quietest-point cuts, two recognitions in parallel delivered in order, context and language hints (from 0.2.0) are kept.
- In a two-way conversation Azure streaming recognition is used whenever it is permitted (its free plan included), because it is both faster and the only one that understands Khmer well.
- Android app: audio is taken directly from the phone's media output, so there is no room noise and no loudspeaker echo to slow recognition down.

Investigated and not adopted:

| Idea | Why not (yet) |
|---|---|
| Translate half-finished recordings | Lower accuracy, and the voice would have to correct itself |
| Overlapping recordings | Doubles the request count; the free allowance halves |
| On-device recognition in the browser (Whisper via WebGPU) | Small models are poor on accented and noisy multilingual speech and slow on phones; large ones do not fit |
| Android's built-in recogniser | No automatic language detection; cannot listen to internal audio |
| Gemini Live (speech-to-speech, preview) | Lists Khmer and could replace all three stages; free limits unknown, not reachable from here. The most promising future experiment |
| Noise filtering / speech enhancement | Browser processing is deliberately off (it switches Bluetooth to call quality on Android and suppresses a distant TV); the app applies only its own gain. A dedicated enhancer is future work |

## How to measure (built in)

Every sentence carries its own timings. **Settings → Usage → ល្បឿនបកប្រែ** shows, for the current session: median and 95th-percentile time for recognition hand-off, translation, voice start, and the total from the end of speech to the first translated sound. `api/check.php` shows each provider's response time for one request.

To produce the benchmark this project still owes:

1. Install with real keys. Play the same 10-minute clip (French news, English speech, Chinese interview) through each setup: pace Fast, Balanced, Saver; and premium (Azure streaming).
2. After each run note the Usage page's median / 95 % figures and the count of sentences.
3. Stopwatch three sentences per run from the speaker's last word to the first Khmer sound, to confirm the built-in figures (they start when the recogniser hands over text, so they exclude the "waiting for enough speech" row).
4. Network recovery: switch Wi-Fi off for 10 s and time until "កំពុងស្តាប់" returns.
5. Battery and data: phone statistics after one hour.

Not measured at all: battery use, mobile data, multi-hour stability, any real provider's latency.

## Data use (calculated, not measured)

Upload is uncompressed 16 kHz audio while someone is speaking: about 115 MB per hour of continuous speech. The Khmer voice comes back as raw audio by default (about 170 MB per hour of speech) or MP3 with "save mobile data" (about 20 MB). Use Wi-Fi for long sessions.
