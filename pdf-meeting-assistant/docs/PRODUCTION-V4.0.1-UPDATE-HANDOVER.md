# v4.0.1 handover — Android app only, nothing to deploy on the website

**Hosting action required: none.** v4.0.1 changes only the Android app. The website stays at v4.0.0
(`APP_VERSION` 4.0.0, `pdf-meeting-assistant-v4.0.0.zip`, SHA-256
`7328e0e255b69d776273f5bda3d1ef2d2390586ac48241ac2e541ee3568a03d7`). Do not upload or change anything on
chandyhack.com for this release.

## Prompt for a hosting session (only if one is used)

> ChandyDocument v4.0.1 is an Android-app-only fix. Do **not** change chandyhack.com, its files, PHP settings, cron or
> database. Do not touch dnethmanagement.com, live.chandyhack.com, vb.chandyhack.com or any other site.
>
> Check only, read-only:
> 1. `https://chandyhack.com/sw.js` contains `mas-v4.0.0`. If it shows an older version, v4.0.0 has not been
>    deployed: follow `docs/PRODUCTION-V4.0-UPDATE-HANDOVER.md` first.
> 2. Report "website at 4.0.0, no change made". Nothing else.

## The app update (owner, on the phone)

| | |
|---|---|
| File | `dist/archive/ChandyDocument-v4.0.1.apk` |
| SHA-256 | see `dist/archive/ChandyDocument-v4.0.1.apk.sha256` |
| App ID | `com.chandyhack.chandydocument` (unchanged) |
| Version | 4.0.1 (versionCode 40001) |
| Signer SHA-256 | `51:AA:82:D9:B7:56:51:F6:5B:69:6F:9D:CC:81:60:1C:02:5A:96:8D:82:30:91:07:A4:FE:BA:83:C8:70:19:33` (unchanged) |

Install it over v4.0.0. Do not uninstall first; sign-in, library and settings are kept. Then force-stop Gmail, or
restart the phone. Steps and troubleshooting: `docs/V4.0.1-TEXT-SELECTION-FIX.md` §5.

## Rollback

Android does not install an older versionCode over a newer one. To go back to v4.0.0 you would have to uninstall,
which deletes the app's local data. That data is the encrypted vault copy on this phone; the library itself is
synced on the server. Rollback is not recommended: v4.0.1 only adds one intent filter and its handler.
