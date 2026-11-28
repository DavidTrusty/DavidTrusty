# Testing on iPhone before the meeting tablet

## Why a GoDaddy subdomain is the preview

A "preview" has to be reachable from your iPhone over **HTTPS**. Safari only installs the app, runs the service worker and keeps secure cookies over HTTPS. It also needs a server that holds your Claude API key. The build environment I work in blocks public tunnels and cannot reach your GoDaddy account, so I can't host a preview link myself or upload to GoDaddy for you.

The fastest safe preview is to deploy the ZIP to a **new, separate subdomain** on your GoDaddy hosting. That takes about 20 minutes, and it doubles as your real installation later. Your Dneth Apartment website is not touched: the assistant has its own subdomain, its own folder outside `public_html`, and no database.

## 1. Deploy to a separate subdomain (summary of INSTALL.md)

1. cPanel → **Domains → Create A New Domain** → `meeting.yourdomain.com`. **Uncheck** "Share document root", and set the document root to `meeting-assistant/public`.
2. cPanel → **SSL/TLS Status** → select the subdomain → **Run AutoSSL** (HTTPS is required on iPhone).
3. cPanel → **MultiPHP Manager** → set only the new subdomain to **PHP 8.3**.
4. **File Manager** → your home folder (the one *containing* `public_html`) → upload and extract `pdf-meeting-assistant-v1.1.0.zip` → rename the folder to `meeting-assistant`.
5. cPanel → **Terminal** → run **one command** and answer the questions (API key, daily limit, app password; the key and password are typed hidden):
   ```bash
   /opt/cpanel/ea-php83/root/usr/bin/php ~/meeting-assistant/app/bin/install.php
   ```
   It writes `app/config.php` (permissions 600), stores the password as a hash, secures `storage/`, and tests the Claude API. Every line should show ✓.
   *(No Terminal in your plan? Do it by hand instead: copy `app/config.sample.php` to `app/config.php`, fill in `anthropic_api_key` and `setup_key`, set permissions to 600, then open `/setup.php` once.)*

Nothing in these steps edits `public_html`, the main domain's settings or any database.

## 2. Open and install on the iPhone

1. Open **Safari** (not Chrome; on iPhone only Safari can install web apps) → `https://meeting.yourdomain.com`.
2. Sign in and accept the privacy notice. Under the upload button you'll see the hint *"ដំឡើងលើ iPhone៖ ចុចប៊ូតុង ចែករំលែក…"*.
3. Tap **Share** (□↑) → **Add to Home Screen** → **Add**.
4. Open it from the home-screen icon. It shows a navy splash screen and runs full screen without the Safari address bar.
   The installed app has its own sign-in: iOS keeps home-screen apps separate from Safari, so you sign in once more.

## 3. How drawing works on iPhone

| Mode | One finger | Two fingers |
|---|---|---|
| **ប៊ិច AI** (AI Pen, default) | **draws**: circle, underline, vertical line | scroll and pinch-zoom |
| **អូសទំព័រ** (Scroll) | scrolls the PDF normally | pinch-zoom |

This is automatic: **Settings → គូសដោយម្រាមដៃ = ស្វ័យប្រវត្តិ (Auto)** turns finger drawing on for phones. On the Android tablet with the S Pen nothing changes: the pen draws, fingers scroll, and the palm is ignored. If a stylus is ever used on a phone, fingers switch back to navigating. You can force finger drawing **On** or **Off** in Settings at any time.

## 4. iPhone test checklist (please tick and send back)

- [ ] Safari: sign-in page fits the screen; the keyboard doesn't zoom the page
- [ ] Add to Home Screen: icon, splash screen, full-screen app
- [ ] **បញ្ចូលឯកសារ** opens Files / iCloud Drive / Downloads (and PDFs saved from Telegram or Mail)
- [ ] Portrait: page readable, answer panel at the bottom, toolbar fits
- [ ] Landscape: document left, answers right
- [ ] Finger **circle** around a paragraph → Khmer សេចក្តីសង្ខេប + អត្ថន័យ appear (real Claude answer)
- [ ] Finger **underline** under one sentence → answer about that sentence
- [ ] Finger **vertical line** beside paragraphs → answer about those paragraphs
- [ ] **ពន្យល់បន្ថែម** gives a longer explanation
- [ ] Two fingers scroll and pinch-zoom; the page itself (toolbar) never zooms
- [ ] Scroll mode: one finger scrolls, nothing is sent to AI
- [ ] Undo (↶) removes a wrong selection; Erase clears marks
- [ ] Scanned PDF → answer still in Khmer (read from the image)
- [ ] Airplane mode → offline banner; back online → answer arrives
- [ ] Leave the app idle for 10 minutes → locked; password unlocks
- [ ] Answers appear word by word (if they appear all at once after a few seconds, that is GoDaddy buffering: see INSTALL.md §9)

## 5. Known iOS limitations
- Recommended: **iOS 16.4 or newer**. Testing used the current WebKit (Safari) engine. Older iOS versions were not tested.
- iOS gives web apps less memory than Android Chrome. The app renders fewer pages at once on iPhone, and very large scanned PDFs (hundreds of image pages) may scroll less smoothly than on the tablet.
- iOS may sign the installed app out after it has been closed for a long time. That is expected; just sign in again.
