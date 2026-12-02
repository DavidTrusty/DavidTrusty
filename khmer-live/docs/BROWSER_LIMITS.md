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
2. **⚠ Android: which microphone is used with Bluetooth earbuds is not documented.** Using a Bluetooth microphone makes Chrome switch the earbuds to the call profile. The app asks for the default microphone without echo cancellation, which is expected (not confirmed) to stay on the phone's microphone with normal Bluetooth sound. Settings → Microphone lets the user pick another input if the phone lists several.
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
