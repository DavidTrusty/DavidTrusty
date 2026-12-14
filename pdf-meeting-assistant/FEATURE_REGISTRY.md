# ChandyDocument — feature registry

| Area | Feature | Since | Status | Main files |
|---|---|---|---|---|
| Reader | PDF, Word and image reader, zoom, outline | 1.0 / 1.6 | Live | viewer, outline.js |
| Pen | Ink, palm rejection, note pen, handwriting | 1.3 / 1.7 / 1.8 | Live | ink.js, penui.js, hwpad.js |
| AI | Ask AI, compare, overview, search expansion | 1.2 / 1.6 / 1.8 | Live | chat.js, compare.js, api/ask.php |
| Scan | Camera scanner, on-device Khmer OCR | 1.4 / 2.2 | Live | scanner.js, ocr.js |
| Library | Encrypted vault, bin, versions, bulk import | 1.5 / 2.2 | Live | vault.js, library.js |
| Folders | Drive-style explorer | 3.4.1 | Live | libexplorer.js, foldercore.js |
| Calendar | Events, reminders, meeting folders, AI schedule reading | 2.0 / 3.4.1 | Live | calendar.js, schedule.js |
| Work | Projects, tasks, briefings | 2.4 | Live | work.js, briefcore.js |
| Writing | Official drafts, minutes from recordings | 2.6 / 2.7 | Live | write.js |
| Recording | Visible meeting recording, transcripts (off unless enabled) | 2.7 | Live | recorder.js |
| Knowledge | Questions across documents | 2.3 | Live | knowledge.js |
| News | Daily Khmer briefing, archive, pictures, Ask AI | 3.4 / 3.4.1 | Live (cron needed) | News*.php, news.js |
| Security | 2-step sign-in, history, sign out everywhere, signed updates | 2.1 / 3.0 | Live | Totp.php, SecLog.php |
| Sync | End-to-end encrypted sync of everything, honest chip, Sync details | 3.3 / 3.4.2 / 3.4.3 | Live up to 3.4.1; 3.4.2–3.4.3 not deployed | sync.js, Sync.php |
| Central library | Server library on by default, 2 s revision check, metadata first, automatic checked migration, no lost updates | 3.5.0 | Tested locally; not deployed | Sync.php, api/sync.php, syncui.js, sync.js, vault.js |
| Stay signed in | Remembered device token; on by default, one password entry per device, `remember_days` | 3.4.2 / 3.5.1 | 3.5.1 not deployed | Auth.php, app.js |
| Backups | Manual and automatic encrypted backups | 3.2 | Live | autobackup.js |
| Claude connector | OAuth + MCP + device bridge | 3.6 | **In development, not tested, do not deploy** | ClaudeOAuth.php, Mcp.php, Bridge.php, claudebridge.js |
| WebKit CI | WebKit suites in GitHub Actions | — | Pending (#77) | — |
| Model comparison | Paid evaluation of a cheaper model | — | Waiting for approval (#52) | — |

Add a row for every new feature, with its version and status.
| Android app | ChandyDocument for Android (WebView shell of the website, one login), Share → open documents | 4.0.0 | Built and signed; not tested on a device; not deployed | android/ |
| Chandy AI Anywhere | "Ask Chandy AI" in other apps' selection menu, Share → Chandy AI (text, links with title, pictures), Quick Settings tile → one consented screen picture → crop/OCR, compact assistant (`?assistant=1`), 9 quick actions, library mode, read aloud, save on request | 4.0.0 (menu visibility fix 4.0.1; tile, screen picture and link titles 4.0.2) | Menu missing in Gmail on Samsung (v4.0.0, real device); fixed in 4.0.1. 4.0.2 tested on Android 13–16 emulators (visibility, menu, share, upgrade, capture consent); screen picture and assistant screen not verifiable on emulator; Samsung re-test pending | assistant.js, nativebridge.js, AssistantActivity.kt, ScreenCapture.kt, ChandyTileService.kt, Prompt.php, AndroidManifest.xml |
