# Khmer Live 4.0.0 — technical release report (11 December 2026)

**Status: built and tested with automated tests, simulated engines and fake services only. NOT tested with a real AI
provider, NOT tested on any phone or Windows PC, NOT deployed.** Khmer Live 4.0 is not production-verified until
`ACCEPTANCE_CHECKLIST_4.0.md` has been completed on real devices.

Version: website 4.0.0, APK 4.0.0 / versionCode **40000** (same application ID `com.chandyhack.khmerlive`, same signing
certificate `05d3eef2…c30c`), bridge 8 (unchanged), protocol 8 (unchanged). Rollback checkpoint: `release/rollback-3.9.0/`
(commit `1c3c06f`).

Companion reports:

| Report | File |
|---|---|
| Offline translation, speech and OCR feasibility | `OFFLINE_FEASIBILITY_4.0.md` |
| Performance optimisation | `PERFORMANCE_4.0.md` |
| Privacy and security audit | `PRIVACY_SECURITY_AUDIT_4.0.md` |
| Free-tier verification | `FREE_TIER_4.0.md` |
| Feature coverage and regression (3.4 → 4.0) | `FEATURE_COVERAGE_4.0.md` |
| Physical-device acceptance checklist (whole app) | `ACCEPTANCE_CHECKLIST_4.0.md` |
| Home-screen proposal (not built, needs approval) | `proposals/home-quick-text-4.0.png` |

## 1. What 4.0 contains, by the owner's sections

| § | Request | What was done | Honest status |
|---|---|---|---|
| 1 | Offline translation models | Candidates and licences gathered; a full measurement harness written; FLORES-200 downloaded | **Model download refused by this session's permission check → no quality numbers from us.** No model shipped: smallest Khmer-capable model ≈ 632 MB, NLLB ≈ 895 MB and non-commercial, small OPUS-MT weak by its authors' figures. Online translation retained |
| 1 | Offline language management screen | **Profile → Offline languages** (and from Text translation): status, saved phrases, cached translations (count, size, delete), camera/voice notes, downloads (size, progress, installed, storage, delete), seven languages with their real status, explanation | built; pack list empty in 4.0 (no pack passed: see §3 of the feasibility report) |
| 2 | Online/offline switching with labels | Text translation: *Online AI* / *Cached translation* / *Saved phrase* label on every result; offline answers from the device only; unknown text waits; automatic single re-translation when the connection returns; weak-signal fallback | built (Chromium offline emulation) |
| 3 | Offline speech and OCR | Speech: researched, nothing added (§4 of the feasibility report). OCR: Tesseract Khmer/Thai measured on synthetic camera-like images — good on clean print and cropped lines after preprocessing, weak on whole photos, prices and Thai numbers, real photos not tested → **not offered yet**; next step proposed | see feasibility §3 |
| 4 | Google Translate-style usability | Text translation: result directly under the input, options folded into one row with a summary, offline banner with a link; Live media unchanged and still the wide card; a home "type to translate" bar **proposed, not built** (preview) | built (minor); home proposal awaits approval |
| 5 | Accuracy | Prompt (TS ≡ PHP): a name already in the context keeps the same Khmer spelling; film dialogue uses natural Khmer forms of address. No extra request | prompt only; quality effect not measured on a real model |
| 6 | Live Media final optimisation | Audit of the remaining delay (`PERFORMANCE_4.0.md` §4); no change to the live pipeline without real-provider measurement; every 3.4–3.9 capability kept (regression suites) | preserved; target not claimed |
| 7 | Performance | APK −4.6 MB (unused wake-word libraries removed); website gzip (`app.js` 2.0 MB → ≈ 0.58 MB on the wire where the host has mod_deflate); measurements in `PERFORMANCE_4.0.md` | measured in Chromium, not on a phone |
| 8 | Strictly free | No new provider, no paid path; offline answers make 0 requests; back-online makes 1 | `FREE_TIER_4.0.md` |
| 9 | Privacy and security | Audit; memory device-only and opt-in; no new permission | `PRIVACY_SECURITY_AUDIT_4.0.md` |
| 10 | Regression | Every suite run against the final build; no failure | §3 |

## 2. Changes in the code

- `app/src/offline/memory.ts` (new): translation memory, saved-phrase lookup, `offlineLookup`, `Via`, policy.
- `app/src/offline/packs.ts`, `catalogue.ts`, `online.ts` (new): pack manager, catalogue, online state.
- `app/src/screens/OfflineLanguages.tsx` (new); `TextTranslate.tsx` (labels, offline flow, folded options);
  `Profile.tsx` (row); `App.tsx` (route, props); `Hub.tsx` (uses the shared online hook); `tools/ui.tsx` (props);
  `i18n.ts` / `tools/strings.ts` (km + en).
- `app/src/docs/library.ts`: `DEVICE_ONLY_PREFIXES` (`tm:`) — never synced, never accepted from sync, no tombstone.
- `app/src/core/prompt.ts` ≡ `server-php/api/_prompt.php`: two prompt rules.
- `server-php/.htaccess`: `mod_deflate`, `application/wasm`.
- `android/app/build.gradle.kts`: version 4.0.0 / 40000; `jniLibs.excludes` for the Speech SDK keyword-spotting libraries.
- Tests: `app/src/offline/offline.test.ts` (9), `tools/e2e-40.mjs` (32), `tools/perf-40.mjs` (measurement), e2e-37 updated for
  the folded options (+1 check), version stubs in e2e-33/38/39.
- Research tools: `tools/offline-mt/` (harness, not run), `tools/ocr-eval/` (Tesseract evaluation, run on synthetic images).

## 3. Test results (automated / simulated / fake services only)

| Suite | Result | Kind |
|---|---|---|
| App (Vitest) + typecheck | **364** passed (9 new), tsc clean | automated |
| Engine, relay, PHP backend | **149** passed | automated, real `php`, fake providers |
| Android JVM + Robolectric, lint, assembleDebug | **273** passed, 0 failures, lint 0 errors | automated |
| `e2e-40.mjs` (new) | **32/32** | FAKE text.php, Chromium offline emulation |
| `e2e.mjs` | **114/114** | simulated |
| `e2e-33.mjs` | **79/79** | simulated bridge 8 |
| `e2e-35.mjs` | **47/47** | FAKE sharing dialog |
| `e2e-lang.mjs` | **20/20** | simulated |
| `e2e-37.mjs` | **25/25** | FAKE text.php |
| `e2e-38.mjs` | **36/36** | FAKE camera, simulated bridge 7 |
| `e2e-39.mjs` | **41/41** | simulated bridge 8/7, FAKE PiP |
| `perf-40.mjs` | see `PERFORMANCE_4.0.md` | Chromium, 4× CPU slow-down |
| Real AI providers | **none** | — |
| Physical devices | **none** | — |

## 4. Delivery

- APK `release/khmer-live-android-debug.apk` — 4.0.0 / 40000, 34 418 182 bytes, SHA-256 `1f5fd59dcd1261baf47be188a1770e20bee8cf8708ac174612e0a4ca776c3f1a`, 14 permissions (same as
  3.9.0); manifest `release/android-4.0.0.json` (publish the APK as `khmer-live-4.0.0.apk`).
- Website ZIP `release/khmer-live-cpanel.zip` (install the APK **and** the ZIP; a 3.9.0 APK also works with the 4.0 website,
  bridge unchanged).
- Browser preview: `release/preview/` (simulated).
- Not deployed. ChandyDocument and all other applications untouched.

## 5. Rollback

- Code: `git checkout 1c3c06f -- khmer-live` (or revert the 4.0 commit on the branch).
- Phone: install `release/rollback-3.9.0/khmer-live-3.9.0.apk` (sha256 `55e6884c…bdef`). Android refuses a lower versionCode over
  4.0.0: uninstall first (settings and on-device library are lost), or build 3.9.0 again from `1c3c06f` with a higher code
  (`-PklVersionCode=40001 -PklVersionName=3.9.0-rollback`) and publish that through the normal update manifest.
- Website: upload `release/rollback-3.9.0/khmer-live-3.9.0-cpanel.zip`; manifest `release/rollback-3.9.0/android-3.9.0.json`.
- Rolling back only the website is safe for a 4.0.0 APK (same bridge 8). Cached translations stay in the phone's encrypted
  Library and are simply unused by 3.9.

## 6. Limitations (honest)

1. **Offline translation quality was not measured by us** (download refused); the decision rests on size, licence and the
   authors' published figures. The harness is ready.
2. Offline answers exist only for texts already translated (with history on) or saved; Live Media, conversation and camera
   still need the internet (they always did).
3. Browser "online" detection follows `navigator.onLine`; on some networks (captive portals) the phone believes it is online —
   the one-attempt fallback covers a failed request, but a very slow network still waits for the request timeout.
4. The prompt changes were not checked against a real model.
5. Performance numbers come from Chromium on a cloud machine with CPU slow-down, not from the owner's phones.
6. The keyword-spotting library removal must be confirmed on a phone (checklist A-12).
