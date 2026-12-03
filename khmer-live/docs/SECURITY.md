# Security and privacy — Khmer Live 2.0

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

## Saved documents

- Stored in the browser's database on the device, each one encrypted with AES-256-GCM. The key is generated on the device, marked non-extractable, and never leaves it.
- This protects against: another website, a copy of the browser's files, a phone backup, the hosting provider. It does **not** protect against someone holding the unlocked phone with the app open — use the phone's screen lock.
- Deleting a document removes its encrypted record. A browser cannot overwrite physical storage, so "secure deletion" here means: the record is gone and the key that could read it never left the device.
- **Backup / moving to another device:** Saved documents → បម្រុងទុក creates one file encrypted with a passphrase you choose (PBKDF2-SHA-256, 310,000 rounds, AES-256-GCM). Without the passphrase the file is unreadable — and unrecoverable. Restoring on another device needs the file and the passphrase.
- **Clearing the browser's site data, or uninstalling the home-screen app on iPhone, deletes the documents.** Make a backup first.
- **Synchronisation between devices is not implemented.** It would mean storing meeting documents on the web hosting; that decision is left to the owner. The encrypted backup file is the supported way today.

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

Khmer Live keeps to its own folder: relative paths only, its own `data/` folder, no database, no cookies, a service worker limited to `/khmerlive/`, caches named `khmer-live-*`, browser storage keys prefixed `khmerlive`. It reads and writes nothing outside its folder.

One limit you should know: **all pages on the same domain share browser storage.** A script from another application on `chandyhack.com` could, in principle, read Khmer Live's device token (not the documents' encryption key, which is non-extractable, though it could ask the browser to decrypt). If other applications on the domain run code you do not fully control, put Khmer Live on its own subdomain (e.g. `live.chandyhack.com`) — a free cPanel setting — which gives it separate storage.

## Android app

The companion app holds no provider key, asks only for the permissions it needs (screen/audio capture consent, notification, optional overlay), reads no notifications, messages or screen content, and keeps no history of what is watched. See `ANDROID_APP.md`.

## Not done

- No independent security review or penetration test.
- No per-user accounts beyond access codes; no multi-device sync.
- `.htaccess` protections are assumed to work on the host and must be checked after upload (two URLs in `INSTALL_CPANEL.txt`).
