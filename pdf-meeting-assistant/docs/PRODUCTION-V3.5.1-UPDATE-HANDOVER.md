# Update chandyhack.com to ChandyDocument v3.5.1 (one login): prompt for the hosting session

## Why this update
The central library (v3.5.0) works on the computer and the iPhone, but the password was asked again and again.
Cause, found in the code:

1. **The live `config.php` was written by an older version and has no `'stay_signed_in'` line.** Before v3.5.1 a
   missing line meant *off*. So the screen locked after 10 idle minutes, the server session ended after 30 idle
   minutes or when the browser closed, and every reopening asked for the password. Each lock also removed the
   device's saved key, so the next opening asked again.
2. A second prompt ("Open your library") could appear about a second after signing in if the automatic connection
   to the central library had not finished or failed, although the password had just been typed.
3. The password field flashed up for a moment while a signed-in device reopened.

v3.5.1 changes:

- **Stay signed in is ON unless `config.php` says `'stay_signed_in' => false`.** One password entry per device;
  refresh, closing and reopening, switching apps and short connection losses never ask again. A device not used
  for **90 days** signs in again (`'remember_days'`, renewed on every use). Signing out, changing the password and
  "sign out everywhere" still end it.
- The sign-in password unlocks the library, the encryption key and the central library in the same step. The second
  prompt is gone. The password itself is never stored (only the existing non-extractable device key, as in v3.4.2).
- A signed-in device reopens behind the logo, without the password field flashing.
- Plain status words only: **Saving… / Saved / Offline / Connection problem** ("Updating…" while changes arrive).
  "Saved" still appears only after the server has confirmed every change.
- No "cloud" marks or "Cloud only" filter in the library. The library section in Settings is now
  **Advanced: library and devices** (diagnostics, devices, recovery, and "Keep all documents on this device").

Nothing else changes: same encryption (the server stores ciphertext only), same `storage/`, no database change, no
new migration. The six documents and folders stay as they are.

## Before you start (owner, 2 minutes)
1. Download from GitHub (branch `claude/pdf-meeting-assistant-uqxz2r`, folder `pdf-meeting-assistant/dist/archive/`)
   `pdf-meeting-assistant-v3.5.1.zip` and its `.sha256`. Keep `pdf-meeting-assistant-v3.5.0.zip` for rollback.
2. Do not sign out or clear the browser on any device.

Then copy everything inside the box into the hosting chat.

---

> My web app **ChandyDocument** runs on **chandyhack.com** (GoDaddy cPanel), currently **v3.5.0**. I want to update
> it to **v3.5.1**. I have `pdf-meeting-assistant-v3.5.1.zip` and the rollback `pdf-meeting-assistant-v3.5.0.zip`.
> Guide me one step at a time, and wait for my "done" before each next step.
>
> **Rules:** change only the chandyhack.com ChandyDocument folder (not `live.chandyhack.com`, `vb.chandyhack.com`,
> `dnethmanagement.com` or anything else). No account-wide PHP or hosting changes. Buy nothing. Never ask me to
> paste a password or API key. Never show me lines of `config.php` except the `stay_signed_in` line in step 4.
> **Delete nothing**; copy, never move, anything from `storage/` or `app/config.php`.
>
> **Step 1 — Look only.** Find the ChandyDocument folder (`LIVE`). Tell me its path and the version at
> `https://chandyhack.com/api/session.php`. If it is not 3.5.0, stop.
>
> **Step 2 — Backup.** Compress `LIVE/app/config.php` and the whole `LIVE/storage/` into
> `chandydocument-backup-before-v3.5.1-<today>.zip`, outside `public/`. Download it and tell me its size.
>
> **Step 3 — Upload.** Check the ZIP's SHA-256 against the `.sha256` file. Upload to the **parent** of `LIVE`,
> extract, rename the new `pdf-meeting-assistant` folder to `chandydocument-v3.5.1`.
>
> **Step 4 — Settings, data, switch.**
> 1. Copy `LIVE/app/config.php` → `chandydocument-v3.5.1/app/config.php`.
> 2. In the new `config.php`, look for a line containing `'stay_signed_in'`. Tell me only that line.
>    - No such line: fine, change nothing (stay signed in is now on by default).
>    - `'stay_signed_in' => false,`: change it to `true`.
> 3. Copy the **contents** of `LIVE/storage/` → `chandydocument-v3.5.1/storage/` (replace `.htaccess` if asked).
> 4. Rename `LIVE` → `chandydocument-v3.5.0-old`, then `chandydocument-v3.5.1` → the old `LIVE` name.
> 5. Permissions: `app/config.php` **600**; `storage/` and subfolders **700**.
>
> **Step 5 — Check from outside.** `https://chandyhack.com/api/session.php` shows `"version":"3.5.1"`,
> `"syncEnabled":true`, `"staySignedIn":true` and `"lockAfterMinutes":0`. `app/config.php`, `storage/` and
> `storage/sync/index.sqlite` are refused (403/404). `https://chandyhack.com/mcp` offers no sign-in.
>
> **Rollback (≈ 5 minutes, no data loss):** extract `pdf-meeting-assistant-v3.5.0.zip` in the parent folder as
> `chandydocument-rollback`, copy the current `app/config.php` and the contents of the current `storage/` into it,
> rename the live folder → `chandydocument-v3.5.1-rolledback` and `chandydocument-rollback` → the live name, set
> 600 / 700, and check that `session.php` shows 3.5.0.

---

## After the update — on each device (owner)
1. Open https://chandyhack.com and tap **Update** if asked.
2. If the sign-in screen appears, type the password **once**. That is the last time on this device.
3. All documents and folders are there. Close the browser, open it again: no password.
4. A document added on one device appears on the other within seconds.

ការណែនាំជាភាសាខ្មែរ៖ បើក chandyhack.com → ចុច **Update** បើមានសួរ → វាយពាក្យសម្ងាត់ **ម្តងប៉ុណ្ណោះ** → ឯកសារ និងថតទាំងអស់លេចឡើង។ បិទ ហើយបើកវិញ៖ មិនសួរពាក្យសម្ងាត់ទៀតទេ។ ចុច «ចាកចេញ» តែពេលអ្នកចង់ចាក់សោឧបករណ៍ប៉ុណ្ណោះ។

**Security note:** like Dneth Apartment, anyone who can use your unlocked computer or phone can open ChandyDocument
there without the password. Use a device passcode, and **Sign out** on a shared or lost device (or "sign out
everywhere" from another device). The server and hosting still cannot read your documents.
