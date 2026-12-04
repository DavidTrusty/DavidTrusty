# Turning on sync on chandyhack.com (production, v3.2.0)

On 4 Dec 2026 the owner installed v3.2.0 on chandyhack.com. Public read-only check that day:
`tools/verify-live.sh https://chandyhack.com` → 39 OK, 0 warnings, 0 failed, API version 3.2.0.

Sync is **off by default** (`sync_enabled => false`). Until it is turned on in the server's `app/config.php`, the
*Sync between devices* section stays hidden in Settings.

## Prompt for the hosting / cPanel session

> My web app ChandyDocument v3.2.0 is installed on **chandyhack.com** (my production site). I want to switch on its
> encrypted cross-device sync. Guide me step by step in GoDaddy cPanel and wait for my confirmation after each step.
>
> **Rules:**
> - Do not touch `live.chandyhack.com`, `vb.chandyhack.com`, `dnethmanagement.com` or any other site, folder or
>   database.
> - Make no account-wide PHP change. Change only the `chandyhack.com` domain.
> - Never ask me to paste passwords or API keys into the chat.
> - Delete nothing in the app's `storage/` folder.
>
> **Steps:**
> 1. **Capacity check, read-only.** cPanel Statistics → disk used / quota and file usage (inodes) / limit. Tell me
>    the free space.
> 2. **Back up the settings file.** In the chandyhack.com app folder, File Manager → `app/config.php` → Copy to
>    `app/config.backup-2026-12-04.php`.
> 3. **Edit `app/config.php`** and change only these lines:
>    - `'sync_enabled' => true,`
>    - `'sync_quota_mb' => 2048,` Use a lower value if free disk space is under 4 GB. This caps how much encrypted
>      sync data the server may hold.
>
>    Leave everything else as it is: API key, budgets, password and storage folder. Save the file and keep its
>    permissions at 600.
> 4. **PHP JIT, chandyhack.com only.** MultiPHP INI Editor → select `chandyhack.com` → make sure `opcache.jit` is
>    `disable` (or `opcache.jit_buffer_size` is 0). Reason: PHP 8.2 with JIT on crashed while streaming AI answers in
>    testing. PHP 8.3 is not affected.
> 5. **Check.** I sign in at https://chandyhack.com → ⚙ Settings → *Check the server*. Expected: SQLite ✓
>    (write/read ✓, WAL ✓), **Ready for sync ✓**, **PHP JIT ✓ off**. Tell me any ✗.
>
> **To undo:** set `'sync_enabled' => false` again. Data on devices is kept; encrypted copies on the server stay
> until deleted.

## Then, on the devices

1. **Phone:** sign in → home screen *Save on this device* → ⚙ → *Sync between devices* → **Turn on sync**. Make the
   backup it suggests, then write the 26-character recovery code **on paper**.
2. **Computer:** sign in → *Save on this device* → ⚙ → *Sync between devices* → **Connect this device to the
   existing library**. Use either the 8-digit pairing with the phone (*Add a device* on the phone) or the recovery
   code.

**Note:** this is now real data on the live site. Sync sends encrypted copies of every document in the library to
the server, which cannot read them. Without the password **and** the recovery code, nobody can recover them.
Sync has been tested automatically with simulated devices, not yet on these physical devices. Try it with one or two
unimportant documents first.
