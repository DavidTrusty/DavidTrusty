# Proposal: connecting Khmer Live with the PDF Meeting Assistant

**Status: proposal only.** Nothing in the PDF Meeting Assistant was read, changed or connected. Its code, database and hosting were not touched, and Khmer Live works without it. Every option below needs the owner's decision first, and most also need a small change on the PDF Meeting Assistant side that its owner would make.

## Why connect them
Khmer Live produces meeting transcripts and minutes in Khmer: decisions, actions, owners and deadlines, with "not stated" wherever the transcript says nothing. The PDF Meeting Assistant works on meeting documents (PDF). Joining them would let a meeting's agenda/papers and its Khmer minutes live together.

## Options (from least to most coupling)

### A. Manual hand-over — available today, no change anywhere
Khmer Live exports Word (.docx), real PDF and TXT (Document → Export). The user uploads the file to the PDF Meeting Assistant like any other document. **Since 3.1** the document screen has a **Send to PDF Meeting Assistant** button: it makes the PDF and opens the phone's share sheet, so the user picks the app or saves the file. It asks first for confidential documents. Nothing is sent automatically.
- Risk: none. Effort: none.
- Limit: manual, and the two apps do not know about each other.

### B. "Open in PDF Meeting Assistant" share target — small change on its side only
If the PDF Meeting Assistant accepts files through the Android/iOS share sheet (Web Share Target in its manifest), Khmer Live's existing **Share** button already offers it on the phone.
- Khmer Live change: none.
- PDF Meeting Assistant change: add a `share_target` to its web manifest, if it doesn't already have one.
- Data stays on the phone until the user shares it.

### C. Signed one-time hand-off link — small change on both sides
1. In Khmer Live the user presses "Send to PDF Meeting Assistant".
2. The phone encrypts the export with a one-time random key and uploads the ciphertext to Khmer Live's own server (`api/handoff.php`, new). It is kept for at most 10 minutes and deleted after the first download.
3. The phone opens `https://<pdf-assistant>/import#<id>.<key>`. The key is in the URL fragment, so it never reaches either server's logs.
4. The PDF Meeting Assistant page downloads the ciphertext, decrypts it in the browser and imports it into its own storage.
- No shared database, no shared cookies, no shared login. The two apps stay separate origins.
- Confidential documents: refused unless the user approves each one (the same rule as sync).
- Needs: one new PHP endpoint in Khmer Live, plus a small import page in the PDF Meeting Assistant.

### D. Server-to-server API — not recommended
One server calls the other with an API key. This would need shared secrets, a stored document on a server, and changes to the PDF Meeting Assistant's database. It also breaks Khmer Live's rule that the server never stores documents in readable form. Not recommended.

## Recommendation
Start with **A** (works now). If the owner wants it smoother, add **B** (no Khmer Live change). Consider **C** only if both owners agree; it keeps each app isolated and every document end-to-end encrypted.

## Things the owner must decide before any of this
- Is the PDF Meeting Assistant allowed to receive confidential meeting minutes at all? Who approves?
- Which side owns the document after the hand-off (retention, deletion)?
- Does the PDF Meeting Assistant run on the same hosting account? (Only matters for C's download URL.)
