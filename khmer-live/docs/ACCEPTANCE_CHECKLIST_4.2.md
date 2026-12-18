# Khmer Live 4.2: phone checklist (owner)

Nothing in 4.2 has been tried on a phone or against the real Azure or Gemini services. Only you can check these. Tick each line, and write down what you saw when something looks wrong. Diagnostics → Copy report gives a report with no keys and no text.

**Before you start:** install the 4.2 APK over 4.1.1 (it must install as an update, with no uninstall), and upload the 4.2 ZIP to the server (deployment chat).

## A. Nothing got worse

- [ ] The app opens on the same home screen and your settings are still there.
- [ ] Live Media starts with one tap and translates a YouTube video as before: internal sound, never the microphone.
- [ ] The phone screen stays off for 10 minutes and translation continues (no false "No internet").

## B. Compare voices (Settings → Voice → Compare voices)

- [ ] Each sample (everyday, news, film, formal) plays for: Azure male, Azure female, Gemini voices (only if enabled on the server), and the phone's voice.
- [ ] The label under each sample names the voice that **really** spoke. If Gemini is off, it says so and does not play another voice instead.
- [ ] Choose a preferred male and a preferred female voice, close the app, open it again: the choice is kept.

## C. Hours of natural voice

- [ ] Watch Live Media for 1 hour with headphones or Bluetooth: the voice stays comfortable, at the same loudness, and with no gaps longer than the original speech.
- [ ] Do the same on the phone's loudspeaker with boost +6 dB: loud enough and without crackling.
- [ ] A 3–6 hour session (one day, normal use): note whether any restart was needed (there should be none) and how warm the phone got.

## D. When Azure runs out (you will see this a few days into the month)

- [ ] A short notice says the voice changed (for example to Gemini or the phone's voice). Translation **continues by itself**, with no restart and no new "Start now" permission.
- [ ] A man in the video still gets a male voice, and a woman a female voice, if the new voice offers both.
- [ ] AI Usage → Voice shows Azure as "used up until 1 …" and counts the switch.
- [ ] On the 1st of the next month the Azure voice returns by itself.
- [ ] (Only if Gemini is enabled) The next day Gemini returns by itself after its daily limit.

## E. AI Usage → Voice

- [ ] It shows which voice speaks now, each Azure resource, characters today and this month, estimated hours left, and the number of switches.
- [ ] Every number carries a label: *measured*, *provider-reported* or *estimate*.
- [ ] After a few days, write down **characters per hour (measured)**. It replaces the 17 600 assumption in `docs/VOICE_CAPACITY_4.2.md`.

## F. Things that must never happen

- [ ] No API key is shown anywhere: settings, diagnostics, copied report.
- [ ] No charge appears in the Azure or Google billing pages.
- [ ] The microphone indicator never lights up during Live Media.
