# Physical stylus checklist — v1.7.0

Nothing in v1.7 was tried with a real pen, a real hand or a real screen. Every "S Pen", "Apple
Pencil", "finger" and "palm" in the test reports is a simulated pointer event. This list is what
only a person with the device can check. Do it on the device your father uses, with the pen he uses,
**before** v1.7 replaces v1.6 on the live site (use the preview link, or a second test subdomain).

Write down for each line: ✓ / ✗ and, where asked, what you saw. Anything marked ✗ — send me the line number.

## A. Before you start
1. ☐ Device, Android / iPadOS version, browser (Chrome, Samsung Internet, Safari) and whether it runs as the installed app.
2. ☐ ⚙ → **ការកំណត់ប៊ិច** → scroll to **អ្វីដែលឧបករណ៍នេះផ្តល់ឱ្យ**. Write in the practice area with the pen, hover it above the area, press its side button while writing, turn it round (eraser end) if it has one. **Copy the list of ✓ and — exactly.** This tells which of the features below can work at all on this device.

## B. Feel of the ink (Note Pen, a real document)
3. ☐ Write a line of Khmer at normal speed. Does the ink appear under the pen tip without a visible gap? Describe the gap if there is one (a hair / a few millimetres / more).
4. ☐ Write fast. Are any parts of letters missing or straight where they should be round?
5. ☐ Small Khmer details (ៈ ំ ៉ ់ subscripts): are they clear, not smoothed away? If not: lower **ភាពរលោងនៃបន្ទាត់** to 0 % and compare.
6. ☐ **ទន់** pen: press lightly, then firmly. Does the line get thicker? (Only if item 2 showed សម្ពាធ ✓.)
7. ☐ **ប៊ិក** pen: even line. **ស្លាប** pen: thick and thin with direction.
8. ☐ Zoom in (two fingers) and write: is the ink sharp and exactly where the pen is?
9. ☐ Zoom out, rotate the tablet, come back: handwriting still sits on the same words.
10. ☐ Highlighter over text: even colour, no darker joints.
11. ☐ After 10 minutes of writing on one page: is it as quick as at the start? Does lifting the pen ever freeze the screen for a moment?

## C. Resting the hand (the most important part)
12. ☐ Rest the hand on the screen the way he normally writes and write three lines. Any stray marks from the hand? Did the page scroll or zoom by itself?
13. ☐ Put the hand down **first**, then the pen. Does the pen write at once? Is there a mark where the hand landed?
14. ☐ Lift the pen, keep the hand resting, move the hand to the next line, write again. Anything unwanted?
15. ☐ Right after writing, scroll with one finger and pinch with two. Do they respond? (With "ធម្មតា" a finger scrolls at once but only **draws** again about 2.5 s after the pen was last near the screen.) Is that wait acceptable? If fingers feel blocked too long choose **ទាប**; if the hand leaves marks choose **ខ្ពស់**.
16. ☐ In **ប៊ិច AI** mode with the hand resting: did the hand ever cause an answer, or a "តើនេះជាអត្ថបទដែលលោកចង់សួរ?" question, on its own?
17. ☐ Same in **ប្រៀបធៀប** mode after choosing A: can the hand become B? (It must not.)

## D. Marks for the AI (ប៊ិច AI)
18. ☐ Circle a paragraph quickly and sloppily, without closing the circle. Correct text highlighted?
19. ☐ Circle in two or three separate strokes.
20. ☐ Underline a few words; underline a slanted line; underline three lines one after another.
21. ☐ Underline **part of a line**: does the selection start and end at sensible Khmer word boundaries? Is any word or syllable cut?
22. ☐ Vertical line and a "[" bracket beside two paragraphs.
23. ☐ A large circle over several paragraphs.
24. ☐ When the question **តើនេះជាអត្ថបទដែលលោកចង់សួរ?** appears: is the highlighted text what he meant? Try **ពង្រីក**, **បង្រួម**, **ដូចដែលគូស**, **បោះបង់**. Does it appear too often to be comfortable? (Then choose the **លឿន** preset; too rarely → **ច្បាស់លាស់**.)
25. ☐ Is the wait after a mark (0.65 s) right? Too slow → **លឿន**; cuts off multi-stroke circles → **ច្បាស់លាស់** or the slider.

## E. Tools
26. ☐ Floating toolbar: reachable with the writing hand, not covering what he reads? Drag it elsewhere; fold it (×) and open it again; close and reopen the app — still where he left it? Left-handed setting moves it to the left.
27. ☐ While a stroke is being drawn the toolbar fades — can it ever be hit by accident?
28. ☐ Stroke eraser and precise eraser (button next to the eraser: **ទាំងបន្ទាត់ / មួយផ្នែក**), Undo, Redo.
29. ☐ Favourite pens: press and hold a dot to store the current pen; tap to use it.
30. ☐ Hardware (only where item 2 showed ✓): eraser end erases; side button + writing erases (or writes, with the option off); hovering shows a small ring at the pen tip in Note Pen mode. **On a Samsung S Pen and an Apple Pencil these may not be reported to the browser at all** — then they do nothing, and the on-screen buttons are the way. Apple Pencil double-tap is not available to web apps and is not implemented.
31. ☐ Advanced → **ទឹកខ្មៅលឿនបំផុត (សាកល្បង)**: turn it on, write. Does the ink follow the pen more closely? Any flicker, missing ink or wrong colours? If anything looks wrong, turn it off (it is off by default).
32. ☐ Advanced → **ទស្សន៍ទាយចុងប៊ិច** off and on: with it on, does the tip of the line ever jump ahead and snap back noticeably?
33. ☐ Advanced → **ភាពទ្រេតរបស់ប៊ិច** (only if ភាពទ្រេត ✓ in item 2).

## F. Nothing lost
34. ☐ Documents saved with v1.6 open with their handwriting, answers, comparisons, bookmarks and notes.
35. ☐ Write with the new pens, close the app completely, reopen: handwriting identical, at the same place.
36. ☐ Make a backup (⚙ → បម្រុងទុក) after the update.
37. ☐ All of DEVICE-CHECKLIST.md sections C–F still pass.

## G. Each device he uses
Repeat B and C at least on: the Samsung tablet with S Pen (Chrome **and** Samsung Internet), the installed home-screen app, and — if used — the iPad with Apple Pencil (Safari) and the phone with a finger.

## What to send back
The copied list from item 2, the ✗ line numbers, and for items 3, 12–15 and 24–25 a sentence each. With that the three presets can be tuned to his hand; without it they are informed guesses.
