# Synthetic news feeds (TEST-ONLY)

Invented stories in the shape of real RSS 2.0, Atom and RSS 1.0 feeds, served by `tests/mock-anthropic.mjs`
at `/feeds/<name>.xml?now=<unix time>`. Every headline is fictional and marked "[TEST]" in the feed title; none
of it is real news. `{{RFC:-2h}}` / `{{ISO:-2h}}` are replaced with a date relative to `now`.
`<name>.2.xml`, when present, is served instead for `&set=2` (a later check of the same feed: breaking news).
