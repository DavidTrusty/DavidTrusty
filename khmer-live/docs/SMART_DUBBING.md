# Khmer Live 3.6 — Smart Dubbing and voice matching

Written 7 Dec 2026. **Status: built; tested with simulations and synthetic speech only.** No real film, no real
Gemini Live or Azure call, and no phone or Windows PC was used. Sections 6–8 say exactly what was and was not tested.

Contents: 1 what it does · 2 the four choices · 3 how the Standard engine decides · 4 Gemini Live · 5 privacy and cost ·
6 test results and comparison · 7 free-tier verification · 8 physical-device checklist · 9 rollback · 10 files.

---

## 1. What it does

In **Live media**, the Khmer voice can follow the person speaking: a low-pitched voice is spoken with the male Khmer
voice, a high-pitched voice with the female Khmer voice, without touching anything.

It works from the **sound** of the voice (its pitch). It does not know, and never claims to know, who a person is or
what their gender is. A woman with a low voice may be given the male voice, and a man with a high voice the female voice.

It is **not the default**. After the update everything behaves as before (the fixed voice already saved). Smart Dubbing
is switched on by choosing it. It should become the default only after it has been heard working on the real phones.

## 2. The four choices ("Voice Matching")

Shown in Live media (website and Windows), Settings → Voice, the Live media screen inside the Android app, and the
Android voice settings screen. One saved choice everywhere. Khmer and English.

| Choice | Standard engine | Gemini Live engine |
| --- | --- | --- |
| **Automatic — Smart Dubbing** | The app chooses the male or female Khmer voice per sentence from the pitch of the speaker (section 3). Needs the natural voices (Azure). | No preset voice is requested, so Google's model imitates each speaker itself ("instant voice replication" in Google's documentation). |
| **Original Voice Style** | Not possible: Standard cannot imitate a voice. The screen says so and Smart Dubbing is used instead. | Same request as Automatic (Google has only this one mechanism; there is no separate switch). |
| **Male Voice** | `km-KH-PisethNeural` for every speaker. | One preset voice for every speaker: the owner's `voice_male`, or the ordinary preset with a note if that is not set. |
| **Female Voice** | `km-KH-SreymomNeural` for every speaker. | Same with `voice_female`. |

Male / Female here and the old "voice" setting are the same saved value. The fixed voice is also the **fallback** of
Smart Dubbing.

Where Smart Dubbing cannot work, the screen and Diagnostics say so instead of pretending:

- The phone's or browser's own Khmer voice (used when Azure is not set up or its free allowance is used up) is a single
  voice. Diagnostics then reports "no — the voice in use has only one Khmer voice: fixed voice".
- Meetings, conversations and the microphone source of the Android app are never matched. Live media only.

## 3. How the Standard engine decides

Nothing new is sent anywhere. The analysis is arithmetic on the recording that is already being sent to speech
recognition, done on the phone or in the browser, in parallel with recognition.

**Measuring** (`app/src/core/speaker.ts`, `android/.../core/SpeakerMatch.kt`, the same rules in both):

1. The 16 kHz recording is reduced to 8 kHz and cut into 40 ms windows every 20 ms.
2. Quiet windows are ignored. For the others the fundamental pitch between 65 and 400 Hz is found by normalised
   autocorrelation; a window counts as voiced only when the correlation is at least 0.62.
3. The recording's pitch is the median of the voiced windows; its spread is measured in semitones.
4. The recording is **not used** when there is too little voiced speech (fewer than 12 voiced windows or under 20 %),
   when the pitch does not move at all (a held tone, music), or when it is scattered over more than 9 semitones
   (overlapping voices, music, effects). The reason is reported.
5. Below 150 Hz is "low", above 180 Hz is "high", between the two is "between" (not decided by itself).
6. "Confidence" is a number from 0 to 1 computed from how far the pitch is from 165 Hz and how much voiced speech there
   was. **It is a measure of the pitch evidence, not a probability of being right and not a statement about a person.**

**Deciding** (the tracker, one per session, memory only):

- A speaker is "the same" when the pitch is within 2 semitones of one heard before. Up to 6 are kept; one not heard for
  10 minutes is forgotten. Each gets a temporary number (speaker 1, 2, 3…) that exists only during the session.
- A recording that cannot be used never changes the voice: the current voice is held (for up to 20 seconds, then the
  saved fixed voice is used and reported as the fallback).
- A new speaker needs confidence ≥ 0.35. Switching to another speaker needs ≥ 0.45, or the same result in two
  recordings in a row. This is what prevents rapid wrong switching.
- A "between" pitch is decided only by contrast: at least 5 semitones above a known low voice → high, and the reverse.
- **Only two Khmer voices exist.** A second or third speaker of the same kind is given the *same* voice with a small
  documented pitch change (−6 % or +6 %, SSML `<prosody pitch>`), so two men can be told apart a little. This is never
  presented as an additional voice.

**Speaking.** The chosen voice travels with its sentence through the queue, so the sentence is spoken with the voice
that belongs to its own recording even when recognition answers out of order. The 3.5.1 loudness stage (normalisation,
boost, limiter) is unchanged and applies to both voices equally.

**3.9 — Smart Dubbing 2.0 additions** (same files, web and Android identical; `docs/RELEASE_3.9.md` §2):

- **Speaker-turn cuts.** While a recording is being collected, a pause of at least 0.2 s after at least 1.2 s of
  speech is remembered. Once 0.8 s of voice has followed it, the 2.5 s before and after the pause are measured as above.
  When both are reliable and differ (different class with confidence ≥ 0.25, or ≥ 0.4 and at least 5 semitones apart),
  the recording is cut at the pause: each side is recognised and voiced on its own, and the second side starts a new
  turn (the tracker accepts it without the two-in-a-row rule). At most **6 cuts per minute** (free per-minute limits);
  only with Automatic / Original in Live media.
- **Expression.** The recording's loudness (90th percentile, dBFS) is compared with the scene's running level: ≥ 6 dB
  above → "raised" (rate +6 %, pitch +4 %); ≤ 8 dB below → "soft" (rate −6 %, pitch −3 %; whispers count). Only when the
  recording is reliable or soft. Loudness itself is still normalised, so raised lines are not louder.
- **Per-voice loudness (Android).** The leveler keeps a separate loudness measurement for each Khmer voice.

**Known limits** (by design, not bugs):

- Before 3.9 one recording was one decision. 3.9 cuts at a clear speaker change with a pause; without a pause, with
  overlapping speech or with two similar voices, a recording still gets one voice. Overlapping speech is not separated.
- Pitch alone cannot separate every pair of people; children and some men and women fall in between.
- Whispering has no pitch: the voice is held (3.9: it is spoken a little softer and slower, same voice).
- The original pauses and emotion are not copied by the Standard engine. Only Gemini Live's voice replication attempts that.

## 4. Gemini Live

Verified in Google's documentation on 7 Dec 2026 (model `gemini-4-live-translate`): when no voice is named the model
"uses instant voice replication to mirror each speaker's tone, pacing, and pitch"; a preset voice is used "for every
speaker in the session" and cannot be changed mid-stream; and "on-the-fly speaker voice matching can vary after long
pauses or during rapid multi-speaker turns". Google's 30 preset voices carry **no male/female labels**.

So:

- Automatic / Original → `live_token.php` asks for no preset voice. Whether this sounds right **in Khmer** is unknown:
  it has not been tested. Diagnostics says "done by Gemini Live itself; this app cannot measure how well".
- Male / Female → the owner may name a preset for each in `config.php` (`live.voice_male`, `live.voice_female`) after
  listening to them. They are empty by default because Google does not say which preset sounds male or female, and
  guessing would be inventing a capability.
- `live.voice_matching => false` turns replication off for everyone (the ordinary preset is used, with a note).
- An app older than 3.6 sends no `match` and gets exactly the 3.5 behaviour.

Unchanged: Gemini Live is for public media only, never confidential sessions; single-use short-lived token; the
permanent key stays on the server; free-tier gates and the automatic return to Standard.

No voice cloning is implemented by this project, and no voiceprint is stored. What Google's model does with the audio
inside a live session is Google's processing under its terms; the page read did not state data-use details, which is why
the public-media-only restriction stays.

## 5. Privacy and cost

- The Standard analysis runs on the device. Only numbers are kept, in memory, for the session: pitch, counts, temporary
  speaker numbers. Nothing is written to storage, sent to the server, or put in a report beyond those numbers.
- No permanent speaker profiles, no identification of people, no biometric voice data.
- No new provider, no new key, no new request: the same recognition, translation and voice requests as before.
  A pitch change is part of the same Azure request and the same character count.
- No paid fallback was added. When Azure's free allowance ends the app falls back to the device voice (one voice) and
  says matching is not active, exactly as the existing fallback already does.

## 6. Test results and comparison

Three kinds of evidence must be kept apart:

| Kind | Done? |
| --- | --- |
| **Simulated** (scripted services, synthetic signals, fake browser sharing) | Yes, all results below |
| **Actual API** (real Groq / Gemini / Azure / Gemini Live) | **No.** This workspace has no keys |
| **Physical device** (any phone, any Windows PC, any real film) | **No** |

Real human speech could not be obtained here (the public audio archives are blocked from this workspace), so the
closest available input was **eSpeak NG synthetic speech** in Chinese, English, French and Korean. It is a robot voice
with a configured pitch range. It proves the pitch measurement, not behaviour on films.

**6.1 Pitch measurement on eSpeak speech** (`server-node/test/speaker.espeak.test.ts`), 24 clips:

| Language | Low-pitched variants (m1, m3, m7) | Higher-pitched variants (f1, f2, f5) |
| --- | --- | --- |
| Chinese | 74 / 79 / 75 Hz → all "low" | 144 / 145 / 162 Hz → low, low, between |
| English | 92 / 103 / 104 Hz → all "low" | 176 / 190 / 200 Hz → between, high, high |
| French | 90 / 100 / 101 Hz → all "low" | 173 / 187 / 198 Hz → between, high, high |
| Korean | 93 / 104 / 105 Hz → all "low" | 178 / 193 / 204 Hz → between, high, high |

Every measured pitch lies inside the range eSpeak was configured with. The Chinese "f" variants really are produced at
about 145 Hz by eSpeak (a low pitch), which is why they are classed "low": the analysis reports the sound, not a label.

**6.2 A scene of three synthetic speakers** (low, high, low, another low, high…): speaker 1 → male voice, speaker 2 →
female voice, speaker 3 → male voice with +6 % pitch; each kept their voice on every return; no wrong switch.

**6.3 Rule tests** (synthetic signals): a tone, noise, silence and too-short speech never change the voice; a weak hint
must be heard twice; never more than six speakers; fixed choices and meetings are never analysed; the voice reaches the
right sentence in order (web session and Android pipeline).

**6.4 Speed.** Analysis time measured here (server CPU, JavaScript, while other tests were running):

| Recording length | Median | Worst of 30 |
| --- | --- | --- |
| 2 s | 5 ms | 15 ms |
| 4 s | 7 ms | 10 ms |
| 8 s | 13 ms | 24 ms |
| 12 s | 25 ms | 35 ms |

It runs beside recognition (which takes hundreds of milliseconds), so it should add nothing noticeable. **Time on a
phone was not measured**; the app measures it itself and shows it in Diagnostics ("speaker analysis time").

**6.5 The five combinations asked for**

| Combination | What was verified here | What is unknown |
| --- | --- | --- |
| Standard, fixed voice | Unchanged from 3.5.2; all regression tests pass | — |
| Standard, Smart Dubbing | Rules, order, fallbacks, diagnostics (simulated); pitch on synthetic speech | Accuracy on real films; how the two Azure voices sound when alternating; end-to-end delay |
| Gemini Live, fixed voice | Server sends the preset; app shows it | Which presets suit Khmer |
| Gemini Live, automatic | Server sends no preset; app reports "done by Gemini Live" | Everything about the sound: Khmer voice replication is untested |
| Gemini Live, original style | Same request as automatic | Same |

Accuracy, wrong-switch rate, translation accuracy, pronunciation, latency and loudness on real content **have not been
measured** and are not claimed.

## 7. Free-tier verification

| Item | Result |
| --- | --- |
| New provider, subscription, hosting, key | None |
| Extra AI request per sentence | None: the analysis is local arithmetic |
| Paid speaker identification or voice cloning | None |
| Azure voices | `km-KH-PisethNeural` (male) and `km-KH-SreymomNeural` (female) are listed in Microsoft's documentation. **Whether your Azure resource and region offer them could not be checked from here.** Open `https://live.chandyhack.com/api/check.php` after deployment: the new row "Khmer voices for Smart Dubbing (Azure)" lists what your key really offers (a free listing call, no characters used) |
| Azure free allowance | Unchanged counting and stop; a pitch variant costs no extra characters beyond the SSML attribute |
| Gemini Live | Same gates as 3.5 (off by default, free tier only, billing must be confirmed off, daily cap, cooling) |
| Paid fallback | None exists; when the free allowances end, translation stops or uses the device voice, as before |
| Keys | Still only on the server; nothing new in the APK, the website, logs or Diagnostics |

Google's page did not state the free-tier limits or session length of the live-translate model; the existing server
caps therefore stay as they are.

## 8. Physical-device checklist (owed)

For each test write: device, Android or Windows version, engine, choice, and what Diagnostics → engine showed
("automatic matching active", voice, speakers, switches, analysis time, total delay).

Content (public or licensed, 2–3 minutes each), in Chinese, English, French and Korean:

1. One man talking (news reader)
2. One woman talking
3. A man and a woman taking turns slowly (interview)
4. Fast dialogue between a man and a woman (drama)
5. Three or more characters
6. Speech over background music
7. Action scene with effects and shouting
8. Whispering or very quiet speech
9. Two people talking at once
10. A song, then speech (the voice should not change during the song)

Run each with: Standard + Female Voice · Standard + Smart Dubbing · Gemini Live + fixed · Gemini Live + Automatic ·
Gemini Live + Original Voice Style.

Note for each: was the right kind of voice used; how many wrong switches; delay compared with the fixed voice; any
jump in loudness between the two voices; clicks or overlapping voices; was the Khmer still correct.

Devices: Samsung, Xiaomi / Redmi / POCO, OPPO, vivo, Pixel (APK, internal audio, screen off and in the background,
Bluetooth); Windows Chrome and Edge (computer sound and one tab); phone browser (microphone only). iPhone and iPad
cannot capture internal audio in a browser; that is unchanged and not claimed.

Also still owed from earlier versions: the 3.5.2 Xiaomi check, the first real Gemini Live session, the Windows capture
test and the loudness check.

## 9. Rollback

- Website: upload `release/rollback-3.5.2/khmer-live-3.5.2-cpanel.zip` (keep `config.php`). The 3.6 config keys are
  ignored by 3.5.2.
- Android: `release/rollback-3.5.2/khmer-live-3.5.2.apk` with `android-3.5.2.json`. Android does not install a lower
  version over a higher one: the 3.6.0 app must be uninstalled first (its saved settings on the phone are lost).
- Code: commit `c72538b` is 3.5.2.
- Without rolling back: choosing Male Voice or Female Voice gives exactly the 3.5.2 behaviour, and
  `live.voice_matching => false` switches Gemini's replication off on the server.

## 10. Files

| Part | Files |
| --- | --- |
| Analysis and tracker | `app/src/core/speaker.ts`, `android/.../core/SpeakerMatch.kt` |
| Web engine | `app/src/core/session.ts`, `core/protocol.ts` (version 5, message `dub`), `core/providers/azure-tts.ts`, `engine/phpProviders.ts`, `engine/dubDiag.ts`, `engine/geminiLink.ts` |
| Web screens | `screens/VoiceMatchPicker.tsx` in `Home.tsx`, `Settings.tsx`, `NativeMedia.tsx`; `Diagnostics.tsx` |
| Android | `core/Pipeline.kt`, `core/SpeechQueue.kt`, `core/Voice.kt`, `core/Ssml.kt`, `VoiceEngines.kt`, `TranslateService.kt`, `GeminiRunner.kt`, `core/Api.kt`, `core/GeminiLive.kt`, `core/LiveMetrics.kt` (`DubReport`), `web/BridgeJson.kt` (bridge 6), `Prefs.kt`, `MediaActivity.kt` |
| Server | `api/_live.php` (`kl_live_voice`), `api/live_token.php` (`match`), `api/check.php` (Azure voice list), `config.sample.php` |
| Tests | `app/src/core/speaker.test.ts`, `server-node/test/session36.test.ts`, `speaker.espeak.test.ts`, `php-live.test.ts`, Android `SpeakerMatchTest`, `Dubbing36Test`, `BridgeJsonTest`, `tools/e2e-35.mjs`, `tools/e2e-33.mjs` |
