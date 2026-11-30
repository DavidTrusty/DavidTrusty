# Banking meeting demonstration script

A 10–12 minute walk-through. Everything shown is **simulated**; say so at the start. Rehearse on the actual phone first — as of this writing the app has not yet been run on a physical device (see `TEST_REPORT.md`).

## Before the meeting
- Laptop: API running (`npm run api:dev`), admin dashboard running (`npm run admin:dev`), both on the meeting-room network or a phone hotspot.
- Phone: development build installed, signed out, biometrics enrolled on the device, brightness up, notifications silenced.
- Fresh data: `npm run api:seed` on a clean demo database gives six demo customers with history.
- Bring two printed KHQR codes: one demo code (from the Testing laboratory) and — with the bank's agreement — one of **their own** merchant KHQR codes.
- Laboratory scenario set to *Successful payment*.

## Script

| # | Show | Say |
|---|---|---|
| 1 | Onboarding slides | "Visitors can't easily pay KHQR from an overseas account. KH GoPay lets them pay with the card they already have — the merchant changes nothing." |
| 2 | Create account: mobile number, code, nationality (AU → AUD), passcode, Face ID | "Registration takes under a minute. Identity verification is tiered; limits are low until passport verification." |
| 3 | Cards → Add card → choose a test card | "Card details will be captured by the acquirer's secure form. Our servers only ever receive a token — in this build the API rejects anything that looks like a card number." |
| 4 | Scan **the bank's own KHQR** | "This is a real code decoded live: merchant name, your bank, currency. Note the label — *recipient not verified*. A valid checksum is not proof of the account; verification needs your name-lookup API." |
| 5 | Enter the amount — one screen shows rate, fee and the card total; the button reads "Pay A$…" | "Exchange rate with timestamp, the markup, the service fee and the total, before the customer commits. We also tell them their issuer may add its own fees unless you can guarantee the rate." |
| 6 | Confirm with Face ID → success | "The phone signs a one-time server challenge with a key unlocked by biometrics. Success is only shown after both legs are confirmed — and this banner says clearly that it is simulated. **No money has reached the merchant.**" |
| 7 | Share receipt → Telegram / Mail | "The receipt is a real PDF generated from our server records — watermarked as a demonstration in every language." |
| 8 | Laboratory → *Failed KHQR transfer* → pay again | "If the card is authorised but the KHQR transfer fails, the hold is released automatically. The customer sees *reversed — not charged*." |
| 9 | Laboratory → *Delayed confirmation* → pay | "If your confirmation is late we show *pending*, never a false success, and we never re-send the payment — we wait for your signed webhook or query status." |
| 10 | Admin dashboard: Overview → the payment → timeline + ledger | "Every state change and a double-entry ledger, append-only at database level. Staff can refund or query status; nobody can edit a ledger entry or mark a payment as settled." |
| 11 | Admin → System | "Every banking capability shows as simulated. Production is disabled and cannot be switched on in this build." |
| 12 | Close with `BANKING_INTEGRATION.md` §1 and §5 | "Here is exactly what we need from you." |

## Questions to expect
- **"How is this different from Bakong Tourists?"** — one-step card payment without topping up a wallet; be honest that the regulatory structure may need to resemble theirs.
- **"Who holds the money between card capture and KHQR payout?"** — undecided; we propose the sponsor bank. See BANKING_INTEGRATION §3.
- **"Are you PCI compliant / licensed?"** — No. Not yet assessed, not licensed. The design keeps card data out of our systems; scope will be set with the acquirer and a QSA.
- **"Has it been security tested?"** — Automated tests only (list in TEST_REPORT.md); no independent penetration test yet.
- **"What are your economics?"** — fee 1.5 % + 0.5 % FX markup are configurable placeholders; foreign-card acquiring costs may exceed them.

## Do not
- Do not let a merchant believe they were paid.
- Do not describe any bank integration as working.
- Do not enter a real card number.
