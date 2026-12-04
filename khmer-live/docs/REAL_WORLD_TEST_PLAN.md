# Real-world test plan (3.3)

Fill this in on real phones with real keys, after `GO_LIVE.md` Parts 1–7. Nothing in this table has been run yet. Until a row has a date, a phone and a result, that feature counts as **compiled, not tested**.

**Before you start**
- Server: `api/check.php` is all green.
- Phone: Profile → Diagnostics → Run the check, then copy the report.
- Write down the phone model, the Android version and the app version (Profile → About).
- **Timings:** Profile → Diagnostics → «Live translation speed» (3.3) shows the median recognition, translation, voice and total time of the current or last session and the voice-queue delay. Note the median, not the best value. Copy the report: it contains no keys, codes or transcripts.

| # | Test | How | Pass when | Date / phone / result |
|---|---|---|---|---|
| 1 | Natural Khmer voice | Diagnostics → Read a Khmer sentence; then Device test → Khmer voice | You hear Sreymom/Piseth (Azure), not the robot phone voice; the report says `voice engine ✓` | |
| 2 | English → spoken Khmer | Interpreter, someone speaks English for 2 minutes | Khmer subtitles and Khmer voice for every sentence; meaning correct | |
| 3 | Chinese → spoken Khmer | Same, Mandarin speaker or a Chinese video on a second device | Same | |
| 4 | French → spoken Khmer | Same, French speaker or video | Same | |
| 5 | Khmer ↔ foreign conversation | Conversation, your father speaks Khmer, a guest English (then Chinese) | Khmer is recognised (Azure); the guest hears/reads their language; turns switch correctly | |
| 6 | TV translation | Media → TV, phone near the TV, 10 minutes of news | Subtitles keep up; no stop; note the delay behind the TV | |
| 7 | YouTube / TikTok internal audio | Android app → Media → "Phone audio", allow screen-audio capture, play a video | The video's own audio is translated without the microphone; apps that block capture show a clear message | |
| 8 | Ducking and simultaneous playback | Same, audio mode **Khmer priority** (default), then **Both** and **Khmer only** | Priority: the original gets quieter while Khmer speaks and comes back after. Both: both audible. Khmer only: original very low | |
| 9 | Bluetooth headphones / AirPods | Device test → route; then test 2 and 8 with each headset | The route shows the headset; Khmer voice comes through it; no echo into the microphone | |
| 10 | Latency | Timing panel during tests 2, 5 and 6 | Note the median total time per sentence. Target 1–2 s; realistic with free services 3–7 s, 2–4 s with Azure streaming | |
| 11 | Stability | Media → TV for 2 hours, screen on, charger connected | No crash, no growing delay, phone not overheating; saved meeting reopens | |
| 0 | **Permissions (do this first, 3.3.2)** | The ten steps in `docs/ANDROID_PERMISSIONS_HOTFIX.md` on the Galaxy Z Fold | Every step as described there; send the Diagnostics report | |
| 12 | Home screen with your father | Fresh install → guided setup (Khmer, voice, microphone test, headphones) → Start | He finishes setup without help; the Start button and the six sections are understood; no clipped Khmer | |
| 13 | New TikTok video | Android app, phone audio, TikTok; swipe to the next video while a long translation is playing | Within a few seconds: "New video…" and the old translation stops; if not, **Skip** in the floating controller stops it at once | |
| 14 | Falling behind | Fast news for 10 min, Khmer priority | The delay badge appears; **Catch up** jumps to live; subtitles of skipped sentences stay | |
| 15 | Headphones unplugged | During translation with AirPods / Samsung Buds / wired: take them off or disconnect | Translation pauses with the message; nothing comes out of the loudspeaker; reconnect within 2 min → resumes (Android) | |
| 16 | Phone call | Receive a call during translation | Translation pauses; after the call it continues by itself; a pause you pressed is not undone | |
| 17 | Original audio vs Khmer | Same video in Khmer priority, Mixed, Khmer only; change Khmer volume and speed | Priority ducks the original while Khmer speaks; Khmer only lowers it most (Android ducks; it cannot fully mute other apps); levels return to normal after Stop | |
| 18 | Voice preview | Settings → Preview voice; Android media screen → Test voice (female, male) | Natural Khmer voice; a clear message if it is unavailable; never a paid service | |
| 19 | Battery | 1 hour of media translation, screen off; then leave it silent for 20 min | Battery use noted in Android settings; capture stops by itself after 15 min of silence with a notification | |
| 20 | Weak internet | Walk to a weak signal / switch Wi-Fi off for 3 min during translation | "Reconnecting", then translation continues; after a long outage it pauses with a clear message and Resume works; no duplicated sentences | |

**Known limits to keep in mind (from the providers' official pages, 4 Dec 2026)**
- Azure F0 allows **one recognition at a time**: two phones using Khmer recognition simultaneously → the second is refused.
- Azure F0 allows **20 voice requests per 60 s**: very fast news can exceed this, and the voice then falls back to the phone's voice for a moment.
- Azure F0 gives 5 recognition hours and about 9 voice hours per month. When they are used up, FREE mode stops recognition instead of paying.
- Groq Whisper: 20 requests/min and 8 audio hours/day per model.

**If something fails:** copy the Diagnostics report, note the test number and roughly the time, and send both. The report contains no keys or access codes.
