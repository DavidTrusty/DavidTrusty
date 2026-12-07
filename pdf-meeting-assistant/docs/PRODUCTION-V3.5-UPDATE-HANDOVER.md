# Update chandyhack.com to ChandyDocument v3.5.0 (one central library): prompt for the hosting session

## Why this update
The owner asked for a server-first system: open chandyhack.com, sign in, and every document and folder is there on
every device. v3.5.0 makes the server's encrypted library **the** library (`docs/V3.5-CENTRAL-LIBRARY.md`):

- The central library is **on by default**. No `sync_enabled` switch is needed. A signed-in device opens the
  library at sign-in, and a remembered device asks for the password once.
- Documents stay encrypted in the browser (owner's choice, model A). The server and the hosting account hold
  ciphertext only. Nobody with cPanel access can read documents.
- Changes appear on other open devices in about 2–4 seconds. A new, empty device lists everything within 1–2
  seconds (names first, files when opened).
- Every document already on a device is uploaded and then checked on the server automatically. Local copies are kept.
- It includes everything in v3.4.1, v3.4.2 and v3.4.3 (none of those was deployed; the live site is 3.4.1).

There is **no database change**: tables are created automatically and their structure is the same as since v2.1.
Rolling back to v3.4.3 or v3.4.1 keeps the same `storage/`. No new cron job, no MySQL, no paid service.

## Before you start, on your own devices (≈ 5 minutes)
1. On the **Windows computer** (the one with the documents): ⚙ → **Backup** → save the `.masbackup` file in a safe
   place. Do not clear the browser, and do not sign out.
2. From GitHub (branch `claude/pdf-meeting-assistant-uqxz2r`, folder `pdf-meeting-assistant/dist/archive/`),
   download:
   - `pdf-meeting-assistant-v3.5.0.zip` and its `.sha256`;
   - `pdf-meeting-assistant-v3.4.1.zip` (for rollback).

Then copy everything inside the box into the hosting chat.

---

> My web app **ChandyDocument** runs on **chandyhack.com** (GoDaddy cPanel), currently **v3.4.1**. I want to update
> it to **v3.5.0**. I have `pdf-meeting-assistant-v3.5.0.zip` and the rollback `pdf-meeting-assistant-v3.4.1.zip`.
> Guide me one step at a time, and wait for my "done" before each next step.
>
> **Rules — do not break these:**
> - Change only the chandyhack.com ChandyDocument folder. Do not touch `live.chandyhack.com`, `vb.chandyhack.com`,
>   `dnethmanagement.com` or any other site, folder, database, cron job or email.
> - No account-wide PHP or hosting changes. Buy nothing.
> - Never ask me to paste a password or API key into the chat. Never show me lines of `config.php`, except the
>   `central_library` and `sync_enabled` lines in step 4.
> - **Delete nothing.** Copy, never move, anything from `storage/` or `app/config.php`. Keep every old folder.
>
> **Step 1 — Find the app folder (look only).** In File Manager, find chandyhack.com's ChandyDocument folder (it
> contains `app/`, `public/` and `storage/`). Tell me:
> - its full path (called `LIVE` below);
> - the version shown at `https://chandyhack.com/api/session.php`;
> - the free disk space (the library needs about the size of my documents);
> - whether `LIVE/storage/sync/index.sqlite` exists, and its size;
> - from cPanel → *Select PHP Version* → *Extensions* (look only, change nothing): whether **pdo_sqlite** is ticked
>   for this site's PHP version.
>
> If the version is not 3.4.1, or pdo_sqlite is not available, stop and tell me.
>
> **Step 2 — Server backup.** Select `LIVE/app/config.php` and the whole `LIVE/storage/` folder → *Compress* →
> ZIP. Name it `chandydocument-backup-before-v3.5.0-<today>.zip` and save it **outside** `public/`. Download it
> and tell me its size.
>
> **Step 3 — Upload next to the live version.** Check the ZIP's SHA-256 against the `.sha256` file. Upload the
> ZIP to the **parent** folder of `LIVE` → *Extract* → rename the new `pdf-meeting-assistant` folder to
> `chandydocument-v3.5.0`.
>
> **Step 4 — Settings and data, then switch.** I close ChandyDocument on all devices. Then, in this order:
> 1. Copy `LIVE/app/config.php` → `chandydocument-v3.5.0/app/config.php`.
> 2. In the **new** `config.php`, look for lines containing `'central_library'` or `'sync_enabled'`. Tell me only
>    those lines.
>    - If `'central_library' => false` is there, change it to `true`.
>    - If neither line exists, that is fine: the central library is on by default. Change nothing.
>
>    Change nothing else.
> 3. Copy the **contents** of `LIVE/storage/` (every file and folder, including `sync/` and `news/`) →
>    `chandydocument-v3.5.0/storage/`. Replace `.htaccess` if asked.
> 4. Rename `LIVE` → `chandydocument-v3.4.1-old`, then rename `chandydocument-v3.5.0` → the old `LIVE` name.
> 5. Set permissions: `app/config.php` **600**; `storage/` and its subfolders **700**.
> 6. Run (Terminal, if available, inside the new LIVE folder): `php app/bin/check-env.php`. Tell me any line that
>    says FAIL.
>
> **Step 5 — Check from outside.**
> - `https://chandyhack.com/api/session.php` shows `"version":"3.5.0"` and `"syncEnabled":true`.
> - These must be refused (401, 403 or 404), never downloaded: `https://chandyhack.com/app/config.php`,
>   `https://chandyhack.com/storage/` and `https://chandyhack.com/storage/sync/index.sqlite`.
> - `https://chandyhack.com/mcp` must **not** offer a sign-in (the connector, planned for v3.6, is off).
>
> **If anything goes wrong — rollback (≈ 5 minutes, no data loss).** v3.5.0 adds no table or column, so older
> versions read the same `storage/`. Prefer v3.4.3 (from the same `dist/archive/` folder) if available:
> 1. Extract the rollback ZIP in the parent folder and rename the result `chandydocument-rollback`.
> 2. Copy the **current** live `app/config.php` and the contents of the **current** live `storage/` into it.
>    For v3.4.3 or v3.4.1, make sure the rollback `config.php` has `'sync_enabled' => true,` (add it before
>    `'storage_dir'` if missing) so devices keep using the same server library.
> 3. Rename the live folder → `chandydocument-v3.5.0-rolledback`, then `chandydocument-rollback` → the live name.
>    Set permissions to 600 / 700.
> 4. Check that `session.php` shows the old version.

---

## After the hosting session — check the real devices
Follow `docs/CENTRAL-LIBRARY-CHECK-KH.md`: the Windows computer first (its documents are migrated and checked), then
the iPhone. The central library is confirmed only when the same documents open on both devices and the migration
report says **Checked on the server**.

Keep the old folder, the server backup ZIP and the `.masbackup` file for at least two weeks. Do not use *Free up
space* on the Windows computer until the iPhone check has passed.
