# Final physical-device checklist (v1.5.0)

None of this could be done from the development environment: **no real phone, tablet, S Pen, camera, Samsung Internet, installed PWA, GoDaddy host or live Claude key was available.** Please run it on the real site tonight, on the device your father will use. Tick each line; anything that fails, tell me the line number.

## A. Server (once, from a computer)
1. ☐ `MAS_PASSWORD='…' tools/verify-live.sh https://<subdomain>` ends with `0 failed`.
2. ☐ It printed a **REAL Claude answer** in Khmer with the model name, and "answers STREAM" (a warning "arrived in one piece" is acceptable).
3. ☐ `https://<your-main-site>` (Dneth Apartment) still works exactly as before.

## B. Install and first run (father's tablet; repeat on his phone if he will use it)
4. ☐ Open the address in **Chrome** (Android) / **Safari** (iPad) → sign in.
5. ☐ ⚙ → **របៀបដំឡើងលើអេក្រង់ដើម** → follow it → the icon **ឯកសារ AI** appears; opening it shows no browser address bar.
6. ☐ Tap **បើកការរក្សាទុកក្នុងឧបករណ៍នេះ**. The home screen now shows the (empty) list.
7. ☐ ⚙ → **សាកល្បងការភ្ជាប់ AI** shows ✓ with the model name.

## C. The meeting workflow
8. ☐ **បញ្ចូលឯកសារ** → open tomorrow's real PDF/Word file. Top right shows ✓ **បានរក្សាទុក**.
9. ☐ **ប៊ិច AI**: circle a paragraph with one **finger** → Khmer summary appears; the page does not move while drawing.
10. ☐ Same with the **S Pen**, resting the hand on the screen.
11. ☐ Two fingers scroll and zoom.
12. ☐ **ពន្យល់បន្ថែម** gives the longer explanation.
13. ☐ Search (magnifier): type an article number → tap the result → correct page.
14. ☐ **ប៊ិចកត់ត្រា**: write a few words by hand, highlight, erase one, undo.
15. ☐ **កំណត់ត្រា** tab: type Khmer with his normal keyboard; add an AI answer with the **កំណត់ត្រា** button under it.
16. ☐ **ស្កេនឯកសារ**: allow the camera → rear camera shows → blue outline on a printed page → shutter → page is cropped, straight and sharp; small text, stamp and signature readable.
17. ☐ Scan a second page, **បើកអាន**, circle a paragraph on the scan → explanation.
18. ☐ Home (house icon) → both documents listed → open each: same page, marks and answers as before.

## D. Nothing gets lost
19. ☐ Switch to another app for a minute and come back: everything is there.
20. ☐ Lock the tablet screen for 15+ minutes → the app asks for the password → after entering it, the document, marks, answers and notes are unchanged.
21. ☐ Close the app completely (swipe it away) → reopen → sign in → **ឯកសាររបស់ខ្ញុំ** lists the documents → open: restored at the last page.
22. ☐ Turn on **aeroplane mode** → close and reopen the app → password → saved document opens; handwriting and notes work; a bar says AI needs internet. Turn aeroplane mode off → sign in again → circle → answer arrives.
23. ☐ Notes → **Word (.docx)** → the file opens in Word / WPS / Google Docs with correct Khmer.
24. ☐ ⚙ → **បម្រុងទុក (Backup)** → a `.masbackup` file is saved; copy it somewhere safe (it is encrypted).

## E. Things to watch on Samsung / iPad specifically
25. ☐ Samsung Internet (not only Chrome): steps 9, 11, 16 behave the same.
26. ☐ Scanner on Samsung: the picture is sharp up close (if not, tap the lens-switch button ⇄). Flashlight button works.
27. ☐ iPad: after step 5, documents saved in Safari *before* installing are not in the installed app (separate storage) — save them from the installed app.
28. ☐ Rotate the tablet (portrait ↔ landscape) while reading and while the notes are open: nothing overlaps, the three mode buttons stay visible and labelled.

## If something goes wrong during the meeting
- ⚠ red **រក្សាទុកមិនបាន**: do not close the app; tap the red sign to retry; export the notes (Word).
- AI does not answer: reading, scanning, handwriting, notes and saved documents still work. Check Wi-Fi; tap **ព្យាយាមម្តងទៀត** on the answer card.
- Password prompt appears: just enter it — nothing is lost.
