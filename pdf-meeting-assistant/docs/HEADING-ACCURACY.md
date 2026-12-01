# Heading detection accuracy — v1.6.0

## Read this first
- All test documents were **written for this project** (fictional content in the style of Cambodian
  ministry documents). **No real ministry document was available**, so these numbers show that the
  detector handles the structures it was built for; they do not prove the same accuracy on your
  father's real documents. Real documents are checked in [DEVICE-CHECKLIST.md](DEVICE-CHECKLIST.md) §F.
- Four of the six documents were used while building the detector, so their 100 % is the expected
  result of tuning, not an independent measurement. The two **held-out** documents were written
  *after* the detector was finished; their **first-run** results are reported unchanged below.
- "Correct" = same heading text and, for PDFs, same page. "Nesting" = for each pair of consecutive
  headings, whether the detector agrees that the second is deeper / same / higher.
- Detection runs locally in the browser. It makes no AI request.

## Results on the final code

| Document | What it contains | Expected | Detected | Correct | False + | Missed | Precision | Recall | Nesting |
|---|---|---|---|---|---|---|---|---|---|
| guideline.pdf (4 p) | ១. / ១.១. / ២.១.១. bold headings, long wrapped heading, numbered list, bullets, table, letterhead, motto, date, running header, page numbers | 17 | 17 | 17 | 0 | 0 | 100 % | 100 % | 100 % |
| report.pdf (4 p) | I. II. / 1. / 1.1. / ក. ខ. គ. / A. B. / unnumbered bold headings, footnote, "IV. … ឆ្នាំ ២០២៧" | 16 | 16 | 16 | 0 | 0 | 100 % | 100 % | 100 % |
| law-long.pdf (219 p) | 125 ជំពូក × 2 ផ្នែក × 5 មាត្រា | 1 626 | 1 626 | 1 626 | 0 | 0 | 100 % | 100 % | 100 % |
| circular.pdf (3 p) — held-out #1 | unstyled numbered headings, numbered paragraphs, reference list, lettered points, "A. Smith" | 10 | 10 | 10 | 0 | 0 | 100 % | 100 % | 100 % |
| prakas.pdf (3 p) — held-out #2 | three-line centred title, ជំពូក / ផ្នែក / ប្រការ, "១- ២- ៣-" and "ក- ខ- គ-" lists, table, "បានឃើញ…" list, "សម្រេច", signature block, "កន្លែងទទួល" | 14 | 14 | 14 | 0 | 0 | 100 % | 100 % | 100 % |
| guideline.docx / report.docx / circular.docx (Word, in the app) | the same three documents as Word files with heading styles | 17 / 16 / 10 | 17 / 16 / 10 | 17 / 16 / 10 | 0 | 0 | 100 % | 100 % | 100 % |
| prakas.docx (Word, in the app) — held-out #2 | as above; headings in a different font (Khmer OS Muol Light), not bold | 14 | 14 | 14 | 0 | 0 | 100 % | 100 % | 100 % |

Speed: the outline of the 219-page law is computed in about 20–50 ms once the pages are indexed
(indexing all 219 pages took 3.4–4.7 s in the emulated tablet browser and runs in the background
while the document is already readable). The contents panel shows 125 rows (chapters) collapsed
out of 1 626 and redraws in under 10 ms.

## First-run results, before any fix (the honest numbers)

| Document | Correct / expected | False + | Missed | Precision | Recall | What went wrong |
|---|---|---|---|---|---|---|
| circular.pdf — held-out #1 | 9 / 10 | 0 | 1 | 100 % | 90 % | "២. គោលការណ៍ណែនាំ" was rejected as a list item because it followed numbered paragraphs |
| prakas.pdf — held-out #2 | 13 / 14 | 2 | 1 | 86.7 % | 92.9 % | only the first line of the three-line title was taken; the first item of a "១- ២- ៣-" list was taken as a heading |
| guideline.docx | 17 / 17 | 3 | 0 | 85.0 % | 100 % | bold table cells |
| report.docx | 16 / 16 | 3 | 0 | 84.2 % | 100 % | bold table cells |
| circular.docx | 10 / 10 | 2 | 0 | 83.3 % | 100 % | table cells |
| prakas.docx — held-out #2 (measured after the two prakas.pdf fixes) | 14 / 14 | 3 | 0 | 82.4 % | 100 % | "រដ្ឋមន្ត្រីក្រសួង…" (issuing authority), "សម្រេច" and the signature title — centred lines in the heading font |

So on unseen documents the first version found 90–100 % of the headings and 82–100 % of what it
listed was a real heading. Every error above led to a general rule (not a list of words):
list items count up directly under each other; table cells are not headings; a title may span
several centred lines; in a document organised in chapters, unnumbered lines before the first
chapter are preamble; an unnumbered heading at the end with no paragraph under it is a signature.
After these rules all documents score 100 % — which, for the held-out ones, is no longer an
independent result. **Expect real documents to behave like the first-run row, not the final row**:
most headings right, an occasional wrong or missing one. That is what the ✎ correction button in
the contents panel is for (rename / hide / change level, saved with the document).

## How a line is judged
Each line gets a score from independent signals; nothing depends on a specific title.

| Signal | Effect |
|---|---|
| Numbering: ១. / 1. · ១.១. / ២.១.១. · I. II. · ក. ខ. / A. B. · ជំពូក / ផ្នែក / មាត្រា / ប្រការ + number | + (more for nested numbers and structural words) |
| Word heading style · bold · different font from the body · larger than the body · underlined | + |
| Extra space above / below · centred · short · no sentence ending | + |
| Sequence (1 → 2 → 3 found) · has a parent / children (២. then ២.១.) · same style as other headings of its family | + |
| Long · ends like a sentence · runs on for several lines · plain body style without number | − |
| Inside a table · list items counting up directly under each other · bullets | − |
| Top/bottom page edge repeated on many pages · page numbers · letterhead and motto block · dates · reference numbers | − / excluded |
| Preamble before the first chapter · signature block at the end | excluded |

Lines above the threshold become headings; a cap keeps the list short for documents with very many
weak candidates ("prefer fewer accurate headings"). Levels come from the numbering depth and the
structure words, not from indentation alone. A PDF's own bookmarks are used instead when the file
has at least three valid ones.

## Scanned documents and unreadable text layers
- A scanned PDF or photo has no text, so nothing can be detected locally. The panel says so and
  offers the existing consent-based AI reading; headings it suggests are checked (short paragraph,
  valid page) and labelled **AI**. Tested with the mock AI only.
- Some PDFs contain Khmer text that cannot be extracted correctly (a LibreOffice export in the tests
  produced such a file). The app detects this, shows the same message and invents no headings.
- Font names such as "…-Bold" are read from the PDF when available. In the test PDFs bold is a
  separate font, so this path is exercised; PDFs that fake bold by drawing text twice are not.

## Known limits
1. Headings that look exactly like body text and have no number cannot be found.
2. A numbered heading written as a full sentence over several lines may be taken for a paragraph.
3. Two-column pages are not supported (reading order across columns).
4. Very long Roman numerals (more than six letters) and Khmer letter numbering with more than one letter are not recognised.
5. Tables of contents printed inside a document ("មាតិកា … ទំព័រ ៥") may add duplicate entries on that page.
6. Word documents are repaginated by the reader, so page numbers in the panel are the app's pages,
   not the printed ones.

## Reproduce
```
node tests/outline-accuracy.mjs            # four PDFs, text extraction + detector, no browser
node tests/heldout-accuracy.mjs --print    # held-out prakas
node tests/e2e-outline.cjs                 # the same documents inside the real app (+ Word, bookmarks, scans)
```
