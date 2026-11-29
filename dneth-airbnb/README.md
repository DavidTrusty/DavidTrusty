# Dneth Management: Airbnb section (draft, not deployed)

Status: **preview and draft code only.** Nothing here has been uploaded to dnethmanagement.com
or run against the live MySQL database. The owner will deploy later, after the current data entry is finished.

## Important: the production source is not in this repository
`DavidTrusty/DavidTrusty` currently holds an unrelated project (KH GoPay) and no
`DNETH_PROJECT_HANDOVER.md`. So:

- `preview/airbnb-preview.html` is a self-contained preview with made-up data. Open it in any browser
  (computer or phone). Its colours and fonts are placeholders until they are matched to the live site.
- `php/` and `sql/` are written against **assumed** table and column names (`rooms`, `tenants`,
  `room_number`, `move_in_date`, `move_out_date`, `includes/db.php`, `includes/auth_check.php`).
  Every assumption is marked `ASSUMPTION` in the code. They must be checked against the real
  production schema before anything is deployed.

## What is here
| Path | Purpose |
|---|---|
| `preview/airbnb-preview.html` | Clickable preview: Airbnb menu item, 4 cards, calendar, Add Airbnb Tenant, Financial Summary, Daily Tasks, Manage Airbnb Rooms, Tenants filter, EN/ខ្មែរ |
| `sql/001_airbnb_tables.sql` | New tables only (`airbnb_rooms`, `airbnb_reservations`, `airbnb_ledger`, `airbnb_sync_log`) |
| `php/migrate.php` | Runs the SQL and adds `tenants.tenant_type` if missing. Additive, re-runnable |
| `php/airbnb_lib.php` | Conflict checks, duplicate-guest check, one-transaction create/edit/cancel, money records |
| `php/airbnb_api.php` | JSON endpoint for the page; replies success only after commit; idempotent via `request_id` |
| `php/cron_ical_sync.php` | Official Airbnb iCal import for the GoDaddy cron, and for "Sync now" |
| `php/ical_export.php` | Calendar link Airbnb can import, so dates taken in Dneth close on Airbnb |
| `docs/AIRBNB_API_RESEARCH.md` | What the official Airbnb API allows and what it would take |

## Key rules the design follows
- **Dates:** check-out day is free that night, so same-day turnover is not a conflict
  (`new.in < old.out AND old.in < new.out`). Bars run across months.
- **Long-term tenants block Airbnb** on their occupied dates. Future bookings never mark a room occupied today.
- **One button saves everything** in one database transaction: reservation, tenant record (tagged Airbnb),
  availability. The money summary is computed from those rows, so it cannot drift.
- **No double submits:** the form sends a `request_id`; a repeat returns the first result.
- **Never lose typing:** the form keeps a draft in the browser and restores it after a failed save,
  lost connection or expired login. Success is shown only after the server confirms.
- **Imported iCal bookings** are stored as "details missing". They are not tenants and not income until
  the owner types the guest name and price. Host blocks stay "blocked". Re-sync matches by UID (no duplicates).
  Bookings that vanish from the feed are cancelled if still unidentified, or flagged (never auto-cancelled) if identified.
- **Money:** booking value (what the stay is worth) is kept apart from money received (`airbnb_ledger`).
  Monthly gross is split by nights in each month. Overall Financial Reports should add **Airbnb payments received**
  only, so nothing is counted twice; long-term calculations are untouched.

## Changes needed in existing pages (once the real source is available)
1. Main navigation: add **Airbnb** between Tenants and Invoices, desktop and hamburger menu.
2. Tenants page: Airbnb label, filter All / Long-Term / Airbnb, Airbnb columns (rate, dates, payment status).
3. Monthly invoice, electricity bill, recurring charge and late-fee jobs: add `WHERE tenant_type = 'long_term'`.
4. Financial Reports: add an "Airbnb received" line from `airbnb_ledger` (kind = payment, minus refunds).
5. Language files: add the Khmer and English strings (all strings are in the preview's `T` object).

## Deployment checklist (later, with the owner's approval)
1. Full backup of the live database and files.
2. Test on a copy of the database first.
3. Run `php/migrate.php` (additive only).
4. Upload the new files; add the cron job (every 30 minutes).
5. Check on desktop, iPhone, iPad, Android tablet, Galaxy Z Flip and the installed PWA.
