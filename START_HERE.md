# Start here — KH GoPay on your iPhone

Goal: the app running on your iPhone, talking to a demo server on your own computer, in about 15 minutes.

**Honest status:** the app has been tested in a desktop browser only; it has **not** yet been run on any iPhone or Android phone. The launcher has been run on Linux (Node 22 and 26). On Windows 11 it has been run by the owner as far as database creation and migration; the Windows text-encoding fault found there is fixed, but the fix has only been verified by reproducing the same fault on Linux. If a step fails, send the exact message you see.

Everything is **DEMO MODE**: no real money can move, no merchant is paid, and no real card can be entered.

> This guide uses **Expo Go**. To install KH GoPay as its own app on the home screen (no Expo Go, no Metro, updates over the air), use **`IPHONE_PREVIEW.md`** instead. You can use both.

---

## Step 1 — Install two things on your computer (once)

1. **Node.js** from https://nodejs.org — version 22 (LTS) or 26; anything from 20.19 up is accepted.
2. Unzip the project to a simple folder **that is not inside OneDrive, iCloud Drive or Dropbox**. On Windows use `C:\kh-gopay`; on a Mac use a folder in your home directory such as `~/kh-gopay`. (A synced Desktop/Documents folder makes installs slow and can lock files while the app is running.)

Check: open **Terminal** (Mac) or **Command Prompt** (Windows) and run `node -v`.

### Windows 11 — exact commands

1. Right-click the ZIP → **Extract All…** → type `C:\` as the destination → **Extract**. You now have `C:\kh-gopay`.
2. Press **Start**, type `cmd`, press **Enter**. In the black window type each line and press Enter:
   ```bat
   cd /d C:\kh-gopay
   npm install
   npm run demo
   ```
3. When Windows Defender Firewall asks about **Node.js JavaScript Runtime**, tick **Private networks** and click **Allow access**.

Things you will see that are normal on Windows:
- `npm warn install-scripts … not yet covered by allowScripts` — harmless, see *About the npm warnings* below.
- `[kh-gopay] Database encoding: server UTF8, client UTF8 — Khmer and Chinese text supported.` — this line confirms the fix.
- `Demo data ready: 7 new demo customer(s)…` on the first run, `Demo data already complete.` afterwards.

You can delete the old copy at `OneDrive\Desktop\kh-gopay` once the new one works.

## Step 2 — Install Expo Go on your iPhone (once)

App Store → search **Expo Go** → install. Open it once and allow **Local Network** access if asked.

## Step 3 — Download the project's dependencies (once, ~3–5 minutes)

In the terminal, go to the project folder and run:

```bash
cd ~/kh-gopay        # Windows: cd /d C:\kh-gopay
npm install
```

Warnings are normal. It is finished when the prompt returns without the word `ERR!`.

## Step 4 — Start everything with one command

```bash
npm run demo
```

This creates a private demo database, loads demo customers, starts the server and shows a **QR code**. The first run takes a minute or two. Leave this window open while you test; **Ctrl + C** stops everything.

- Windows: when the firewall asks about Node.js, tick **Private networks** and click **Allow**.
- Mac: if asked whether Terminal/Node may find devices on your local network, click **Allow**.

## Step 5 — Connect the phone

1. Put the iPhone on the **same Wi-Fi** as the computer (not mobile data, no VPN on either device).
2. **Connection check:** the terminal prints an address like `http://192.168.1.20:4000/health`. Type it into **Safari on the iPhone**. You should see a line beginning `{"status":"ok","environment":"demo"`.
   If Safari cannot open it, stop here and see *If something goes wrong* — the app will not work until this does.
3. Open the iPhone **Camera**, point it at the QR code in the terminal, tap the yellow **Open in Expo Go** banner.
4. Wait for the bundle to load (up to a minute the first time). You should see an amber strip **"Demo mode — no real money moves"** and the first onboarding slide, *Pay like a local.*

## Step 6 — Be a tourist

1. Swipe through the four slides → **I already have an account** → **Explore with a demo account** → **Alex Morgan**.
   Alex is an Australian visitor with a simulated **Visa debit** and a simulated **Mastercard credit** already linked. Swipe between them on the home screen. (Passcode if asked: `246810`.)
2. Tap the blue **Scan** button → allow the camera.
3. Point at a KHQR code. Two options:
   - **A real one** — any ABA, ACLEDA, Wing, Canadia, FTB or Bakong KHQR sticker or screen.
   - **A demo one** — on the computer open `apps/mobile/e2e/screenshots/12-lab-demo-qr.png`, or in the app: *Profile → Testing laboratory → Demonstration KHQR codes*.
4. Check the recipient name, enter an amount if asked — the total updates as you type — then tap **Pay A$…** and enter passcode `246810`.
5. You should get the animated success screen with a **DEMO** stamp. Try **Share receipt** (sends a real PDF) and **Save PDF**.

To experience first-time sign-up instead, choose **Create account** on the first screen; the verification code is displayed on screen because no SMS is sent in demo mode.

**Real KHQR codes:** the app reads and decodes them for real, then runs a *simulated* payment. The merchant receives **nothing** — never tell a shopkeeper they have been paid. Real recipients are always labelled *"Recipient not verified"* because no bank is connected.

**If a real code is rejected:** the error box shows a **Copy scanned code** button. Tap it and send me the text together with the error message — that is exactly what is needed to add support for that bank's format. (The text contains the merchant's name and account ID, so only share codes you are comfortable sharing.)

## Face ID

Face ID **cannot work inside Expo Go** on iPhone (an Apple/Expo limitation), so you will confirm payments with the passcode for now. Face ID and the real app icon need a *development build* — a later step, described in `DEVICE_TESTING_GUIDE.md` §2. It requires a paid Apple Developer account.

---

## If something goes wrong

| What you see | What to do |
|---|---|
| Expo Go says the project uses an **incompatible / unsupported SDK version** | Update Expo Go in the App Store. If it still refuses, tell me the exact message — this project uses Expo SDK 58 and we will switch to a development build. |
| Safari cannot open the `/health` address | Same Wi-Fi? VPN off? Firewall allowed Node (Step 4)? Hotel/café/office Wi-Fi often blocks device-to-device traffic: turn on the iPhone's **Personal Hotspot**, connect the computer to it, stop (`Ctrl + C`) and run `npm run demo` again. |
| App opens but shows **"Can't reach KH GoPay"** | Type the address from the terminal (e.g. `http://192.168.1.20:4000`) into *Server address* on that screen and tap **Try again**. |
| The terminal printed the wrong address (several networks) | Run with the right one: Mac `KHGOPAY_LAN_IP=192.168.1.20 npm run demo` · Windows PowerShell `$env:KHGOPAY_LAN_IP="192.168.1.20"; npm run demo`. Find it under Wi-Fi settings on the computer. |
| `Loading the demo data failed` | Run `npm run demo` again — loading continues from where it stopped and never duplicates anything. If it fails twice, send me the message. |
| A message that the database was **moved (not deleted)** because of its encoding | Expected once if a database from the earlier version exists. A new UTF-8 one is created automatically; nothing for you to do. |
| "The built-in database is not available on this computer" or a database error | Install Docker Desktop, start it, then `npm run demo -- --docker`. Send me the error text as well. |
| "Port 4000 is already in use" | A previous run is still open — close that terminal window, then try again. |
| Camera shows black / no permission prompt | iPhone *Settings → Expo Go → Camera* → on. |
| Stuck on a white screen, or changes don't appear | Shake the phone → **Reload**. Or stop and run `npm run demo -- --clear`. |
| You want a clean slate | `npm run demo -- --reset` starts a fresh demo database. The previous one is renamed to a `pgdata-backup-…` folder next to it, not deleted. |

## Updating to a new version (keeps your accounts and payments)

Your demo database lives outside the project folder (see below), so replacing the project folder never touches it.

**Windows 11** — in Command Prompt:
1. Stop the app if it is running: click the terminal window and press **Ctrl + C**.
2. Rename the old folder as a backup: `ren C:\kh-gopay kh-gopay-old`
3. Unzip the new version to `C:\` so that you have `C:\kh-gopay` again.
4. If you changed the admin password, copy your settings file across: `copy C:\kh-gopay-old\apps\api\.env C:\kh-gopay\apps\api\.env`
5. Then:
   ```bat
   cd /d C:\kh-gopay
   npm install
   npm run demo
   ```
6. You should see `Applied: 002_cards_billing_currency.sql` the first time (a small, additive database change) and `Demo data already complete.` Your existing logins and payments are all still there.
7. In Expo Go on the iPhone: shake the phone → **Reload** (or close Expo Go and scan the QR code again).

Do **not** use `npm run demo -- --reset` when updating — that starts a fresh database (the old one is kept as a backup folder, but your test accounts would not be in the new one).

If you use GitHub instead of ZIP files: `git pull` in `C:\kh-gopay`, then steps 5–7.

## Where the demo database lives

Outside the project folder, so file-sync tools cannot touch it: Windows `%LOCALAPPDATA%\kh-gopay\pgdata` (paste `%LOCALAPPDATA%\kh-gopay` into File Explorer's address bar), Mac `~/Library/Application Support/kh-gopay/pgdata`, Linux `~/.local/share/kh-gopay/pgdata`. It holds only generated demo data. Backup folders named `pgdata-backup-…` in the same place can be deleted whenever you like.

## About the npm warnings

Newer npm versions do not run packages' install scripts until you approve them, and print `npm warn install-scripts`. The three named packages work without their scripts here:
- `@embedded-postgres/windows-x64` — the script recreates file links used on Mac/Linux; your log shows the database started without it.
- `esbuild` — the script is an optional speed-up; the server already ran (migrations use it).
- `@parcel/watcher` — used only by the developer test runner, not by the app.

You do not need to run `npm install-scripts approve`. The `DEP0190` warning from the previous version is gone (the launcher no longer starts tools through the Windows shell).

## What is and is not exposed on your network

| | Reachable from |
|---|---|
| Database | This computer only (127.0.0.1) |
| Admin dashboard (`npm run demo -- --admin`, then http://127.0.0.1:3000) | This computer only |
| Admin API | This computer only (refused for other devices) |
| App API (port 4000) and Expo (port 8081) | Devices on the same Wi-Fi — needed by the phone |
| The internet | Nothing. Do not use tunnels (ngrok, `--tunnel`) or router port-forwarding. |

The phone ↔ computer link is plain HTTP on your local network, which is normal for development but not encrypted. Use your home Wi-Fi or your own hotspot, not shared public Wi-Fi. Only fictional demo data travels over it.

## After it works

Work through the checklist in `DEVICE_TESTING_GUIDE.md` §4 and tell me what you find — especially which real KHQR codes scan correctly and which do not.
