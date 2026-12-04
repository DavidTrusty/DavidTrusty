# Translation performance — what was done, what is measured, what is not

## 3.3 — intelligence, speed and reliability (4 December 2026)

**Still no real measurement.** Everything below was checked with fake recognisers, fake translators and fake voices (unit tests, headless Chromium, JVM tests). The 1–2 second goal after a meaningful speech segment **has not been demonstrated**. From 3.3, every live session records real timings, so the first real numbers will come from Profile → Diagnostics → "Live translation speed" on your phone (median recognition, translation, voice and total to the first Khmer sound, plus the current voice-queue delay). Copy the report and send it.

What 3.3 changed, and why it matters for speed or accuracy:

| Area | Before | 3.3 |
|---|---|---|
| Context per request | up to 6 previous sentence pairs, up to ~15 000 characters | still up to 6 pairs, but **at most 1 600 characters** (newest kept): the topic and names stay known, requests stay small and fast. Same rule in the app and in `api/translate.php` (tested to give identical results). |
| Prompt | names, numbers, no omissions, registers | + meaning over word-for-word, accents, "do not translate a recogniser repeat twice", "translate from the language actually spoken" (automatic language switching), Khmer date order, currencies and units. Identical in TypeScript and PHP (tested). |
| Repeats | a recogniser repeat could be translated and spoken twice | a long sentence identical to one translated in the last 6 s is skipped (web); Android drops a sentence already spoken in the last 8 s (subtitles kept). Short intentional repeats ("No, no.") stay. |
| Falling behind | voice sped up from 2.5 s of backlog; TV mode dropped old voice past 14 s | unchanged, **plus** a visible delay indicator ("Behind 6 s"), a **Catch up** button from 8 s (web) / 10 s (Android overlay), and a **Skip** button: the voice of everything waiting is dropped and the subtitles stay. Translations that were already in progress when you skip are shown but not spoken. |
| New video (Android) | clip-change detector cleared waiting translations silently | also says so ("New video — previous translation cleared"); drops are reported once per 1.5 s as "N sentences skipped". |
| Interruptions | phone call: the Android app paused capture; the web app only flushed audio | web: a call or another app taking the audio pauses and resumes by itself afterwards; a pause you made is never resumed automatically. Android: transient focus loss holds the voice and resumes on regain. |
| Headphones unplugged | the voice continued on the loudspeaker | **pauses** (web and Android) and explains why; Android resumes by itself only if it paused within the last 2 minutes and the headphones come back. Can be switched off in Settings. |
| Long outages | web: retried every 8 s forever; Android: retried with back-off forever | web: stops after ~2½ minutes and waits for Resume (text kept); Android: stops after 5 minutes of failed starts with a message. |
| Battery | Android capture kept running in long silence | Android stops capture after 15 minutes of silence (notification says why) and waits instead of polling while paused; the web onboarding microphone test releases the microphone immediately. |
| Errors (Android) | unknown server errors were shown as "free allowance used up" | a neutral "service had a problem; trying again"; translation retries after 429/5xx at most twice, honouring Retry-After up to 10 s. Recordings are never sent twice for that reason. |

Not changed on purpose: the segmenter thresholds (stable prefix after 3 partials or 900 ms, cut at 4–16 tokens), the parallel voice generation (2 sentences ahead) and the strictly ordered playback. They are already tuned for "start as soon as a stable clause exists"; changing them without real measurements would be guessing.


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
