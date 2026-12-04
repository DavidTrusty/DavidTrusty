# Turn on sync and recording on chandyhack.com — prompt for the hosting session

Copy everything inside the box into the other Claude chat.

---

> My web app **ChandyDocument v3.2.0** is installed on **chandyhack.com**, my production site on GoDaddy cPanel. I want
> to switch on two features that ship turned off: **encrypted sync between devices** and **meeting recording**.
> Guide me step by step, one step at a time, and wait for my "done" before the next step.
>
> **Rules — do not break these:**
> - Change only the chandyhack.com ChandyDocument folder. Do not touch `live.chandyhack.com`, `vb.chandyhack.com`,
>   `dnethmanagement.com` or any other site, folder, database or email.
> - Make no account-wide PHP or hosting change. Anything PHP-related is set for the `chandyhack.com` domain only.
> - Never ask me to paste a password or API key into the chat.
> - Delete nothing, especially nothing in the app's `storage/` folder (it holds the password and data).
> - Buy nothing.
>
> **Step 1 — Find the app folder (look only).** In File Manager, find the folder that holds chandyhack.com's
> ChandyDocument. It contains `app/`, `public/` and `storage/`, and `public/` is the domain's document root. Tell me
> the path.
>
> **Step 2 — Capacity (look only).** cPanel right-hand *Statistics*: disk used / quota and file usage (inodes) /
> limit. Tell me the free space. If less than 3 GB is free, stop and tell me.
>
> **Step 3 — Back up the two files you will edit.** In that folder:
> - copy `app/config.php` to `app/config.backup-before-sync.php`
> - copy `public/.htaccess` to `public/htaccess.backup-before-recording.txt`
>
> **Step 4 — Edit `app/config.php`** (right-click → Edit). Change only these lines. Leave the API key, budgets,
> password and everything else exactly as they are.
> - `'sync_enabled' => false,` → `'sync_enabled' => true,`
> - `'sync_quota_mb' => 15360,` → `'sync_quota_mb' => 2048,` (use 1024 if free disk is under 4 GB)
> - `'allow_recording' => false,` → `'allow_recording' => true,`
>
> If one of those lines is missing, add it inside the list, before the final `];`. Save, then check the file's
> permissions are 600.
>
> **Step 5 — Edit `public/.htaccess`.** Find the line that starts with
> `Header always set Permissions-Policy` and change only `microphone=()` to `microphone=(self)`. The line should then
> read:
> `Header always set Permissions-Policy "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()"`
> Save. Change nothing else in this file.
>
> **Step 6 — PHP JIT, chandyhack.com only.** cPanel → *MultiPHP Manager*: tell me the PHP version for chandyhack.com.
> Then *MultiPHP INI Editor* → choose **chandyhack.com** from the domain list (not the home directory) → make sure
> `opcache.jit` is `disable`, or `opcache.jit_buffer_size` is `0`. If you can't find these settings, tell me
> rather than guessing. Reason: PHP 8.2 with JIT on crashed while streaming AI answers in testing.
>
> **Step 7 — Check.** I open https://chandyhack.com, sign in, then ⚙ Settings → *Check the server*. Expected:
> - SQLite ✓ (write/read ✓, WAL ✓)
> - **Ready for sync ✓**
> - **PHP JIT ✓ off**
>
> The *Sync between devices* section now appears in Settings once *Save on this device* is on.
>
> **If anything goes wrong:** restore the backups from step 3 (copy them back over `app/config.php` and
> `public/.htaccess`). The site returns to how it was, and no data is lost.

---

## After the hosting session is done — on your devices

**Sync**
1. **Phone:** sign in → home screen *Save on this device* → ⚙ → *Sync between devices* → **Turn on sync**. Make the
   suggested backup, then write the 26-character recovery code **on paper**.
2. **Computer:** sign in → *Save on this device* → ⚙ → *Sync between devices* → **Connect this device to the
   existing library**. Use the 8-digit pairing (tap *Add a device* on the phone) or the recovery code.
3. Try it first with one or two unimportant documents.

**Recording**
- Open a meeting and start recording. The browser asks for the microphone **first**, and a red bar stays visible
  while recording. Recordings are kept encrypted on the device and are never uploaded.
- Only record with the knowledge of the people in the meeting.
- On phones, locking the screen may stop the microphone. Check this on your phone.

**Not turned on (need more setup or approval):** Google Drive import (needs a Google Cloud project), the faster schedule model
(needs a paid comparison first), signed updates (needs a signing key).
