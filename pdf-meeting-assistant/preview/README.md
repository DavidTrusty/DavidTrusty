# Standalone UX preview (testing only)

`dist/meeting-assistant-preview-v1.2.html` (v1.2) is ONE self-contained file (about 1.9 MB) with the real v1.1.0
app code, PDF.js (running on the main thread, no worker file), CSS, Khmer fonts and icons inlined.

- Real: Khmer UI, PDF upload and rendering, finger/pen drawing, circle / underline / vertical line,
  paragraph selection, zoom, scroll, answer panel, ពន្យល់បន្ថែម, undo, erase, settings.
- Real in v1.2: background indexing, local keyword/phrase/question search, table of contents, result highlight, Back button, history.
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
