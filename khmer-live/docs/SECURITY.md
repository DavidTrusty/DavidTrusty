# Security and privacy — Khmer Live 3.0

What the app does to protect confidential meetings and the owner's API keys, what it does not do, and what you must do yourself. Nothing here has been reviewed by an outside party.

## Where things are

| Thing | Where it lives | Who can read it |
|---|---|---|
| Provider API keys (Groq, Gemini, Azure…) | `config.php` on the server only | Someone with access to the hosting account. Never sent to a phone; blocked from the web by `.htaccess` and by being PHP source |
| Access codes | `config.php` | Same. Each device exchanges its code once for a signed token |
| Device token | The phone (browser storage; Keystore-backed storage in the Android app) | That device. Removing the code from `config.php` invalidates it at once |
| Azure voice token | Issued by `api/token.php`, valid 10 minutes | The phone, for 10 minutes |
| Audio | **Never stored.** Passed to the recognition provider and discarded | The recognition provider, under its own terms |
| Transcripts, translations, minutes | **On the device only**, encrypted (see below). The server stores none and logs none | The device |
| Usage counters | `data/router.json` on the server | Counters and timestamps only — no text, no audio |
| Accounts and devices (optional, 3.0) | The isolated Khmer Live MySQL database (`kl_` tables) | An HMAC of each access code (never the code), device labels and last-seen times |
| Synced documents (optional, 3.0) | Same database, `kl_sync_items` | **Ciphertext only**, made on the phone with the user's sync passphrase. The server cannot read titles, text, ids or record names |
| Photos, screenshots, voice messages sent for translation | Passed to the provider and discarded; never written to `data/` or logged | The provider, under its own terms |
| App-lock credential (browser) | A WebAuthn platform credential on the device | The device's own secure hardware. The app never sees a fingerprint or face |

## Saved documents

- Stored in the browser's database on the device, each one encrypted with AES-256-GCM. The key is generated on the device, marked non-extractable, and never leaves it.
- This protects against: another website, a copy of the browser's files, a phone backup, the hosting provider. It does **not** protect against someone holding the unlocked phone with the app open — use the phone's screen lock.
- Deleting a document removes its encrypted record. A browser cannot overwrite physical storage, so "secure deletion" here means: the record is gone and the key that could read it never left the device.
- **Backup / moving to another device:** Saved documents → បម្រុងទុក creates one file encrypted with a passphrase you choose (PBKDF2-SHA-256, 310,000 rounds, AES-256-GCM). Without the passphrase the file is unreadable — and unrecoverable. Restoring on another device needs the file and the passphrase.
- **Clearing the browser's site data, or uninstalling the home-screen app on iPhone, deletes the documents.** Make a backup first.
- **Recycle bin and versions (3.0):** deleting moves a document to the recycle bin (restorable); it is deleted for good after the chosen number of days (default 30, Profile → Security). Each edit that changes the words keeps the previous version (up to 10) inside the same encrypted record.

## Synchronisation between devices (3.0, optional)

- Off until the owner installs the database (`install.php`, HTTPS + install key) **and** the user chooses a sync passphrase on the phone. Details: `ACCOUNTS_SYNC.md`, `DATABASE.md`.
- End-to-end encryption: the phone derives the keys from the passphrase (PBKDF2-SHA-256, 600,000 rounds → HKDF → AES-256-GCM + HMAC, non-extractable). Item ids are HMACs, contents are padded, each item is bound to its id and kind. The server stores only ciphertext and refuses nothing it cannot verify.
- **Confidential documents are not synced** unless the user approves each one after a warning.
- Conflicts never overwrite: a conflicting document is kept as a copy.
- Lost passphrase = synced data unreadable; "reset" deletes only that account's ciphertext. The owner must back up `data/secret.json` on the server (it keys the access-code hashes).
- If the database is down, translation keeps working; sync pauses. Devices already known to be revoked stay refused.

## Accounts, devices and revocation

- Each device exchanges the access code once for a signed token tied to a device id (when the database exists). Profile → Account and devices lists the devices; any of them can be revoked, which takes effect immediately on every endpoint.
- Removing an access code from `config.php` still revokes everything at once (the hard switch).

## App lock

- Profile → Security → lock with fingerprint/face. Android app: BiometricPrompt. Browser/PWA: WebAuthn with a platform authenticator and user verification required. Re-locks after the chosen time in the background (immediately, 1, 5 or 15 minutes).
- Honest limit: in a browser this is a **local screen lock** — there is no server verifying the WebAuthn signature. It protects against someone picking up the unlocked phone, not against someone with full control of the device. Documents remain encrypted with the device key either way.

## Confidential meetings

- Meeting mode is confidential by default. A confidential session — recognition, translation, minutes and voice — uses only providers marked `'confidential_ok' => true` in `config.php`. If none is approved, the app refuses to start and sends nothing (tested).
- The app never switches a confidential session to an unapproved provider when an approved one fails; it stops and says so.
- No provider is approved in the sample configuration. Free tiers generally are **not** suitable: Google's free Gemini tier may use text to improve its products, with human review. Approve a provider only after reading its data terms and with the agreement of whoever is responsible for the meeting.
- **Local-only processing** (nothing leaves the phone) was investigated and is not available today for Khmer: on-device recognition and translation models that handle Khmer acceptably are too large or too weak for a phone browser, and Apple's and Google's on-device translation do not list Khmer. If a meeting may not leave the room, the app cannot process it safely — and says so by refusing.
- Confidential sessions are never written to conversation/media history. The meeting document itself is saved, encrypted, on the device.

## Recording and consent

- The app transcribes; **it does not record audio**. The optional raw-audio recording requested for 2.0 is deliberately not implemented.
- A red "កំពុងកត់ត្រា" indicator is shown for the whole meeting, the browser shows its own microphone indicator, and Stop is always one tap.
- The meeting screen reminds the user to make sure participants know and agree. Recording or transcribing a meeting without consent may be unlawful; that responsibility is the user's.

## The server

- Every engine endpoint requires the device token; wrong codes are rate-limited (8 per 5 minutes per address); HTTPS is enforced.
- Prompts are built on the server, so the endpoints cannot be used as a general chatbot; model answers for minutes are reduced to a fixed shape before they are returned.
- Spending: FREE mode cannot reach a paid provider (tested); paid use needs both a `paid` provider and a raised `spending_mode` in `config.php`.

## Sharing a domain with other applications (chandyhack.com)

Khmer Live keeps to its own folder: relative paths only, its own `data/` folder, its own optional database, no cookies, a service worker limited to its folder, caches named `khmer-live-*`, browser storage keys prefixed `khmerlive`. It reads and writes nothing outside its folder.

**3.0 address: https://translate.chandyhack.com/** — its own subdomain, chosen by the owner. A subdomain is a separate browser origin, so Khmer Live's storage, service worker, documents and token are isolated from the PDF Meeting Assistant and every other application on `chandyhack.com`. (On a shared folder such as `chandyhack.com/khmerlive/`, all pages of the domain would share browser storage.)

## Android app

The Android app holds no provider key, asks only for the permissions it needs (microphone, screen/audio capture consent, notification, optional overlay, install-updates when the user starts an update), reads no notifications, messages or screen content, and keeps no history of what is watched. Updates: the app downloads the APK named in the server's manifest, checks its SHA-256 and that its signing certificate matches the installed app, and hands it to Android's own installer, which asks the user — never silent. Release signing keys are never committed (see `ANDROID_APP.md`).

## Content from other apps

- Telegram voice messages, screenshots and text arrive only through the user's own **Share → Khmer Live** action (Android) or by choosing a file. The app never reads Telegram or any other app's data directly.
- The clipboard is read only when the user presses Paste; it is never monitored.
- Camera live mode sends a frame only when the picture has been still and is new (at most 6 per minute); photos are not kept unless the user ticks "keep the photo" (then encrypted on the device).

## Not done

- No independent security review or penetration test.
- Accounts are access-code based (one code per person or group); there is no password reset by e-mail and no second factor on the server side.
- The sync cryptography is standard (Web Crypto) but its implementation has only been tested here, not reviewed independently.
- `.htaccess` protections are assumed to work on the host and must be checked after upload (two URLs in `INSTALL_CPANEL.txt`).
