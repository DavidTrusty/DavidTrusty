# Synthetic news feeds (TEST-ONLY)

Invented stories in the shape of real RSS 2.0, Atom and RSS 1.0 feeds, served by `tests/mock-anthropic.mjs`
at `/feeds/<name>.xml?now=<unix time>`. Every headline is fictional and marked "[TEST]" in the feed title; none
of it is real news. `{{RFC:-2h}}` / `{{ISO:-2h}}` are replaced with a date relative to `now`.
`<name>.2.xml`, when present, is served instead for `&set=2` (a later check of the same feed: breaking news).

## Pictures (v3.4.1)

`img/*.jpg` are plain coloured shapes labelled "SYNTHETIC TEST PICTURE – NOT A REAL EVENT", drawn with GD for the
tests. `wire1.xml` attaches them with `media:content` and `media:thumbnail`, plus an `enclosure` that points to a
missing file (the story falls back to a labelled illustration). `{{IMG}}` is replaced by the mock server's own
`/img` address. `tests/news-images.php` builds its own hostile pictures at run time (SVG, HTML pretending to be a
JPEG, a 1×1 tracker, a pixel bomb header, oversized files, redirect chains).
