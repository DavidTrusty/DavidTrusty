# Khmer Live roadmap 3.8 – 4.0 (owner's plan of 11 Dec 2026)

3.7 is done (see `RELEASE_3.7.md`). **3.8 is done (see `RELEASE_3.8.md`). 3.9 is done (see `RELEASE_3.9.md` and `PERFORMANCE_FEASIBILITY_3.9.md`). 4.0 is done (see `RELEASE_4.0.md`, `OFFLINE_FEASIBILITY_4.0.md` and the other 4.0 reports; simulated tests only; no offline Khmer translation model shipped; owner review and the whole-app acceptance checklist pending).** Each next version is built, tested and given its own rollback checkpoint (`release/rollback-<previous>/`) before the following one starts. Experimental features are never all combined in one unstable build. Everything stays **strictly free** (no paid API, OCR, speaker identification, audio separation, voice generation, subscription or hosting), Gemini stays billing-disabled, permanent keys stay on the server, and no feature is called "tested on a device" until the owner has tested it.

## 3.8 — camera, images and Translate Anywhere (done in 3.8.0; what was built and what was not: `RELEASE_3.8.md` §1, §2, §8)

**Live camera translation**
- Overlays on the live camera image, keeping position where possible.
- Prefer free on-device OCR (Android ML Kit Text Recognition, bundled models; Windows `Windows.Media.Ocr`; browser: none natively). **Investigate Khmer OCR first**: ML Kit has no Khmer script model — options are Tesseract `khm` traineddata (Apache-2.0, on device, quality to measure) or the existing server vision path (`vision.php`, free vision-capable provider) for Khmer only.
- Never send every frame: detect a stable frame (motion/sharpness), send at most one request per stable scene, user can freeze.
- **Photo mode fallback** (already exists in `screens/CameraTranslate.tsx` / `ImageTranslate.tsx`): keep it as the reliable path if overlays are not reliable.
- Never claim live camera works on a device until it is tested there.

**Screenshot and image translation keeping structure**
- Blocks with positions → translated overlay or side-by-side, preserving reading order, tables and chat bubbles; `[?]` for unreadable parts (existing rule).

**Translate Anywhere**
- Android: share targets (exists for text/images/audio), `ACTION_PROCESS_TEXT` ("Translate with Khmer Live" in the text-selection menu), clipboard read only on a user action, optional floating button (overlay permission, off by default).
- No intrusive accessibility service; no reading of notifications or other apps' screens.
- iOS: only what iOS supports (share extension, action extension); nothing pretended.

## 3.9 — floating subtitles, Smart Dubbing 2.0, history (done in 3.9.0; what was built and what was not: `RELEASE_3.9.md` §1, §3, §9)

**Floating Khmer subtitles** (Android floating controller already shows one line)
- Modes: audio only / subtitles only / both / original + translated.
- Size, opacity, background, position, compact mode; respects reduced motion and large text.
- Windows: investigate Document Picture-in-Picture in Chrome/Edge for the website (no promise until tested).

**Smart Dubbing 2.0** (rule 23 stays: describes a sound, never a person)
- Better speaker-change detection inside a recording (split at pitch/energy changes), several speakers per scene.
- Never pretend more Khmer voices exist than the provider offers (two Azure voices today); no identification, voiceprints or biometrics.

**Experimental dialogue/music separation** (optional, off by default)
- Only if a free, local, licence-compatible model runs acceptably on the phone/PC; otherwise keep ducking. Measure battery, delay and quality before offering.

**Continuity and history**
- Continue the 3.6.1 continuity work from Diagnostics reports.
- Instant replay of the last sentences (exists per bubble; extend to Live media timeline).
- Optional, privacy-conscious searchable session history (off by default, text only, on the device, never confidential sessions — rule 5).

## 4.0 — offline translation (feasibility first)

- Study en/zh/fr/th ↔ km offline: quality versus the online path, licences (commercial/personal use), download size, RAM, speed and battery on the owner's phones and a Windows PC.
- Candidates to evaluate (not chosen): NLLB-200 distilled / M2M-style models converted for on-device runtimes; offline STT (Whisper small/base variants), offline Khmer TTS (open-source voices), offline OCR (Tesseract `khm`).
- **Offer only packs that are genuinely good**; offline stays optional and never silently replaces the online quality path.

## Shared requirements (every version)

- **Home (15):** languages, swap, text, microphone, camera, conversation, Live Media (keep prominent), saved translations, documents; Monochrome Glass; light/dark/system; no Simple/Full mode; never copy Google branding. **Visual previews of any significant redesign go to the owner before replacing the approved layout**; minor usability improvements may proceed.
- **Audio (16):** boost, normalisation and limiter app-wide (exists since 3.5.1); device voices marked as not amplifiable.
- **Free (17) and privacy (18):** as above and in `khmer-live/CLAUDE.md` rules 9–13, 19.
- **Diagnostics (19):** provider/model, latencies, voice matching, quota, OCR provider, offline status, connection, interruptions, device, boost, local vs cloud — never fabricated.
- **Tests (20):** always separate automated, simulated/fake-service, real-provider and physical-device results.
- **Deliverables per version:** APK (same ID and signing), cPanel ZIP, update manifest, browser preview, changelog, technical report, free-tier verification, regression results, physical-device checklist, rollback instructions, outstanding limitations; pushed to GitHub; never deployed to production without the owner's approval.
