# ChandyDocument v3.0 — cost report (estimates)

**Nothing in this report was measured against the real AI service** — no API key is available in the development
environment, so every AI test used a local simulation. Token counts below are engineering estimates from the
request sizes the app enforces; the real figures come from the server's own usage log (⚙ → usage) after a few days
of real use. Prices are those configured in `app/config.sample.php` (USD per million tokens) and must be checked
against Anthropic's current price list before budgeting.

| Model (configured) | Input | Output |
|---|---|---|
| Opus 5.5 (main model) | $4.00 | $20.00 |
| Sonnet 5.5 | $2.00 | $10.00 |
| Haiku 5.5 | $0.10 | $0.50 |

## 1. Hosting

- Existing GoDaddy cPanel plan, PHP 8.2 — **no new hosting purchase is required** for v3.0. The hosting check
  (⚙ → hosting check, `docs/HOSTING-CHECK.md`) reports the real PHP limits, SQLite availability and free disk; it has
  not yet been run on the live host (owner's step).
- The server does light work: sign-in, AI relay, encrypted sync storage. CPU and memory needs are small; OCR, search,
  briefings, redaction and Word export all run on the device.

## 2. Storage

| Item | Estimate |
|---|---|
| Application files | ≈ 29 MB (16 MB of it the OCR engine builds and Khmer/English language data; a device downloads only one engine build + the language files, ≈ 8 MB, and only when OCR is switched on) |
| Per device (browser storage) | the documents themselves + ≈ 10–30 % for text, annotations and history |
| Server, sync off | < 5 MB (password hash, sessions, usage log) |
| Server, sync on | ≈ the size of the library once (identical file pieces stored once) + versions of small records; default quota 15 GB (`sync_quota_mb`) |

Example: 3 000 letters averaging 400 KB ≈ 1.2 GB on each device and ≈ 1.2–1.5 GB on the server with sync.
GoDaddy plans differ in disk and inode limits — the hosting check reports them.

## 3. AI usage (main model, estimates)

| Action | Input tokens (est.) | Output tokens (est.) | Cost per use (est.) |
|---|---|---|---|
| Circle a paragraph → short answer | 2 000–4 000 | 300–600 | $0.01–0.03 |
| Detailed answer / compare two passages | 4 000–8 000 | 800–1 500 | $0.03–0.06 |
| Knowledge Centre question (≤ 16 passages, ≤ 26 000 characters) | 10 000–20 000 | 800–1 500 | $0.06–0.11 |
| Schedule reading from a scanned invitation | 3 000–5 000 | 400–800 | $0.02–0.04 |
| AI letter draft / wording check / translation | 2 000–6 000 | 1 000–3 000 | $0.03–0.08 |
| Minutes from a meeting record | 3 000–10 000 | 1 500–3 000 | $0.04–0.10 |
| Task suggestions from a document | 3 000–8 000 | 300–800 | $0.02–0.05 |
| Morning / evening / weekly briefing, search, OCR, redaction, export | — | — | **$0** (on the device) |

Typical working day (15 circled questions, 3 Knowledge Centre questions, 2 invitations, 2 drafts or checks,
1 set of minutes): **≈ $0.60–1.20 per day, ≈ $13–26 per month** (22 working days).

Safeguards already in the server: daily budget $3, monthly budget $40, 12 requests/minute, 400/day (all
configurable). When a limit is reached, AI features stop with a clear message; everything else keeps working.

Ways to lower cost if needed: the cheaper model for schedule reading (`schedule_model_fast`, to be chosen only after
the real-API comparison in `docs/SCHEDULE-MODEL-COMPARISON.md`), "short" Knowledge Centre width, prompt caching of the
fixed instructions is already used by the server (`AiCall.php`; cache reads are logged, so the saving will show in
the usage log).

## 4. OCR

**$0.** Khmer and English OCR run on the device (Tesseract.js, self-hosted, Apache-2.0). Cost is battery and time:
roughly several seconds per page on a recent tablet (emulated measurement; real device speed is an outstanding
device test).

## 5. Transcription (not built — needs approval)

The AI model used by the app does not accept audio. Khmer speech-to-text would need a separate service or model;
the cost depends entirely on the provider the owner approves (and whether meeting audio may leave the device at
all). No price is assumed here; a quotation will be prepared if the owner wants this option.

## 6. Optional integrations (all need approval)

| Integration | Direct cost | Notes |
|---|---|---|
| Google Drive import | $0 (already supported, off unless keys are configured) | Google Cloud project; free at this usage |
| OneDrive / Dropbox picker | $0 at this usage | app registration; documents pass through their service |
| Gmail / Outlook / calendars | $0 API cost | OAuth app verification by Google/Microsoft can take weeks |
| Telegram reminders | $0 | bot token; reminder text readable by Telegram |
| Native iPhone/iPad app | Apple Developer Program, published fee ≈ $99/year | plus development and App Store review |
| Native Android app | Google Play one-time registration, published fee ≈ $25 | |

## 7. Possible additional infrastructure

None is required for v3.0. Worth considering later: a staging subdomain on the same account for safe testing
(no extra cost on most plans); an off-site backup of the encrypted `storage/` folder; a monitored uptime check.
