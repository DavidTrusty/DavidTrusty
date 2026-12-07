# Update chandyhack.com to ChandyDocument v3.4.2 (stay signed in, everything syncs, library folders, news photographs): prompt for the hosting session

v3.4.2 contains everything in v3.4.1 (a Drive-style library with folders, subfolders and meeting folders from the
calendar, and photographs in the daily briefing) plus two owner decisions from 7 December 2026: **each device stays
signed in after the first sign-in** (no password, no screen lock), and **every document syncs to all devices**,
confidential ones included (still encrypted; see `docs/V3.4.2-STAY-SIGNED-IN.md`). **No paid AI calls are added**: folder suggestions run on the device, and news pictures are never sent
to the AI. No database change is needed. Existing documents and folders are not moved or changed.

**If chandyhack.com still runs v3.3.x or older**, use `docs/PRODUCTION-V3.4-UPDATE-HANDOVER.md` with the v3.4.2 ZIP
instead of v3.4.0 (same steps, including the news cron job). Then do only steps 6–8 below.

## Before you start, on your own devices (≈ 5 minutes)

1. On **each** device that holds documents: sign in → ⚙ → **Backup** → save the `.masbackup` file somewhere safe.
2. Download from GitHub (branch `claude/pdf-meeting-assistant-uqxz2r`, folder `pdf-meeting-assistant/dist/archive/`):
   `pdf-meeting-assistant-v3.4.2.zip` and `.sha256` (new), and `pdf-meeting-assistant-v3.4.0.zip` (rollback).

Then copy everything inside the box into the hosting chat.

---

> My web app **ChandyDocument** runs on **chandyhack.com**, my production site on GoDaddy cPanel, currently
> **v3.4.0**. I want to update it to **v3.4.2**. I have `pdf-meeting-assistant-v3.4.2.zip` and the rollback
> `pdf-meeting-assistant-v3.4.0.zip` on my computer. Guide me step by step, one step at a time, and wait for my
> "done" before the next step.
>
> **Rules — do not break these:**
> - Change only the chandyhack.com ChandyDocument folder. Do not touch `live.chandyhack.com`, `vb.chandyhack.com`,
>   `dnethmanagement.com` or any other site, folder, database, cron job or email. Do not add or change cron jobs.
> - No account-wide PHP or hosting changes. Buy nothing.
> - Never ask me to paste a password or API key into the chat. Never show me lines of `config.php`.
> - **Delete nothing.** Copy, never move, anything from `storage/` or `app/config.php`. Keep every old folder.
>
> **Step 1 — Find the app folder (look only).** In File Manager, find chandyhack.com's ChandyDocument folder (it
> contains `app/`, `public/`, `storage/`). Tell me its full path (below: `LIVE`), the version shown by
> `https://chandyhack.com/api/session.php`, and free disk space. If it is not 3.4.0, or less than 1 GB is free, stop.
>
> **Step 2 — Server backup.** Select `LIVE/app/config.php` and the whole `LIVE/storage/` folder → *Compress* → ZIP
> → `chandydocument-backup-before-v3.4.2-<today>.zip`, saved **outside** `public/`. Download it and tell me its size.
>
> **Step 3 — Upload next to the live version.** Upload `pdf-meeting-assistant-v3.4.2.zip` to the **parent** folder
> of `LIVE` → *Extract* → rename the new `pdf-meeting-assistant` folder to `chandydocument-v3.4.2`. Check that it
> contains `app/`, `public/`, `storage/` (only `.htaccess` inside), `docs/`.
>
> **Step 4 — Settings and data, then switch (keep it short).** I close ChandyDocument on all devices. Then, in order:
> 1. Copy `LIVE/app/config.php` → `chandydocument-v3.4.2/app/config.php`.
> 2. Copy the **contents** of `LIVE/storage/` (all files and folders, including `sync/` and `news/`) →
>    `chandydocument-v3.4.2/storage/`. Replace `.htaccess` if asked.
> 3. Rename `LIVE` → `chandydocument-v3.4.0-old`, then `chandydocument-v3.4.2` → the old `LIVE` name.
> 4. Permissions: `app/config.php` **600**; `storage/` and its subfolders **700**.
>
> The existing news cron job keeps working unchanged (same path, same command).
>
> **Step 5 — Check from outside.** `https://chandyhack.com/api/session.php` shows `"version":"3.4.2"`. These must be
> refused (401, 403 or 404), never downloaded: `https://chandyhack.com/app/config.php`,
> `https://chandyhack.com/storage/`, `https://chandyhack.com/api/news-img.php?id=0000000000000000000000000000000000000000`
> (pictures are for signed-in users only).
>
> **Step 6 — Picture support (look only).** In cPanel → *MultiPHP INI Editor* or *Select PHP Version* →
> *Extensions*, tell me whether **gd** is enabled for chandyhack.com's PHP version. Do **not** change it. If it is
> off, just tell me (photos then still work for JPEG/PNG/WebP up to 1.5 MB, unchanged after checks).
>
> **If anything goes wrong — rollback (≈ 5 minutes, no data loss):**
> 1. Upload `pdf-meeting-assistant-v3.4.0.zip` to the parent folder, extract, rename the result
>    `chandydocument-rollback`.
> 2. Copy the **current** live `app/config.php` and the contents of the **current** live `storage/` into it.
>    (`storage/news/img/`, the folder records and the `devices_…` sign-in files are ignored by v3.4.0; devices then ask
>    for the password again as before.)
> 3. Rename the live folder → `chandydocument-v3.4.2-rolledback`, and `chandydocument-rollback` → the live name.
>    Permissions 600 / 700.
> 4. `https://chandyhack.com/api/session.php` shows 3.4.0.

---

## After the hosting session — on your devices

1. Open https://chandyhack.com. When *"a new version is ready"* appears, tap **Update** (it never reloads by itself
   while you read). Sign in **once** on each device. From then on the app opens without the password. Use ⚙ → *Sign
   out* on a device you give away, and ⚙ → *Sign-in history* → *Sign out everywhere* if a device is lost.
2. **ឯកសារ:** folders appear as cards. You may accept or dismiss the offer of starter folders (they are created empty,
   and nothing is moved). Try ⋯ on a folder, or a long press on a phone.
3. Make a test folder on one device and check that it appears on the others after sync. Documents marked
   confidential now appear on every device as well (labelled confidential; Ask AI still asks first).
4. **ព័ត៌មានប្រចាំថ្ងៃ:** photos appear from the next morning's edition (pictures are collected by the morning job).
   Each photo shows "រូបថត៖ <outlet>" with a source link. Stories without a picture show an illustration labelled
   "រូបតំណាង · មិនមែនរូបថតព្រឹត្តិការណ៍".

## Photo setting (owner decision, optional)

The default `news_images = 'feed'` uses only pictures publishers put in their own feeds. Read
`docs/V3.4.1-NEWS-IMAGES.md` before changing it. To switch photos off, or to allow article preview pictures, give
the hosting session this instruction:

> In `LIVE/app/config.php`, add `'news_images' => 'off',` (or `'feed+page'`) just before the line containing
> `'storage_dir'`. Show me no other line.

Keep the old folder, the server backup ZIP and the `.masbackup` files for at least two weeks.
