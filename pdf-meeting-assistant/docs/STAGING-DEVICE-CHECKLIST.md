# ChandyDocument v3.2 — physical-device test checklist (staging only)

Use **https://staging.chandyhack.com** (never the live site) and **synthetic documents only**: self-made test letters,
or printed copies of the synthetic files in the repository's `tests/fixtures/`. No real official document is used on
staging.

Mark each line ✅ (as expected), ❌ (not as expected — note what happened) or — (not possible on this device).
For every ❌ write: device, browser and version, what you did, what you saw. A screenshot is welcome **if it shows only
synthetic content**.

Devices: **T** = Android tablet with stylus · **P** = iPad · **I** = iPhone · **W** = Windows/ChromeOS computer (optional).

Time: about 2½ hours in total, in 7 short sessions. Sessions 1–2 first; the rest in any order.

---

## Session 1 — install and sign in (15 min)

| # | Step | Expected | T | P | I | W |
|---|---|---|---|---|---|---|
| 1.1 | Open the staging address in Chrome (T, W) / Safari (P, I) | sign-in screen in Khmer; padlock in the address bar | | | | |
| 1.2 | Add to Home Screen / Install | opens full-screen with the ChandyDocument icon | | | | |
| 1.3 | Sign in with the **staging** password | home screen; the live site's library is **not** visible (separate copy) | | | | |
| 1.4 | ⚙ → *Check the server* | PHP ≥ 8.2, SQLite ✓, *Ready for sync ✓*, *PHP JIT ✓ off* | | — | — | |
| 1.5 | Wrong password once, then the right one | after signing in, a warning names 1 wrong attempt | | | | |
| 1.6 | ⚙ → *Access history* | lists this device with browser name; the wrong attempt is marked | | | | |

## Session 2 — library, OCR, reading (30 min)

| # | Step | Expected | T | P | I | W |
|---|---|---|---|---|---|---|
| 2.1 | Turn on *Save on this device*; import 3 synthetic PDFs | saved indicator turns to "saved" | | | | |
| 2.2 | Scan a printed synthetic page with the camera (⚙ OCR on) | Khmer + English text found by library search; **note seconds per page**: ___ | | | | |
| 2.3 | Import a phone photo of a synthetic letter | text found by search after OCR | | | | |
| 2.4 | Turn airplane mode on; reopen a saved document | opens offline | | | | |
| 2.5 | Stylus: circle a paragraph; draw; palm on the screen | selection is precise; no stray marks from the palm | | | — | — |
| 2.6 | Device warmth after 10 pages of OCR | note: cool / warm / hot | | | | |

## Session 3 — real AI on staging (20 min, uses the US$1/day staging budget)

| # | Step | Expected | T | P | I | W |
|---|---|---|---|---|---|---|
| 3.1 | Circle a paragraph → explanation | Khmer answer appears while it is written; cost shows in ⚙ usage | | | | |
| 3.2 | Compare two paragraphs | the six-section comparison | | | | |
| 3.3 | Ask AI a question about the open document | answer with references that open the right page | | | | |
| 3.4 | Knowledge Centre: a question answered by one of the imported letters | citations open the right document and page | | | | |
| 3.5 | Knowledge Centre: a question **not** answered by any document | says it is not found (no invented answer) | | | | |
| 3.6 | Import a synthetic meeting invitation → *Read schedule* | date, time, place, dress code proposed; nothing saved before you confirm | | | | |
| 3.7 | ⚙ usage line after this session | well below US$1.00; note the figure: ___ | | | | |

## Session 4 — work: projects, notes, tasks, calendar, writing (30 min)

| # | Step | Expected | T | P | I | W |
|---|---|---|---|---|---|---|
| 4.1 | Create a project; add 2 documents, a task due tomorrow, a decision | all shown on the project page | | | | |
| 4.2 | *Ask AI about this project* | the answer uses only that project's documents | | | | |
| 4.3 | Notes on a document page; close and reopen | notes kept | | | | |
| 4.4 | Calendar: meeting in 70 min with 40 min travel | "Leave by" shown; "time to leave" reminder while the app is open | | | | |
| 4.5 | ⚙ Calendar → holidays: paste the synthetic list from the test guide | days marked; a meeting on one gets a warning | | | | |
| 4.6 | Writing: new letter, header/footer/logo → Word export | file opens in **Microsoft Word** with header, footer, page numbers, logo | | | | |
| 4.7 | Writing → Print → Save as PDF | Khmer correct; on Safari no margin header/footer (known limit) | | | | |
| 4.8 | Writing → *Read aloud* (⚙ shows the Khmer voice first) | reads in Khmer, or the app says there is no Khmer voice — note which: ___ | | | | |

## Session 5 — recording (15 min; staging has recording switched on, synthetic conversation only)

| # | Step | Expected | T | P | I | W |
|---|---|---|---|---|---|---|
| 5.1 | Start a recording | the browser asks for the microphone **first**; a red bar is visible on every screen | | | | |
| 5.2 | Speak 2 minutes (two people, synthetic topic); add 2 marks with notes | recording continues during marks | | | | |
| 5.3 | Stop; play from a mark; search the mark note | plays from the mark; search finds it | | | | |
| 5.4 | Lock the screen during a recording (phone) | note what happens: ___ (some phones stop the microphone) | | | | |

## Session 6 — cross-device sync and recovery (30 min)

| # | Step | Expected | T | P | I | W |
|---|---|---|---|---|---|---|
| 6.1 | T: ⚙ → *Turn on sync*; write the recovery code on **paper** | sync chip shows "synced" | ✳ | | | |
| 6.2 | P: ⚙ → *Join with code* | documents, notes, projects, tasks, calendar, drafts, holidays appear | | ✳ | | |
| 6.3 | I: join the same way | same data | | | ✳ | |
| 6.4 | Airplane mode on T and P; edit the same note differently on both; then online | both edits kept or the conflict is listed — nothing lost | | | | |
| 6.5 | P: delete a document → bin | it moves to the bin on T as well; restore works | | | | |
| 6.6 | A spare browser (or private window on W): join using **only** the paper recovery code | everything restores; ⚙ → *Check backup / recovery code* passes | | | | |
| 6.7 | T: remove the iPad from the device list | iPad stops syncing and keeps its copy | | | | |
| 6.8 | ⚙ *Check the server* afterwards; cPanel → Disk usage of the staging folder | note the sync storage size: ___ MB | | — | — | |

## Session 7 — backups, updates, security (20 min)

| # | Step | Expected | T | P | I | W |
|---|---|---|---|---|---|---|
| 7.1 | ⚙ → *Backup* | file saved; "checked: N documents" shown | | | | |
| 7.2 | ⚙ → *Check backup file* with the password | passes; with a wrong password it is refused | | | | |
| 7.3 | ⚙ → *Automatic backup: Daily* | W: choose a folder → a backup appears there by itself. T/P/I: a reminder bar on the home screen the next day (never over a document) | | | | |
| 7.4 | W: Edge/Chrome installed app → right-click a PDF → *Open with ChandyDocument* | opens in the existing window | — | — | — | |
| 7.5 | (developer re-uploads a small change) open the app while reading | "new version ready" offered; no forced reload | | | | |
| 7.6 | Wrong password 5× on I | lockout message with minutes | | | | |
| 7.7 | ⚙ → *Sign out all other devices* on T | the others are signed out; T stays signed in | | | | |
| 7.8 | iPhone: reminders with the app closed | none (iOS limit — the app says so); with the app open they appear | | | — | |

---

## After the test

- Send the filled checklist (no document content) to the developer.
- Optional: keep staging for future updates, or set `sync_enabled => false` and `allow_recording => false` between tests.
- Production stays untouched until you approve the deployment separately.
