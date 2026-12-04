# Standalone UX preview (testing only)

**v3.4.1:** `dist/chandydocument-preview-v3.4.1.html` adds the Drive-style library (folders, subfolders, starter folders, folder menu, grid/list) and photographs in the briefing. Pictures in the preview are **drawn samples labelled "SAMPLE PICTURE · NOT A NEWS PHOTO"**, never real photographs; stories without a picture show the labelled illustration. Sync and the server picture pipeline are not in the preview.

**v3.4:** `dist/chandydocument-preview-v3.4.html` adds the daily world briefing (ព័ត៌មានប្រចាំថ្ងៃ) with **fictional sample stories** from `preview/mock-news.js` (invented countries, example.org links; not news). Everything else as v3.0 below.

**v3.0:** `dist/chandydocument-preview-v3.0.html` (≈ 5 MB, one file). Real: library, encrypted saving in the browser,
reading and pen tools, notes, calendar and reminders, Work → Today / projects / tasks / writing (drafts, templates,
versions, tracked changes, Word export), redaction, advanced search. **Simulated and labelled** (`preview/mock-ai.js`,
quotes copied from the text the app sent so the app's own checks run): every AI answer, comparison, Knowledge Centre,
task suggestions, drafting, wording check, translation, consistency check, minutes, schedule reading. Not included:
sign-in and server limits, sync, meeting recording, OCR (needs the hosted engine files), offline install.

---

`dist/meeting-assistant-preview-v1.4.html` (v1.4) is ONE self-contained file (about 3.8 MB) with the real v1.4.0
app code, the document libraries (docx-preview, JSZip, CFB, libheif for HEIC — the HEIC worker is created from an inlined Blob), PDF.js (running on the main thread, no worker file), CSS, Khmer fonts and icons inlined.

- Real: Khmer UI, PDF upload and rendering, finger/pen drawing, circle / underline / vertical line,
  paragraph selection, zoom, scroll, answer panel, ពន្យល់បន្ថែម, undo, erase, settings.
- Real in v1.4: the document scanner's processing (edge detection, crop, perspective, enhancement modes, corners, multi-page review, PDF). Inside the claude.ai viewer the LIVE camera is blocked, so the scanner shows its fallback: «បើកកាមេរ៉ាទូរស័ព្ទ» (phone camera via the file input) and «ជ្រើសរូបថត». The live in-app camera, flashlight and lens switching can only be tested on the hosted site.
- Real since v1.3: opening Word (.docx/.doc), ODT, RTF, TXT, JPEG/PNG/WebP/HEIC and several photos as one document; one-finger drawing on Android and iPhone; Note Pen (handwriting, highlighter, eraser); meeting notes with Word/TXT export (inside the claude.ai viewer the export asks to save through the viewer's download prompt).
- Real since v1.2: background indexing, local keyword/phrase/question search, table of contents, result highlight, Back button, history.
- Simulated: AI answers, AI search ranking (small built-in synonym list), document overview; AI reading of scanned pages is not available. Simulated AI answers are generated locally from the selected text (`mock-ai.js`) and are labelled
  "ចម្លើយសាកល្បង (SIMULATED)". There is no server, no password, and no Claude API. Nothing leaves the device.
- Not included: sign-in, lock and spend limits (server features), offline install (no service worker).

The production app (`public/`, `app/`) is not changed by this folder.

Build: `ESBUILD_FROM=<dir with esbuild installed>/package.json node preview/build-preview.mjs`
Test:  `PLAYWRIGHT_BROWSERS_PATH=<webkit dir> node preview/test-preview.cjs`

## Opening it on an iPhone
iOS opens downloaded .html files in the Files app's Quick Look viewer, which does not run JavaScript,
and Safari cannot open local files. So use the private claude.ai link in Safari, or serve the file
from any computer on your Wi-Fi (`python3 -m http.server` in this folder) and open
`http://<computer-ip>:8000/dist/meeting-assistant-preview.html` in Safari.
