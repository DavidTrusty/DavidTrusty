# ChandyDocument v2.0 — checklist on the real devices

Everything below was tested automatically with **emulated** devices (Chromium, WebKit and Firefox engines
with tablet / phone sizes) and a **simulated** AI. Nothing was tested on a physical tablet or phone, with the
real Claude API, or on chandyhack.com. This list is what remains for you — on a **test copy** of the site
first, with synthetic or non-confidential letters only.

Tick each line; write what you saw if something is different.

## A. Name and installation
- [ ] The sign-in screen shows the ChandyDocument logo, the name and the Khmer tagline; the password works.
- [ ] Android: the installed icon shows the new logo (remove and add it again if it still shows the old one).
- [ ] iPhone/iPad: "Add to Home Screen" shows the new icon; the start screen shows the new splash.
- [ ] ⚙ shows **ChandyDocument · កំណែកម្មវិធី v2.0.0**; saved documents, notes and conversations are all there.

## B. Calendar
- [ ] Home shows "today" and "upcoming"; the left rail (tablet) or bottom bar (phone) reaches every section.
- [ ] Add a meeting with a time, place and a reminder 15 minutes before; it appears in month, week, day and upcoming.
- [ ] Two meetings at the same time show the clash warning.
- [ ] Edit, cancel (stays visible, crossed out), restore, delete (asks first).
- [ ] Repeat weekly: it shows on the following weeks.
- [ ] Lock and sign in again: everything is still there. Close the app completely and reopen: still there.
- [ ] New meeting: the reminders "1 day before", "1 hour" and "30 minutes" are already ticked; add a custom
      one ("2 days before at 17:00") and "the evening before 19:00"; all are shown in the meeting.
- [ ] Calendar menu → default reminders: change them; the next new meeting uses the new ones.
- [ ] Calendar menu → "how reminders work": the section for this device is marked; allow notifications there.
- [ ] With the app open, the reminder appears at the right time (banner; system notification if allowed).
      With the app closed: on iPhone nothing (expected); on Android perhaps, if it was used recently.
      When reopened, a missed reminder is shown marked "late".
- [ ] Export one meeting and "export all" (.ics) and open the file: it is added to the phone's own calendar
      at the right time (Cambodia time).
- [ ] ⚙ → Backup, then restore on a second device (or after resetting the browser): the meetings come back.

## C. Reading a letter into the calendar (real API — on the test copy)
Use synthetic letters (`tests/fixtures/schedule/`) or letters you are allowed to send to Anthropic.
- [ ] Home → ស្កេនកាលវិភាគ → camera: a table-style invitation (កម្មវត្ថុ / កាលបរិច្ឆេទ / ទីកន្លែង …) — date,
      time (ព្រឹក / រសៀល), place and room are right.
- [ ] A letter-style invitation with "សូមឆ្លើយតបមុន…" — the reply-by date and contact are found; the
      reply-by reminder can be added.
- [ ] A workshop / programme with several sessions — each session is a separate card.
- [ ] A postponement letter for a meeting already in the calendar — it proposes to move that meeting; after
      confirming, the old date is gone and the new one is there (history shows the change).
- [ ] A cancellation letter — the meeting is marked cancelled, not deleted.
- [ ] The same letter read twice — the second time it says "already in the calendar".
- [ ] A letter with no date (or a report) — nothing is added without your input; empty fields stay empty.
- [ ] A letter whose meeting is on the same day as the letter: the date is highlighted "please check".
- [ ] The issue date, reference dates and the reply-by date never appear as the meeting date.
- [ ] Dress code ("សម្លៀកបំពាក់ ៖ …") appears in its own field.
- [ ] An unusual layout (e-mail printout, numbered memo, English letter): meetings are still found.
- [ ] "Show in document" jumps to the page; the meeting in the calendar opens the original letter.
- [ ] Note the time each letter took and send it to me; ⚙ → AI usage shows the cost.

## D. Share to ChandyDocument (Android only)
- [ ] From Telegram or Files: share a PDF → ChandyDocument is in the list → the file opens in the app, and it
      asks whether to read the schedule. Saying "just open it" sends nothing.

## E. Nothing else changed
- [ ] Circle a passage with the pen: the Khmer answer arrives as before.
- [ ] Note pen, Compare, Ask AI, handwriting, notes export, scanner — as in v1.9.
- [ ] Dark theme: calendar and home readable.

## F. Hosting
- [ ] ⚙ → ពិនិត្យម៉ាស៊ីនមេ → send me the result, and the cPanel figures in docs/HOSTING-CHECK.md.
