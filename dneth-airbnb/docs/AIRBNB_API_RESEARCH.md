# Official Airbnb integration options

## What works now: iCal (official, no approval needed)
- Each Airbnb listing has **Export calendar** (an `.ics` link) and **Import calendar** (paste another site's `.ics` link)
  under Calendar > Availability > Connect calendars.
- The export feed contains dates only: booked stays (summary "Reserved") and host blocks ("Airbnb (Not available)").
  It does **not** include guest names, prices or payouts. The owner types those in Dneth.
- Airbnb refreshes imported calendars on its own schedule (roughly every few hours), so a short delay
  between Dneth and Airbnb is normal. iCal cannot fully prevent double bookings in that window.
- No Airbnb password is needed or requested.

## Full API (guest names, prices, payouts)
- Airbnb's API is not open to individual hosts. It is available only to approved software partners
  ("connectivity partners"), and Airbnb has not been accepting general applications.
- The practical route to automatic guest names, prices and payouts is a channel manager / property-management
  service that is an approved Airbnb partner, which could then send data to Dneth through that service's own API.
- Any such integration must use the partner's official, documented API with credentials issued to the owner.
  No scraping, no unofficial endpoints, no storing the Airbnb password.

## Recommendation
Start with iCal (built in this draft). Revisit a partner channel manager if manual entry of names and prices
becomes a burden. Verify current partner terms on Airbnb's official site before choosing one.
