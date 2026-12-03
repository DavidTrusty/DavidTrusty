# Installation guide (GoDaddy cPanel)

## The short version (new installation, v2.0.0) — about 15 minutes
Nothing here touches **Dneth Apartment** or any other site: the app gets its own subdomain, its own folder outside `public_html`, and no database.

1. **cPanel → Domains → Create A New Domain**: e.g. `meeting.yourdomain.com`, *untick* "Share document root", document root `meeting-assistant/public`. Then **SSL/TLS Status → Run AutoSSL** for it, and **MultiPHP Manager → PHP 8.3** for that subdomain only.
2. **File Manager** → your home folder (the one that *contains* `public_html`) → upload `pdf-meeting-assistant-v2.0.0.zip` → Extract → rename the folder to `meeting-assistant`.
3. **cPanel → Terminal**: `/opt/cpanel/ea-php83/root/usr/bin/php ~/meeting-assistant/app/bin/install.php`
   It asks — on your screen only — for the **Claude API key**, the spending limits and the **app password** (typed twice, not shown, at least 10 characters). It writes `app/config.php` (permission 600), stores only the password *hash*, and makes one real test call to Claude. The password is never written to any file, page or log.
   *(No Terminal on your plan? Follow sections 3–4 below: edit `config.php` in File Manager, then open `/setup.php` once.)*
4. From any computer with `curl`: `MAS_PASSWORD='your-password' tools/verify-live.sh https://meeting.yourdomain.com` — checks HTTPS, security headers, camera permission, PWA files, protected folders, sign-in, **one real Claude answer (model, time, tokens, cost) and streaming**. Or simply sign in on the tablet → ⚙ → **សាកល្បងការភ្ជាប់ AI**.
5. On your father's tablet / phone: open the address → sign in → ⚙ → **របៀបដំឡើងលើអេក្រង់ដើម** (install) → open from the icon → tap **បើកការរក្សាទុកក្នុងឧបករណ៍នេះ** once → open tomorrow's documents so they are already in **ឯកសាររបស់ខ្ញុំ** → run the device checklist ([DEVICE-CHECKLIST.md](DEVICE-CHECKLIST.md)).

**For the meeting day** (optional, in `app/config.php`): `'lock_after_minutes' => 15` and `'session_idle_minutes' => 120` mean fewer password prompts while he is listening rather than touching the screen. Locking never loses work in v1.5, so this is only about convenience versus how long an unattended tablet stays open.

If anything in step 3–4 fails, send me the output (never the key or password) and I will tell you what to change.

---

# Full guide

Plan for about 30–45 minutes. Nothing here touches your existing **Dneth Apartment** website. The assistant gets its own subdomain, its own folders, and no database.

---

## 0. Hosting requirements and how to check them

| Requirement | Why | How to check in cPanel |
|---|---|---|
| **PHP 8.2 or newer** (8.3 recommended) | Anthropic PHP SDK | *MultiPHP Manager* → set the new subdomain to PHP 8.3 (only that domain changes) |
| PHP extensions `curl`, `json`, `mbstring`, `openssl` | API calls, Khmer text | *Select PHP Version* → Extensions (normally on by default) |
| **HTTPS** (free AutoSSL) | Required for security, PWA install and secure cookies | *SSL/TLS Status* → run AutoSSL for the subdomain |
| Outgoing HTTPS to `api.anthropic.com` | Claude API | step 6 (`check-env.php --api`) tests it |
| Ability to set a subdomain's document root | Keeps code and data outside the public folder | *Domains* → Create a New Domain → Document Root field |
| `max_execution_time` ≥ 60 s | Answers stream for a few seconds | `public/.user.ini` asks for 180 s; most GoDaddy plans allow this |

**Streaming on shared hosting:** answers are streamed using Server-Sent Events. On some shared-hosting configurations (PHP-FPM or LiteSpeed buffering), the server may hold the stream and deliver the answer all at once when it is complete. The app still works, but the text appears in one piece after a few seconds instead of word by word. The shipped `.htaccess`, `.user.ini` and a padding trick avoid this where the host allows it. If your plan buffers anyway, see section 9 for alternatives.

I could not log in to your GoDaddy account, so the checks above have **not** been run on your hosting yet. Step 6 verifies them.

---

## 1. Create a separate subdomain

1. cPanel → **Domains** → **Create A New Domain**.
2. Domain: e.g. `meeting.yourdomain.com` (any name not linked to Dneth Apartment).
3. **Uncheck** "Share document root with …".
4. Document root: `meeting-assistant/public`, which becomes `/home/<cpanel-user>/meeting-assistant/public`.
5. Save, then **SSL/TLS Status** → select the new subdomain → **Run AutoSSL**.

## 2. Upload the package

1. cPanel → **File Manager** → open your home folder `/home/<cpanel-user>/` (the folder that *contains* `public_html`, not `public_html` itself).
2. Upload `pdf-meeting-assistant-v1.7.0.zip` and **Extract** it.
3. Rename the extracted folder `pdf-meeting-assistant` to `meeting-assistant`, so you get:
   ```
   /home/<cpanel-user>/meeting-assistant/public    ← subdomain document root
   /home/<cpanel-user>/meeting-assistant/app       ← private (code, key, vendor)
   /home/<cpanel-user>/meeting-assistant/storage   ← private (must be writable)
   ```
4. Delete the ZIP file afterwards.

> If your plan only lets a subdomain live inside `public_html`, put the whole `meeting-assistant` folder there and point the document root at `.../meeting-assistant/public`. `app/` and `storage/` then sit next to `public/`, not inside it, and both have deny-all `.htaccess` files as a second layer of protection.

## 3. Configure the API key

**Quickest:** cPanel → Terminal → `/opt/cpanel/ea-php83/root/usr/bin/php ~/meeting-assistant/app/bin/install.php`. It asks for the API key, a daily limit and the app password, then does steps 3–5 for you and tests the API. The manual route is below.

1. In `meeting-assistant/app/`, copy `config.sample.php` to **`config.php`**.
2. Edit `config.php`:
   - `'anthropic_api_key' => 'sk-ant-…'` (create the key at <https://platform.claude.com> → Settings → API keys; a dedicated key for this app is recommended).
   - `'setup_key' => '…'`: any long random phrase (12+ characters), used once in step 4.
   - Optional: adjust `daily_budget_usd` (default 3.00) and `monthly_budget_usd` (default 40.00).
3. File Manager → right-click `config.php` → **Permissions** → `600`.
4. In the Claude Console, also set a **monthly spend limit** for the workspace or key. This is a second safety net on top of the app's own budget guard.

**Model choice** (`'model'`):

| Model | Price per 1M tokens (in/out) | Notes |
|---|---|---|
| `claude-opus-5-5` (default) | $4 / $20 | Best Khmer understanding of legal and administrative text; runs at low effort for speed |
| `claude-sonnet-5-5` | $2 / $10 | About half the cost; verify Khmer quality with the benchmark |
| `claude-haiku-5-5` | $0.10 / $0.50 | Cheapest; expect weaker Khmer nuance |

Estimated cost with Opus 5.5 (to be confirmed by the benchmark in step 6): roughly **US$0.03–0.05 per short answer**, **US$0.05–0.09 per ពន្យល់បន្ថែម**, and a little more for scanned pages because a page image is sent.
v1.2 features (estimates, each shown in the app before anything is sent): **AI search** ≈ US$0.02–0.06 per search · **សេចក្តីសង្ខេបឯកសារ** ≈ US$0.10–0.20 · **AI reading of scanned pages** ≈ US$0.06 per page (a 60-page scanned document ≈ US$3.60). Local keyword search, the table of contents and navigation cost nothing. If you plan to use AI reading of long scanned documents, raise `daily_budget_usd` accordingly (the default is US$3).

## 4. Create the access password

1. Open `https://meeting.yourdomain.com/setup.php`.
2. Enter the setup key and a strong password (10+ characters). This password protects access during meetings.
3. The setup page disables itself as soon as the password is saved.
   To change the password later, use cPanel → **Terminal** and run `php ~/meeting-assistant/app/bin/set-password.php`. This also signs out every device.
4. Optional: remove `setup_key` from `config.php` afterwards.

## 5. Make sure `storage/` is writable

`meeting-assistant/storage` needs permission `700` (or `755`) and must be owned by your cPanel user (the default after extracting). It holds only the password hash, rate-limit counters, spending counters, session files and metadata-only usage logs. It never holds document text or answers.

## 6. Verify the hosting (recommended)

cPanel → **Terminal**:
```bash
cd ~/meeting-assistant
php app/bin/check-env.php --api      # PHP version, extensions, storage, key, live 1-call API test
php app/bin/benchmark.php --out=storage/benchmark.md   # live Khmer answers, timings, cost (~US$0.10–0.20)
```
If cPanel's `php` is older than 8.2, use the versioned binary instead, e.g. `/opt/cpanel/ea-php83/root/usr/bin/php`.
Read the Khmer answers in the benchmark output and confirm the quality. Then send me the timing lines so the testing report can be completed.

## 7. Install on the Android tablet

1. On the tablet, open **Chrome** and go to `https://meeting.yourdomain.com`.
2. Sign in with the password and accept the privacy notice.
3. Chrome menu (⋮) → **Add to Home screen / Install app**.
4. Launch it from the home-screen icon. It opens full screen like a native app, with a navy splash screen.
5. Recommended Android settings: keep Chrome updated. For the S Pen, nothing special is needed: the pen draws in **ប៊ិច AI** mode and fingers scroll and zoom.

**iPhone / iPad:** open the address in **Safari** → Share (□↑) → **Add to Home Screen**. One finger (or the S Pen) draws in ប៊ិច AI mode and two fingers scroll or zoom, on phones and tablets (Settings → Finger input: Automatic / Finger drawing / Stylus only). See [IPHONE-TEST-GUIDE.md](IPHONE-TEST-GUIDE.md).

**Daily use:** **បញ្ចូលឯកសារ** → pick the PDF, Word file or photos (Files, Downloads, Drive, Telegram downloads…) → circle, underline or draw a vertical line with the pen → the answer appears on the right (bottom in portrait). Tap **ពន្យល់បន្ថែម** for more detail. Use **ត្រឡប់ក្រោយ** to undo a wrong selection, **លុប** to erase marks, and **ឯកសារថ្មី** to clear everything before the next meeting.

## 7a. Document types, Google Docs and hosting compatibility (v1.3)

- **No extra server software is needed.** Word/ODT/RTF/TXT/image/HEIC conversion runs entirely in the tablet's or phone's browser, from files inside this package (`public/assets/vendor/doclibs`, `public/assets/vendor/heic`). GoDaddy shared hosting only serves these static files; no LibreOffice, ImageMagick, Composer extension or PHP module is required, and documents are never uploaded to the server or a conversion website.
- The HEIC decoder (libheif, LGPL-3.0, licence file included) is a 1.25 MB file loaded only when an iPhone photo is opened. `.wasm`/`.js` files are served by Apache's defaults; no `.htaccess` change is needed.
- **Google Docs** — simplest and fully private: in Google Docs choose *File → Download → Microsoft Word (.docx)* (or PDF) and open the downloaded file in the app; no public sharing link is needed.
  Optional in-app Drive picker: create a Google Cloud project, enable *Google Drive API* and *Google Picker API*, create an *OAuth client ID (Web)* with your subdomain as authorised JavaScript origin and an *API key* restricted to that origin, then fill `google_client_id`, `google_api_key`, `google_app_id` (project number) in `app/config.php`. The app requests only the `drive.file` scope (access to the file the user picks), exports Google Docs as .docx directly to the device and revokes the token afterwards. The Content-Security-Policy allows Google's script hosts only when these values are set. *This picker could not be tested without your Google credentials — test it once before relying on it.*
- **Legacy .doc** files open as text only (no tables/images/formatting). For full fidelity, save as .docx or PDF.

## 7c. Saved documents, passwords and backups (v1.5)

- **Where documents live:** only in the browser storage (IndexedDB) of the device, encrypted with AES-256-GCM. The encryption key is random and is itself protected by the app password (PBKDF2-SHA-256, 600,000 rounds). The server never receives documents, notes or keys; nothing new is stored on GoDaddy.
- **One library per device and browser.** Documents saved on the tablet are not on the phone. The installed home-screen app on iPhone/iPad has its own storage, separate from Safari — install first, then save documents.
- **Password:** created during installation (step 3) and changeable in the app (⚙ → ប្តូរពាក្យសម្ងាត់, needs internet). Saved documents follow the new password automatically on the device where it is changed; on another device the app asks once for the previous password. If the password is reset on the server with `set-password.php`, each device also asks once for the previous password. **If the previous password is forgotten, the documents saved on that device cannot be opened** — that is what the encryption is for. Keep the originals.
- **Backups:** ⚙ → **បម្រុងទុក (Backup)** saves one encrypted `.masbackup` file (Downloads / Files). ⚙ → **ស្តារពីឯកសារបម្រុង** restores it on the same or another device with the password used when it was made. Browsers may delete site data when the device is nearly full or (on iPhone/iPad) when a site that is *not* installed on the home screen is unused for weeks; the app asks the browser for persistent storage and tells the user plainly if the data has gone.
- **Without internet:** after one visit online, the installed app starts offline and opens saved documents with the password; scanning, handwriting, notes and local search work. AI answers need internet and a normal sign-in.
- **Signing out** locks the saved documents (they stay, encrypted). **⚙ → លុបទិន្នន័យដែលបានរក្សាទុកទាំងអស់** deletes them from the device.

## 7b. Camera / document scanner (v1.4)

- The live camera only works over **HTTPS** (keep `force_https => true`; GoDaddy's free AutoSSL certificate for the subdomain is enough). Over plain http the app falls back to the phone's own camera app automatically.
- The package sends `Permissions-Policy: camera=(self)` (PHP and `.htaccess`). If you add your own headers in cPanel, do not set `camera=()` — that would block the scanner.
- The first time **ស្កេនឯកសារ** is pressed, the browser asks for camera permission — tap **Allow**. If it was refused: Chrome / Samsung Internet → tap 🔒 or ⓘ next to the address → Permissions → Camera → Allow; iPhone → Settings → Safari → Camera → Allow (or the "aA" menu → Website Settings). Installed home-screen app (PWA): same permission as the browser.
- Nothing extra is installed on the server: scanning, enhancement and PDF creation run in the browser.

## 8. Privacy and data retention (please read before production use)

- Documents (PDF, Word, photos, scanned pages), handwritten annotations and meeting notes never leave the tablet. Notes are kept only for the browser session unless you allow saving them on the device.
- PDFs never leave the tablet. They are not cached by the service worker and are wiped when you open a new document, sign out, close the app, or after 60 minutes locked.
- Content sent to Claude (the marked text, a crop of that area, about 2 pages of surrounding text, and the page image for scanned pages) **is processed externally by Anthropic**. Only use documents that are authorised for external AI processing.
- **Do not assume zero data retention.** Check your organisation's data-retention terms and settings in the Claude Console, or ask Anthropic, before using the app with sensitive documents. Zero-data-retention arrangements exist but must be agreed with Anthropic.
- The refusal-fallback feature stores a content *hash* (not content) for about one hour to keep follow-up requests on the same model. It is not used for zero-data-retention organisations. Set `use_fallbacks => false` to disable it.
- Server logs contain only metadata (time, token counts, cost, duration, error type).

## 9. If the hosting does not fit

| Problem | Options |
|---|---|
| PHP < 8.2 can't be selected | Ask GoDaddy support to enable PHP 8.2/8.3 (MultiPHP) or move the subdomain to a plan that has it |
| Answers arrive in one piece instead of streaming | Acceptable for use. For true streaming: a GoDaddy **VPS** (Apache + PHP-FPM, where `flushpackets` can be set) or a small VPS elsewhere (e.g. DigitalOcean or Hetzner, about US$5/month) running the same package unchanged |
| Outgoing connections blocked / timeouts | Ask GoDaddy to allow HTTPS to `api.anthropic.com`, or use a VPS |
| `max_execution_time` capped at 30 s | Usually still fine (short answers take a few seconds). ពន្យល់បន្ថែម may hit the limit; a VPS removes it |

## 10. Updating

Upload the new ZIP, extract it next to the old folder, copy over `app/config.php` and the `storage/` folder, then swap folder names. The service worker picks up new versions automatically.

**Updating the live site (v1.9.0 or v1.8.2) to v2.0.0 — ChandyDocument** — only after you have approved the
preview and the v2.0 checklist (docs/V2-CHECKLIST.md). The website address (https://chandyhack.com) does
not change, and no other website or subdomain on the account is touched.

What changes: the app's program files, two new server files (`public/api/schedule.php`,
`public/api/hosting-check.php`), `app/lib/AiCall.php`, the name and icons. What does not: `app/config.php`
(the API key and limits), `storage/` (password hash, usage log), the encrypted library on each device,
notes, conversations, annotations, settings. There is no database and no migration. The new settings for
schedule reading are optional; without them the main model is used.

*Deploy*
1. **Back up first.** cPanel → File Manager → select the live app folder → Compress → ZIP named with
   today's date, kept in your home folder outside `public_html`; download a copy too. On each device:
   ⚙ → **បម្រុងទុក (Backup)** and keep the file.
2. Upload `pdf-meeting-assistant-v2.0.0.zip` next to the live folder and extract it (it creates
   `pdf-meeting-assistant`).
3. Copy `app/config.php` and the whole `storage/` folder from the live folder into the new one, without
   opening or editing them.
4. Rename the live folder to `<name>-v1.9.0` and the new one to the live folder's name. Do not change the
   document root of chandyhack.com or of any other domain.
5. Check from any browser: `https://chandyhack.com/api/session.php` shows `"version":"2.0.0"`; the sign-in
   screen shows the ChandyDocument logo and name; `/assets/js/calendar.js`, `/assets/js/update.js` and
   `/sw.js` load (HTTP 200); `/api/hosting-check.php` answers 401 when not signed in.
6. On each device: open the app with internet. On the sign-in screen it updates by itself; if it was open
   and unlocked, a bar offers the update, applied at the next lock. ⚙ shows **ChandyDocument · v2.0.0**.
   An installed icon may keep the old name until it is removed and added to the home screen again
   (optional; saved documents are not affected — they live in the browser, not in the icon).
7. Signed in: ⚙ → **ពិនិត្យម៉ាស៊ីនមេ** and send me the result (it contains no secrets). It is the start of
   the v2.1 hosting assessment (docs/HOSTING-CHECK.md).

*Roll back* (if anything looks wrong)
1. Rename the live folder to `<name>-v2.0.0-off` and `<name>-v1.9.0` back to the live name.
2. Open the app on each device with internet: the update keeper moves it back the same way. Documents,
   notes and conversations saved under 2.0.0 open unchanged in 1.9.0. **The calendar is not shown in
   1.9.0** but stays stored on the device and is back when 2.0.0 returns (checked in the 1.9.0 code: it never
   reads or removes that record, except when the whole on-device library is reset; its backups even carry it).
   Export it first (Calendar → ⋯ → export all, .ics) if you want a copy outside the app. Roll-back from
   2.0.0 to the earlier released versions was tested automatically (`tests/e2e-upgrade-matrix.cjs`); not on
   the live server or the real devices.
3. If you need it, the backup ZIP from step 1 restores the exact previous folder.

**Updating the live v1.8.2 site to v1.9.0 (new design)** — only after you have approved the preview.
v1.9.0 changes only the app's program files (HTML, CSS, JavaScript, service worker). No server file under
`public/api/` or `app/lib/` behaves differently, there is no new setting, no database, and nothing on the
devices is migrated: the encrypted library, notes, conversations, annotations and settings stay exactly as
they are. The update keeper from v1.8.1/1.8.2 moves every device (including Telegram's built-in browser) to
1.9.0 by itself.

*Deploy*
1. **Back up first.** cPanel → File Manager → select the live app folder (e.g. `meeting-assistant`) →
   Compress → ZIP, named with today's date, kept in your home folder (outside `public_html`). Download a
   copy to your computer too. It contains `app/config.php` (API key, limits) and `storage/` (password hash,
   usage log). On the tablet: ⚙ → **បម្រុងទុក (Backup)** and keep the file.
2. Upload `pdf-meeting-assistant-v1.9.0.zip` next to the live folder and extract it (it creates
   `pdf-meeting-assistant`).
3. Copy `app/config.php` and the whole `storage/` folder from the live folder into the new one, without
   opening or editing them.
4. Rename the live folder to `meeting-assistant-v1.8.2` and the new one to `meeting-assistant`. Do not change
   the subdomain's document root or any other domain.
5. Check from any browser: `https://<app address>/api/session.php` shows `"version":"1.9.0"`; the sign-in
   screen has the new look; `/assets/js/update.js` and `/sw.js` load (HTTP 200).
6. On each device: open the app with internet. On the sign-in screen it updates by itself; if it was open
   and unlocked, a bar offers the update, applied at the next lock. ⚙ shows **កំណែកម្មវិធី v1.9.0**.

*Roll back* (if anything looks wrong)
1. Rename `meeting-assistant` to `meeting-assistant-v1.9.0-off` and `meeting-assistant-v1.8.2` back to
   `meeting-assistant`.
2. Open the app on each device with internet: the update keeper treats the changed files as a new version
   and moves the device back to 1.8.2 the same way (sign-in screen: at once; unlocked: at the next lock).
   If a device still shows v1.9.0 in ⚙ afterwards, close the app completely and open it again. Documents, notes and conversations saved under
   1.9.0 open unchanged in 1.8.2 — 1.9.0 stores nothing new except a few display preferences (library
   grid/list, visual effects, the width of the Ask AI split screen), which 1.8.2 ignores. This roll-back
   was tested automatically from 1.9.0 back to 1.6.0, 1.7.0, 1.8.0 and 1.8.2, in Chrome with the service
   worker and in a Telegram-style browser without it (`tests/e2e-upgrade-matrix.cjs`); not yet on the live
   server or on the real devices.
3. If you need it, the backup ZIP from step 1 restores the exact previous folder.

**Updating a live v1.7.0 (or v1.6.0) site to v1.8.0** — only after you approve, and after docs/ASK-AI-CHECKLIST.md:
1. Back up first. In cPanel File Manager, compress the live folder to a ZIP and download it — it contains `app/config.php` (the API key and settings) and `storage/` (the password hash and usage log). On each device: ⚙ → **បម្រុងទុក (Backup)** and keep the file.
2. Upload `pdf-meeting-assistant-v1.9.0.zip` next to the live folder and extract it (it creates `pdf-meeting-assistant`).
3. Copy `app/config.php` and the whole `storage/` folder from the live folder into the new one. Do not edit them: the API key, limits and password stay exactly as they are. There is no new setting.
4. Rename the live folder (for example to `meeting-assistant-v1.7`) and the new one to the live name.
5. Open the app once with internet on each device; ⚙ shows **v1.8.0** and the panel has a third tab **សួរ AI**. If it does not, close the app completely and open it again.
6. To go back: swap the two folder names again. Documents saved with v1.8 open in v1.7; conversations are simply not shown there and are kept as long as the document is not saved again by the older version.
What changes on the server in v1.8: two new files, `public/api/chat.php` and `public/api/handwriting.php`; changed `public/api/ask.php`, `app/lib/Claude.php`, `app/lib/Prompt.php`; front-end files. No database, no new configuration, no data migration.

**Trying v1.8 with the real API without touching the live site** (recommended for the handwriting check): extract the ZIP into a *second* folder, point a second subdomain at its `public` folder (section 1), copy `app/config.php` into it and give it its **own empty** `storage/` folder, then create a password for it (section 4). It shares the API key and therefore the Anthropic bill, but not the live app's password, limits counter or log. Remove the folder and subdomain afterwards.

**Updating a live v1.6.0 site to v1.7.0** (only after the stylus checklist has passed):
1. Back up first. In cPanel File Manager, compress the live folder (`meeting-assistant`) to a ZIP and download it — this contains `app/config.php` (the API key and settings) and `storage/` (the password hash and usage log). On each device: ⚙ → **បម្រុងទុក (Backup)** and keep the file.
2. Upload `pdf-meeting-assistant-v1.7.0.zip` next to the live folder and extract it (it creates `pdf-meeting-assistant`).
3. Copy `app/config.php` and the whole `storage/` folder from the live folder into the new one. Do not edit them: the API configuration and the password stay exactly as they are.
4. Rename the live folder to `meeting-assistant-v1.6` and the new one to `meeting-assistant`.
5. Open the app once with internet on each device (close it completely and open it again if the pen toolbar does not appear). ⚙ shows **v1.7.0**.
6. To go back: swap the two folder names again. Documents and backups made with v1.7 open in v1.6 (new pen strokes are shown with an even width).
Only front-end files change in v1.7; there is no new server endpoint, no new setting and no data migration.

**Updating from v1.5 to v1.6:** the same steps. Nothing on the devices is migrated: documents, notes, annotations and backups saved by v1.5 open unchanged in v1.6 (the saved state only gains two optional fields). The password and `config.php` stay as they are; there is no new setting. One new server file is added (`public/api/compare.php`). After swapping the folders, open the app once with internet so the device fetches the new version, then check that the **ប្រៀបធៀប** button is in the toolbar (if not, close the app completely and open it again). Keep the old folder until the checklist (section F) has passed; to go back, swap the folder names again — documents saved meanwhile still open in v1.5, which simply does not show comparisons.

## Troubleshooting

| Message | Meaning / fix |
|---|---|
| "កម្មវិធីមិនទាន់បានរៀបចំ…" | Run `setup.php` (step 4) |
| "API key មិនត្រឹមត្រូវ…" | Wrong or revoked key in `config.php` |
| "គណនី API អស់ឥណទាន…" | Add credit in the Claude Console |
| "ដល់ថវិកាប្រចាំថ្ងៃ…" | Daily budget reached: raise `daily_budget_usd` or wait for the next day (UTC) |
| "ព្យាយាមច្រើនដងពេក…" | Too many wrong passwords: wait 15 minutes (it doubles after each lockout) |
| Blank page / 500 error | Check PHP version (8.2+) and that the `app/` folder is next to `public/` |
