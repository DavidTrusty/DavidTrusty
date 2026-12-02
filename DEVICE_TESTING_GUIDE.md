# Device testing guide

How to run KH GoPay on your own iPhone and Android phone. **None of these steps has been executed yet** — the app has only been tested in a browser (see `TEST_REPORT.md`). Expect to find and report issues the first time.

## 0–1. Fastest route: Expo Go

Follow **`START_HERE.md`** — one command (`npm run demo`) starts the database, server and Expo, and it walks through connecting the iPhone step by step. Android is the same except you scan the QR from inside the Expo Go app.

**Limits of Expo Go:** Face ID does not work on iPhone inside Expo Go (the app says so and uses the passcode); the app icon, name and splash screen are Expo's. For those you need a development build.

## 2. Full functionality — development build (EAS)

You need a free Expo account; for iPhone also an **Apple Developer Program** membership (paid).

```bash
npm install -g eas-cli
cd apps/mobile
eas login
eas init                       # creates the project and writes the projectId into app.json
```

**Android (APK you can install directly):**
```bash
eas build --profile development --platform android
```
When it finishes, open the build link on your phone, download the `.apk`, allow "install unknown apps", install. Then run `npm run demo -- --dev-client` on the computer and open the app. Debug development builds allow plain-HTTP connections to your computer; the `preview` release APK does not, so it needs an https API address.

**iPhone:**
```bash
eas device:create              # register your iPhone (opens a link to install a profile)
eas build --profile development --platform ios
```
Install from the build link, enable *Settings → Privacy & Security → Developer Mode*, then `npm run demo -- --dev-client`. The iOS build permits plain HTTP to local-network addresses only.

## 2b. Standalone iPhone preview (internal distribution + over-the-air updates)

The owner's chosen route. Step-by-step Windows instructions: **`IPHONE_PREVIEW.md`**. The app is installed from an EAS `preview` build (ad hoc, registered iPhones only). It opens without Expo Go or Metro, talks to the server on the PC (`npm run server`) at an address set in the app, and receives JavaScript updates from the EAS Update channel `preview` (runtime `preview-2`).

Standalone iPhone preview checklist:
- [ ] App icon on the home screen; opening it shows the obsidian splash, then the app. Expo Go is not involved.
- [ ] First launch asks for **Local Network** access; after **Allow**, typing `PC-IP:4000` on the connection screen and **Test and save** connects.
- [ ] Profile → App → **Server address** shows the saved address. A wrong address shows "No answer…"; changing back works without signing out.
- [ ] Demo pill, DEMO stamp, "Payment simulated" and receipt watermark all visible; a full scan → pay → receipt works.
- [ ] Face ID prompt says "KH GoPay uses Face ID…" and works (this does not work in Expo Go).
- [ ] Camera scanning works; "Choose photo" asks for photo access; nothing asks for the microphone.
- [ ] Profile → App → **App updates** shows channel `preview`, runtime `preview-2`, "Built-in version".
- [ ] Receipt → **Share** → **Share as image (JPG)**: the share sheet shows the receipt picture. **Save Image** puts it in Photos (iOS asks once for permission to add photos). Sending it in Telegram/WhatsApp shows the black-top receipt with the DEMO stamp and the not-paid notice.
- [ ] **Share as PDF** sends the A4 document, which fits on one page.
- [ ] After `eas update --channel preview …`: close and reopen the app twice (or Check for updates → Restart). The change appears and the row shows "update xxxxxxxx".
- [ ] Existing accounts and payment history are present.

## 3. Shareable test builds (no computer needed afterwards)

Not used at the moment: the owner has chosen not to host the backend. These builds would talk to an API you host somewhere reachable (set `EXPO_PUBLIC_API_URL` to an **https** address in the `eas.json` profile `env`). They still run in demo mode.

| Goal | Command | Result |
|---|---|---|
| Android APK for testers | `eas build --profile preview --platform android` | installable `.apk` |
| iOS TestFlight | `eas build --profile testflight --platform ios` then `eas submit --profile testflight --platform ios` | build in App Store Connect → TestFlight (internal testers need no App Review) |
| Android App Bundle for Play | `eas build --profile play-internal --platform android` (`.aab`), `eas submit --profile play-internal --platform android` | internal testing track |

Before TestFlight/Play: confirm the bundle ID `com.khgopay.app` is available to you, create the app records in App Store Connect / Play Console, and review store policies for financial apps (a demo-only finance app may be questioned in review — internal testing avoids public review).

## 4. What to test on each phone

Tick each item on **both** platforms and note the device model and OS version.

**Onboarding and sign-in**
- [ ] Four onboarding slides swipe smoothly; illustrations animate.
- [ ] Register with email, and separately with a mobile number + country code.
- [ ] Create passcode; enable Face ID / fingerprint (development build).
- [ ] Close and reopen the app → lock screen → biometrics or passcode unlocks.
- [ ] Leave the app in the background for more than a minute → it locks.

**First launch**
- [ ] Amber "Demo mode" strip is visible on every screen and does not overlap the clock/notch.
- [ ] With the computer's server stopped, opening the app shows "Can't reach KH GoPay" with the address it tried; starting the server and tapping *Try again* recovers.
- [ ] Demo account "Alex Morgan" shows one Visa and one Mastercard under *Cards*; switching the default works.

**0.3.1 background — check on the phone**
- [ ] Home, Rates, Activity, Profile, Pay and the result screen start with a black band reaching up behind the clock and battery, with a thin lime line along its bottom.
- [ ] The clock/battery icons are white over the band and turn dark again on plain screens (Cards, receipt, notifications).
- [ ] Pull down on Home or Rates: no white gap appears above the band.
- [ ] The amber "Demo mode" pill, the DEMO stamp and "Payment simulated" are all easy to read on the black.

**0.3.0 redesign — new things to check**
- [ ] Five tabs at the bottom: Home, Rates, Scan (big, middle), Activity, Profile. Scan is easy to hit with a thumb.
- [ ] Home: swipe between the Visa and Mastercard; the card you stop on shows "PREFERRED" and is still preferred after closing and reopening the app.
- [ ] Rates: switch USD/KHR, type an amount, swap, search "yen", star a currency (still starred after reopening), pull to refresh, then turn on airplane mode and reopen Rates — the saved-rates warning appears.
- [ ] Pay: after scanning, one screen shows amount, rate, fee and card total; the button says "Pay A$…" with the exact total; typing a riel amount updates the total within a second.
- [ ] Result: check animation plays smoothly; "Payment simulated" badge, DEMO stamp, warning visible.
- [ ] **Share receipt** → share sheet offers your apps; send the PDF to yourself in Telegram / WhatsApp / Messenger / Mail; open it — watermark visible, Khmer text correct (try with the app in Khmer).
- [ ] **Save PDF** → iPhone: "Save to Files" works; Android: pick Downloads, file appears as `KH-GoPay-DEMO-KHG-….pdf`.
- [ ] Receipt screen → **Print** opens the system print dialog; "Compact" layout gives a narrow receipt.
- [ ] Profile → Appearance → Dark: smooth fade, everything readable. With iOS *Settings → Accessibility → Motion → Reduce Motion* on, animations stop but everything still works.
- [ ] Profile → Cards → Billing currency: set USD on a card; paying a USD QR with it shows no exchange rate.

**Scanner (most important)**
- [ ] First open asks for camera permission with a clear explanation. Deny → helpful message + *Open settings*.
- [ ] Scan a demo code: on a second screen open *Testing laboratory → Demonstration KHQR codes → tap one*, or display/print `apps/mobile/e2e/screenshots/12-lab-demo-qr.png`.
- [ ] **Scan real KHQR codes** (ABA, ACLEDA, Wing, Canadia, FTB, Bakong; static and dynamic; USD and KHR; printed stickers and phone screens). For each: name, bank, currency, amount shown correctly? Recipient is labelled **"not verified"**? Note any code that fails with its error message, and photograph it for debugging.
- [ ] Autofocus on small/far/angled codes; glare; low light with the torch on.
- [ ] *Choose from photos* with a screenshot of a KHQR.
- [ ] When a real code is rejected, *Copy scanned code* copies the text; paste it into a note and send it with the error message.
- [ ] A non-payment QR (a URL) and a damaged code are rejected with a clear message, without repeated buzzing.

**Payment**
- [ ] Static code: enter amount (riel has no decimals). Dynamic code: amount locked.
- [ ] Review screen: rate, timestamp, markup, fee and total are readable; countdown runs.
- [ ] Confirm with Face ID / fingerprint; cancel it and use the passcode instead.
- [ ] Success animation (circle, ripple, tick) is smooth and the haptic feels right.
- [ ] Success screen and receipt both show the red **DEMO** stamp and the notice "The merchant has NOT been paid"; a screenshot of either could not be mistaken for a real payment.
- [ ] Pay once with the Visa and once with the Mastercard (change card on the amount screen).
- [ ] *Export PDF* and *Share* open the system sheet; the PDF has the watermark and Khmer text renders.
- [ ] In the laboratory, try each scenario (insufficient funds, declined, bank timeout, failed KHQR transfer, delayed confirmation, automatic reversal) and the duplicate test.
- [ ] Turn on airplane mode on the review screen, confirm → "couldn't confirm" message → turn network on → *Check payment status*.

**Look and feel**
- [ ] Light and dark mode; larger system text sizes (Accessibility) do not break layouts.
- [ ] Khmer: no broken or clipped characters, especially on buttons and the tab bar. Chinese renders.
- [ ] Notch/Dynamic Island, Android gesture bar and the demo banner do not overlap content.
- [ ] Tablet and foldable (folded, unfolded, rotated): content stays centred and readable.
- [ ] VoiceOver / TalkBack can complete a payment.

**Remember:** in demo mode the merchant receives **no money**. Never tell a real merchant they have been paid.

## 5. Automated device flow (optional)
Install [Maestro](https://maestro.mobile.dev), start an emulator or connect a phone with a development build, then `maestro test apps/mobile/.maestro/demo-payment.yaml`.

## 6. Reporting problems
Record: phone model, OS version, Expo Go or development build, steps, what you expected, a screenshot. For scanner issues include a photo of the code (cover the merchant name if you prefer).

## 7. Results log (fill in as you test)

| Date | Device + OS | Expo Go / dev build | Area | Result | Notes |
|---|---|---|---|---|---|
| | | | | pass / fail | |

For each real KHQR code: bank, static or dynamic, USD or KHR, printed or on a screen, decoded correctly (yes/no), error message if any.
