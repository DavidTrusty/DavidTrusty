# Dneth Apartment: Airbnb section (update 2026-11-29c)

The working module is built into the live app's own files and shipped as `dneth-update-2026-11-29a.zip`
(index.html + api.php, installed with the in-app updater; the full package is in the project files, not in this repo).

## Files here
- `module/airbnb-page.js`, `module/airbnb-page.css`: the page code and styles as inserted into index.html.
- `module/airbnb-server.php`: the server functions appended to api.php.
- `preview/airbnb-preview.html`: the approved design preview (demo data only).
- `docs/AIRBNB_API_RESEARCH.md`: official Airbnb API status (partner-only); iCal is the supported route.

## How it works
- A booking is a daily stay (`kind:'daily'`, `src:'airbnb'`, `abTotal`, `abFee`, `status` booked → active → ended / cancelled).
  Daily stays already skip electricity/water, monthly rent and late fees.
- `api.php?a=abbook` saves it in ONE transaction with a row lock: overlap check (same-day turnover allowed), long-term tenants,
  reservations, closed rooms, imported Airbnb events, duplicate guest, idempotent retry (`reqId`).
- When the guest arrives the app makes the usual daily invoices; the Airbnb fee is a minus line, so invoice = expected payout.
  Payouts are payments on those invoices (method `Airbnb`), so income reaches every report once.
- Room settings + imported calendar events live in one doc `config/airbnb` (no table changes, room records untouched).
- iCal: `absync` (manual button, automatic from the app every ~30 min, optional cron `php api.php absync`) and a public
  per-room export `api.php?a=abical&k=<token>` (dates only, no names or prices).


## Update 2026-11-29b
- Click a reservation: details dialog with Edit (guest, room, total, dates), Cancel and Delete.
- Delete removes the booking and its unpaid invoices in one server transaction (`abdelete`); it is refused when payments, a deposit or invoice changes exist. A copy is kept in `config/airbnb` trash (last 30).
- Cancel works for started stays too: unpaid invoices are closed (kept as history), invoices with payments keep them and get one minus line for the unpaid rest.
- Imported calendar entries can be removed from the Dneth calendar or restored (`abevhide`); hidden entries stay hidden through sync and no longer block dates.
- Disconnect a room's calendar, keeping or removing its imported entries.
- One "Add Airbnb Tenant" card: any open room (it becomes an Airbnb room on its first booking), optional iCal link saved once per room, Sync now / Edit link / Disconnect, extra settings collapsed. Typing a booking with the same dates as an imported entry completes that entry.

## Update 2026-11-29c (audit fixes)
- Room number in the calendar opens a room menu: edit connection, disconnect iCal, remove from Airbnb management (server action abroomdel; refused while a booked or staying guest exists).
- A room registered only by a booking (auto) leaves Airbnb again when its last reservation is deleted, cancelled or moved away.
- The line under the room number is the location from the room record, then the listing name.
- A stale device can no longer bring back a deleted Airbnb booking or its invoices (ab_guard_put).
- The Tenants edit form on an Airbnb guest saves personal details only; it no longer creates invoices for a booked guest.
- Finance keeps the history of rooms that left Airbnb; occupancy is capped at 100%; overlaps between manual and imported bookings are flagged in Daily Tasks.
