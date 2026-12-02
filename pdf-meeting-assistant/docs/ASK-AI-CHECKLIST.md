# Ask AI and handwritten questions — physical device checklist (v1.8.0)

Everything in the v1.8 test reports used simulated pens and fingers and a **mock AI with canned
answers**. Two things could not be tested at all and decide whether this feature is useful:

1. **How well Claude reads your father's real Khmer handwriting.**
2. How the writing area feels with his real pen and hand.

Number 1 needs the real Claude API, so it cannot be checked in the preview (the preview shows a fixed
sample text instead of reading). The safe way: put v1.8 in a **separate test folder / subdomain**
with a copy of `app/config.php` (see INSTALL.md §10), leaving the live site as it is, and do this
list there. Each handwritten question costs about the same as one AI-Pen answer.

Write ✓ / ✗ per line, and for section B the numbers asked for.

## A. Typed questions (5 minutes)
1. Home screen → **សួរ AI** opens without a document. Only **សំណួរទូទៅ** can be chosen.
2. Type a Khmer question with his usual keyboard → the answer is short, formal Khmer, and arrives within a few seconds.
3. Ask a follow-up that only makes sense after the first answer (“ហើយចុះករណីទីពីរ?”) → the answer shows it understood the context.
4. Ask in English → the answer is in Khmer (or English if he asks for English).
5. **ចម្លង** and **កំណត់ត្រា** under an answer work; the note appears in កំណត់ត្រា.

## B. Khmer handwriting accuracy (the important part — 15 minutes)
Use the pen he uses in meetings. Write naturally, not slowly.
6. Write **10 short Khmer questions** (5–10 words each, real meeting vocabulary: មាត្រា, អនុក្រឹត្យ, ប្រកាស, ថវិកា, របាយការណ៍, names of ministries, Khmer numerals and dates). For each press **បម្លែងជាអក្សរ** and count:
   - words read correctly ____ / words written ____
   - words marked `[?]` that were in fact wrong (good) ____
   - words read **wrongly without any mark** (bad — the important number) ____
7. Write 3 questions of **two or three lines** → all lines are read, in order.
8. Write 3 questions mixing Khmer and English or numbers (“Article 12”, “២០២៦”, “30%”).
9. Write one question badly on purpose (scribble) → it says it cannot read it; it does not invent a question.
10. Write 5 questions and press **ផ្ញើសំណួរ** directly → the line **អានបាន៖** matches what he wrote, and the answer answers that question.
11. The same with a **finger** instead of the pen (2 questions).
12. His verdict: is direct sending reliable enough, or should he always convert and check first?

Send me the counts from 6–8. If unmarked wrong words are common, the reading step can be changed
(for example always showing the text for confirmation before answering) before this goes live.

## C. The writing area
13. Rest the hand on the screen while writing in the area → no stray ink, the panel does not scroll or jump.
14. Ink follows the pen without visible delay; pressure changes the line (S Pen / Apple Pencil).
15. Undo, redo, eraser (drag across a word), **សម្អាត**, then undo brings the writing back.
16. Write to the bottom edge → the area grows. Drag the small handle above it → it resizes.
17. Full-screen button → large writing page; write three lines; **ផ្ញើសំណួរ** from there.
18. Side button / eraser end of the pen behave as in Note Pen (if he uses them).
19. Nothing is sent until he presses a button (watch that no answer appears while he is still writing).

## D. Questions about the document
20. Open a real text PDF. Circle a paragraph → answer → **សួរបន្ត** → the scope shows the passage; ask two follow-up questions without marking again.
21. Compare two passages → **សួរបន្ត** on the comparison → ask which one applies to a case.
22. Scope **ឯកសារបច្ចុប្បន្ន** → ask something whose answer is on a page he is *not* looking at → the answer cites the right page; tapping the reference goes there and highlights the paragraph.
23. Ask about something that is **not** in the document → it says the document does not cover it (it may add a clearly separated “ចំណេះដឹងទូទៅ” paragraph); it does not cite a page for it.
24. Check 5 references against the document: page and article are right ____ / 5.
25. A **scanned** document: mark a region → **សួរបន្ត** → the answer is about that region. (Whole-document questions on scans only work for pages already read by AI.)
26. Scope **សំណួរទូទៅ** with a document open → the answer does not mention the document.

## E. Saving, offline, cost
27. Close the app completely, open it again → the general conversation is there; open the document → its conversation is there. Nothing is “thinking”; no new answer is requested.
28. Aeroplane mode → type a question → a clear message, the question stays; back online → **ព្យាយាមម្តងទៀត** answers it.
29. Aeroplane mode → handwrite → **ផ្ញើសំណួរ** → message, and the handwriting is still in the area.
30. ⚙ → usage / cost for the day after the session: note the figure and the number of questions ____ (so you know the real cost per question).
31. Export a conversation (⋯ → នាំចេញ) and delete one (⋯ → លុប, confirm).

## F. Each device
32. Samsung tablet landscape and portrait: document left, conversation right; the divider/full-panel button gives the conversation more room.
33. Phone: **សួរ AI** fills the screen; a reference tap returns to the document; the tab brings the conversation back.
34. iPad + Apple Pencil and iPhone (finger), if he uses them: sections B–C briefly.
35. Everything from v1.7 still feels the same (Note Pen, AI Pen, Compare) — 2 minutes with docs/STYLUS-CHECKLIST.md section B–D.

## What to send back
The line numbers marked ✗, the counts from section B, the cost figure from line 30, and his own
words on whether handwriting is good enough to use in a meeting.
