# Optional database — Khmer Live 3.0

The database is **optional**. Without it, Khmer Live works exactly as before: access codes, translation, meetings and documents saved (encrypted) on the phone. A database adds only:

- **accounts** — one per access code (the person behind it), created at first login;
- **devices** — every phone/browser that signs in, with rename and revoke;
- **encrypted sync** of saved documents between that person's devices (see `ACCOUNTS_SYNC.md`).

Update distribution (`api/update.php`) does **not** need the database.

## Isolation from the owner's other applications

The hosting also runs other applications (PDF Meeting Assistant, Dneth Apartment, KH GoPay). Khmer Live must never share or touch their data:

- create a **new database used only by Khmer Live**, and a **new database user** that has privileges **only on that database**;
- every Khmer Live table starts with the prefix `kl_` (configurable); the installer creates and upgrades only those tables and **never drops, empties or renames anything**;
- the PHP code connects only with the credentials in Khmer Live's own `config.php`.

## Step by step in cPanel

1. **Create the database.** cPanel → *Databases* → **MySQL® Database Wizard** (or *Manage My Databases*). Name it e.g. `khmerlive`. cPanel adds your account prefix: the real name looks like `cpaneluser_khmerlive`. Write it down.
2. **Create a user.** In the wizard's next step create a user, e.g. `klapp` (real name `cpaneluser_klapp`), with a long generated password (use cPanel's *Password Generator*). Write the password down.
3. **Give that user privileges on that database only.** In *Add User To Database*, choose `cpaneluser_klapp` and `cpaneluser_khmerlive`. Tick: `SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES, LOCK TABLES`. *All privileges* on this one database is also acceptable. **Do not** add this user to any other database, and do not reuse the user of another application.
4. **Paste into `config.php`** (in the Khmer Live folder; copy the section from `config.sample.php` if your `config.php` is older):

   ```php
   'database' => [
       'dsn'      => 'mysql:host=localhost;dbname=cpaneluser_khmerlive;charset=utf8mb4',
       'user'     => 'cpaneluser_klapp',
       'password' => 'the generated password',
       'prefix'   => 'kl_',
   ],
   'install_key' => 'a long random value, only while installing',
   ```

   `host=localhost` is right on almost every cPanel host. The DSN must start with `mysql:` (MySQL 5.7+, MySQL 8, MariaDB 10.3+).
5. **Run the installer.** Open `https://your-site/khmerlive/install.php`, type the `install_key`, press **Test connection** (shows the server version, that the connection is `utf8mb4`, and the schema version), then **Install or upgrade**. Running it again is safe: it only adds what is missing.
6. **Close the installer.** Set `'install_key' => ''` in `config.php` (the page then refuses to do anything) or delete `install.php`. A new ZIP upload brings `install.php` back; it stays harmless while `install_key` is empty.
7. **Check.** `https://your-site/khmerlive/api/health.php` shows `"database":"ok"`. The owner's check page (`api/check.php`) has a database row as well. Neither ever shows credentials.

Back up `data/secret.json` with `config.php`: it holds the server's random secrets. The database stores access codes only as an HMAC with a secret from that file (or `database.pepper` in `config.php`, at least 32 characters). If the file is lost, phones keep working after signing in again, but the accounts get new rows: their synced data stays in the database, orphaned, until removed.

## Installer rules

- Refuses to run unless `install_key` (16+ characters) is set; wrong keys are rate-limited (5 per 10 minutes per address).
- Refuses plain HTTP unless opened on `localhost`.
- Connection errors are explained without printing the user name, host or password.
- Creates only `kl_*` tables (with the configured prefix); never `DROP`, `TRUNCATE`, `DELETE` of anything.

## Schema (version 2)

All tables: InnoDB, `utf8mb4` / `utf8mb4_unicode_ci`. Every query of the account endpoints filters by `account_id`.

| Table | Columns | Notes |
|---|---|---|
| `kl_meta` | `k` PK, `v` | `schema_version`, `installed_at` |
| `kl_accounts` | `id` PK, `code_hash` UNIQUE, `name`, `sync_enabled`, `quota_mb` (NULL = default), `seq` (sync cursor counter), `key_salt`, `key_iterations`, `key_verifier`, `key_set_at`, `created_at`, `last_seen_at` | `code_hash` = HMAC-SHA-256 of the access code; the code itself is never stored. `key_*` = the sync passphrase's salt and an encrypted verifier (not the key) |
| `kl_devices` | `id` (random 128-bit hex) PK, `account_id` FK, `label`, `agent` (summary like "Android 14 · Chrome"), `created_at`, `last_seen_at`, `revoked_at` | revoked devices are kept (marked) |
| `kl_sync_items` | PK (`account_id`, `item_id`), `kind` (doc/rec/tomb), `rev`, `seq`, `device_id`, `updated_at` (client ms), `size`, `ciphertext` | `item_id` is an opaque HMAC made on the phone; `ciphertext` is AES-256-GCM output the server cannot decrypt. Index (`account_id`, `seq`) for pulls |

Owner switches (phpMyAdmin): `kl_accounts.sync_enabled = 0` turns sync off for one person; `kl_accounts.quota_mb` overrides the default quota for one person. Global settings in `config.php`: `'sync' => ['enabled' => true, 'quota_mb' => 200, 'max_item_kb' => 2048, 'rate_per_minute' => 120]`.

## Migrations

`api/_db.php` → `kl_db_migrations()`: numbered lists of statements; the version reached is stored in `kl_meta.schema_version`. A named lock (`GET_LOCK`) stops two installers running at once. MySQL commits DDL implicitly, so each statement is written to be re-runnable (`CREATE TABLE IF NOT EXISTS`, `INSERT IGNORE`); data statements run in a transaction. Future migrations must only add; MySQL has no `ADD COLUMN IF NOT EXISTS`, so check `information_schema.columns` first.

## Behaviour when the database is missing or down

| Situation | What happens |
|---|---|
| no `dsn` in config | Exactly as 2.x. `sync.php` / `devices.php` answer `503 database_not_configured`; the app shows "sync not available" in Settings only |
| configured, tables not installed | Login works (token without a device); sync answers `database_not_installed`; health says `needs_install` |
| database unreachable | Login works (token without a device); translation keeps working for signed-in devices; sync answers `database_unavailable` and the app retries later. A device already known to be revoked stays refused (cached in `data/devices.json`) |

Removing an access code from `config.php` still signs out every device of that person at once, with or without a database.

## Tests

`server-node/test/php-accounts.test.ts` starts a private, throwaway MariaDB (own data directory, socket and port), creates a dedicated database and a user limited to it, plus a foreign table and a foreign database that must stay untouched, and runs the real PHP endpoints with `php -S`. It is skipped with a message when `php`, `pdo_mysql` or MariaDB is missing. It has not been run against the owner's hosting.
