# Hosting check — is the GoDaddy cPanel account suitable for v2.1 sync?

v2.1 (secure sync between devices) needs to keep **encrypted** document copies on the server. Before any
design is fixed, we need facts about the hosting. Nothing here buys or changes anything: it only reads.
**Do not upload real ministry documents to the server** until this check and the authorisation question
below are settled; use synthetic test files.

## 1. What the app can check by itself (2 minutes)

Sign in to ChandyDocument (v2.0) → ⚙ → **ពិនិត្យម៉ាស៊ីនមេ**. It shows, signed-in only, without secrets:

| Shown | Why it matters for sync |
|---|---|
| PHP version, `sodium`, `openssl`, Argon2id | the server never decrypts, but needs modern crypto for sign-in and integrity checks |
| `pdo_mysql` / `mysqli` | whether a MySQL index of encrypted items is possible (otherwise files only) |
| `upload_max_filesize`, `post_max_size`, `memory_limit`, `max_execution_time` | largest encrypted document piece per request; long scans are split into chunks anyway |
| disk free / total *as PHP sees it* | first idea of space; the cPanel quota can be lower |
| `storage/` outside the public folder, writable | encrypted files must never be downloadable by URL |
| `open_basedir`, disabled functions | limits on background work |

Send me a screenshot or the text; it contains no key, password or file name.

## 2. What only cPanel shows (10 minutes, you)

| Where in cPanel | What to note |
|---|---|
| Right sidebar **Statistics** → *Disk Usage* | used / limit (e.g. "4.2 GB / 100 GB") |
| **Statistics** → *File Usage* (inodes) | used / limit — many small encrypted pieces count against this |
| **Statistics** → *MySQL Databases* | used / allowed |
| **Cron Jobs** | whether the page exists (needed for clean-up of old encrypted versions) |
| **Backup** / **JetBackup** (if present) | whether GoDaddy backs up automatically, how often, how long kept, and whether you can restore one folder |
| **Security** → *Two-Factor Authentication* | switch it on for the cPanel login if it is not on yet |
| **SSL/TLS Status** | the certificate for chandyhack.com is valid and auto-renews |
| GoDaddy account → hosting plan name | e.g. "Economy / Deluxe / Ultimate" — limits and terms differ |

## 3. Questions that are not technical

- **Authorisation**: is it allowed to keep (encrypted) copies of official documents on a commercial shared
  host outside Cambodia? This is a decision for your father or his office, not for the software. v2.1 is
  designed so the server only ever holds encrypted data it cannot read, but that does not by itself answer
  the policy question.
- **Shared hosting**: other customers' sites run on the same machine. Encryption on the device protects the
  content; it does not hide how much data there is or when it changes.
- **Other sites on the account** (live.chandyhack.com, dnethmanagement.com, …) share the disk and file-count
  limits. v2.1 will not touch them, but a full disk would affect all of them; the sync design will include
  a per-app space limit.

## 4. What happens next

With the facts from 1–3 I will write the v2.1 storage plan (files vs. MySQL, chunk size, space limit,
version clean-up, backup). If the hosting is not suitable, the alternatives (a separate small storage
service, or sync only between his own devices) will be priced and presented to you **before** anything is
bought. Nothing is purchased without your approval.

## 5. v3.1 additions (sync readiness)

⚙ → *Check the server* now also shows:

| Shown | Meaning |
|---|---|
| SQLite: `pdo_sqlite` · version · WAL · write/read | the sync index is a SQLite file; the check creates a throw-away database **inside this app's own storage folder**, writes and reads 64 KB, and deletes it again |
| This app's own files (count · size) | how many files ChandyDocument itself keeps (encrypted sync pieces count against the account's inode limit) |
| Ready for sync | ✓ when SQLite works, `post_max_size` allows at least 1 MB pieces, storage is private and writable, PHP ≥ 8.2 and crypto is present; otherwise it names what is missing |

`php app/bin/check-env.php` also reports `pdo_sqlite` (informational: only sync needs it). Tested on the local test
server (`tests/e2e-hostcheck.cjs`); the **real GoDaddy figures are not known yet** because the developer has no
cPanel access — they come from step 3.5 of `docs/STAGING-PLAN.md`. The app's per-folder `.user.ini` sets
`post_max_size = 8M` for this app only; no account-wide PHP setting is needed.

Public read-only check of the live site on 4 Dec 2026 (`tools/verify-live.sh`, no sign-in): 38 OK, 0 failed,
1 warning that could not be confirmed from the development network (see `docs/DECISIONS.md` §D).
