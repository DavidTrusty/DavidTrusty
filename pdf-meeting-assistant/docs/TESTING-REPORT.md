# Testing report — v1.3.0 (Android finger drawing, all document types, notes, Note Pen)

## Read this first: emulated vs. physical testing
**Every test below ran in emulated browsers in a cloud container** — Playwright Chromium with Android device profiles (Galaxy Tab S4, Pixel 7, Galaxy S9+ with a Samsung Internet user-agent) and Playwright WebKit with iPhone/iPad profiles. Touch, finger and S Pen input were *synthesised* as Pointer Events (`pointerType` touch / pen, contact size, pressure). **No physical Android phone, Samsung tablet, S Pen or iPhone was used, and Samsung Internet itself was not run** (only its user-agent and a "fine pointer" report were emulated). Real hardware can differ in palm contact sizes, S Pen hover events, browser gesture handling and fonts, so the checklist at the end must be done on the real devices before deployment. No real Claude API calls were made (a local mock API was used); the application was **not deployed to GoDaddy**.

## v1.3.0 summary (29 Nov 2026)
All suites were re-run on the final code; 0 JavaScript page errors in every run.
v1.2.0 was backed up first: git tag `v1.2.0`, `dist/archive/pdf-meeting-assistant-v1.2.0.zip`, `dist/archive/meeting-assistant-preview-v1.2.html` (its preview link is unchanged).

| Suite | Engine / device profile | Result |
|---|---|---|
| **New** v1.3 end-to-end (`tests/e2e-v13.cjs`): Android input on 4 profiles, Note Pen, notes, layouts, 6 document formats, photos, HEIC | Chromium · Pixel 7, Galaxy S9+ (Samsung Internet UA), Galaxy S-Pen phone (fine pointer, 52 px finger), Galaxy Tab S4 | **52/52** |
| **New** v1.3 end-to-end, Safari engine (notes, Note Pen, layouts, all documents, HEIC) | WebKit · iPad Pro 11, iPhone 15 | **28/28** |
| **New** v1.3 preview checks (single file, no server, no network) | WebKit iPhone 15 + Chromium Pixel 7 | **22/22** |
| Unit tests (gestures, document index, **new** annotations) | Node | **29/29** |
| Regression: Android tablet (S Pen, palm rejection, gestures, lock, offline, long PDF…) | Chromium · Galaxy Tab S4 | **24/24** |
| Regression: iPhone (finger drawing, Scroll mode, Settings, scanned/long PDF) | WebKit · iPhone 15, iPhone SE, iPhone 15 Pro Max | **13/13** on each of the 3 |
| Regression: v1.2 search & navigation | Chromium tablet / WebKit iPhone 15 | **15/15** + **15/15** |
| Regression: v1.1/v1.2 preview tests (on the v1.3 preview file) | WebKit iPhone 15 | **14/14 + 8/8** |
| Security / API smoke | PHP | **28/28** security (new: strict script CSP check) · API smoke all pass |

### 1. Android finger drawing (highest priority) — what was verified
Reproduced first: with v1.2 logic, one finger only scrolled on (a) Samsung phones reporting a fine pointer, (b) any phone after the S Pen touched the screen once, (c) tablets. After the fix, on **all four Android profiles**:
- **AI Pen, Automatic:** a one-finger circle creates exactly one selection and one AI request, with **0 px scrolling**; one-finger underline and vertical line also work.
- **Two fingers** scroll the document (≈300 px) and pinch-zoom it (×2.6), with no drawing and no AI request.
- **S Pen** circle draws while a palm (80 px contact) touches the screen during the stroke, and another touch in the same instant after the pen lifts — both palms ignored, no scroll. **After 0.6 s, one finger draws again** (stylus detected ≠ finger drawing disabled).
- **Settings → Stylus only:** finger scrolls, pen draws. **Finger drawing:** finger draws even immediately after pen use.
- **Scroll mode:** one finger scrolls; no drawing, no AI.
- Found during regression and fixed: once fingers draw on tablets, the touch handler also swallowed taps on buttons *inside* the document area (empty-screen “បញ្ចូលឯកសារ”, Back). Controls are now excluded.

### 2. Documents
| File (Khmer test document made with LibreOffice) | Pages | Outline rows | Local search | Circle → sent to Claude |
|---|---|---|---|---|
| .docx | 4 | 33 | ✓ | selected text only, 0 images |
| .odt | 3 | 28 | ✓ | text only |
| .rtf | 2 | 28 | ✓ | text only |
| .txt | 2 | 28 | ✓ | text only |
| .doc (Word 97–2003) | 2 | 31 | ✓ | text only (no formatting) |
| PDF exported by LibreOffice | 2 | – | ✗ | **text layer garbled** → detected, page image sent (as designed) |
| JPEG, PNG, WebP, HEIC, EXIF-rotated JPEG | 1 each | – | after AI reading | cropped region image |
| 3 photos → arranged (moved, rotated, one removed) | 2 | – | – | – |
- Word formatting check: table, bold runs, list items present; Khmer font names mapped to available Khmer fonts.
- HEIC decodes in ≈0.4–0.8 s (emulated) inside the isolated worker; EXIF orientation applied (portrait result).
- Unsupported file → Khmer error message; Google Docs button → private download instructions (Drive picker hidden because not configured).
- Real ministry Word files, real phone photos of documents and an actual Google Docs export were **not** available; please try them in the preview.

### 3. Notes, Note Pen, layouts
- Note Pen: finger and pen strokes saved as annotations; **0 AI requests**; colour, thickness, highlighter, undo, redo, eraser (removes only touched strokes); stroke pixel found at the same page position after 200 % zoom, scrolling and rotating the device to portrait.
- Meeting notes: Khmer typing, bold, bullets, numbering, undo/redo; **0 AI requests while typing**; restored after reload (session storage) and **nothing in permanent storage** until the permission dialog is accepted; cancel = not saved; “remove from device” works; clear asks for confirmation; session notes wiped on sign-out.
- “Add to notes” on an answer inserts the passage, answer and page reference. Export: TXT (UTF-8 with BOM) and Word .docx verified by unzipping (Khmer text, bold, Word numbering, *Khmer OS Siemreap*). File names are ASCII (`meeting-notes-YYYY-MM-DD`) because a Khmer file name was replaced by "download" in Chromium.
- Layouts: tablet split (793/341 px), full-screen notes (1138 px), full-screen document (1082 px); phone tabs in the bottom panel. Found and fixed: on 320 px phones (iPhone SE 1st gen, Galaxy S9+ profile) the toolbar overflowed with the new Note Pen button — the page counter is now hidden below 350 px.

### 4. Honest limitations of v1.3
1. **Physical-device behaviour is unverified** (see above). In particular: real palm sizes and S Pen hover on Samsung devices, Samsung Internet's own gesture handling, and Khmer typing with Gboard / Samsung Keyboard / iOS keyboard in the notes editor.
2. **.doc (old Word) opens as plain text** — no tables, images or formatting. Encrypted/password-protected Word files are refused. Save as .docx or PDF for full fidelity.
3. **Word layout is approximate**: docx-preview renders in the browser, so page breaks, exact spacing, text boxes, footnotes, equations, SmartArt and some table borders can differ from Microsoft Word. Fonts not installed on the device (e.g. *Khmer OS Muol Light*) fall back to the bundled Khmer font.
4. **PDFs with broken Khmer text layers** (common from LibreOffice and some Chrome exports, and legacy Limon fonts) are not locally searchable; the app falls back to images for answers, and AI reading (with consent and cost) makes them searchable.
5. **Khmer OCR is not done locally.** Photos and scans are read by Claude only when the user asks (selection, or “AI reading” with consent). A local Khmer OCR engine (e.g. Tesseract khm) was not added: its accuracy on Khmer legal text is low and it would add several megabytes to every device.
6. **Google Drive picker** needs your own Google Cloud OAuth client and was **not tested** (no credentials). Downloading from Google Docs as .docx / PDF is the tested path.
7. **Spreadsheets, PowerPoint, Pages/Keynote, .zip and password-protected PDFs/Word files are not supported.**
8. **Preview:** AI answers are simulated; notes export in the claude.ai preview uses the viewer's download prompt (works only where the claude.ai app allows saving files).
9. Content-Security-Policy now permits inline styles (needed for Word formatting); scripts are still limited to the app's own files.

### 5. Checklist for the real devices (please do before deployment)
On your father's **Android phone** and **Samsung tablet** (Samsung Internet *and* Chrome), and on your **iPhone** (Safari), using the preview link:
1. AI Pen: one-finger circle, underline, vertical line → simulated answer appears; the page does not move while drawing.
2. Two fingers: scroll and zoom smoothly.
3. Tablet: S Pen circle with the hand resting on the screen → only the pen counts. Then lift the pen, wait a second, draw with a finger → it works.
4. Settings → Stylus only / Finger drawing / Automatic behave as described.
5. Note Pen: write, highlight, erase, undo; zoom and rotate — the ink stays in place.
6. Open a real Word file, a Google Doc downloaded as .docx, and 2–3 phone photos of Khmer pages (arrange dialog).
7. Notes: type in Khmer with the normal keyboard, bullets, bold; add an answer to notes; export Word and open it in Word / WPS.
8. iPhone: an iPhone photo (HEIC) opens.

---

# Testing report — v1.2.0 (adds search & navigation)

## v1.2.0 summary (28 Nov 2026)

v1.1.0 was backed up first (git tag `v1.1.0`, `dist/archive/pdf-meeting-assistant-v1.1.0.zip`, `dist/archive/meeting-assistant-preview-v1.1.0.html`).

| Suite | Result |
|---|---|
| Unit tests (gestures + new document index, using the real PDF.js on the Khmer test PDFs) | **25/25** |
| **New** search & navigation end-to-end, Android tablet (Chromium, Galaxy Tab S4) | **15/15** |
| **New** search & navigation end-to-end, iPhone 15 (WebKit / Safari engine) | **15/15** |
| Regression: Android tablet end-to-end (S Pen, palm rejection, gestures, lock, offline…) | **24/24** |
| Regression: iPhone end-to-end (iPhone 15, iPhone SE 3rd gen) | **13/13** each |
| Security (now incl. the 4 new AI endpoints: sign-in, CSRF, validation, budget) | **27/27** |
| API smoke test | all pass |
| v1.2 preview, opened as a local file on iPhone WebKit: original checks + new search checks | **14/14 + 8/8** |

### What the new tests verify
- **Indexing** starts automatically and does not block reading: the 101-page Khmer document was scrollable while indexing ran; indexing finished in **≈3.7 s** (tablet Chromium, including page rendering) and **≈1.4 s** (iPhone WebKit); **0.37 s** for the index itself in Node. Progress bar shown during indexing.
- **Outline**: on the 2-page draft, all 5 chapters (with their titles) and all 10 articles, with correct pages; the national motto is excluded. On the 101-page document, **894 of 900** articles: every article heading present in the extracted text is in the outline (the 6 others sit exactly on the generated fixture's page breaks and are missing from the extracted text itself).
- **Accuracy against an independent reader**: page numbers are compared with **pypdf**, not with the app's own index: "មាត្រា ៧៨០" → page 88 in both; chapter 20 → page 5 in both; tapping jumps there, the highlight is on screen, Back returns to the previous position.
- **Search quality**: Khmer exact phrases regardless of spacing; Khmer/Arabic digits ("ថ្ងៃទី 31" finds "ថ្ងៃទី៣១"); article numbers do not match longer numbers (៧៨ ≠ ៧៨០); a natural-language Khmer question finds the 72-hour reporting rule locally, without any API call; with AI-expanded terms, "ពិន័យ" (fine) finds the article that says "ទណ្ឌកម្មវិន័យ".
- **Privacy & cost guarantees** (checked on the requests actually sent): local search sends nothing; AI search asks for consent once per document; the expansion step sends only the query (< 600 characters); ranking sends ≤ 12 passages (≈ 3.8 k characters); an invented citation `[999]` from the model is removed; the overview sends a 21.7 k-character outline instead of the 10.7 MB PDF, after a consent dialog with a cost estimate; reopening a search from history makes no new API call; offline, AI search refuses politely while local search works.
- **Scanned PDF**: pages reported as not searchable; AI reading asks for consent with a per-page cost; afterwards the page is searchable and results are labelled "អានដោយ AI". **Garbled-text PDF**: pages flagged as unreadable, never falsely searchable.
- **AI Pen on a search result** produces the normal answer card; it appears in the history.
- **Clearing**: a new document clears the index, results, history, highlight and Back stack.
- **Real tap** on the empty-screen upload button opens the file picker. This found and fixed a bug: taps on buttons inside the document area were captured by the pen/scroll handler.

### Honest limitations of v1.2
1. **No real Claude calls were made** (still no API key in this environment). AI search, the overview and AI reading of scanned pages were verified only against the test mock: request contents, limits, consent and the citation filter. The quality of Claude's Khmer synonym expansion, ranking, overviews and scanned-page transcription, and the real costs, still need the live test on your server.
2. **Local search is text matching, not true semantic understanding.** Natural-language questions work through word overlap; finding passages that use *different* terminology needs AI search.
3. **Scanned or garbled pages are not searchable locally** until AI reading is used, which costs about US$0.06 per page with Opus 5.5 (estimate). Highlights on AI-read pages are approximate bands, because Claude estimates paragraph positions.
4. **Outline detection** relies on Khmer heading words (ជំពូក, ផ្នែក, មាត្រា…) and layout. Documents numbered only "១. ២. ៣." without heading words, or with headings inside tables, may give a sparse outline. Centred subtitle lines can appear as headings.
5. **Match highlights** are positioned proportionally within a line and padded by about one character. On Khmer text they can be off by a few characters; the line and passage are always correct.
6. Test documents are generated drafts, **not real ministry PDFs**. Please try your father's real documents in the preview.
7. In the **preview**, AI search uses a small built-in synonym list (clearly labelled simulated), and AI reading of scanned pages is unavailable.

---

# Testing report — v1.1.0 (adds iPhone / iOS Safari support)

Test date: 28 Nov 2026. Environment: Linux build container, PHP 8.3.6, Chromium (Playwright) emulating a **Samsung Galaxy Tab S4** (landscape 1280×800 at 2× and portrait), Node 22.

This report separates what **was actually tested** from what **still needs your tablet, your API key or your GoDaddy hosting**. No numbers below are estimates unless they are marked as such.

## Summary

| Area | Status |
|---|---|
| PDF reader, tablet layout, gestures, selection mapping | ✅ Tested (automated, emulated tablet) |
| **iPhone / iOS Safari**: portrait, landscape, upload, finger gestures, PWA metadata | ✅ Tested on **WebKit (Safari engine)** with iPhone 15, iPhone SE (3rd gen) and iPhone 14 Pro Max profiles (§5) |
| Real iPhone hardware + Add to Home Screen install | ⏳ Needs your iPhone and a deployed HTTPS subdomain (IPHONE-TEST-GUIDE.md) |
| Backend security, limits, error handling, streaming relay | ✅ Tested (automated, against a **test-only mock** of the Claude API) |
| Real Claude API: Khmer answer quality, real latency, real cost | ⏳ **Not yet run**: no API key was available in the build environment. Run `php app/bin/benchmark.php` after installation (INSTALL.md §6) |
| Real Android tablet + S Pen (pressure, palm rejection on hardware, PWA install prompt) | ⏳ **Needs your device** (checklist below) |
| GoDaddy hosting (PHP version, streaming behaviour, timeouts) | ⏳ **Needs your hosting**: `php app/bin/check-env.php --api` |

## 1. Unit tests: gesture recognition (`node --test tests/unit/*.test.mjs`): 14/14 pass

| Test | Result |
|---|---|
| Text model groups Khmer runs into lines and paragraphs (heading + 2 paragraphs) | PASS |
| Imperfect circle (20% gap, wobble, noise) → circle | PASS |
| Overshooting double loop → circle | PASS |
| Slanted, wobbly and bowed underline → underline | PASS |
| Vertical line and "[" bracket → vertical | PASS |
| Tap / dot → ignored, no request | PASS |
| Oval drawn as two separate arcs → one circle | PASS |
| Two parallel underlines stay underlines (multi-line underline) | PASS |
| Circle around line 2 selects exactly line 2 | PASS |
| Underline below line 4 selects line 4, not line 5 | PASS |
| Partial underline selects only the underlined run | PASS |
| Vertical line beside a paragraph selects the whole paragraph | PASS |
| Scanned page (no text) → region of interest computed | PASS |
| Khmer cluster integrity when slicing (no orphan vowels/coeng) | PASS |

## 2. End-to-end Android tablet tests (`node tests/e2e.cjs`): 24/24 pass, 0 page errors (re-run after the iPhone changes: S Pen, palm rejection and finger scrolling unchanged)

Stylus input is simulated with real `PointerEvent`s of type `pen`, fingers with type `touch`. Requests reach the real PHP backend, which streams from a **mock** Claude endpoint (test only).

| Test | Result | Detail |
|---|---|---|
| Sign-in screen; wrong password rejected; disclosure shown | PASS | |
| Open Khmer PDF with correct text layer | PASS | opened in 232 ms |
| **Circle** around Article 5 → correct paragraph, heading "មាត្រា ៥" detected, 1 image, Khmer answer streamed into both sections | PASS | Article 6 not included |
| Circling the same passage again → no new API call | PASS | duplicate guard |
| **Underline** one line of Article 6 → only that line | PASS | the next line is not included |
| **Vertical line** beside Article 4 → whole paragraph | PASS | |
| **ពន្យល់បន្ថែម** → detail mode (effort `medium`, 8k tokens), appended to the same card | PASS | |
| Zoom ~200% + horizontal/vertical scroll, then circle 2 lines → exactly those 2 lines | PASS | coordinates independent of zoom |
| Finger drag scrolls, never triggers AI | PASS | |
| Palm-sized touch right after pen use is ignored | PASS | |
| Two-finger pinch zooms the document (not the UI) | PASS | ×2.00 |
| Undo removes the last selection and its answer | PASS | |
| Scroll mode: the pen scrolls instead of drawing | PASS | |
| PDF with **broken Khmer extraction** → detected ("garbled"), garbled text not sent, region + page images sent | PASS | see finding A |
| **Scanned** image-only Khmer PDF, underline → region image (33 KB) + page image (207 KB) | PASS | |
| **Offline**: banner shown, request queued, sent automatically on reconnect | PASS | |
| **Long document** (121 pages): opens in 201 ms, only 3 page canvases alive at page 100, JS heap 10 MB, selection on page 100 reports "Page: 100 of 121" | PASS | lazy rendering + memory caps |
| Lock now: document hidden; unlock keeps the document | PASS | |
| Automatic lock after inactivity | PASS | |
| Dark mode | PASS | |
| Service worker caches only static files: no `/api/`, no PDFs | PASS | 22 static entries |
| Sign out clears the document and ends the server session | PASS | |
| **Portrait** layout: answer in the bottom panel, selection stays visible above it | PASS | |
| Android **phone** (Pixel 7): finger drawing auto-on, switches off after a stylus is used; the tablet stays pen-only | PASS | v1.1 |

Screenshots: `docs/screenshots/01…09` (sign-in, privacy notice, landscape answer, zoomed, scanned, offline, settings, dark, portrait).

### Measured timings (emulated tablet, local server, mock API)
| Step | Measured |
|---|---|
| Open 2-page PDF | 232 ms |
| Open 121-page PDF | 201 ms |
| Pen lift → highlight + answer card visible (includes the deliberate 650 ms multi-stroke wait) | 667 ms |
| First answer text at the client (mock API, so this measures app overhead only) | 195 ms |

These numbers exclude Claude's own response time. Real time-to-first-text is expected to be dominated by the Claude API. Measure it with `php app/bin/benchmark.php` (it prints first-text and completion times per case).

## 3. API tests (`tests/api-smoke.sh`): all pass
Unauthenticated → 401 · wrong password rejected · foreign `Origin` → 403 · login → new CSRF token · streaming SSE (meta → 16 deltas → done) · identical request within 15 s → `duplicate` · missing CSRF → 403 · non-image upload → `bad_image_type` · logout ends the session.

The request sent to Anthropic was inspected: `model: claude-opus-5-5`, `thinking: adaptive`, `output_config.effort: low`, `max_tokens: 4000`, `fallbacks: "default"` + `anthropic-beta: server-side-fallback-2026-07-01`, system prompt with `cache_control`, image as `media_type: image/jpeg`.

## 4. Security tests (`tests/security.sh`): 18/18 pass
Setup rejects a wrong setup key · enforces password length · creates the password · **disables itself after first use** · password stored only as an argon2id/bcrypt hash · login **locked after N failures** (even the correct password is refused during lockout) · `/app/…`, `/storage/…`, `/_boot.php` blocked · CSP header on the app page · API responses `no-store` · session cookie HttpOnly · **daily budget guard** stops requests · **per-minute rate limit** · API 401 → "api_auth", 529 → "api_overloaded", refusal → "refusal" · **logs contain no document text**.

Reviewed in code (not automated): secure cookie (`__Host-` prefix, `Secure`, `SameSite=Strict`) when served over HTTPS; HSTS over HTTPS; session regeneration on login; idle (30 min) and absolute (12 h) server session expiry; password change invalidates all sessions; HTML from the model is escaped before Markdown rendering; document text is wrapped in tags the model is told to treat as data.

## 5. iPhone tests on WebKit (`tests/e2e-iphone.cjs`): 13/13 pass on each device, 0 page errors

Engine: Playwright WebKit build 2359 (Safari engine, Safari 26 user agent), device profiles **iPhone 15**, **iPhone SE (3rd gen)** (smallest current screen, 375 px) and **iPhone 14 Pro Max**, each in portrait and landscape. Fingers are simulated with `touch` PointerEvents. This is Safari's rendering and JavaScript engine running on Linux, **not a physical iPhone**, so touch hardware, iOS memory pressure and the real Add to Home Screen flow still need your phone.

| Test | Result |
|---|---|
| Portrait sign-in fits; password field ≥16 px (prevents iOS auto-zoom) | PASS |
| PWA: Apple meta tags, 180 px home-screen icon, 10 iPhone splash screens, manifest, service worker ready, "Add to Home Screen" hint shown in Safari | PASS |
| Upload PDF through the file picker and render; toolbar fits without overflow (also at 375 px); finger drawing auto-enabled | PASS |
| **Finger circle** in AI Pen mode → only Article 5 sent; Khmer answer streamed (both sections) | PASS |
| **Finger underline** → only the underlined line | PASS |
| **Finger vertical line** → whole paragraph | PASS |
| Two-finger drag scrolls in AI Pen mode, no AI request | PASS |
| Two-finger pinch zooms the document (the UI does not zoom) | PASS |
| **Scroll mode**: one finger scrolls normally, no AI request | PASS |
| Settings → finger drawing Off → fingers navigate again | PASS |
| Scanned PDF → image fallback (region + page image rendered by WebKit canvas) | PASS |
| 121-page PDF: opens in 0.46–0.63 s; only 3 canvases alive (2.0–4.2 MP in total) under the tighter iOS memory limits | PASS |
| **Landscape**: document left, answer panel right (253–309 px), finger circle → answer | PASS |

Screenshots: `docs/screenshots/iphone-01…06`. Fixed during these tests: the toolbar overflowed on 375–393 px wide iPhones (now compact), and the answer panel was too narrow in phone landscape (phones now default to a 38% panel).

## 6. Findings during testing (fixed or handled)
- **A. Khmer text extraction is often unreliable.** A Chromium-generated Khmer PDF extracts with `\x00` in place of subscript consonants and with reordered vowels (e.g. "េសចក" for "សេចក"). The quality detector flags this ("garbled"), and the app then sends images instead of trusting the text. This confirms that image-based reading is necessary for real ministry PDFs.
- **B. Short pen strokes cut words.** An underline that started a little late selected "ត្រា ៦" instead of "មាត្រា ៦". Fixed: partial selections now snap to the nearest space (Khmer phrase boundary), and underlines covering at least 70% of a line select the whole line.
- **C. Re-circling the same passage slightly differently** created a second request. Fixed with a fuzzy (character-bigram) duplicate check.

## 7. Still to test with your device, key and hosting

**With the API key (≈5 minutes, about US$0.10–0.20):** `php app/bin/benchmark.php --out=storage/benchmark.md`
- [ ] Khmer quality of សេចក្តីសង្ខេប / អត្ថន័យ (natural, correct terminology, no invented provisions)
- [ ] Scanned-image case: Claude reads the Khmer from the image correctly
- [ ] Prompt-injection case: the answer stays in Khmer and ignores the embedded instruction
- [ ] Real time to first text and total time; real cost per answer (printed per case)
- [ ] Optional: switch `model` to `claude-sonnet-5-5` and compare quality and cost

**On the Android tablet with S Pen:**
- [ ] Install to home screen (icon, splash screen, standalone window)
- [ ] Pen draws in ប៊ិច AI mode; fingers scroll and pinch; the palm resting on the screen doesn't scroll or draw
- [ ] Circle, underline and vertical line on a real ministry PDF (text-based and scanned)
- [ ] Landscape ↔ portrait rotation while a document is open
- [ ] Wi-Fi off → offline banner → Wi-Fi on → answer arrives
- [ ] Open a long document (100+ pages): scrolling smoothness, no browser reload from memory pressure
- [ ] Answers stream word by word (if they appear all at once, see INSTALL.md §9; GoDaddy buffering)

**On your iPhone:** the checklist in [IPHONE-TEST-GUIDE.md](IPHONE-TEST-GUIDE.md) §4.

**On GoDaddy:** `php app/bin/check-env.php --api` (PHP version, extensions, storage, live API call).

When you have run these, send me the benchmark output and any problems, and I'll update this report and tune the prompts if needed.
