# Documents — formats, templates, what was verified

Everything here is generated **on the device** from the saved document (`app/src/docs`). No
document is sent to a server to be converted. Content always goes
`SavedDoc / Briefing → blocks → Word / PDF / HTML / text`, so every format has the same words in
the same order, and every one ends with the automatic-translation disclaimer (CLAUDE.md rule 14).

Examples (all FICTIONAL, marked EXAMPLE) are in `docs/examples/`, rebuilt with
`cd server-node && npx tsx ../tools/make-doc-examples.mjs`.

## Formats

| Format | Function | Fonts | Text selectable | Notes |
|---|---|---|---|---|
| Word (.docx) | `toDocx(blocks, meta)` | **not embedded**; names Khmer OS Siemreap (body) / Khmer OS Muol Light (headings), Times New Roman (Latin) | yes (editable) | Real styles, bullet list, tables, `PAGE` field "ទំព័រ N" in the footer. Stored zip, ~20–40 KB. |
| Word in the owner's template | `applyTemplate(templateDocx, blocks, meta)` | the template's own (not embedded) | yes (editable) | See "Custom Word templates" below. DEFLATE zip, a few KB + the template's images. |
| PDF (real file) | `toPdf(blocks, meta): Promise<Uint8Array>` | **Kantumruy Pro Regular + Bold embedded whole** (SIL OFL) | yes, correct Khmer | Shaped by HarfBuzz; see "PDF" below. ~95 KB for 2 pages (the fonts are ~90 KB of that), ~300 KB for 600 transcript lines. |
| PDF by printing | `toHtml(...)` + the browser's print dialog | web font (data URL) or device fonts | yes | Kept as an alternative; page numbers need CSS margin boxes (Chromium/Firefox, not Safari). |
| HTML | `toHtml(blocks, meta)` | `fontUrl` / `fontBoldUrl` optional | yes | In-app preview. |
| Plain text | `toPlainText(blocks)` | — | — | No zero-width spaces. |

Builders:
- `buildBlocks(doc, opts, env)` — one saved document. Kinds: meeting / conversation / media / audio
  follow the template (transcript, minutes, actions…); camera and text print **original** and
  **translation**; assistant prints **question** and **answer**, the answer labelled as written by
  AI (`body` = `assistantBody(q, a)`, separated by a line `---`); moments prints the bookmarked
  lines with the user's notes; note and report print their `body` (lines starting `- ` become
  bullets). Speaker names: `doc.speakers[line.speakerId]`, else the typed `line.speaker`, else
  "អ្នកនិយាយ 2" (the recogniser's number) — never a guessed identity. Custom template section
  `'speakers'` = statements grouped by speaker.
- `buildBriefingBlocks(briefing, BRIEFING_LABELS_KM | _EN, env)` — daily / weekly / monthly /
  selection: period (the `to` bound is exclusive), meetings table, decisions, agreements, action
  items table (task, owner, deadline, source — "មិនបានបញ្ជាក់" when not stated), upcoming
  deadlines (written deadline + the date it was read as), unresolved, follow-up. **Every item names
  its meeting and date.** The optional AI summary has its own heading and an "written by AI"
  note with the provider.
- `buildMultiMeetingBlocks(docs, { labels, report, title?, sections?, env })` — each meeting
  (oldest first) with its details and minutes sections, then the decisions, agreements, actions,
  unresolved and follow-ups of all of them with their sources. Recommendations are left out by
  default.

## PDF

Approach chosen: **HarfBuzz (WebAssembly) + our own small PDF writer** (`shaper.ts`, `ttf.ts`,
`pdf.ts`).

- Shaping: `harfbuzz.wasm` from the `harfbuzzjs` npm package (MIT; HarfBuzz "Old MIT"), called
  through our own ~100-line binding. The package's JavaScript wrapper is not used: it needs a
  top-level `await`, `import.meta.url` and Node's `module`, which Metro cannot bundle for the web.
  The .wasm needs only five trivial imports.
- Font: embedded whole as TrueType (`CIDFontType2`, `Identity-H`, `CIDToGIDMap /Identity`,
  `FontFile2`, Flate-compressed), with a `/W` width array for the glyphs used.
- Positions: each glyph's HarfBuzz advance and x/y offset (GPOS mark positioning) is written with
  `TJ` adjustments and text rise.
- Text: every line is a marked-content span with `/ActualText` (the line's Unicode, logical order,
  no zero-width spaces), plus a `ToUnicode` CMap for glyphs that map 1:1 as a fallback.
- Layout: A4, margins 25 mm (30 mm left), 12 pt body / line height 1.75, headings bold 12 pt,
  title 14 pt, bullets, ruled tables (header row repeated after a page break, a header never left
  alone at the foot of a page, rows kept whole unless taller than a page), transcript lines with a
  20 mm time column, original lines in grey (Latin ones slanted), the disclaimer above a rule,
  "ទំព័រ N" centred in the footer, optional running header (`PdfMeta.runningHeader`).
- Line breaking at spaces and at the word boundaries of `breakKhmer`; a word longer than the line
  is cut between clusters. Justification: Khmer lines share the slack between clusters
  (like Word "Thai distributed" / CSS `inter-character`), Latin lines between spaces; the last
  line of a paragraph is not stretched.

Why not the alternatives (evidence, 2026-12-04):
- **pdf-lib 1.17.1 + @pdf-lib/fontkit 1.1.1**: shaping Khmer crashed (`regeneratorRuntime is not
  defined` in fontkit's syllable state machine). With a regenerator polyfill it drew the glyphs in
  the right visual order but pdf-lib's `encodeText` uses only `layout().glyphs` and drops
  `positions`, so GPOS mark offsets are lost (e.g. ័ over ព sits further left than in our output
  at the same size), and text extraction returned the glyphs in visual order
  (`្រស្តី េកីត ែខ្មរ` instead of `ស្ត្រី កើត ខ្មែរ`) in both poppler and PDFium.
- **Rasterised pages** (HTML → canvas): text would not be selectable or searchable, files larger.
  Not needed.

How the browser gets the files (no CDN): `pdfAssets.ts` — `loadPdfResources(appBase)` fetches
`<appBase>/vendor/harfbuzz.wasm` (the build must copy
`app/node_modules/harfbuzzjs/dist/harfbuzz.wasm` there, like the Speech SDK) and the two
Kantumruy Pro .ttf files the app already ships (Metro assets, via expo-asset). Register once with
`setPdfResourceLoader(() => loadPdfResources(base))`, or pass `PdfMeta.resources`. Download on
first PDF: 444 KB wasm + ~190 KB fonts, then cached by the browser.

## Custom Word templates

`applyTemplate(templateDocx, blocks, meta)` — the owner imports an official .docx (letterhead,
logo, header/footer, fonts, margins, styles).

- **Placeholder**: put a paragraph containing `{{KHMER_LIVE_CONTENT}}` where the generated
  document should go (Word may split it into several runs; it is found anyway). That paragraph is
  replaced. If it carries a section break, the break stays and only the marker is removed.
  Without the marker, the content is added after the template's own text, before the final
  section properties.
- **Kept byte for byte**: every other part — headers and footers with their images and
  relationships, theme, fonts, settings, document properties, page setup (`sectPr`).
- **Edited, never rebuilt**: `document.xml` (the content), `styles.xml` (styles our content needs
  are **added**; existing styles are never changed), `numbering.xml` (one bullet list added; the
  part is created if missing). A .dotx is saved as a normal document.
- **Styles**: the template's own Title, heading 1, Body Text, List Bullet, Table Grid, Normal are
  used when present (so its fonts and colours apply). Missing ones (Letterhead, Note, Transcript
  Line, Disclaimer, …) are merged in; if an id is taken by a different style ours gets `KL…`.
  Added styles carry our 1.15 line spacing. Tables take the width of the template's text area.
- **Not added with a template**: our "ទំព័រ N" footer (the template's footer is kept) and, if the
  app passes no `header`, no letterhead line. Do not pass `header` when the template has its own
  letterhead.
- **Refused with a message**: Strict Open XML, macro-enabled (.docm/.dotm), ZIP64, encrypted.
  The marker is looked for in the body only (not in headers, footers or text boxes). A marker
  inside a table cell works, but the generated tables are then nested and sized for the page.
- Reading compressed templates uses `DecompressionStream('deflate-raw')` (Chromium 103+,
  Firefox 113+, Safari 16.4+, Node 21+); output is written with `CompressionStream` when present,
  else stored.

## Font embedding per format

- **PDF (toPdf)**: Kantumruy Pro embedded (OFL permits embedding). Looks the same everywhere.
  Headings are Kantumruy Pro Bold, not Khmer OS Muol Light (Muol is not shipped with the app and
  its licence for embedding was not checked).
- **Word**: no font embedded. The reader's device needs Khmer OS Siemreap / Muol Light, otherwise
  Word, Google Docs or LibreOffice substitute another Khmer font: the text stays correct, the look
  changes. With a template: whatever fonts the template names.
- **HTML / print-PDF**: Kantumruy Pro when `fontUrl` is passed, else device fonts.

## What was verified, and how (2026-12-04)

Automated (vitest, `cd app && npx vitest run src/docs`): 107 tests in src/docs, including the real
tools below when they are installed (each such test is skipped otherwise).

Real tools run on this machine (Linux, no Khmer fonts installed):
- PDF: `pdfinfo` (A4, 2 pages, title), `pdffonts` (both fonts embedded, CID TrueType, Identity-H,
  ToUnicode), `pdftotext` returns the Khmer text in logical order; pages rendered with **poppler**
  (`pdftoppm`) and **PDFium** (Chrome's PDF engine, via pypdfium2) and LOOKED AT at 200–400 dpi:
  coeng subscripts, pre-base vowels, split vowels and marks are correct and match the
  Chromium-printed HTML version; PDFium's text extraction is also correct.
- PDF in a browser: the same `toPdf` code bundled and run inside headless Chromium 158
  (WebAssembly + CompressionStream) produced a valid PDF with identical shaping. Its line breaks
  differ slightly from Node's because `breakKhmer` uses the platform's `Intl.Segmenter`
  dictionary (Chromium's ICU split "បកប្រែ" where Node's did not).
- Word / template: `python-docx` opens the results (margins, header text and image, footer,
  styles); the ISO 29500 validator (`validate.py` of the docx skill) passes for `minutes.docx`,
  `briefing-weekly.docx`, `example-template.docx`, `minutes-in-template.docx`; LibreOffice
  (`soffice --headless --convert-to pdf`) converts them; `xmllint` passes every XML part;
  `unzip -t` accepts the DEFLATE output.
- `minutes-in-template-page1.png` is a LibreOffice preview made with the Khmer OS font names
  replaced by Kantumruy Pro (this machine has no Khmer OS fonts; without a Khmer font LibreOffice
  draws unshaped Khmer). The .docx itself is unchanged.

**Not verified**: Microsoft Word (Windows/Mac), Google Docs, Apple Pages; any phone (iPhone
Safari, Android Chrome) — neither the PDF download nor the template import; the Metro web bundle
of `pdfAssets.ts` (needs the build step that copies `harfbuzz.wasm` to `vendor/`); Khmer OS
fonts; Adobe Acrobat (ActualText is standard PDF and worked in poppler and PDFium; not tried in
Acrobat or pdf.js); real owner templates (only the synthetic one in `templateFixture.ts`).

## Limitations

- The PDF uses Kantumruy Pro only (no Khmer OS look); the full fonts are embedded (no subsetting:
  +~90 KB per file, simpler and robust).
- Bold only, no real italic: Latin original lines are slanted geometrically; Khmer is never
  slanted.
- No hyphenation; a single word longer than a line is cut between clusters.
- Line breaks follow the device's `Intl.Segmenter`; without it, Khmer breaks only at spaces.
- No widow/orphan control beyond keeping headings with what follows and transcript lines whole.
- Template: see "Refused" and "Not added" above.
