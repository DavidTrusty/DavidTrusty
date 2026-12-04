# ChandyDocument — the remaining features, one by one (v3.2)

Everything that could be built and tested without an outside service or your approval is built. This page explains
the **13 features that are not implemented** and the **2 that are partly implemented**, so each can be decided on its
own. Nothing here has been switched on, bought or registered.

Prices are list prices seen by the developer at the time of writing (December 2026) and **must be re-checked on the
provider's own pricing page before any decision**. "Free alternative" means something that works without paying and
without sending documents to another company, where one exists.

---

## A. The 2 partly implemented features

### A1. Word in-place editing

| | |
|---|---|
| **Purpose** | open an existing `.docx` (e.g. a ministry template) and change its wording while its tables, images, numbering, headers and styles stay exactly as they were |
| **What works today** | the text of any Word file can be read, searched, asked about and copied into a draft; drafts export to a new `.docx` with font, spacing, header, footer, page numbers and logo |
| **What is missing** | editing *inside* the original file |
| **Best practical approach (no cost, no new library)** | the app already ships **JSZip** (MIT, self-hosted, used today to preview Word files). A `.docx` is a ZIP of XML parts. The in-place editor would: (1) unzip on the device; (2) list the document's paragraphs (body text, table cells) from `word/document.xml`; (3) let the user edit a paragraph's text; (4) write the new text into that paragraph's existing runs, keeping the first run's formatting and leaving every other XML part **byte-for-byte unchanged** (tables, images, numbering, headers, footers, styles); (5) zip again and save as a new version (the original is kept). Nothing is sent anywhere. |
| **Known limits of that approach** | formatting that changes in the middle of an edited paragraph (one bold word) is simplified to the paragraph's first formatting; tracked changes and comments in the original are kept but not edited; equations/SmartArt are left untouched and not editable. Fidelity must be checked by opening the result in Microsoft Word. |
| **Cost** | US$0 |
| **Credentials** | none |
| **Free alternative** | this *is* the free route; the paid alternative (a commercial Word-editing SDK) is not needed |
| **Effort / approval** | about 2–3 days of development and tests; it adds no third-party code (JSZip is already shipped), so it can proceed on your go-ahead without a new-library decision |

### A2. Read aloud

| | |
|---|---|
| **Purpose** | have AI answers, Knowledge Centre answers and drafts read aloud |
| **What works today (v3.2)** | one shared reader for the Knowledge Centre, Ask AI answers and Writing drafts; long texts read sentence by sentence; stop at any time; ⚙ Settings shows which Khmer and English voices the device has, with a *Test* button. Only voices that run **on the device** are used — nothing is sent to a speech company. Tested with a stand-in voice (`e2e-speak` 6/6). |
| **What is missing** | a check on a real device with a real Khmer voice |
| **Best practical approach** | on the Android tablet: ⚙ → *Read-aloud voice* → *Test*. If it says "Khmer: none", open Android Settings → *Text-to-speech* → the installed engine (e.g. Speech Services by Google) → *Install voice data* and look for Khmer. If the engine offers it, install it and test again. Apple (iPad/iPhone) and Windows do not list a Khmer voice at the time of writing — to be confirmed on the devices; on those the app says plainly that there is no Khmer voice instead of reading Khmer with an English voice. |
| **Cost** | US$0 |
| **Credentials** | none |
| **Free alternative** | on-device voices are the free alternative. A cloud voice service (paid per character) would send the text to that company and is **not** recommended for official documents. |

---

## B. The 13 features that are not implemented

### 1. PDF tools (merge, split, rotate, stamps, visual signature)
- **Purpose:** combine PDFs, take pages out, rotate scanned pages, add a "Received" stamp, place a picture of a signature.
- **Why not yet:** needs a PDF-writing library (pdf-lib, MIT licence, ~0.5 MB, would be self-hosted like PDF.js) — your decision on adding third-party code.
- **Cost:** US$0. **Credentials:** none.
- **Free alternative:** pdf-lib itself is free and runs on the device. A *visual* signature is only a picture; a **cryptographic digital signature** would need a certificate from an authority (paid) and is a different feature.

### 2. AI PowerPoint (slides from a document)
- **Purpose:** turn a report or minutes into a short slide deck.
- **Why not yet:** needs a presentation-file writer (e.g. PptxGenJS, MIT) and approved slide templates.
- **Cost:** library US$0; each generation is one normal AI request (≈ US$0.01–0.05). **Credentials:** none new.
- **Free alternative:** export the AI outline to Word and paste into PowerPoint by hand (works today).

### 3. Khmer speech-to-text (meeting transcription)
- **Purpose:** turn a meeting recording into text.
- **Why not yet:** the AI model used by the app does not accept audio; a speech service is needed, and sending meeting audio to a company is your decision. It must not interfere with live.chandyhack.com.
- **Cost:** per minute of audio with a cloud speech service (typically around US$0.01–0.03 per minute; to be priced for Khmer specifically). **Credentials:** that company's API key.
- **Free alternative:** on-device open-source models (e.g. Whisper-family) exist, but Khmer accuracy on a tablet is low and slow; not recommended for official minutes. Today: record on the device with time marks, then type key points (works now).

### 4. Speaker separation ("who said what")
- **Purpose:** label each part of a transcript by speaker.
- **Why not yet:** depends on #3 (provided by the same speech services).
- **Cost:** included in or added to #3's per-minute price. **Credentials:** as #3.
- **Free alternative:** the recording's time marks with a note ("H.E. Minister — budget") — works now.

### 5. Live translation
- **Purpose:** live Khmer ↔ English captions during a meeting.
- **Why not yet:** needs #3 plus continuous AI translation; separate design so it never touches live.chandyhack.com.
- **Cost:** speech per minute + AI per request; continuous use adds up (estimate before deciding). **Credentials:** speech API key.
- **Free alternative:** translate a pasted or typed passage with *Translate* in Writing (works now, one AI request).

### 6. Questions by voice
- **Purpose:** speak a question instead of typing.
- **Why not yet:** the browser's speech recognition sends the audio to the browser vendor (Google / Apple); that is your decision.
- **Cost:** US$0. **Credentials:** none.
- **Free alternative:** the handwriting pad (write the question with the stylus — works now, recognised on the device where supported), or the keyboard's own dictation (also vendor-processed).

### 7. OneDrive import
- **Purpose:** pick a file from OneDrive.
- **Why not yet:** needs an app registration with Microsoft; documents pass through Microsoft's picker.
- **Cost:** US$0. **Credentials:** Microsoft Entra app (client ID).
- **Free alternative:** download from OneDrive and import the file (works now); Google Drive import is built (off until keys are set).

### 8. Dropbox import
- **Purpose:** pick a file from Dropbox.
- **Why not yet:** Dropbox app registration.
- **Cost:** US$0. **Credentials:** Dropbox app key.
- **Free alternative:** download and import (works now).

### 9. Telegram reminders
- **Purpose:** meeting reminders as Telegram messages.
- **Why not yet:** reminder text (meeting titles, places) would be readable by Telegram.
- **Cost:** US$0. **Credentials:** a Telegram bot token (from @BotFather) and a cPanel cron job.
- **Free alternative:** reminders inside the app (work now while the app is open) and `.ics` export to the phone's own calendar, whose reminders work when the app is closed.

### 10. Gmail / Outlook mail integration
- **Purpose:** turn an email or attachment into a library document; send a draft by email.
- **Why not yet:** mail content leaves to Google / Microsoft APIs; Gmail's restricted scopes need Google's security review.
- **Cost:** US$0 for registration; Google's security assessment for restricted scopes can cost money if required. **Credentials:** OAuth apps with Google and/or Microsoft.
- **Free alternative:** share or "Open with" an attachment into the app (Android share target and Windows file handler are built), and save drafts as Word to attach by hand.

### 11. Google / Outlook calendar sync
- **Purpose:** two-way calendar with Google or Outlook.
- **Why not yet:** confidential meeting details would be stored by those companies; OAuth apps needed.
- **Cost:** US$0. **Credentials:** OAuth apps.
- **Free alternative:** `.ics` export / import (works now, one way at a time).

### 12. Reminders when the app is closed (Web Push)
- **Purpose:** phone notifications even when the app is not open.
- **Why not yet:** needs push keys and a scheduled job on the hosting; notification timing passes through Apple / Google push services (the content can be encrypted).
- **Cost:** US$0. **Credentials:** a VAPID key pair generated on the server; a cPanel cron job (to be confirmed on the plan). iPhone/iPad need iOS 16.4+ with the app installed to the home screen.
- **Free alternative:** `.ics` export so the phone's own calendar reminds you (works now).

### 13. Native store apps (iOS / Android / Windows)
- **Purpose:** apps in the App Store / Play Store / Microsoft Store.
- **Why not yet:** developer accounts, code signing and store review.
- **Cost:** Apple US$99 per year; Google Play US$25 once; Microsoft Store individual account (small one-time fee or free — check). **Credentials:** developer accounts.
- **Free alternative:** the installed web app (Add to Home Screen) — already offline-capable, with file handling and shortcuts on Windows.

---

## C. Security requirements that were "partly" done

| Requirement | v3.2 status |
|---|---|
| Automatic encrypted backups | **Done as far as browsers allow.** Off by default; daily or weekly. On Chrome/Edge computers: fully automatic into a folder you choose once, each backup checked, newest 3/7/14 kept. On Android, iPad and iPhone a web app cannot save files on its own: a reminder bar with one button appears on the home screen (never over a document). With sync on, the server also holds an encrypted copy. Tested `e2e-autobackup` 9/9. |
| Retention controls | **Done.** Bin auto-empty after 30 / 90 days (off by default, asks first, only for items covered by a newer checked backup); automatic backups kept 3/7/14; server usage logs (metadata only) kept `usage_log_months` (24); security log capped at 400 events. Documents themselves never expire automatically — by design. |
