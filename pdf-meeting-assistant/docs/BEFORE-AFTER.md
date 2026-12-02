# Before and after — v1.8.2 → v1.9.0

Emulated Galaxy Tab S4 (landscape), same documents and actions in both versions; AI answers from the test mock.
Interactive version: the "v1.9 Before and After" page.

## Light theme

### Sign-in

| v1.8.2 | v1.9.0 |
|---|---|
| ![](screenshots/v19/before-light-0-lock.jpg) | ![](screenshots/v19/after-light-0-lock.jpg) |

### Home

| v1.8.2 | v1.9.0 |
|---|---|
| ![](screenshots/v19/before-light-1-home.jpg) | ![](screenshots/v19/after-light-1-home.jpg) |

### Library

| v1.8.2 | v1.9.0 |
|---|---|
| ![](screenshots/v19/before-light-1b-library-grid.jpg) | ![](screenshots/v19/after-light-1b-library-grid.jpg) |

### Reader and AI answer

| v1.8.2 | v1.9.0 |
|---|---|
| ![](screenshots/v19/before-light-2-reader.jpg) | ![](screenshots/v19/after-light-2-reader.jpg) |

### Ask AI (split screen)

| v1.8.2 | v1.9.0 |
|---|---|
| ![](screenshots/v19/before-light-3-ask.jpg) | ![](screenshots/v19/after-light-3-ask.jpg) |

### Handwritten question

| v1.8.2 | v1.9.0 |
|---|---|
| ![](screenshots/v19/before-light-3b-ask-hw.jpg) | ![](screenshots/v19/after-light-3b-ask-hw.jpg) |

### Notes

| v1.8.2 | v1.9.0 |
|---|---|
| ![](screenshots/v19/before-light-4-notes.jpg) | ![](screenshots/v19/after-light-4-notes.jpg) |

## Dark theme

### Sign-in

| v1.8.2 | v1.9.0 |
|---|---|
| ![](screenshots/v19/before-dark-0-lock.jpg) | ![](screenshots/v19/after-dark-0-lock.jpg) |

### Home

| v1.8.2 | v1.9.0 |
|---|---|
| ![](screenshots/v19/before-dark-1-home.jpg) | ![](screenshots/v19/after-dark-1-home.jpg) |

### Library

| v1.8.2 | v1.9.0 |
|---|---|
| ![](screenshots/v19/before-dark-1b-library-grid.jpg) | ![](screenshots/v19/after-dark-1b-library-grid.jpg) |

### Reader and AI answer

| v1.8.2 | v1.9.0 |
|---|---|
| ![](screenshots/v19/before-dark-2-reader.jpg) | ![](screenshots/v19/after-dark-2-reader.jpg) |

### Ask AI (split screen)

| v1.8.2 | v1.9.0 |
|---|---|
| ![](screenshots/v19/before-dark-3-ask.jpg) | ![](screenshots/v19/after-dark-3-ask.jpg) |

### Handwritten question

| v1.8.2 | v1.9.0 |
|---|---|
| ![](screenshots/v19/before-dark-3b-ask-hw.jpg) | ![](screenshots/v19/after-dark-3b-ask-hw.jpg) |

### Notes

| v1.8.2 | v1.9.0 |
|---|---|
| ![](screenshots/v19/before-dark-4-notes.jpg) | ![](screenshots/v19/after-dark-4-notes.jpg) |

## Quality-assurance fixes: before and after (v1.9.0 first build → release candidate)

Left: the first v1.9.0 build, before the QA pass (commit b74cb3d). Right: the release candidate.
Same document and steps on both; emulated devices (WebKit / Chromium), not photographs of real devices.

### iPhone 15 — notes on the phone
The editor was squeezed to about one line between the formatting and export rows; it now keeps at least
three lines, and the export row scrolls into view.

![](screenshots/v19/qa/notes-iphone15.jpg)

### iPad mini portrait — handwriting a question in Ask AI
The writing area started below the bottom of the screen; the panel now gives it the room it needs.
(The pen bar on the right is docked differently because it is draggable; both positions are valid.)

![](screenshots/v19/qa/askai-hw-ipadmini.jpg)

### Galaxy S24 landscape — handwriting a question in Ask AI
On a short landscape phone the writing area did not fit beside the document; it now opens full screen
with its own Send button.

![](screenshots/v19/qa/askai-hw-s24-land.jpg)

### iPad Pro landscape — Ask AI split screen with the pen bar
The pen bar now keeps its own strip beside the page, so it does not cover document text, and it never
overlaps the conversation panel.

![](screenshots/v19/qa/askai-penbar-ipadpro.jpg)
