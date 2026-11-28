# Changelog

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
