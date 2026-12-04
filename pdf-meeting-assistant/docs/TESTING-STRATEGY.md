# Testing strategy (from v2.3)

A full regression of every suite is kept for **major integration checkpoints and release candidates**. Day-to-day
work runs the tests of what changed, plus a fixed set of security, encryption, sync and data-integrity tests that
runs **every time**. Nothing was removed from the full set, and no assertion was loosened to make runs shorter.

## Commands

| When | Command | What runs |
|---|---|---|
| After a change | `node tests/run.mjs --changed` | suites of the areas the changed files belong to, the tests whose own file changed, the guard set, unit tests |
| Since a checkpoint | `node tests/run.mjs --changed=<git ref>` | the same, for everything changed since that commit |
| One feature | `node tests/run.mjs --area knowledge,sync` | every suite of those areas (both engines) + guard set |
| One suite | `node tests/run.mjs --suite '^e2e-pen'` | by name (regular expression) + guard set |
| Always-on set only | `node tests/run.mjs --guard` | see below |
| Checkpoint / release | `node tests/run.mjs --full` | everything |
| What would run | add `--list` | prints the selection and the expected time, runs nothing |
| Where time goes | `node tests/run.mjs --profile` | slowest suites and slowest steps of the last run |

`--chromium` skips the WebKit variants of the selected suites; they are then listed as deferred in the run's
`summary.json` and must be run before the next checkpoint. The old `tests/run-parallel.sh` still works.

## The guard set (part of every run)

Unit tests (crypto, merge, vault rules, search core, …), `sync-api`, `sync-engine`, `e2e-sync` (three devices: the
server holds nothing readable, pairing, conflicts, key change, keep / free), `e2e-vault-chromium` (encrypted
storage, backup, restore), `e2e-calendar-backup`, `e2e-docmgmt` and `e2e-knowledge` (restricted documents never
sent to the AI, confidential ones ask first), `security` (sign-in lock-out, CSRF, origin, rate limit, headers) and
`api-smoke`. About 3 minutes.

## How suites are chosen

`tests/suites.mjs` lists every suite with the areas it covers, and which source files belong to which area. A file
that matches no rule selects the broad `core` set and is reported — an unmapped file can never silently run
nothing. Files that many features share (`app.js`, `index.php`, the stylesheet, `ai.js`, the service worker) select
correspondingly many suites; that is deliberate.

## Isolation

- Each run copies the code to a **snapshot** and tests that copy, so development continues in the repository
  without changing what is being tested. (Passing runs delete their snapshot; a failing run keeps it.)
- Every suite gets its own app server, mock AI, storage directory (sessions, rate limits, sign-in throttle, sync
  store) and a fresh browser profile; all are recreated empty before the suite. Nothing is shared between suites.
- Lanes use separate ports (`83L0` / `93L0`). Suites that start their own servers on fixed ports (upgrade and
  compatibility tests, `security`, `api-smoke`) run as one chain alongside the lanes.
- Timing-sensitive drawing suites are marked `heavy`; at most two run at once.

## Speed without weaker tests

- Servers are waited for (they answer a request) instead of slept for.
- Suites are scheduled longest-first from recorded timings (`tests/suite-timings.json`).
- The pen suite made two 61-second pauses for the app's 12-requests-a-minute limit. Under `run.mjs` its lane server
  is started with a higher limit for that suite only; the limit itself is tested by `security` in every run.
- Fixed delays are replaced by waiting for the condition when a test is touched. Example: `e2e-v13` waited 300 ms
  and then read "the last AI request". It now waits for the new request itself, which is stricter and exposed two
  things the fixed wait had hidden (see TESTING-REPORT, "Failures found by the targeted runs").
- The fixed-port chain runs **alongside** the lanes, so anything in it that touches other processes matters:
  `security.sh` used to end with `pkill -f "mock-anthropic.mjs 9"`, which also killed every lane's mock AI. It now
  stops only its own servers.

## Intermittent failures

A failure is investigated, not rerun until it passes. `run.mjs` appends every suite result to a history file
(`$TMPDIR/mas-test-history.jsonl`: commit, suite, failed steps), so a suite that fails only sometimes on the same
code is visible. Findings go into docs/TESTING-REPORT.md under "Intermittent failures".

## Deferred tests

Suites not selected by a targeted run are listed in that run's `summary.json` and tracked in
docs/ROADMAP-TRACKER.md → "Deferred tests". They are all run at the next checkpoint (`--full`).
