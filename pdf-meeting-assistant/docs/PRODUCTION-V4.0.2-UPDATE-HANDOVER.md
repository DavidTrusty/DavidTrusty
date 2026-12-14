# v4.0.2 handover — Android app only: replace one file, website unchanged

**Hosting action required: replace the app download file. Nothing else.** v4.0.2 changes only the Android app.
The website stays at v4.0.0 (`APP_VERSION` 4.0.0, `pdf-meeting-assistant-v4.0.0.zip`, SHA-256
`7328e0e255b69d776273f5bda3d1ef2d2390586ac48241ac2e541ee3568a03d7`). No PHP, database, cron, `config.php` or
`sw.js` change. The download address stays the same: **https://chandyhack.com/download/ChandyDocument.apk**.

| | |
|---|---|
| File in the repository | `dist/archive/ChandyDocument-v4.0.2.apk` |
| SHA-256 | in `dist/archive/ChandyDocument-v4.0.2.apk.sha256` (also in the release notes of this branch) |
| App ID | `com.chandyhack.chandydocument` (unchanged) |
| Version | 4.0.2 (versionCode 40002) — installs over 4.0.0 and 4.0.1 without losing anything |
| Signer SHA-256 | `51:AA:82:D9:B7:56:51:F6:5B:69:6F:9D:CC:81:60:1C:02:5A:96:8D:82:30:91:07:A4:FE:BA:83:C8:70:19:33` (unchanged) |

## Prompt for the hosting session

> ChandyDocument v4.0.2 is an Android-app-only update. Your only task is to replace the file behind
> `https://chandyhack.com/download/ChandyDocument.apk` with the new APK, keeping that exact address.
>
> Do **not** upload or change the website, `config.php`, PHP settings, `.htaccess`, cron or the database. Do not
> touch dnethmanagement.com, live.chandyhack.com, vb.chandyhack.com or any other site, domain or subdomain. Do not
> purchase anything.
>
> 1. Read-only check first: `https://chandyhack.com/sw.js` must contain `mas-v4.0.0`. If it shows an older version,
>    stop and report it (v4.0.0 has not been deployed; see `docs/PRODUCTION-V4.0-UPDATE-HANDOVER.md`).
> 2. Take the file `dist/archive/ChandyDocument-v4.0.2.apk` from branch `claude/pdf-meeting-assistant-uqxz2r`.
>    Check its SHA-256 against `dist/archive/ChandyDocument-v4.0.2.apk.sha256` before uploading.
> 3. In File Manager, find the folder that serves `/download/` for chandyhack.com (the folder that holds the current
>    `ChandyDocument.apk`). Rename the current file to `ChandyDocument-previous.apk` (kept as the rollback copy).
>    Upload the new APK into the same folder and name it exactly `ChandyDocument.apk`.
> 4. Verify from outside: download `https://chandyhack.com/download/ChandyDocument.apk` and compute its SHA-256.
>    It must equal the value in step 2. The response type should be `application/vnd.android.package-archive`
>    (if it was correct before, it still is; do not change server settings for it).
> 5. Report: old file size and SHA-256, new SHA-256, and that nothing else was changed.
>
> Note: the `/download/` folder is not part of the website ZIP. Future website updates must leave it in place.

## The app update (owner, on the phone)

Open `https://chandyhack.com/download/ChandyDocument.apk` on the phone and install it **over** the current app.
Do not uninstall first: sign-in, library and settings are kept. Then restart the phone once (so every app refreshes
its list of apps). What is new and how to use it: `docs/V4.0.2-UNIVERSAL-COMPATIBILITY.md` §2 (Khmer and English).

On Android 13 and later the app may ask once **"Add Chandy AI tile to Quick Settings?"**. Tap **Add tile**. If the
question was dismissed, the tile can be added by hand: pull down the quick panel twice → ✏️ (edit) → drag
**Chandy AI** into the panel.

## Rollback

Restore `ChandyDocument-previous.apk` as `ChandyDocument.apk` on the server. On the phone Android does not install an
older versionCode over a newer one; going back would need an uninstall, which deletes this phone's local copy of the
vault (the library itself is synced on the server). Rollback is not expected to be needed: v4.0.2 adds the Quick
Settings tile and screen capture on request, and changes no data format.
