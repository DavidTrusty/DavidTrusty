# Changelog

## v1.4.0 — Built-in document scanner (ស្កេនឯកសារ)
Backups of v1.3.0 are kept unchanged: git tag `v1.3.0`, `dist/archive/pdf-meeting-assistant-v1.3.0.zip`, `dist/archive/meeting-assistant-preview-v1.3.html` (the v1.3 preview link keeps working). The Dneth Apartment website was not accessed or modified (its code is not available to this project); the scanner was written for this app.

**Scanner**
- New toolbar button **ស្កេនឯកសារ** (and a large button on the empty screen), separate from **បញ្ចូលឯកសារ** (upload). It opens the **live rear camera** inside the app (`facingMode: environment`, up to 4K), with the browser's permission prompt; no gallery or Google Photos.
- **Samsung / multi-lens phones:** if the browser hands over the ultra-wide or telephoto lens, the app switches to the main rear camera ("camera2 0"); a lens-switch button appears when several rear cameras exist. Continuous autofocus is requested where supported. **Flashlight** button when the camera offers a torch.
- **Live edge detection** outlines the page in blue while aiming; full-resolution still photo via `ImageCapture.takePhoto()` where available (Android Chrome), otherwise the video frame.
- **Automatic crop + perspective correction** (homography), which also straightens tilted pages. If no page edges are visible, the whole photo is kept and the **text lines are straightened** (skew estimate ±12°).
- **Four modes:** ពណ៌ច្បាស់ (enhanced colour — shadows and uneven light removed, white paper, crisper ink, stamps and signatures keep their colour; default), ពណ៌ដើម (original colour), ប្រផេះ (grayscale), ស-ខ្មៅ (adaptive black & white). Pages are kept at up to 2600 px on the long side so small Khmer text stays legible. **រូបដើម** shows the original photo at any time.
- **Manual corners:** four large handles with a magnifier under the finger; "Automatic" and "Whole photo" shortcuts. **Rotate**, **Retake**, **Keep · scan next page**, **Keep · open**.
- **Multi-page:** scan pages one after another; review grid to reorder, edit, retake or delete single pages (with confirmation); add more pages later (Scan again while a scanned document is open → its pages are shown, new pages are added and the document reopens); **Save as PDF** (built on the device, no library or server).
- **Straight into the reader:** confirmed pages open immediately as a document — AI Pen (finger or S Pen), circle / underline / vertical line, AI summaries, Note Pen, meeting notes, zoom, page navigation, and the existing consent-based **AI reading** that makes scanned pages searchable. No saving and re-uploading.
- **Fallbacks:** if the live camera is unavailable (permission refused, no HTTPS, old browser, camera busy), a Khmer explanation is shown with **បើកកាមេរ៉ាទូរស័ព្ទ** (native camera, `capture="environment"`) and **ជ្រើសរូបថត** (choose existing photos, several at once — each is auto-cropped).
- **Camera shutdown:** the camera is switched off when leaving the camera screen, closing the scanner, the app going to the background (resumes when back), the screen locking, and on page exit.

**Privacy** — detection, cropping, perspective correction, enhancement and PDF creation run entirely on the device and use no Claude credit. Nothing is sent while scanning; only a passage the user marks (and the existing consent-based AI reading) reaches Claude. Scanned pages are kept in memory only and are cleared with the document (new document, sign-out, lock wipe).

**Security** — `Permissions-Policy` changed from `camera=()` (camera blocked) to `camera=(self)` in both PHP and `.htaccess`: the camera is allowed for this site only, never for embedded third-party frames; microphone and location stay disabled. CSP adds `media-src 'self' blob:`. New security test for the policy.

**Layout fixes** — portrait tablets (Galaxy Tab, iPad mini) no longer overflow the toolbar (compact search and mode buttons); on phones the page counter moves out of the toolbar to make room for the Scan button (page numbers remain under each page).

## v1.3.0 — Android finger drawing, all document types, meeting notes, Note Pen
Backups of the previous release are kept unchanged: `dist/archive/pdf-meeting-assistant-v1.2.0.zip`, `dist/archive/meeting-assistant-preview-v1.2.html` and git tag `v1.2.0` (the v1.2 preview link also keeps working).

**1. Android finger drawing (critical fix)**
- Cause: in *Automatic* mode, finger drawing was only switched on for devices reporting a coarse pointer and a phone-sized screen, and it was switched off permanently after the S Pen had been used once. Samsung phones with S Pen support (which report a *fine* pointer), all tablets, and any device where the pen had touched the screen therefore only scrolled with a finger.
- New behaviour in **AI Pen** mode: one finger draws circles / underlines / vertical lines and the answer starts automatically; **two fingers** scroll and pinch-zoom; the S Pen draws as before. In **Scroll** mode fingers (and the pen) only navigate — no drawing, no AI.
- Palm rejection no longer relies on "a pen was seen once": touches are ignored only *while* the pen is on or hovering over the screen and for 0.6 s after it lifts, and large contact areas (> 64 px) are ignored for 10 s after pen use. After that, one finger draws again.
- New setting **Finger input**: *Automatic* (default, as above) · *Finger drawing* (finger always draws) · *Stylus only* (finger always scrolls; only the pen draws). Old settings are migrated automatically.

**2. Universal documents** (everything is converted on the device — no conversion website or extra service)
- **Word .docx** (rendered with docx-preview: headings, bold/italic, tables, lists, images, Khmer fonts mapped to installed / bundled Khmer fonts), **.doc** (Word 97–2003, text only), **ODT**, **RTF**, **TXT** (UTF-8 / UTF-16), **PDF**, **JPEG/PNG/WebP**, **HEIC/HEIF** (iPhone photos; libheif WebAssembly in an isolated worker), and **several photos arranged into one document** (reorder, rotate, remove before opening). EXIF orientation is respected.
- File type is detected from the file contents, not only the name. One unified viewer: AI Pen, Note Pen, keyword + AI search, outline (មាតិកា), navigation, zoom and Khmer UI work for every type.
- Text documents send only the selected text to Claude (no images). Photos behave like scanned pages: the circled region is sent as an image; optional AI reading (with consent and cost estimate) makes photo pages searchable.
- **Google Docs**: in Google Docs choose *File → Download → Microsoft Word (.docx)* or *PDF* and open the file (no public sharing needed). An in-app Google Drive picker (scope `drive.file`, only the chosen file, token revoked after use) is included but only appears when Google OAuth credentials are configured in `app/config.php`.

**3. Meeting notes (កំណត់ត្រាកិច្ចប្រជុំ)**
- Notes tab next to the AI answers: Khmer/English typing, paragraphs, bullets, numbering, **B**/*I*/<u>U</u>, undo/redo.
- **Add to notes** button on each AI answer (adds the passage, the answer and a page / article reference). Pasted text is inserted as plain text.
- Autosaved only for the current browser session (cleared on sign-out); **saved permanently on the device only after an explicit permission dialog**, with a "remove from device" button.
- Export as **Word (.docx)** (Khmer font *Khmer OS Siemreap*, bold/italic/underline, real Word lists) or **TXT** (UTF-8). Clear asks for confirmation.
- Typing notes never makes an AI request and never uses API credit.

**4. Note Pen (ប៊ិចកត់ត្រា)** — a third mode next to AI Pen and Scroll for free handwriting without AI: colours, three thicknesses, highlighter, eraser, undo/redo. Strokes are stored in page coordinates, so they stay in place when zooming, scrolling or rotating the device. Teal colour and toolbar state make the three modes easy to tell apart.

**5. Layout** — tablet: document + answers, document + notes, full-screen document, full-screen notes (expand button). Phones: Answers / Notes tabs in the collapsible bottom panel. The toolbar keeps the same number of buttons per screen size (phones hide zoom and "new document"; upload replaces the document).

**6. Security & privacy** — unchanged backend protections (password, CSRF, rate and spending limits, session expiry, metadata-only logs). Documents, annotations and notes stay on the device. The page Content-Security-Policy now allows inline *styles* (required to display Word formatting); scripts remain restricted to the app's own files. Google hosts are added to the policy only if Google Drive import is configured.

**Other**: PDF titles such as "untitled" or "Microsoft Word - …" are ignored in favour of the file name; service worker cache bumped to `mas-v1.3.0`.

## v1.2.0 — Intelligent document search and navigation
- **Automatic local indexing** in the background when a PDF is opened (slices of one page, yields to the reader; progress bar under the toolbar). 101 pages index in ~1–4 s on the test devices.
- **Table of contents (មាតិកា)** detected automatically: គន្ថី / ជំពូក / ផ្នែក / កថាភាគ / មាត្រា (and English Book/Chapter/Section/Article), plus visual headings (larger or centred short lines). Chapter titles on the following line are joined.
- **Local keyword search (on device, no network)**: exact phrases ignoring Khmer spacing; Khmer ↔ Arabic digits; ្ដ/្ត and ឲ្យ/ឱ្យ/អោយ variants; article numbers never match longer numbers (មាត្រា ៧៨ ≠ ៧៨០); all-words matching; and similarity search for natural-language questions (question words removed, character-trigram scoring).
- **AI search (Claude)**, only after per-document consent: Claude expands the query into Khmer synonyms and legal terms (only the query is sent), the search runs locally, then at most 12 short passages are re-ranked by Claude with a short cited answer. Claude can only cite the passage ids it was given; any other citation is removed, so page and article numbers always come from the document.
- **Instant navigation**: tap a result → jump to the page, passage highlighted in blue; AI Pen works on it as usual. **Back button** (↩ ត្រឡប់ទៅទំព័រ …) returns to the previous reading position.
- **សេចក្តីសង្ខេបឯកសារ**: consent dialog with cost estimate; sends a capped outline (headings + start of each article, ≤ 24,000 characters), never the PDF; the answer has a **ដែនកំណត់** section stating exactly what was analysed.
- **Scanned / garbled pages**: reported as not locally searchable; optional **AI reading** (consent + per-page cost estimate) transcribes them one page at a time so they become searchable; results labelled “អានដោយ AI”, highlights are approximate bands.
- **Session history** of searches and visited passages (including AI-pen selections); reopening a saved search shows the cached results without a new API call; cleared with the document.
- New endpoints `api/search-expand.php`, `api/search-rank.php`, `api/overview.php`, `api/transcribe.php` with the same auth, CSRF, rate-limit and budget protections; budget reserve now scales with request size.
- Fix: taps on buttons inside the document area (Back, empty-screen upload) were captured by the pen/scroll handler.
- Phones: the toolbar Zoom button moves into Settings (pinch-zoom remains) to make room for Search.

## v1.1.0 — iPhone / iOS Safari, finger drawing
## v1.0.0 — first release
