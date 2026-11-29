# Device testing guide

How to run KH GoPay on your own iPhone and Android phone. **None of these steps has been executed yet** — the app has only been tested in a browser (see `TEST_REPORT.md`). Expect to find and report issues the first time.

## 0. One-time setup on your computer

1. Install **Node 22** and **Docker Desktop**; clone the repository.
2. In the repository folder:
   ```bash
   npm install
   docker compose up -d postgres
   cp apps/api/.env.example apps/api/.env      # then change SEED_ADMIN_PASSWORD
   npm run api:migrate && npm run api:seed
   npm run api:dev                              # leave running (port 4000)
   ```
3. In a second terminal: `npm run mobile:start` (leave running). A QR code appears.
4. Phone and computer must be on the **same Wi-Fi**. Allow Node through the computer's firewall (ports 8081 and 4000).
   The app finds the API automatically at `http://<your computer's IP>:4000`. If it cannot, open *Profile → Testing laboratory → API server* in the app and type that address (or set `EXPO_PUBLIC_API_URL` in `apps/mobile/.env`). On guest/office Wi-Fi that isolates devices, use your phone's hotspot or `npx expo start --tunnel` plus a tunnel for port 4000.

## 1. Fastest preview — Expo Go

1. Install **Expo Go** from the App Store / Google Play. It must support **SDK 58**.
2. iPhone: open the Camera app, point at the terminal QR, tap the banner. Android: open Expo Go → *Scan QR code*.
3. The app loads. Choose *I already have an account → Explore with a demo account*, or create an account (the verification code is shown on screen in demo mode).

Works in Expo Go: all screens, KHQR camera scanning, torch, gallery import, payments, receipts, languages.
**Limits of Expo Go:** Face ID does not work on iPhone inside Expo Go (the passcode is used instead); the app icon/name/splash are Expo's. For those you need a development build.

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
When it finishes, open the build link on your phone, download the `.apk`, allow "install unknown apps", install. Then run `npx expo start --dev-client` on the computer and open the app.

**iPhone:**
```bash
eas device:create              # register your iPhone (opens a link to install a profile)
eas build --profile development --platform ios
```
Install from the build link, enable *Settings → Privacy & Security → Developer Mode*, then `npx expo start --dev-client`.

## 3. Shareable test builds (no computer needed afterwards)

These builds talk to an API you host somewhere reachable (set `EXPO_PUBLIC_API_URL` to an **https** address in the `eas.json` profile `env`). They still run in demo mode.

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

**Scanner (most important)**
- [ ] First open asks for camera permission with a clear explanation. Deny → helpful message + *Open settings*.
- [ ] Scan a demo code: on a second screen open *Testing laboratory → Demonstration KHQR codes → tap one*, or print `apps/mobile/e2e/screenshots/12-lab-demo-qr.png`.
- [ ] **Scan real KHQR codes** (ABA, ACLEDA, Wing, Canadia, FTB, Bakong; static and dynamic; USD and KHR; printed stickers and phone screens). For each: name, bank, currency, amount shown correctly? Recipient is labelled **"not verified"**? Note any code that fails with its error message, and photograph it for debugging.
- [ ] Autofocus on small/far/angled codes; glare; low light with the torch on.
- [ ] *Choose from photos* with a screenshot of a KHQR.
- [ ] A non-payment QR (a URL) and a damaged code are rejected with a clear message, without repeated buzzing.

**Payment**
- [ ] Static code: enter amount (riel has no decimals). Dynamic code: amount locked.
- [ ] Review screen: rate, timestamp, markup, fee and total are readable; countdown runs.
- [ ] Confirm with Face ID / fingerprint; cancel it and use the passcode instead.
- [ ] Success animation and haptic feel right. Receipt shows the DEMONSTRATION watermark.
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
