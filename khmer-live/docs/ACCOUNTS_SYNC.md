# Accounts, devices and encrypted sync — Khmer Live 3.0

Optional. Needs the database described in `DATABASE.md`. Without it the app behaves exactly as before and documents stay only on each phone.

## Accounts and devices

- An **account** is the person behind an access code in `config.php` (`'code' => 'name'`). It is created at the first login with that code. There is no separate password: the access code is the secret.
- Each login registers a **device** (label sent by the app, e.g. "Samsung S24", plus a summary of the browser such as "Android 14 · Chrome"). The device token now carries the device id.
- In **Settings → Sync between devices** the person sees their devices and can rename one, revoke one, or revoke all others. Revoking the device you are holding needs an extra confirmation.
- A revoked device is refused on every endpoint (translation included). The check is cached for at most 60 seconds per server; a revocation made through the app takes effect immediately.
- Tokens from before 3.0 keep working; the first sync registers a device and replaces the token.

## Who can read what

| Who | Can read synced documents? | What they can see |
|---|---|---|
| The phone(s) that know the sync passphrase | Yes | Everything |
| The server, the hosting company, the server operator, anyone with a database dump | **No** | Number of items, approximate sizes (padded to 1 KB), kinds (document / record / deletion), revision numbers, times, which device sent each item, the person's name from `config.php`, device labels and browser summaries |
| Another account (another access code) | No | Nothing of this account (every query is filtered by account; tested) |
| Someone with a stolen unlocked phone | Yes — as without sync | Use the phone's screen lock |

## How the encryption works

- The person chooses a **sync passphrase** (at least 8 characters, typed twice). On the phone: PBKDF2-SHA-256 with **600,000 rounds** and a random 16-byte salt gives a master secret; HKDF-SHA-256 derives two non-extractable keys from it: an AES-256-GCM key for the contents and an HMAC-SHA-256 key for item ids.
- Every item (document, record such as calendar entries, or deletion marker) is encrypted with AES-256-GCM, a fresh random 96-bit IV, and the item's opaque id and kind as additional data (the server cannot swap two items unnoticed). Item ids are HMACs, so the server never sees document ids or record names.
- The server keeps the salt, the round count and a small **encrypted verifier**; a new device checks the passphrase against it before using it. The passphrase, the master secret and the keys are **never sent**. A phone refuses server parameters weaker than 310,000 rounds.
- The keys are stored on each phone as non-extractable WebCrypto keys (IndexedDB, separate from the document library).

## Key management and recovery

- **Lose the passphrase → the synced copy cannot be read by anyone.** The documents already on each phone are not affected. The app says this before sync is turned on.
- **Recovery:** Settings → Sync → *Forgot the passphrase?* deletes this account's encrypted data on the server (nothing else) and lets the person choose a new passphrase; the phones then upload their own copies again.
- **Stop syncing on this device:** forgets the keys on that phone only; the documents on it and the server copy stay.
- Changing the passphrase is done the same way (reset, then set a new one).

## What is synced and what is not

- Ordinary documents sync.
- **Confidential documents (confidential meetings) never leave the phone** unless the person allows that document explicitly (a per-document switch, with a Khmer warning). A document with "do not sync" (`syncAllowed: false`) never syncs. A confidential document that never synced does not even leave a deletion marker on the server.
- Records under `local:` and `device:` stay on the phone.
- No audio exists to sync (none is recorded).
- Turning sync off for a document stops further updates; a copy already on the server stays until the document is deleted.

## Conflicts — nothing is lost

- The server uses optimistic concurrency: a phone sends the revision its change is based on; if the server already has a newer revision, it answers *conflict* and **does not write**.
- The phone then keeps both: the other device's version stays under the original document, and its own version is saved as a copy titled "… (ច្បាប់ចម្លងប្លែក / conflict copy)", which syncs to the others.
- Records (calendar entries, settings, dictionary): the newest change wins; the other value is kept in a `conflict:` record.
- A document deleted on one phone while edited on another: the edited version stays on the server and the other devices; the phone that deleted it keeps it deleted (the library never brings back a deleted document). An edit made on a phone where the document was deleted elsewhere is saved as a conflict copy.

## Offline and interruptions

- What still has to be sent is worked out from the library on every run, so changes made offline are sent when the connection returns. Sync runs every minute while the app is open, when the connection comes back, and on "Sync now"; failures back off up to 15 minutes.
- Downloads are paged (100 items, at most ~4 MB per page); the position is saved only after a whole page is applied, so an interrupted sync resumes without loss or duplicates (tested).

## Limits

- Per item: `sync.max_item_kb` (default 2 MB of ciphertext); larger documents are skipped and reported.
- Per account: `sync.quota_mb` (default 200 MB; per-person override in `kl_accounts.quota_mb`). Deletion markers are accepted even when full.
- Rate: `sync.rate_per_minute` (default 120) per account and address; device management 60 per minute.

## Not protected / not done

- Metadata listed above is visible to the server.
- A malicious server could withhold items or serve an older (validly encrypted) version of an item; it cannot forge or read one.
- The access code is the account secret: anyone with the code and the passphrase can read the synced documents.
- No independent security review. The PHP endpoints were tested against a throwaway MariaDB, and the client against a test double of the server — not on the owner's hosting and not on a physical phone.

## API (for the Android app and tests)

All `POST` with the device token, JSON in and out.

`api/devices.php`: `{op:'list'}` → `{current, account:{name,syncEnabled}, devices:[{id,label,agent,createdAt,lastSeenAt,current}]}` · `{op:'rename', id, label}` · `{op:'revoke', id, confirm?}` · `{op:'revokeOthers'}` → `{revoked}` · `{op:'register', device}` → `{token, device}` (pre-3.0 tokens only).

`api/sync.php`: `{op:'status'}` → `{enabled, key:null|{salt,iterations,verifier,setAt}, used, quota, maxItemBytes, account, device, seq}` · `{op:'setKey', salt, iterations, verifier}` (once; `409 key_exists`) · `{op:'reset', confirm:true}` · `{op:'pull', since, limit?}` → `{items:[{id,kind,rev,seq,updatedAt,device,ciphertext}], cursor, more}` · `{op:'push', items:[{id,kind,baseRev,rev,updatedAt,ciphertext}]}` (≤100) → `{accepted:[{id,rev,seq}], conflicts:[{id,rev,seq}], rejected:[{id,error}], used, quota}`.

Errors: `database_not_configured`, `database_not_installed`, `database_unavailable` (503), `device_required` (409), `sync_disabled` (403), `confirm_required` (400), `too_many_requests` (429), per item `bad_item`, `too_large`, `quota_exceeded`.

`api/update.php` (public, no token, no database): `GET ?platform=android` → `{platform, versionCode, versionName, apkUrl, sha256, size, certSha256, minSdk, notesKm, notesEn, published}` from the owner's `updates/android.json` (a plain file name in `apkUrl` is resolved to `…/updates/<name>`; `https://` URLs are passed through; anything else is refused). `GET ?platform=web` → `{platform:'web', version, versionName, builtAt}` from `version.json`, written by `tools/build-pwa.mjs`. `404 {error:'no_update'}` when the file is missing. Cached 5 minutes (android) / 1 minute (web).
