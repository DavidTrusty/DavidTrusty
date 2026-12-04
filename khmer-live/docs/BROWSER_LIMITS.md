# What a web app (PWA) can and cannot do — iPhone Safari and Android Chrome

Sources: MDN browser-compat data (read directly), WebKit and Chromium bug reports (search summaries; the bug trackers were not reachable from the build environment). **None of this was tested on a physical phone for this project.** Items marked ⚠ should be the first things checked on real devices.

## Works

| Capability | iPhone / iPad (Safari, home-screen app) | Android (Chrome, installed app) |
|---|---|---|
| Add to Home Screen, own icon, full screen | Yes (Share → Add to Home Screen). Launch image shown when the screen size matches one of the 18 provided. | Yes (Install app). Splash made from icon + colours. |
| Microphone (`getUserMedia`) | Yes over HTTPS, in a home-screen app since iOS 13.4. | Yes over HTTPS. |
| Playing generated speech (Web Audio) | Yes, after the user's tap on Start. | Yes. |
| Keep the screen on (Wake Lock) | Safari 16.4+; in **home-screen apps only from iOS 18.4** (earlier it silently did nothing). | Chrome 84+. |
| Direct streaming to Azure Speech (WebSocket) | Yes. | Yes. |

## Limits that shape the app

1. **⚠ iPhone: the phone's microphone and AirPods cannot be combined.** As soon as a web page uses the microphone, iOS switches AirPods to their hands-free (call) profile: the AirPods' own microphone is used and the sound quality drops. If the page selects "iPhone Microphone" instead, iOS moves the sound to the phone's loudspeaker (WebKit bugs 241632, 282939). A web page has no control over this. Consequences for TV mode on iPhone:
   - with AirPods: the television is heard through the AirPods' microphones (designed for the wearer's voice, not a TV across the room) and the Khmer voice has telephone quality;
   - alternative: **wired earphones** (Lightning/USB-C without a microphone) keep the phone's microphone and normal sound quality — likely the best iPhone setup for the PWA;
   - a native app does not have this limit (see `NATIVE_APP.md`); this is the main reason to build one later.
2. **⚠ Android: by default Chrome picks the Bluetooth microphone — the app works around it, unverified.** Reading Chromium's source (`audio_manager_android.cc`, `aaudio_stream_wrapper.cc`):
   - Chrome lists its inputs as "Speakerphone", "Headset earpiece", "Wired headset", "Bluetooth headset"; for the default it prefers wired, then USB, then **Bluetooth**, then the phone;
   - it switches the phone to "call" audio mode — which moves Bluetooth earbuds to their low-quality hands-free profile — only when echo cancellation, noise suppression or gain control is requested.

   So the app (a) asks for the microphone with **all three turned off**, (b) when a Bluetooth input is listed, selects the input named **"Speakerphone"** (the phone's own microphone) by itself, and (c) raises a quiet television with its own gain instead. *This is an inference from source code. Whether Galaxy Buds then stay in normal quality while the phone's microphone records has to be confirmed on a device* — test 2 in the matrix below. Settings → Microphone lets the user choose any listed input.
3. **No microphone with the screen off or the app in the background** (both platforms; WebKit bug 226620). A home-screen web app is suspended. The app therefore keeps the screen on while translating, and when the app is opened again it reconnects the microphone by itself. Lock-screen and background operation need a native app.
4. **The app cannot know whether headphones are connected.** Browsers do not report the output device (iOS reports nothing; Android Chrome sometimes reveals it through device names). The chip under the language line shows the app's guess and can be **tapped to switch between "headphones" and "phone speaker"**. It matters in two cases: on the speaker the microphone is closed while the Khmer voice plays (so it does not hear itself), and a hint to use headphones is shown.
5. **iPhone may ask for microphone permission again** each time the app is opened (permission is not always remembered for home-screen apps). The app requests it only when Start is pressed and keeps the same stream.
6. **iPhone sound can be quiet or come from the earpiece** while the microphone is active (the system treats it like a call). The app sets the page's audio session to "play and record" at start and resets it at stop, which is the reported remedy. ⚠ Verify volume on a real iPhone.
7. **Choosing the output device** (`setSinkId`) is not available on Android Chrome; on Safari 18.4+ it exists but is reported unreliable. The app does not rely on it.

## How the app avoids translating its own voice

- TV and meeting mode: anything recognised as **Khmer** is ignored on principle — the target language is never a source. This works regardless of device or routing.
- Conversation mode (Khmer is a source): while the Khmer or foreign voice is playing through a loudspeaker the microphone is closed (half-duplex), unless the user has indicated headphones.
- Browser echo cancellation is deliberately off: it is tuned for a voice near the phone and suppresses a distant television.

## Hosting limits (GoDaddy shared cPanel) and how the design fits them

| Limit | Consequence |
|---|---|
| No long-running processes, no WebSocket server | Audio does **not** pass through the hosting. The browser streams to Azure directly with a 10-minute token from `api/token.php`. |
| PHP requests are short-lived (typically 30–120 s) | Every PHP endpoint is a short request. The longest (`translate.php`) lasts as long as one sentence takes to translate. |
| Streamed responses may be buffered by the host | `translate.php` streams, but the app works identically if the whole answer arrives at once (≈0.3–1 s later for the first Khmer words). |
| Outbound HTTPS | Required (cURL to Azure and to the translation service on port 443). Normally allowed. |
| Node.js | Not needed. |

If recognition latency with the free Whisper option is not acceptable and Azure's price is, nothing else needs to change. A VPS is only needed for things PHP hosting cannot do: running FreeLLMAPI, or the optional Node relay for a future native app. Cheapest reliable options if that day comes: a free-tier cloud VM or a ~$4–6/month VPS.

## Device test page and test matrix

Settings → សាកល្បងឧបករណ៍ (Device test) is made for trying one phone with one pair of headphones. It lists the microphones the browser offers, lets you pick one and switch the browser's sound processing on or off, **records five seconds and plays them back** (so you hear whether the microphone picked up the television, and whether the headphones stayed in good quality), tries the phone's own Khmer voice, and produces a text report to copy and send back. It reports what the browser exposes; the two yes/no questions are answered by the person.

Nothing below has been run on a device.

| # | Device | Setting on the Device test page | What to note |
|---|---|---|---|
| 1 | Samsung phone + Bluetooth earbuds, Chrome | microphone "Default", processing **on** | expected: earbuds drop to call quality, their microphone is used |
| 2 | same | microphone "Speakerphone", processing **off** | does the earbud sound stay good? did the phone hear the TV? (this is what the app does by itself) |
| 3 | same | microphone "Headset earpiece", processing off | same questions |
| 4 | same, Samsung Internet browser | repeat 1–3 | any difference |
| 5 | iPhone + AirPods, Safari tab and home-screen app | microphone "Default" | expected: AirPods in call quality, AirPods microphone |
| 6 | same | microphone "iPhone Microphone" | where does the sound come out? |
| 7 | same | processing off vs on | crackling, route, volume |
| 8 | iPhone / iPad / Samsung tablet, wired or USB-C earphones without microphone | microphone "Default", processing off | the expected best case for a web app |
| 9 | Android | "Try the phone's Khmer voice" | is a Khmer voice listed (`khmerVoices` in the report)? how does it sound? |
| 10 | every device | Start in the app with the headphones on, 10 minutes of television | subtitles, voice, delay; then Settings → Usage |

## 3.5: computer and tab sound on desktop Chrome / Edge

A desktop browser can hand a page the sound of the whole computer or of one tab, but only through its own sharing dialog, every time, with the user's choice. Khmer Live uses exactly that (Live Media → Computer / One tab) and keeps the audio only.

| | Windows Chrome / Edge | macOS Chrome | Firefox, Safari | Phones and tablets |
|---|---|---|---|---|
| Whole-system sound | offered by the dialog ("Also share system audio") — **expected, not tested** | system audio generally not offered; use One tab | not available | not available (use the Android app) |
| One tab's sound | expected | expected | not available | not available |
| Leaving this page's own sound out of a system capture | requested (`restrictOwnAudio`); the app shows what the browser confirmed | — | — | — |

Limits that no website can remove: the dialog cannot be skipped or pre-answered; a page cannot capture sound without it; DRM-protected players may share silence; when the browser cannot exclude the page's own sound, the app pauses listening while the Khmer voice speaks and says so. Nothing in this section has been run on Windows.
