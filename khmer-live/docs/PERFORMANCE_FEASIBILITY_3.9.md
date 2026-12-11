# Khmer Live 3.9 — performance and feasibility report

Date: 2026-12-11. Everything here was measured in the **build container** (Intel Xeon 2.1 GHz, 4 cores, Linux, no GPU).
**Nothing in this report was measured on a phone, a tablet or in a desktop browser.** Phones are slower than this CPU
and run on a battery; any phone figure below is marked as an *expectation*, not a measurement.

## 1. Original dialogue vs background music: what was asked and what the platforms allow

Two different things are often called "separating dialogue from music":

| | What it means | Android app | Windows (Chrome/Edge website) |
|---|---|---|---|
| **A. Clean up the captured copy** | Remove music from the sound *we* send to recognition, so the recogniser hears clearer speech | Possible: AudioPlaybackCapture gives the app a **copy** of the mix | Possible: the shared tab/computer sound is a copy |
| **B. Change what the original app plays** | Play the film's music without its original dialogue, under the Khmer voice | **Not possible.** Android gives other apps no way to remove or replace part of YouTube's/TikTok's sound. The app can only ask for audio focus (the other app *may* lower itself: "ducking") | Only for a **browser tab**: `getDisplayMedia({ suppressLocalAudioPlayback: true })` stops the tab's own playback, and the page could replay a processed version. Not for other Windows programs. Not implemented |

So on Android, "Khmer voice over the original music only" cannot be built by any app without the playing app's
cooperation: 3.9 keeps **ducking** (the original is lowered while the Khmer voice speaks), labelled as lowering, never
as muting (CLAUDE.md rule 18). Option B on Windows would need a separation model that runs in real time in the
browser *and* removes the dialogue but keeps the music. Section 2 shows that the models that do this well are far too
slow and too large for that.

## 2. Free local methods measured

Test material (SYNTHETIC): eSpeak-NG speech (English and Mandarin; male- and female-sounding voices; about 8 and
14 s) mixed with synthetic music (chords with harmonics, a melody inside the voice band, kick and snare) at a
speech-to-music ratio of 0 dB and −6 dB (music louder). 16 cases. Metric: **SI-SDR of the result against the clean
speech** (higher is better; the unprocessed mix scores about 0 dB and −6 dB). eSpeak speech and synthetic music are
not real films: real dialogue, reverb and real soundtracks will score differently, usually worse.

Scripts: `tools/separation/` (raw results `results-3.9.json`). Models were downloaded for measuring only and are not shipped.

| Method | Licence | Size | SI-SDR, 0 dB mix (mean, min–max) | SI-SDR, −6 dB mix | CPU per second of audio (this CPU) | Latency | Extra memory |
|---|---|---|---|---|---|---|---|
| Unprocessed mix | — | — | 0.0 | −6.0 | — | — | — |
| Fixed voice-band emphasis (300–3400 Hz, DSP) | ours | 0 | +3.5 (2.1–4.3) | −1.6 (−2.7 to −0.8) | < 0.02 s | ~32 ms | ~0 |
| Harmonic/percussive separation (median filters, DSP) | ours | 0 | **−5.9** (worse than nothing) | **−12.1** | 0.016 s | ≈ 0.14 s (the median filter needs future frames) | small |
| **DTLN** speech enhancement (ONNX, 2 small models) | MIT | 4.0 MB | **+9.2 (7.7–10.3)** | **+4.3 (2.2–5.5)** | **0.066 s on ONE core** (0.5 ms per 8 ms block; p99 ≤ 1.4 ms) | **32 ms** | **17 MB** |
| UVR MDX-Net KARA (ONNX) | not checked | 30 MB | +16.1 (14.5–17.5) | +13.7 (11.7–15.3) | 0.69 s CPU (4 threads: 0.18 s wall); 1 thread: 3.0 s per 5.9 s segment | **≥ 6 s** (works on 5.9 s segments) | **1 143 MB** |
| UVR MDX-Net Kim Vocal 2 (ONNX) | not checked | 67 MB | +19.6 (18.6–20.4) | +17.2 (16.3–17.9) | **2.05 s CPU** (4 threads: 0.54 s wall) | **≥ 6 s** | **2 619 MB** |

Clean speech passed through DTLN alone keeps 30.5–37.8 dB SI-SDR (it barely changes speech without music).

### What this means

- **DSP tricks do not separate dialogue from music.** Band emphasis only changes the tone (and hurts when the music
  is louder); harmonic/percussive separation keeps the harmonic music *and* damages consonants — it made every case worse.
- **DTLN is the only method that is real-time-capable and small.** It is a noise-suppression model (trained on speech
  and noise, not on films), yet it raised the speech by +4 to +10 dB over synthetic music, at 6–8 % of one desktop core
  with 32 ms delay and 17 MB. *Expectation, not measured:* a mid-range phone core is several times slower, which would
  still be well under real time, but battery cost and quality on real soundtracks are unknown. It **keeps speech and
  removes music**, which suits option A (cleaner input for recognition) and not option B.
- **MDX-Net vocal models separate well but are not feasible for live use** on a phone or in a browser: 1.1–2.6 GB of
  extra memory, a 6-second processing window (so at least 6 s more delay, against the 1–2 s target), and Kim Vocal 2
  is slower than real time even on 4 desktop cores without a GPU. Their redistribution licence was not checked.
- **Windows browser:** not measured in a browser. A WebAssembly build of ONNX Runtime is usually slower than the native
  CPU build measured here; DTLN would very likely still fit, MDX-Net would not.

### Decision for 3.9

- **Ducking stays** on Android and Windows. No separation is enabled in 3.9.
- Nothing is claimed about separating or modifying the original soundtrack.
- Candidate experiment for a later version (needs the owner's approval and real-media tests): DTLN as an optional
  pre-filter on the copy sent to recognition when `MusicGate` reports music under speech. It would have to be proven
  with **recognition accuracy on real films** (word error rate with and without the filter) and **battery on the
  owner's phone** before it is offered. The model is MIT-licensed, 4 MB, and runs on the phone (no paid service, no upload).

## 3. Smart Dubbing 2.0 analysis cost (measured on this CPU)

The speaker-turn check (two 2.5 s windows, pitch analysis) is local arithmetic on audio already captured. JVM and
Vitest tests run it on synthetic voices; timing is reported on the device in Diagnostics (`dubAnalysisMs`). No device
figure exists yet. It makes **no request**; a turn cut makes the next recording shorter, which can add a
recognition request — capped at **6 cuts per minute** so the free per-minute limits are respected.

## 4. Speed and continuity

- No end-to-end latency figure is claimed for 3.9. The 1–2 s target has **not** been shown to be met: latency is what
  Diagnostics measures on the owner's device (CLAUDE.md "Khmer voice on Android").
- What changed that can affect speed: recordings are cut at a detected speaker change (each speaker's words reach the
  recogniser separately and get their own voice); subtitles-only skips voice generation entirely (Standard engine).
- Unchanged and still tested: the 3.6.1 continuity rules (temporary refusals waited out, offline never ends a session,
  Gemini Live reconnects; `Continuity361Test`, `session.test.ts`), minimum recording length, ordered exactly-once speech,
  catch-up rules, voice acceleration limits (`BacklogPolicy`).

## 5. Audio quality

- Boost Normal/+3/+6/+9 dB, normalisation, limiter, headphone hold, media channel: unchanged.
- **New:** on Android, loudness normalisation is measured **per Khmer voice** (male and female voices each converge to
  the same target; JVM test: difference < 1 dB on synthetic voices, better than the shared measurement). Not measured
  by ear on a device.
- Expression (raised / soft) changes rate by ±6 % and pitch by +4 / −3 %; loudness is still normalised, so a "raised"
  line is not louder.
- Subtitles only (Standard): no voice is generated, so no voice allowance is used and the original sound is not lowered.
  Gemini Live sends its voice anyway; the app mutes it and says that no allowance is saved.

## 6. Physical-device measurements still needed

Latency of a turn-cut sentence; voice choice on a real male/female dialogue (Chinese drama); floating subtitle
readability and timing over YouTube/TikTok; battery over a 60-minute film; per-voice loudness by ear; Document PiP
on Windows Chrome/Edge. See the checklist in `docs/RELEASE_3.9.md`.
