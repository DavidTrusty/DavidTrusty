# Khmer Live for Android — release signing, publishing updates, moving from the test build

4 December 2026 · for app version 3.3.2 (versionCode 30302) · source in `android/` · address https://live.chandyhack.com/

> **Status:** the signing configuration, the GitHub workflow and the update checks are written and the
> update logic is unit-tested on a computer. **No release key exists yet, no release APK was ever
> built, the workflow has never run, and no update was ever installed on a phone.** Nothing here was
> done on a device.

Why this matters: Android installs an update only when it is signed with **the same key** as the app
already on the phone. The APK in `release/khmer-live-android-debug.apk` is signed with a throw-away
*debug* key that differs on every build computer. Before the father uses the app every day, the owner
creates ONE release key, keeps it safe for as long as the app exists, and signs every future version
with it. Lose the key = no more updates for installed phones (they must uninstall and reinstall).

## 0. The short version for the father's phone (3.2)

1. **Do not give the father the debug APK.** It is only for your own testing. Moving him from it to a
   release build later means one uninstall, which deletes the documents on his phone (section 5).
2. On your Windows PC, create the permanent key once (section 1). I did not create one: a key made in
   this build sandbox would be thrown away with the sandbox, which is exactly the problem to avoid.
3. Back the key up in two places (section 1, "Back it up"). Never put it, or its password, in GitHub,
   e-mail or chat. Only the GitHub *Secrets* store, which is encrypted, may hold a copy (section 3).
4. Build the 3.3.2 release APK (section 2 on your PC, or section 3 on GitHub with the Secrets).
5. Write the release APK's `sha256`, `size` and `certSha256` into `updates/android.json` (section 4),
   upload both, and send the father `https://live.chandyhack.com/download/`.
6. Every later update: same key, same application id (`com.chandyhack.khmerlive`), higher versionCode.
   It then installs over the top and keeps his documents.

## 1. Create the release key (once, on Windows)

`keytool` comes with Java. Android Studio contains one; otherwise install "Eclipse Temurin JDK 21"
(free, adoptium.net). In **PowerShell**:

```powershell
# where Android Studio's Java usually is (adjust if yours is elsewhere):
$env:Path = "C:\Program Files\Android\Android Studio\jbr\bin;" + $env:Path
keytool -version

mkdir $HOME\KhmerLiveKey
cd $HOME\KhmerLiveKey
keytool -genkeypair -v -keystore khmer-live-release.jks -alias khmerlive `
  -keyalg RSA -keysize 4096 -validity 10000 -storetype JKS `
  -dname "CN=Khmer Live, O=Khmer Live, C=KH"
```

keytool asks for a password twice. Use a long password (a phrase of 5+ words), write it on paper.
(With `-storetype JKS` keytool may also ask for a key password: press Enter to use the same one.)

Then read the certificate fingerprint — the value the update manifest needs as `certSha256`:

```powershell
keytool -list -v -keystore khmer-live-release.jks -alias khmerlive
# → "SHA256: AB:CD:…"  (the app accepts it with or without colons, any case)
```

### Back it up — now

Copy `khmer-live-release.jks` **and** the password to at least two places that are not this computer
(an encrypted USB stick in a drawer, a password manager that stores files). Never e-mail it, never
put it in the repository, in Google Drive "shared with link", or in a chat. `android/.gitignore`
ignores `*.jks`, `*.keystore`, `*.p12` and `keystore.properties`, but the safest key is one that is
never inside the project folder.

## 2. Build a release APK on your own computer

Create `khmer-live/android/keystore.properties` (ignored by git — check with `git status` that it
does not appear):

```properties
storeFile=C:/Users/YOU/KhmerLiveKey/khmer-live-release.jks
storePassword=your long password
keyAlias=khmerlive
keyPassword=your long password
```

Then, raising the version every time (the phone only installs a **higher** versionCode):

```powershell
cd khmer-live\android
.\gradlew.bat test assembleRelease -PklVersionCode=30302 -PklVersionName=3.3.2
# → app\build\outputs\apk\release\app-release.apk
```

Instead of the file you may set the environment variables `KL_KEYSTORE_FILE`, `KL_KEYSTORE_PASSWORD`,
`KL_KEY_ALIAS`, `KL_KEY_PASSWORD`. With neither, `assembleRelease` stops with
"No release key …" — it never produces an unsigned or debug-signed "release".

Version scheme: `major*10000 + minor*100 + patch` (3.0.0 → 30000, 3.0.1 → 30001, 3.1.0 → 30100, 3.2.0 → 30200, 3.3.0 → 30300, 3.3.2 → 30302).

## 3. Or build it on GitHub (no Android tools on your computer)

Workflow: `.github/workflows/khmer-live-android-release.yml`. It runs **only** when you press
"Run workflow" (never on push).

1. Encode the key as text, in PowerShell:
   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\KhmerLiveKey\khmer-live-release.jks")) | Set-Clipboard
   ```
2. GitHub → the repository → **Settings → Secrets and variables → Actions → New repository secret**:
   - `KL_KEYSTORE_BASE64` — paste the clipboard
   - `KL_KEYSTORE_PASSWORD` — the password
   - `KL_KEY_ALIAS` — `khmerlive`
   - `KL_KEY_PASSWORD` — the key password (the same, if you pressed Enter above)
3. **Actions → Khmer Live Android release (manual) → Run workflow**, enter versionCode and versionName.
4. When it is green, download the artifact `khmer-live-android-<version>`. It contains the APK and
   `SHA256SUMS.txt` with `sha256`, `size` and `certSha256`. The same values are on the run's summary page.

The workflow decodes the key into the runner's temporary folder, never prints it, and deletes it at
the end. Private repository: the run uses Linux Actions minutes from the account's allowance (not
measured; roughly 10–15 minutes).

## 4. Publish an update

The app asks `<web address>/api/update.php?platform=android` (at most every 6 hours, and when the
user presses "Check now"). That endpoint (owned by the PHP package) returns the owner-maintained file
`updates/android.json` next to `api/`; a relative `apkUrl` is resolved to the `updates/` folder.

On the hosting (cPanel → File Manager), in the Khmer Live folder:

1. Upload the APK to `updates/`, e.g. `updates/khmer-live-3.3.2.apk`.
2. Create or edit `updates/android.json` (start from `server-php/updates/android.json.sample`):

```json
{
  "platform": "android",
  "versionCode": 30302,
  "versionName": "3.3.2",
  "apkUrl": "khmer-live-3.3.2.apk",
  "sha256": "<sha256 from SHA256SUMS.txt, or: certutil -hashfile khmer-live-3.3.2.apk SHA256>",
  "size": 34263933,
  "certSha256": "<certificate SHA-256 from step 1 / SHA256SUMS.txt>",
  "minSdk": 29,
  "notesKm": "កែលម្អការបកប្រែវីដេអូផ្ទាល់។",
  "notesEn": "Live video translation improvements.",
  "published": "2026-12-04"
}
```

`size` is the exact byte count (Windows: right-click → Properties → "Size", the number in brackets).
Upload the APK **before** changing the JSON. Keep the previous APK until phones have updated.

### What the app checks before it offers "Install" [unit-tested logic; never run on a phone]

1. The manifest is valid: `platform` android, `versionCode` > 0, `versionName`, 64-hex `sha256` and
   `certSha256`, `size` between 1 byte and 300 MB, `apkUrl` https (relative URLs resolved against the
   web address; `user@host` URLs refused). `minSdk` 0 or missing = 29.
2. `versionCode` is higher than the installed one, and the phone's Android is at least `minSdk`.
3. The download is exactly `size` bytes (stops early if the server sends more) and its SHA-256 equals `sha256`.
4. The APK's package name is `com.chandyhack.khmerlive`, its versionCode equals the manifest's, and its
   signing certificate's SHA-256 equals `certSha256` **and** the certificate of the app installed right now.
5. Only then is it handed to Android's **PackageInstaller**, which always shows its own "Do you want to
   update this app?" window (`USER_ACTION_REQUIRED`). Nothing is ever installed silently. Android 8+
   also asks once to "Allow from this source" for Khmer Live.

Failing any check → a Khmer message, the file is deleted, nothing is installed:
"មិនមែនមកពី Khmer Live ពិតទេ" (certificate), "ខូច" (hash/size), "ព័ត៌មាន … មិនត្រឹមត្រូវ" (manifest).

## 5. Moving from the test (debug) build to the release build

A phone that has `khmer-live-android-debug.apk` cannot be updated to a release-signed APK: Android
refuses a different signature. The in-app updater detects this (certificate of the download ≠ the
installed one, manifest certificate = download) and shows, in Khmer, the `update_err_migration`
message: *this is a test build, it cannot be updated directly; back up your documents first.*
The test build also shows a one-time-per-week notice "នេះជាកំណែសាកល្បង" explaining the same.

Uninstalling deletes everything the app stored on the phone — the WebView's storage holds the
encrypted documents, history (if switched on), settings and the sign-in. So, in this order:

1. In the test build: **Documents → Backup** (the web app's own backup/export; with encrypted sync
   switched on, also check sync finished). Save the backup file to **Downloads** or send it to yourself.
2. Settings → Apps → Khmer Live → **Uninstall**.
3. Install the release APK (from the update link or the file). Allow "install unknown apps" if asked.
4. Open it, sign in again, **Documents → Restore** the backup (or turn sync on with the same passphrase).
5. From now on updates install over the top with all data kept.

Whether the web app's backup/restore covers everything the father needs was not checked by this
worker (it lives in `app/`); test it once with a test document before uninstalling.

## 6. Checklist per release

- [ ] versionCode raised, versionName changed, CHANGELOG/notes written in Khmer and English
- [ ] `./gradlew test` green
- [ ] APK signed with THE release key (`apksigner verify --print-certs` shows the same SHA-256 as last time)
- [ ] installed by hand on one phone over the previous release version: data kept, opens
- [ ] APK uploaded to `updates/`, then `android.json` updated with sha256, size, certSha256
- [ ] on a phone with the previous version: Advanced → Check now → Update → Android's window → Install
