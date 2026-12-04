# Khmer Live on iPhone — building and installing with a Windows PC (no Mac)

Written 4 December 2026. **Nothing in this guide has been tried yet**: the workflow has never run, the app has never been built by Xcode, and no iPhone has installed it. Follow it as a first test and write down what happens (`ios/README.md` has the test list). Facts are tagged as in `IOS_FEASIBILITY.md`: [V] Apple's documentation, [S] search summary only, [M] memory, [G] GitHub's own runner-images repository.

## The idea in one picture

```
 GitHub (a Mac in GitHub's cloud)          Your Windows PC                     Your iPhone
 ─────────────────────────────────         ──────────────────────────          ─────────────
 press "Run workflow"                ──▶   download KhmerLive-…-unsigned.ipa
 builds + tests the app (≈15 min)          open Sideloadly (or AltStore)  ──▶  Khmer Live installed,
 keeps the .ipa for 14 days                sign in with your free Apple          valid for 7 days
                                           Account, press Start
```

Nothing is bought. Apple's free account signs the app for **your own iPhone for 7 days**; after that, repeat the last step (no new GitHub build needed while the .ipa is still on the PC).

## 1. Build the .ipa on GitHub (once per new version)

1. Open the repository on github.com → tab **Actions** → on the left **"Khmer Live iOS (manual)"**.
   (GitHub shows the "Run workflow" button only when the workflow file is on the repository's default branch [M].)
2. Press **Run workflow**. Leave the address `https://translate.chandyhack.com/` unless you use another server. Keep "Run the unit tests" ticked. Press the green **Run workflow**.
3. Wait until the run shows a green tick (estimate 10–20 minutes; not measured). A red cross: open the run, then the "build-logs" download, and send it to whoever maintains the app.
4. In the finished run, under **Artifacts**, download **KhmerLive-unsigned-ipa**. Windows saves a `.zip`; open it and take out `KhmerLive-3.0.0-unsigned.ipa` (and `SHA256.txt`, the file's fingerprint, if you want to check it).

The workflow **never starts by itself** — not on a push, a pull request or a timer. It only runs when someone presses "Run workflow". You can stop a running build with **Cancel workflow**.

## 2. Prepare the Windows PC (once)

1. **iTunes and iCloud from Apple's website, not from the Microsoft Store.** Both Sideloadly and AltStore say the Microsoft Store versions do not work: uninstall them first, then install the versions downloaded from apple.com [S — the tools' FAQs, seen in search results; their sites could not be opened from here].
2. An **Apple Account** (the one on the iPhone works; you may also create a separate free one just for installing apps [S]). If it has two-factor authentication, the tool asks for the 6-digit code; some guides say to use an app-specific password made at account.apple.com [S].
3. A USB cable for the iPhone. Connect, unlock the iPhone, tap **Trust** and enter the passcode.

## 3. Install with Sideloadly (recommended for a first test)

1. Download Sideloadly from its official site **sideloadly.io** (Windows 7–11; Windows 10 or later recommended, per its FAQ [S]). Do not use copies from other sites.
2. Open Sideloadly. Drag `KhmerLive-3.0.0-unsigned.ipa` into the window. Choose your iPhone. Type your Apple Account e-mail.
3. **Advanced options: do NOT tick "Remove app extensions"** — that would remove the "Send to Khmer Live" share function. Leave the bundle ID as it is if Sideloadly allows it (it may change it automatically on newer iOS versions [S]).
4. Press **Start**, enter the password / 6-digit code when asked. Wait for "Done".
5. On the iPhone, first time only:
   - **Developer Mode**: Settings → Privacy & Security → Developer Mode → on → Restart → after the restart swipe up, tap **Enable**, enter the passcode [V]. (Apple: it is needed for development-signed apps and appears in Settings once the phone has been paired with a computer [V]; with a Windows tool it is expected to appear after step 4 [M].)
   - **Trust the developer**: Settings → General → VPN & Device Management → your Apple Account → **Trust** [M].
6. Open **Khmer Live**. It loads `https://translate.chandyhack.com/`. Allow the microphone, camera and Face ID when the web app asks.

### Every 7 days

A free account's install **stops opening after 7 days** [V]. Connect the iPhone, open Sideloadly, drag the same `.ipa`, press Start again. With the same Apple Account and bundle ID the app is replaced and its data (sign-in, saved documents) is expected to stay [S/M — check on the first renewal; export important minutes first].

### Alternative: AltStore (refreshes over Wi-Fi)

AltStore Classic installs a helper ("AltServer") on Windows and an "AltStore" app on the iPhone; it can renew apps automatically when the PC with AltServer is on the same Wi-Fi [S]. It has the same Apple requirements (iTunes + iCloud from Apple, not the Microsoft Store [S]). AltStore itself takes one of the 3 app slots of a free account [M]. Its site (faq.altstore.io) could not be opened from here — follow its current Windows guide.

## 4. What a free Apple Account cannot do (and what it can)

| | Free Apple Account | Apple Developer Program (US$99/year) |
|---|---|---|
| Install on your own iPhone | Yes, **7 days** at a time [V] | Up to a year per profile [M]; TestFlight possible |
| How many apps | 3 sideloaded apps at once (Sideloadly FAQ [S]); 10 App IDs per 7 days [V, 3 Dec] — Khmer Live uses **2** (app + share extension) | No practical limit |
| App Groups (needed by "Send to Khmer Live") | **Available to free accounts** [V] — but whether the Windows tool registers the group correctly is **unknown**; if not, the share screen says "Sharing does not work in this installation" and everything else still works | Yes |
| Background modes (`audio`, `screen-capture`) | Available [V]; ScreenCaptureKit needs no special entitlement (Apple engineer on the forum [V, 3 Dec]) | Yes |
| Face ID, camera, microphone, Files, printing | Yes (no paid capability involved) [M] | Yes |
| Push notifications | **No** [V] (Khmer Live does not use them) | Yes |
| Devices | 3 [V, 3 Dec] | 100 per device type [M] |

**The US$99/year programme must not be bought without the owner's explicit approval** (project rule 17). It only matters if the 7-day renewal becomes too much for daily use.

## 5. What GitHub's Mac costs

- **Public repository**: GitHub-hosted runners, including macOS, are free [S/M].
- **Private repository** (GitHub Free plan): **2,000 Actions minutes per month** are included, and **macOS minutes count 10×** [S — docs.github.com seen only in search results]. So about **200 Mac minutes a month ≈ 10–13 builds** at an estimated 15–20 minutes each (estimate, not measured). Other workflows in the same account share the allowance.
- Beyond the allowance GitHub charges per minute (about US$0.06 per macOS minute after the January 2026 price reduction [S]) **only if billing is set up with a spending limit above $0**; check Settings → Billing and plans → Budgets [M]. Keep the limit at $0 to make sure nothing is ever charged — a build is then refused instead.
- Artifacts (the .ipa, a few MB) are kept 14 days, logs 7 days; free storage is 500 MB on the Free plan [S].
- The image used is labelled **`xcode-27`** (macOS 27 with Xcode 27.0/27.1/27.2 and iOS 27.2 simulators) [G, read 4 Dec 2026]. If GitHub renames it, the run waits for a machine that never comes: cancel it and change `runs-on` in `.github/workflows/khmer-live-ios.yml`.

## 6. What the workflow does, step by step

1. Checks out the repository; refuses an address that is not `https://…/`.
2. Selects the newest Xcode 27 on the machine (the iOS 27 SDK is needed for the media-dubbing code).
3. `brew install xcodegen`, then `xcodegen generate` in `khmer-live/ios` (the Xcode project is generated, never committed).
4. Runs the unit tests (`KhmerLiveCoreTests`: chunker, WAV writer, translate stream, bridge messages, share inbox) on an iPhone simulator.
5. Builds `KhmerLive.app` for real iPhones with **`CODE_SIGNING_ALLOWED=NO`**, adds an ad-hoc signature that only carries the App Group entitlement (so the sideloading tool can see it), puts it in `Payload/` and zips that as the `.ipa`.
6. Uploads the `.ipa` + its SHA-256 fingerprint, and the logs.

## 7. If something goes wrong

| Problem | Try |
|---|---|
| Run stays "Queued" for a long time | The `xcode-27` label may have changed (see §5). Cancel. |
| Unit tests fail | Download "build-logs"; the `.xcresult` shows which test. Nothing was installed. |
| Build fails with Swift errors | Expected on the first run — the code has never met a compiler. Send the log. |
| Sideloadly does not see the iPhone | Reinstall iTunes + iCloud from apple.com, reboot, unlock the phone, tap Trust, try another cable/port [S]. |
| "Maximum number of apps" | Remove another sideloaded app; a free account allows 3 [S]. |
| App opens to "Cannot connect" | No internet, or the address is wrong: Settings button on that page. |
| "Sharing does not work in this installation" | The App Group was not provisioned by the tool. Report it; try AltStore; all other functions still work. |
| App stops opening after a week | Normal for a free account: reinstall (§3, "Every 7 days"). |
