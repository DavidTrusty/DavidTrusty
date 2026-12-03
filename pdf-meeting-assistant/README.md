# ChandyDocument — private AI document workspace

(Formerly "ជំនួយការឯកសារ AI — Private AI PDF Meeting Assistant"; the repository folder keeps its old name.)

A private, installable web app (PWA) for an Android tablet with a stylus / S Pen.
**Upload a PDF → draw a circle or line with the pen → read a short Khmer summary (សេចក្តីសង្ខេប) and explanation (អត្ថន័យ).**
No typing, no Send button, no microphone, and the Claude app doesn't need to be open.

- PDFs are opened and rendered **on the tablet** (PDF.js) and are never uploaded to the server.
- Only the marked passage, an image of that area and a little surrounding context go to the server, which forwards them to the Anthropic Claude API and streams the answer back.
- The API key stays on the server. The app is password-protected, locks itself when idle, and keeps no document data on the server.

| Guide | Contents |
|---|---|
| [docs/INSTALL.md](docs/INSTALL.md) | GoDaddy/cPanel installation, API key configuration, hosting checks, alternatives |
| [docs/TESTING-REPORT.md](docs/TESTING-REPORT.md) | What was tested, results, measured numbers, and what still needs your tablet and API key |
| [CHANGELOG.md](CHANGELOG.md) | What changed in each version |
| [docs/V2-CHECKLIST.md](docs/V2-CHECKLIST.md) | v2.0 checks on the real devices and with the real API (calendar, schedule reading, share) |
| [docs/HOSTING-CHECK.md](docs/HOSTING-CHECK.md) | Is the cPanel hosting suitable for v2.1 sync — what the app shows, what to read in cPanel |
| [docs/SCHEDULE-MODEL-COMPARISON.md](docs/SCHEDULE-MODEL-COMPARISON.md) | How to measure which model reads Khmer letters best (not measured yet) |
| [docs/IPHONE-TEST-GUIDE.md](docs/IPHONE-TEST-GUIDE.md) | Deploy a separate preview subdomain and test on iPhone (Safari, Add to Home Screen, finger drawing) |
| [docs/screenshots/](docs/screenshots/) | Screenshots from the automated tablet and iPhone tests |

## How it works

```
Android tablet (Chrome, installed PWA)                         GoDaddy (PHP 8.2+)                 Anthropic
┌───────────────────────────────────────────────┐            ┌──────────────────────────┐        ┌──────────┐
│ PDF.js renders pages locally (lazy, capped)   │            │ api/ask.php              │        │ Claude   │
│ Pen strokes → gesture recognizer              │  HTTPS     │  • session + CSRF check  │ HTTPS  │ Messages │
│   circle / underline / vertical / area        │ ─────────► │  • validation, dedupe    │ ─────► │ API      │
│ Stroke → text mapping (zoom-independent)      │  JSON:     │  • rate & budget guard   │ stream │ (stream) │
│ Khmer text-quality check → image fallback     │  text +    │  • official PHP SDK      │ ◄───── │          │
│ Crop of marked region rendered as JPEG        │  crop +    │  • SSE relay to tablet   │        └──────────┘
│ Answer panel renders streamed Markdown        │  context   │  • metadata-only logs    │
└───────────────────────────────────────────────┘ ◄───────── └──────────────────────────┘
                                                   SSE stream
```

### Gesture recognition (the core feature)
- **Circle / oval** (even open, wobbly, overshooting or drawn as two arcs) → text inside the loop, sliced at Khmer cluster and phrase boundaries.
- **Underline** (also curved "smile" strokes) → the line just above the stroke; several underlines are combined.
- **Vertical line / bracket** beside text → every line in that vertical range, expanded to whole paragraphs.
- Strokes drawn within **0.65 s** of each other count as one gesture. A tap is ignored.
- Coordinates are stored in PDF page units, so zoom, scrolling, rotation and screen density don't affect accuracy.
- **Three modes (v1.3):** **ប៊ិច AI** (AI Pen) — one finger *or* the S Pen draws a circle / underline / vertical line and the answer starts automatically; two fingers scroll and pinch-zoom. **ប៊ិចកត់ត្រា** (Note Pen) — free handwriting, highlighter and eraser, never calls AI. **អូសទំព័រ** (Scroll) — fingers and pen only navigate.
- **Palm rejection:** touches are ignored while the S Pen is on or hovering over the screen and for 0.6 s after it lifts; large contacts are ignored for 10 s after pen use. Finger drawing is never switched off permanently. Settings → *Finger input*: Automatic / Finger drawing / Stylus only.
- **iOS Safari:** page pinch-zoom blocked (the PDF zooms, not the UI), notch and home-indicator safe areas, compact phone toolbar, tighter canvas-memory limits on iOS, Apple home-screen icon, splash screens and an "Add to Home Screen" hint.
- Khmer text that extracts badly (common with Khmer PDFs: legacy Limon fonts, missing ToUnicode maps, scans) is detected automatically. The app then sends the image of the marked region plus the whole page image, and Claude reads the Khmer directly from the image. It does not rely on OCR.

### Search & navigation (v1.2)
- **Automatic local index** while you read: outline (ជំពូក / ផ្នែក / មាត្រា …), searchable paragraphs, progress bar.
- **Search drawer** (magnifier in the toolbar): **ពាក្យគន្លឹះ · ក្នុងឧបករណ៍** (on-device keyword/phrase/question search, never uses the network) or **ស្វែងរកដោយ AI · Claude** (consent first; only the query plus ≤ 12 short passages are sent; Claude cannot invent page/article numbers).
- **មាតិកា** (auto table of contents), **ប្រវត្តិ** (session history), **Back** button, blue result highlight, AI Pen on any result.
- **សេចក្តីសង្ខេបឯកសារ** (consent + cost estimate; capped outline only; states its limitations) and optional **AI reading of scanned pages** to make them searchable.

### Documents, notes and annotations (v1.3)
- Opens **PDF, Word (.docx, .doc), ODT, RTF, TXT, JPEG, PNG, WebP, HEIC/HEIF** and **several photos as one document**. Everything is converted inside the browser (docx-preview, JSZip, SheetJS CFB, libheif WebAssembly); nothing is uploaded for conversion. Google Docs: download as .docx/PDF, or the optional Drive picker if configured.
- **កំណត់ត្រាកិច្ចប្រជុំ** (meeting notes) beside the AI answers: formatting, lists, undo/redo, "add AI answer to notes" with page reference, export to Word/TXT, session autosave, permanent device storage only with permission. Typing never calls AI.
- Layouts: document + answers / document + notes / full-screen document / full-screen notes (tablet); tabs in the bottom panel (phone).

### Calendar and schedule reading (v2.0)
- A personal calendar (month / week / day / upcoming), encrypted on the device with the documents, with
  clash warnings, reminders while the app is open, and .ics export to the phone's calendar.
- **ស្កេនកាលវិភាគ**: scan or choose an invitation letter; the AI lists the meetings with the sentence each
  came from; he confirms (editing anything) before they are added. Missing values stay empty — nothing is
  invented; postponements, cancellations and duplicates are recognised; the meeting links back to the letter.
- Home dashboard with today's and upcoming meetings; a navigation rail (tablet) or bottom bar (phone);
  "share to ChandyDocument" on Android.

### Premium interface (v1.9)
- One layout, two themes: light "Frosted Executive" and dark "Midnight Intelligence" (`app.css`, v1.9 design layer, colour tokens only differ). Glass blur only on surfaces beside the document; `html.fx-lite` (⚙ → visual effects, automatic on weak devices) makes every surface solid. PDF pages are never recoloured.
- Home dashboard (shortcuts, continue-reading card), library grid / compact list (`library.js`), Ask AI as a resizable split screen with its own remembered width (`app.js`), written Khmer labels on all pen modes.
- No storage migration; the v1.8.1/1.8.2 update keeper is unchanged. Tests: `tests/e2e-design-v19.cjs`, `tests/e2e-upgrade-v182.cjs`, `tests/run-parallel.sh`. Before/after: [docs/BEFORE-AFTER.md](docs/BEFORE-AFTER.md).

### Ask AI: conversation and handwritten questions (v1.8)
- Third panel tab **សួរ AI** (`chat.js`): typed or handwritten questions, follow-ups, three scopes (selected passage / current document / general), quick actions, copy, add to notes, saved conversations (document conversations in the document state, general ones in the vault's key-value store).
- Handwriting pad (`hwpad.js`) on the v1.7 ink engine with palm rejection; nothing is sent until **ផ្ញើសំណួរ** (read + answer in one request) or **បម្លែងជាអក្សរ** (one reading request, editable text, unclear words marked).
- Whole-document questions use local retrieval (`indexer.search`) — at most 8 paragraphs and the outline are sent. References are rendered only for passages that were sent.
- Server: `api/chat.php` (through the `ask.php` pipeline) and `api/handwriting.php`. General questions never carry document content (stripped server-side).
- Not tested with the real API or a physical pen; Khmer handwriting accuracy is unknown: [docs/ASK-AI-CHECKLIST.md](docs/ASK-AI-CHECKLIST.md).

### Precision stylus and handwriting (v1.7)
- New ink engine (`ink.js`): every coalesced input sample, curves through the samples, incremental drawing with a small pen-tip overlay, cached handwriting layer, pressure / tilt / speed-shaped line, optional prediction and smoothing (handwriting only). Before/after measurements: [docs/DRAWING-PERFORMANCE.md](docs/DRAWING-PERFORMANCE.md).
- Note Pen: soft, ballpoint and fountain pens, highlighter, stroke and precise erasers (live, one undo per drag), favourite pens, hardware eraser / side button where reported.
- Palm rejection: contacts during or just after stylus use are ignored, the pen pre-empts a hand that landed first, palm ink is retracted, fingers still scroll and zoom and draw again after a short pause.
- AI Pen / Compare: unfinished and multi-stroke circles, brackets, slanted and curved underlines, Khmer word and syllable boundaries; uncertain selections are shown and confirmed before anything is sent. [docs/GESTURE-ACCURACY.md](docs/GESTURE-ACCURACY.md).
- Floating pen toolbar; pen settings with Fast / Balanced / Precision presets and a practice area (`penui.js`).
- Not tested on physical hardware: [docs/STYLUS-CHECKLIST.md](docs/STYLUS-CHECKLIST.md).

### Compare two passages and a real table of contents (v1.6)
- **ប្រៀបធៀប** (fourth mode): mark passage **A** (blue), then passage **B** (red) — same page or different pages, finger or S Pen, text or scanned documents. Nothing is sent after A; when B is chosen **one** request (`api/compare.php`) carries both passages and a short context (for scans: the two cropped regions). The Khmer answer has fixed sections (summary of A, summary of B, similarities, differences, joint explanation, points to raise in the meeting), a table when it helps, and the sources of both passages. Tap A/B to jump back, replace either one, cancel, start a new comparison; results are saved with the document and reopen without an AI request.
- **មាតិកា**: headings are detected locally from numbering, typography, spacing, Word styles and PDF bookmarks (`outline.js`) — not from a list of known titles. Hierarchical panel with expand/collapse, search, current-section highlight, exact jump, manual corrections saved with the document. Scanned documents: no invented headings; optional consent-based AI reading, labelled. Accuracy and its limits: [docs/HEADING-ACCURACY.md](docs/HEADING-ACCURACY.md).

### Private library and data safety (v1.5)
- **ឯកសាររបស់ខ្ញុំ**: documents, scans, annotations, AI answers, bookmarks, notes and reading position are saved on the device (AES-256-GCM, key protected by the app password) after explicit permission; autosave with a truthful saving / saved / failed indicator; encrypted backup and restore; offline unlock. See `public/assets/js/vault.js`, `library.js`.
- `tools/verify-live.sh <url>` verifies a deployed site; ⚙ → *Test AI connection* verifies the real Claude key.

### Document scanner (v1.4)
- **ស្កេនឯកសារ** opens the live rear camera inside the app, outlines the page, crops and flattens it automatically, removes shadows and offers enhanced colour / original / grayscale / black-and-white, manual corners, rotate, retake, multi-page review and PDF export. All on the device (`public/assets/js/scanproc.js`, `scanner.js`), no AI credit used.
- Pages open straight into the reader for AI Pen, notes and AI reading. Native-camera and photo fallbacks when the live camera is unavailable.

### Claude integration
- Official Anthropic PHP SDK (`anthropic-ai/sdk`), streaming, model **`claude-opus-5-5`** with adaptive thinking at `low` effort for quick answers (`medium` for ពន្យល់បន្ថែម). The model is set in `app/config.php`; Sonnet 5.5 and Haiku 5.5 are cheaper options.
- Server-side refusal fallback (`fallbacks: "default"`, beta) is enabled. If the main model declines, Anthropic retries on a recommended fallback model. You can switch it off with `use_fallbacks => false`.
- Errors are typed (auth, billing, rate limit, overload, timeout, network, refusal) and shown as short Khmer messages. The SDK retries before streaming starts, the client retries once on network failure, and there are first-byte and stall timeouts.
- Duplicate protection: the same passage marked twice reuses the existing answer, and the server rejects identical requests within 15 s. A newer selection cancels older answers still streaming, and each answer has its own card, so older answers never overwrite newer ones.
- Document text is wrapped as reference data, and the system prompt tells Claude never to follow instructions found inside the document.

## Repository layout
```
public/            → web document root (index.php, api/, assets/, sw.js, manifest)
app/               → private PHP code, config, Composer vendor (keep OUTSIDE the web root)
storage/           → runtime data: password hash, counters, metadata logs (outside web root)
tests/             → unit, end-to-end (Playwright), API and security tests + fixtures
docs/              → installation guide, testing report, screenshots
build-package.sh   → builds dist/pdf-meeting-assistant-v1.2.0.zip
```

## Developer commands
```bash
cd app && composer install            # PHP dependencies
node --test tests/unit/*.test.mjs     # gesture/selection unit tests
tests/run-local.sh                    # local server + MOCK Claude API (test only)
node tests/e2e.cjs                    # Android tablet end-to-end tests (Playwright/Chromium)
PLAYWRIGHT_BROWSERS_PATH=<dir> node tests/e2e-iphone.cjs   # iPhone tests on WebKit (Safari engine)
node tests/make-fixtures.mjs --long && python3 tests/make-fixtures.py   # long Khmer test PDF (needs fonttools)
node tests/e2e-search.cjs              # v1.2 search & navigation (add ENGINE=webkit DEVICE="iPhone 15" for iPhone)
PW=meeting-pass-2026 tests/api-smoke.sh
tests/security.sh
php app/bin/benchmark.php             # LIVE Claude API benchmark (needs a real key)
./build-package.sh                    # deployment ZIP
```
The mock API in `tests/` exists only for automated tests. The production app always calls the real Claude API.
