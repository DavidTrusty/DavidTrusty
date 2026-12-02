# KH GoPay as a private app on your iPhone (EAS internal preview)

This turns KH GoPay into a normal app icon on **your own iPhone**. It opens without Expo Go and without Metro. You can then send it new screens and JavaScript changes over the air, without reinstalling.

What stays the same:
- **Demo mode.** No real money can move. The amber demo pill, the DEMO stamp and "Payment simulated" stay visible.
- **Your computer is still the server.** The API and PostgreSQL keep running on your Windows PC. Your accounts and payments stay in the same database (`%LOCALAPPDATA%\kh-gopay\pgdata`).
- **Nothing is published.** There is no App Store, no TestFlight, no hosting and no domain. Only the iPhones you register can install the app.
- **Expo Go still works** for development (`npm run demo`, exactly as before).

> All commands below are for **Windows Command Prompt (CMD)**. Type them one line at a time.
> The project folder is assumed to be `C:\kh-gopay`.

---

## Part 0: What you need (read first)

| Need | Why | Cost |
|---|---|---|
| **Apple Developer Program membership** for your Apple ID ([developer.apple.com/programs](https://developer.apple.com/programs/)) | Apple only lets you install an app outside the App Store on a physical iPhone if a paid developer account signs it. Being a member does **not** publish anything. | Paid yearly fee, charged by Apple. This is the only purchase involved. |
| **Expo account** ([expo.dev/signup](https://expo.dev/signup)) | EAS Build creates the iPhone app on Expo's Mac servers. EAS Update delivers the over-the-air updates. | The free plan includes a limited number of builds and updates each month; see [expo.dev/pricing](https://expo.dev/pricing). |
| **Git for Windows** ([git-scm.com/download/win](https://git-scm.com/download/win)) | EAS uploads the project files that git knows about. | Free |
| Your iPhone on **iOS 16 or newer**, on the **same Wi-Fi** as the PC | The app talks to the server on your PC. | — |

**What leaves your computer:**
- **Build:** EAS uploads the project's source code (committed files only) to Expo's build servers. `.env` files, passwords and the database are **not** uploaded; they are git-ignored.
- **Updates:** each update uploads the app's JavaScript bundle and images to Expo. They contain no passwords or server secrets.

The backend is **not** deployed anywhere.

---

## Part A: One-time computer setup

**1. Install Git for Windows** (accept all default options), then **close and reopen** Command Prompt.

**2. Get the project as a git checkout.** Your database is outside the folder, so this does not touch your accounts.

```bat
cd /d C:\
ren kh-gopay kh-gopay-zip-backup
git clone --branch claude/kh-gopay-payment-app-tgq8ci https://github.com/DavidTrusty/DavidTrusty.git kh-gopay
```

- If a GitHub sign-in window appears, sign in. The repository is private.
- If `ren` says the folder does not exist, that's fine; just continue.

**3. Keep your old settings file**, if you changed the admin password. If you get "cannot find the file", skip this step.

```bat
copy C:\kh-gopay-zip-backup\apps\api\.env C:\kh-gopay\apps\api\.env
```

**4. Install the dependencies:**

```bat
cd /d C:\kh-gopay
npm install
```

**5. Tell git who you are.** This is only used to label your local commits; the values stay on your PC.

```bat
git config --global user.name "KH GoPay Owner"
git config --global user.email "owner@example.com"
```

**6. Install the EAS command-line tool and sign in** with your Expo account:

```bat
npm install -g eas-cli
eas --version
eas login
```

**7. Check that the server still works and that your accounts are there:**

```bat
cd /d C:\kh-gopay
npm run server
```

Wait for the box that says **KH GoPay is running in DEMO MODE**, then press **Ctrl + C** to stop it again.

---

## Part B: Link the app to your Expo project (once)

```bat
cd /d C:\kh-gopay\apps\mobile
eas init
```

Answer **Yes** to *create a project* (the name `kh-gopay` is fine). This writes your project ID into `apps\mobile\app.json`.

```bat
eas update:configure
```

This adds the EAS Update address to `app.json`. If it asks about the runtime version, keep the value already there (currently **`preview-2`**).

Now check everything, then save the change in git:

```bat
cd /d C:\kh-gopay
npm run preview:check
git add apps/mobile/app.json
git commit -m "Link my Expo project"
```

`npm run preview:check` must end with **Ready for: eas build --profile preview --platform ios**. If it lists `FIX` items, do what each one says and run it again.

---

## Part C: Register your iPhone (once per iPhone)

```bat
cd /d C:\kh-gopay\apps\mobile
eas device:create
```

1. Log in with your Apple ID when asked (the one with the Developer Program membership).
2. Choose **Website**. A link and a QR code appear.
3. On the iPhone, open the link in **Safari** (or scan the QR code with the Camera app).
4. Tap **Allow** to download the profile.
5. Open **Settings**, tap **Profile Downloaded** near the top, then **Install**, and enter your iPhone passcode. If you don't see it, look in **Settings → General → VPN & Device Management**.
6. Back on the PC, confirm that your iPhone is listed:

```bat
eas device:list
```

---

## Part D: Build the standalone preview app

```bat
cd /d C:\kh-gopay\apps\mobile
eas build --profile preview --platform ios
```

Answer the questions like this:

| Question | Answer |
|---|---|
| Log in to your Apple account? | **Yes**, and sign in. Enter the two-factor code if asked. |
| Generate a new Apple Distribution Certificate / Provisioning Profile? | **Yes**. EAS manages them for you. |
| Select devices for the ad hoc build | Make sure **your iPhone is ticked**. |
| Initialise the remote build number? | **Yes**. |
| Bundle identifier `com.khgopay.app` is not available | Rarely happens. Change `"bundleIdentifier"` in `apps\mobile\app.json` to something unique (for example `com.khgopaypreview.app`), commit it, and run the build again. |

The build runs on Expo's servers. Waiting in the queue plus building often takes **15–45 minutes** on the free plan. You can close the window and follow progress on the link it prints (expo.dev → your project → Builds).

---

## Part E: Install it on the iPhone

1. When the build finishes, open its page on the iPhone in Safari. Use the link from the terminal or from expo.dev → Builds, or scan the QR code shown there.
2. Tap **Install**. The **KH GoPay** icon appears on the home screen.
3. **Turn on Developer Mode** (iOS 16+; needed once for privately signed apps):
   1. Try to open the app once.
   2. Go to **Settings → Privacy & Security → Developer Mode**, turn it **on**, and restart the iPhone.
   3. After the restart, tap **Turn On** and enter your passcode.
4. Open KH GoPay. You see the obsidian splash screen with the lime mark, then the app.

---

## Part F: Every time you use it

**1. On the PC, start the server** (database + API, no Expo needed):

```bat
cd /d C:\kh-gopay
npm run server
```

The first time, Windows Firewall may ask about **Node.js**. Tick **Private networks** and click **Allow**. Your Wi-Fi must be set to **Private** (Settings → Network & internet → Wi-Fi → your network → **Private network**).

**2. On the iPhone, open KH GoPay** from the home screen.
- iOS asks **"KH GoPay would like to find and connect to devices on your local network"**. Tap **Allow**. Without this the app cannot reach your PC.
- The first time, the app shows **Can't reach KH GoPay**, because the installed app does not know your PC's address yet. Type the address from the server box (for example `192.168.1.20:4000`) and tap **Test and save**. It is remembered on the phone.

**3. If your PC's IP address changes later** (new Wi-Fi, router restart), no rebuild is needed:
- If the app shows **Can't reach KH GoPay**: type the new address and tap **Test and save**.
- Or go to **Profile → App → Server address**, type the new address, and tap **Test and save**.

**4. Sign in:** tap **I already have an account** → **Explore with a demo account**. Or use your own test account; your accounts and payments are all still there.

Still can't connect?
1. In iPhone Safari, open `http://<PC-IP>:4000/health`. You should see `{"status":"ok","environment":"demo",…}`.
2. Check **iPhone Settings → KH GoPay → Local Network** is **on**.
3. Check that the phone and the PC are on the same Wi-Fi, not a guest network.

---

## Part G: Sending updates over the air (no reinstall)

Use this after you change screens, text or other JavaScript. That includes changes you receive from me with `git pull`.

```bat
cd /d C:\kh-gopay
git pull --no-edit
npm install
cd apps\mobile
eas update --channel preview --environment preview --message "What changed"
```

On the iPhone:
- Close KH GoPay completely (swipe it away) and open it again. It downloads the update in the background.
- Close and open it once more to run the new version.
- Or use **Profile → App → App updates → Check for updates → Restart to update**.

The **App updates** row shows what is running. "built-in" means the version from the build; "update 1a2b3c4d" means an over-the-air update.

### Update or new build?

| Change | What to do |
|---|---|
| Screens, colours, text, translations, layout, app logic (JavaScript/TypeScript) | `eas update` (Part G) |
| Anything on the server (`apps/api`) or the database | Nothing on the phone. Restart `npm run server`. |
| New or upgraded **native** package (`npx expo install …` of a module with native code), app icon, splash screen, permissions, app name, bundle identifier, Expo SDK upgrade | **New build** (Part D), then install it (Part E) |
| A new iPhone | Part C for that iPhone, then a **new build** (Part D) |

**Rule:** the build and its updates must have the same **runtime version** (`"runtimeVersion"` in `apps\mobile\app.json`, currently `preview-2`). Whenever a change needs a new build, the runtime version is raised (to `preview-3`, and so on) and the CHANGELOG says **"new iPhone build required"**. An update with a different runtime version is never sent to an older build, so it cannot break it.

If `git pull` ever reports a **conflict** in `apps/mobile/app.json`, run `git merge --abort` and send me your project ID (the `projectId` line in `app.json`; it is not a secret). I will add it to the project so future pulls are clean.

Older updates are listed with:

```bat
eas update:list --branch preview
```

---

## Part H: Expo Go (optional, for development)

Nothing changed here:

```bat
cd /d C:\kh-gopay
npm run demo
```

Then scan the QR code with the iPhone Camera app.
- Expo Go and the installed preview are **separate apps**, with separate saved server addresses and sign-ins.
- Both use the same server and the same database, so you see the same accounts.
- Use only one of `npm run demo` or `npm run server` at a time; `npm run demo` already includes the server.

---

## What has and has not been verified

**Verified** in the cloud development environment (Linux):
- The app configuration resolves.
- An iOS native project generated from it (`expo prebuild`) contains:
  - the app icon and splash screen;
  - camera, Face ID, photo library and local-network permission texts;
  - no microphone permission;
  - local-network ATS;
  - EAS Update enabled with runtime `preview-2`;
  - the photo-library "add" text needed when you save a receipt image from the share sheet.
- The production iOS JavaScript bundle builds.
- The in-app server address and update screens pass the automated browser tests.

**Not verified:**
- An actual EAS build.
- Installing on an iPhone.
- Receiving an over-the-air update.

These need your Apple and Expo accounts and your phone. Use the checklist in `DEVICE_TESTING_GUIDE.md` (section "Standalone iPhone preview").
