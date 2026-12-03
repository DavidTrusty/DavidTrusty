# Choosing the model for schedule reading — how to measure it

**Status: not measured yet.** Every schedule-reading test so far used a *simulated* AI (a local mock that
returns the expected answer). The real accuracy on Khmer letters, the real speed and the real cost are
unknown until this comparison is run with the real API. Until then the app uses the main model already in
`config.php` (the same one that answers circled passages), which is the safest choice.

## What is compared

For each letter and each model the tool `tests/schedule-eval.mjs` records:

- **events found** (out of the meetings really in the letter) and extra events it made up;
- **exact fields**: date, start and end time, status (scheduled / postponed / cancelled), previous date,
  reply-by date — must match exactly;
- **text fields**: title, place, room, chair — at least 60 % similar (Khmer spelling varies);
- **invented**: a value returned where the letter has none (the most important number: it must be 0);
- **dates mixed up**: a meeting date that is really another date of the letter (issue date, reply-by,
  the old date of a postponed meeting) — must also be 0;
- **dress code** compared like the text fields;
- **time** per letter and **cost** per letter (from the server's own token count).

It prints only scores and field names — never the letter text.

Prices (per million tokens, input / output): Opus 5.5 $4 / $20 · Sonnet 5.5 $2 / $10 · Haiku 5.5 $0.10 / $0.50.
A one-page letter is roughly 2–4 thousand input tokens as an image plus the instructions, and a few hundred
output tokens, so a few US cents or less per letter for the larger models; the comparison will give the
real figure.

## How to run it (needs your approval: it uses the real API key and costs a little)

1. Use a **test copy** of the site, never the live one: a second folder and subdomain with its own empty
   `storage/` (docs/INSTALL.md → "Trying … with the real API without touching the live site"). Copy
   `app/config.php` into it and add, in that copy only:
   ```php
   'schedule_eval_allowed' => true,
   ```
2. Letters to test:
   - the synthetic letters in `tests/fixtures/schedule/` (with their expected answers) — safe to use. They
     cover: label table, letter with reference and reply-by, workshop, two-day programme, postponement,
     cancellation, a report (no meeting), a same-day urgent meeting, a letter with no meeting date, a wrong
     printed weekday, an English e-mail with dress code, a numbered memo with three items, and phone scans;
   - for real letters: **only non-confidential ones or ones you are authorised to send to Anthropic**. Put
     them in a folder **outside the repository** with an `expected.json` written by hand (same format as the
     synthetic one). Real letters are never committed to GitHub.
3. On a computer with Node.js and Playwright:
   ```
   MAS_PW='<the test copy password>' node tests/schedule-eval.mjs --base https://<test copy>/ \
     --models claude-haiku-5-5,claude-sonnet-5-5,claude-opus-5-5 [--dir <folder with letters>]
   ```
   The password is read from the environment variable, not typed in the command.
4. Switch `schedule_eval_allowed` off again (or delete the test copy).

## How the default is then chosen

1. Any model that **invents** values is out, whatever its price.
2. Among the rest: the highest exact-field score on Khmer letters; speed and cost decide only between
   models that are equally accurate.
3. If a cheap model is accurate on clear letters but weak on programmes or poor scans, use it as
   `schedule_model_fast` with the accurate one as `schedule_model`: the app accepts the cheap answer only
   when every meeting is complete and high-confidence, otherwise it reads the letter again with the main
   model (tested with the mock: `tests/e2e-schedule-fast.cjs`).
4. The result and the chosen settings are written into this file and the testing report.

The AI does not learn from his corrections. Each letter is read fresh with the same instructions; making it
better means changing the instructions or the model, measured again with this tool.
