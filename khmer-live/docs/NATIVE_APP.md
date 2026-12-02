# Turning Khmer Live into a native app later

The PWA cannot do three things that a native app can (details in `BROWSER_LIMITS.md`):

1. use the **phone's own microphone while AirPods / Bluetooth earbuds play** in full quality (decisive for TV mode on iPhone);
2. keep translating with the **screen locked** or the app in the background;
3. know and control the audio route (detect headphones, choose the microphone reliably).

The project is structured so that this is an addition, not a rewrite.

## What is already in place

- `app/` is a React Native (Expo SDK 58) project. All screens, the theme, the Khmer strings and the client logic are platform-neutral; the PWA is simply its web export.
- `app/src/audio/AudioIO.native.ts` — a native audio implementation written on `react-native-audio-api` 1.0.2 with the routing recipe from research: iOS category `playAndRecord` with `allowBluetoothA2DP` and **without** `allowBluetoothHFP` (keeps the built-in microphone and high-quality Bluetooth output), no voice processing; on Android the built-in microphone is pinned and re-pinned on route changes; a foreground-service notification keeps the microphone alive in the background.
- `app.json` already declares the microphone permission, the iOS `audio` background mode and the Android foreground-service types.
- `app/src/engine/link.ts` — the app reaches the engine through a `Link`. The PWA uses `localLink` (engine in the app + PHP backend). A native app can use the same `localLink` if the Azure SDK is loaded natively, or `wsLink` to the Node relay in `server-node/` (set `EXPO_PUBLIC_BACKEND=relay`).

**Status: the native code has never been compiled or run.** It type-checks. Expect a few days of device work.

## Open decisions for the native build

- **Engine location.** The Azure Speech *browser* bundle needs a web view. Options: (a) run the engine on the Node relay (`server-node`, needs a host that allows a long-running process — not GoDaddy shared hosting); (b) use Azure's native iOS/Android Speech SDKs through a small native module; (c) keep the engine in a hidden web view. (a) is the least work and is already tested with simulated providers.
- **Echo cancellation on the phone speaker.** Kept off (it would force the call profile on Bluetooth); the half-duplex guard is used instead.

## Build steps (when you get there)

Requirements: an Expo account (free); for iPhone an Apple Developer account ($99/year); builds run in Expo's cloud (EAS), so Windows is fine.

```bash
cd khmer-live/app
npm install
npm install -g eas-cli
eas login
eas build:configure                      # creates eas.json; choose a "development" or "preview" profile
# set in eas.json → build.preview.env:  EXPO_PUBLIC_BACKEND, EXPO_PUBLIC_SERVER_URL, (optional) EXPO_PUBLIC_ACCESS_CODE

eas build --platform android --profile preview   # → an .apk you can install directly on Android / Samsung
eas device:create                                # register the iPhone/iPad (opens a link on the device)
eas build --platform ios --profile preview       # → an internal-distribution build installed from a link
```

Before building: change `com.example.khmerlive` in `app.json` to your own identifier, and replace `app/assets/icon.png` with `app/pwa/icons/icon-1024.png`.

Expo Go cannot run this app (it needs the native audio module); a development or preview build is required.

## Device test list for the native build

Built-in microphone + AirPods output on iOS (is the route really `MicrophoneBuiltIn` → `BluetoothA2DPOutput`?), the same with Galaxy Buds on Android, behaviour on phone calls and Siri interruptions, lock-screen operation for one hour, Bluetooth disconnect/reconnect mid-session, 24 kHz playback context on older Android devices.
