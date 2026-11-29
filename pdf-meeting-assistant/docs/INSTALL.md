# Installation guide (GoDaddy cPanel)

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
2. Upload `pdf-meeting-assistant-v1.2.0.zip` and **Extract** it.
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

## Troubleshooting

| Message | Meaning / fix |
|---|---|
| "កម្មវិធីមិនទាន់បានរៀបចំ…" | Run `setup.php` (step 4) |
| "API key មិនត្រឹមត្រូវ…" | Wrong or revoked key in `config.php` |
| "គណនី API អស់ឥណទាន…" | Add credit in the Claude Console |
| "ដល់ថវិកាប្រចាំថ្ងៃ…" | Daily budget reached: raise `daily_budget_usd` or wait for the next day (UTC) |
| "ព្យាយាមច្រើនដងពេក…" | Too many wrong passwords: wait 15 minutes (it doubles after each lockout) |
| Blank page / 500 error | Check PHP version (8.2+) and that the `app/` folder is next to `public/` |
