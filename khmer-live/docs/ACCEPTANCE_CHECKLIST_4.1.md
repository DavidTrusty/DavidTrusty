# Khmer Live 4.1 — physical-device checklist (Prism Liquid Glass and motion)

**Nothing in this list has been done yet.** Everything in 4.1 was checked only in headless Chromium, which uses simulated engines, a fake microphone and camera, and emulated phone, tablet and desktop sizes. The Android screens were checked only as JVM (Robolectric) renders.

The 4.0 whole-app checklist (`docs/ACCEPTANCE_CHECKLIST_4.0.md`) still applies. 4.1 changes appearance and motion, not translation logic. Run this list on top of it, after the deployment chat installs the 4.1 ZIP and APK (only once the owner approves deployment).

Write *pass / fail / note* in the last column. For anything visual, a screenshot is the most useful thing to send back.

Suggested devices:
- the owner's Samsung (Android 14/15);
- the Xiaomi/Redmi;
- the Galaxy Z Fold, folded, unfolded and in split screen;
- an iPhone (Safari website);
- an iPad or Android tablet in both orientations;
- a Windows PC with Chrome or Edge;
- Bluetooth headphones.

## A. Install and appearance

| # | Check | Result |
|---|---|---|
| A-1 | Android: the 4.0.0 app offers 4.1.0 (signed manifest). It installs only after you confirm in Android's installer, without uninstalling. Settings, sign-in, Library, dictionary and app lock are kept. | |
| A-2 | After the update a Monochrome user sees **Prism** (light or dark as before). Choosing Monochrome again in Profile → Appearance → Other designs is kept after restarting. | |
| A-3 | Prism Light and Prism Dark both look calm and readable. No pink, no rainbow. Text is clear in sunlight (light) and at night (dark). | |
| A-4 | System appearance follows the phone's dark mode. | |
| A-5 | Khmer text never has vowels cut off on any screen: home, text, conversation, Live media, camera overlays, subtitles, settings. Check large text too. | |
| A-6 | «ខ្មែរ \| English» switches instantly and changes nothing else. | |
| A-7 | TalkBack (Android) / VoiceOver (iPhone): the Start button, orb, tabs (selected tab announced), switches (on/off announced) and quick text box are announced sensibly. | |

## B. Home

| # | Check | Result |
|---|---|---|
| B-1 | Home order: brand row → heading → interpreter stage with orb and ONE Start button → quick text → Live media (largest) → interpreter + conversation → camera / meeting / audio → six small tiles. Nothing feels crowded. | |
| B-2 | Quick text: type a sentence, press → and the text translator opens with that text and language pair. **Paste** reads the clipboard only when tapped. | |
| B-3 | The swap button rotates and swaps the pair. Auto never becomes the target. | |
| B-4 | Tablet / Fold unfolded / desktop: the stage sits beside quick text and Live media. In landscape the navigation is a **side rail** and nothing is hidden behind it. | |
| B-5 | Narrow phone (≈ 360 px): "Khmer Live" and the language switch fit, and nothing overlaps. | |

## C. Orb and waveforms (real states, real levels)

| # | Check | Result |
|---|---|---|
| C-1 | Idle: the orb breathes slowly in blue/violet and nothing else moves. | |
| C-2 | Live interpreter, listening: the orb's rings grow and shrink **with your voice**, and are calm in silence. | |
| C-3 | Translating: blue/violet flow with a thin arc. It looks like processing, not sound. | |
| C-4 | Speaking (website / web engine): aqua ripples follow the Khmer voice and stop when it ends. | |
| C-5 | Android native Live media: the orb shows the state (listening / translating / speaking) but **no fake level**. The waveform shows dots when no level exists. | |
| C-6 | Turn Wi-Fi off during a session: amber "reconnecting" pulse, then recovery. At a temporary limit: calm violet "waiting". | |
| C-7 | The orb never covers the state label or any button, on phone, tablet and desktop. | |
| C-8 | Live media screen: session time counts up. The engine selector, Smart Dubbing, boost, transcript and connection indicator are all reachable. | |

## D. Motion, reduced motion, reduced effects

| # | Check | Result |
|---|---|---|
| D-1 | Page changes, tab changes (gliding indicator), segmented controls, swaps and result reveals feel smooth and never make you wait. | |
| D-2 | Android *Remove animations* / iPhone *Reduce Motion* on: the orb is still and nothing loops. | |
| D-3 | Profile → Appearance → **Reduced effects** on: no blur, glows or moving light; the app still looks finished. | |
| D-4 | On an older or low-memory phone: reduced effects turn on by themselves (a simpler orb, no blur; the Profile switch shows only your own choice). Scrolling stays smooth. | |
| D-5 | Wrong access code: the field shakes and turns red. The right code still signs in. Security is unchanged. | |

## E. Camera, subtitles, mini window

| # | Check | Result |
|---|---|---|
| E-1 | Camera live: corner guides and a scan line until the first translation. Overlays have a soft blue rim and fade in. **The text is read as well as in 4.0** (compare a menu or sign in both versions). | |
| E-2 | Freeze, zoom, flash and import work as in 4.0. | |
| E-3 | Android floating subtitles: rounded panel, opacity slider, compact/expanded (double tap), original + Khmer, light/dark/no background. Each line appears **with the voice**, not later than in 4.0. | |
| E-4 | Floating controller and the capture, permission and update screens look like Prism and say the same things as before. | |
| E-5 | Windows Chrome/Edge mini window: Prism gradient window, glass subtitle panel, gradient Stop. Original and A−/A+ work. Timing is unchanged. | |

## F. Performance and battery (measure — no claim was made)

| # | Check | Result |
|---|---|---|
| F-1 | Cold start of the app (tap icon → home): seconds, compared with 4.0 on the same phone | |
| F-2 | 30 minutes of Live media (YouTube) with the screen on and then off: battery % used in 4.0 vs 4.1 (same phone, same video, same brightness) | |
| F-3 | Phone temperature after 30 minutes: 4.0 vs 4.1 | |
| F-4 | Leave the app on the home screen for 10 minutes: battery % (the orb's idle breathing should cost almost nothing) | |
| F-5 | Live media audio, camera reading and translation speed feel the same as 4.0 (Diagnostics latency figures) | |

## G. Features that must still work (spot check)

Standard and Gemini engines; Smart Dubbing male/female/original voice style; Android internal capture; Windows system sound; continuous Live media for more than 10 minutes; reconnection; rate-limit recovery; boost and limiter; Bluetooth; floating subtitles; history and replay; camera overlays and ML Kit; Translate Anywhere (selection menu, shortcut, share); automatic two-way conversation; the four styles; dictionary; offline saved phrases and cached translations; saved documents; app lock; automatic update check.

| # | Check | Result |
|---|---|---|
| G-1 | Each feature above opened and used once on the owner's phone | |
