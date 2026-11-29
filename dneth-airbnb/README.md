# Dneth Apartment: Airbnb section (draft, not deployed)

Nothing here has been uploaded to dnethmanagement.com or touched the live database.
It is built against the live 28af package (`index.html` + `api.php`, one `docs(col,id,data JSON)` table).

## What is here
- `preview/airbnb-preview.html`: a self-contained HTML preview in the real app's style (sidebar, cards,
  dialogs, Khmer with an English toggle). Demo data only, saved in the browser. Open it on a computer or phone.
- `php/airbnb.php`: server functions: booking in one transaction with overlap/duplicate checks, cancel,
  daily status roll (booked → active → ended), iCal import per room, iCal export.
- `php/api_patch.php`: where each piece goes in `api.php` (cron CLI branch, public `abical`, new cases
  `abbook`, `abcancel`, `absync`, `abroom`).
- `php/ical.php`: small iCal reader/escaper (tested on a sample Airbnb feed).
- `docs/AIRBNB_API_RESEARCH.md`: official API status (partner-only); iCal is the supported route.

## Data model (no new tables)
- `stays/{id}`: `src:'airbnb'`, `kind:'daily'`, `status` booked|active|ended|cancelled, `abTotal`, `abFee`,
  `rate = abTotal/nights`, optional `icalUid`. `kind:'daily'` already skips electricity/water and late fees.
  A future booking is `booked`, so `activeStayOf` does not mark the room occupied today.
- `rooms/{id}.ab`: `on`, `open`, `listing`, `ical`, `token` (export), `lastSync`, `syncErr`, `ev[]` imported events.
- Payouts are `payments` with method `Airbnb`; Airbnb costs are `expenses` with category `Airbnb — …`.
  Booking value and money received stay separate; income is counted once.

## Rules enforced on the server
- Overlap is `a1 < b2 && b1 < a2`, so a guest can arrive on the previous guest's checkout day.
- Long-term tenants block until `planEnd` (or open-ended). Room reservations and unlinked iCal events block too.
- Rows are locked (`SELECT … FOR UPDATE`) during a save; retries with the same `reqId` return the same booking.
- iCal blocks are never turned into guests; no names or prices are invented. Completing an imported booking
  links it by `icalUid` instead of creating a duplicate. Events that disappear are flagged, not deleted.

## Still needed before a real build
- The owner's Airbnb listing links and iCal links per room (the room-to-listing mapping is not guessed).
- index.html wiring: sidebar item, page, Tenants filter (the preview shows the exact UI).
- Staging test, then deploy only with the owner's approval and a pre-update backup (CLAUDE.md rules).
