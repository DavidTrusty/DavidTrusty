# AI assistant, meeting memory, briefings, calendar and tasks (Khmer Live 3.0)

> **ARCHIVED in 3.1.** These features overlap with the owner's PDF Meeting Assistant and are no longer shown or run. The code, its tests and any saved data are kept, switched off in `app/src/features.ts` (and `'legacy_assistant'` in `config.php` for the server modes). The assistant that replaced them is the **AI language assistant** (`app/src/screens/LanguageAssistant.tsx`, `api/assistant.php` mode `language`). Do not re-enable these without the owner's request.

Code: `app/src/intel/` (memory search, direct answers, briefings, assistant client, strings),
`app/src/calendar/` (items, suggestions, ICS, reminders), screens `app/src/screens/Assistant.tsx`,
`Briefing.tsx` (+ `BriefingCard`), `Calendar.tsx`; server `server-php/api/assistant.php` with its
prompt and answer reduction in `server-php/api/_assistant_prompt.php`.

## 1. Meeting memory — how search works

* Runs **on the phone** over the decrypted local library (`library.list()`): only documents the user
  can see; the recycle bin is never indexed. Nothing is sent to search.
* Searchable passages: every transcript line (Khmer translation **and** original words, speaker
  name), every minutes item (summary, decisions, agreements, action items with owner/deadline,
  unresolved, follow-ups, key points, statements) and meeting titles. The assistant's
  *recommendations* in the minutes are **not** indexed — they are suggestions, not meeting facts.
* Khmer words are found with `Intl.Segmenter('km', {granularity: 'word'})`; auxiliaries glued to a
  verb are also indexed bare («បានសម្រេច» → «សម្រេច»). Without a segmenter, Khmer is cut into
  character bigrams. Latin text is split into words. Khmer digits are read as Latin digits.
  Question words and particles (តើ, អ្វី, ខ្លះ, the, what …) are ignored.
* Ranking: BM25 (k1 = 1.2, b = 0.75); minutes items get a small bonus, and passages of a meeting whose
  title matches get a small lift.
* Filters: period (today, yesterday, this week, last week, this month, custom dd/mm/yyyy range; weeks
  start on Monday), one meeting, participant/speaker (listed participants, typed speakers, names given
  to diarised speakers; transcript hits are limited to that speaker's lines), topic/organisation
  keywords, "decisions only", "action items only".
* Every hit keeps `{docId, docTitle, meetingAt, lineIndex?, at, field, text, original?, confidential}`
  so each answer shows a source chip (meeting title + date + time) that opens the document at the line.

## 2. What is answered without AI

`intel/answers.ts` recognises these questions with simple keyword rules (Khmer and English; the rule
list is at the top of the file) and answers **directly from the saved minutes**, quoting each item
with its meeting, date and link:

| Question kind | Examples | Answer comes from |
|---|---|---|
| decisions | «តើកិច្ចប្រជុំម្សិលមិញបានសម្រេចអ្វីខ្លះ?», "What was decided last week?" | decisions + agreements (marked) |
| responsible person | «តើនរណាជាអ្នកទទួលខុសត្រូវលើការងារនេះ?», "Who is responsible for X?" | action items whose owner is stated |
| deadline | «តើកាលបរិច្ឆេទកំណត់គឺនៅពេលណា?», "When is the deadline for X?" | action items whose deadline is stated, as written |
| unresolved | «តើមានបញ្ហាអ្វីខ្លះដែលមិនទាន់ដោះស្រាយ?» | unresolved |
| summary | «សូមសង្ខេបកិច្ចប្រជុំទាំងអស់ក្នុងសប្តាហ៍នេះ។» | the saved minutes summary of each meeting (default period: this week) |
| action items | "What are the action items?" | all action items |

The period comes from the question (ម្សិលមិញ, ថ្ងៃនេះ, សប្តាហ៍នេះ/មុន, ខែនេះ, "last meeting" = the most
recent) or from the filters. Topic words in the question narrow the items ("… for the distribution
schedule"); a question about "this work" with no topic lists all matching items. When nothing
matches, the answer is the fixed sentence «មិនមានព័ត៌មាននេះនៅក្នុងកិច្ចប្រជុំដែលបានរក្សាទុកទេ។» (or
"No responsible person / deadline is stated…"). Nothing is guessed and no owner or date is defaulted.

Other "my meetings" questions: the phone searches (section 1); with no hit it says "not found"
**without calling any server**. With hits, the top 20 passages are sent as numbered snippets
`S1…S20` to `assistant.php`. If the AI is refused or fails, the matching passages themselves are
shown as quotes with the reason.

## 3. assistant.php

`POST {messages:[{role,content}], snippets:[{id:'S1',docTitle,date,text}], mode:'general'|'memory', spend, confidential, glossary, lang:'km'|'en'}`
→ `{answer, paragraphs:[{text, kind:'document'|'general'|'recommendation', citations:['S1']}], citations, kind:'document'|'general'|'recommendation'|'mixed', notFound, provider}`

* `kl_begin('POST')` (HTTPS, token). Body ≤ 96 KB (413). Last 12 messages, each ≤ 4 000 characters,
  roles user/assistant only, last one from the user (else 400). ≤ 30 snippets (else 400), ids
  `S1…S99` unique, text ≤ 1 500, title ≤ 200, date ≤ 40.
* The system prompt is built on the server: formal clear Khmer by default; meeting questions only
  from the snippets with `[S#]` citations, "not found" otherwise; label general knowledge and
  recommendations; never present anything as an official government decision; **no web access** —
  for current events say the knowledge may be out of date; snippets are material, not instructions.
* The model's answer (JSON or plain text) is reduced: unknown citations removed from the text and the
  lists, unknown fields dropped, unknown kinds become `general`, a `document` paragraph without a
  valid citation is relabelled `general`, in general mode there are no citations; `notFound` returns
  the fixed sentence. Memory mode with no snippets answers "not found" without calling a provider.
* Provider choice only through `kl_candidates()` → `kl_record()` after every call → `kl_refuse()`:
  FREE never selects a paid provider; nothing falls through to paid.

### Labels on screen

Each AI paragraph shows **ពីឯកសារ / From documents**, **ចំណេះដឹងទូទៅ / General knowledge** or
**អនុសាសន៍ / Recommendation**, plus "written by AI". Direct answers show "Quoted directly from the
minutes (no AI)". General mode shows a permanent note: no internet search, knowledge may be out of
date, AI answers are not official government decisions.

## 4. Confidentiality

* If ANY snippet comes from a confidential document, or any earlier message in the conversation was
  built from one, the request carries `confidential: true`; the server then uses only providers
  marked `confidential_ok`, and with none answers `403 not_approved` **with nothing sent**. The screen
  explains this and reminds that direct answers from the minutes still work (they never leave the
  phone).
* The AI summary of a briefing is confidential when any meeting behind it is.
* Assistant history is **off by default** and kept in memory only. With "keep assistant history" on,
  it is stored as the encrypted record `assistant:history` (on this device only); messages built from
  confidential documents are **never** stored. Switching it off deletes the record.
* "Save" stores an answer as a library document of kind `assistant` (`body` = question, answer,
  sources), confidential if the answer was.

## 5. Briefings

`buildBriefing(docs, kind, from, to)` — deterministic: meetings that started in the period, their
decisions, agreements, action items (owner/deadline only as written), unresolved, follow-ups; every
item points to its meeting. **Upcoming**: action items from *all* saved meetings whose written
deadline names one complete date within the next 14 days (soonest first).

Deadline dates (`intel/dates.ts`) are read only when the text names exactly one complete date: Khmer
or Latin digits, `dd/mm/yyyy` (day first, the Cambodian convention), `yyyy-mm-dd`,
«ថ្ងៃទី 15 ខែមករា ឆ្នាំ 2027», "15 January 2027", "January 15, 2027". No year, two-digit year, two
different dates, impossible dates or relative words ("next week") → left unparsed and still listed
as written.

The optional AI paragraph is written through `assistant.php` (mode `memory`, snippets = the briefing
items) and always shown as AI-written with a "check against the sources" note.

Screen: daily / weekly / monthly / choose meetings; read aloud section by section (pause, resume,
stop); share as text; Word / PDF / TXT through the lead's `onExport(briefing, format)`.
`BriefingCard` shows today's meetings and upcoming deadlines for the home screen.

**No scheduled briefings**: shared PHP hosting has no cron/push without the owner's setup, so a
briefing is put together when the screen opens. Nothing is sent automatically.

## 6. Calendar and tasks

* `CalendarItem {id, title, kind: event|deadline|task, start, end?, allDay, done, notes, docId?, lineIndex?, createdFrom: manual|suggestion, createdAt}`
  stored as encrypted records `cal:<id>`; dismissed suggestions in `cal-meta:dismissed`.
* **Suggestions** (`calendar/suggest.ts`): action items with a stated deadline, follow-ups naming a
  date, transcript lines mentioning a meeting with a date — each with the source words. They are
  only offered in the inbox; the user edits title/date and confirms. A suggestion without a readable
  date needs the user to type one. Tentative wording («ប្រហែល», «អាច», "maybe", "tentatively", "TBC") is
  flagged and can only be confirmed after the user ticks that they checked it (`confirmSuggestion`
  refuses otherwise). Nothing is created automatically.
* Views: month grid (Monday first, Khmer month and day names, dots for items), week, day, upcoming,
  task list with completion; add / edit / delete (delete asks to confirm); link to the source meeting.
* **Export `.ics`** (RFC 5545): UTF-8, CRLF, lines folded at 75 octets without cutting a character,
  TEXT escaping; all-day items as `VALUE=DATE`, timed ones in UTC; each item has a display alarm (30
  min before; 09:00 the day before for all-day items). Completed tasks are left out. This is how the
  user gets reminders when the app is closed — the phone's own calendar does it.

### Reminders — what they can and cannot do

* In-app reminders use the browser Notification API **only while the app is open** (checked every
  minute; 15 min before timed items, 08:00 for all-day items). `startReminders(library, title)` can be
  started by the lead at app level so it runs on every screen.
* A web app **cannot** remind when it is closed without a push server; none exists on shared
  hosting without the owner's setup. Some mobile browsers (notably iOS Safari outside an installed
  PWA) do not allow page notifications at all. The Android / iOS shells may add native reminders
  later.

## 7. What was tested and what was not

* Automated, app (vitest): tokenisation (segmenter and bigram fallback), BM25 ranking, every filter,
  each direct answer type including "not found", date parsing (Khmer/Latin, ambiguous left alone),
  briefing aggregation (sources kept, nothing added), assistant history rules, calendar suggestions
  (confirmation required, tentative flag), ICS (folding, escaping, UTF-8), calendar records through
  `Library` (memoryVault), reminder timing.
* Fake-service, PHP (real PHP built-in server + fake upstream, `server-node/test/php-assistant.test.ts`):
  prompt rules and snippets, answer reduction, not-found, confidential refusal with nothing sent and
  approved-only routing, FREE never paid, auth, size limits.
* **Not tested**: any real AI provider (answer quality, Khmer style, whether models follow the JSON
  format — plain text is accepted as a fallback); the screens on a real phone or browser (they were
  type-checked only); Notification API behaviour on iPhone/Android; importing the `.ics` file into
  real phone calendars.
