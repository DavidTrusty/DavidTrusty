# Natural-voice capacity: can we reach 5–6 hours a day for free? (4.2, 18 Dec 2026)

**Short answer: not with natural voices alone, on the free allowances we may honestly use.**

- One free Azure allowance covers roughly **0.65 to 1.5 hours of Live Media a day**.
- Gemini's free voice can add more, but Google does not publish how much.
- After that, the Smart Voice Manager falls back to the phone's own voice by itself. Translation continues, nothing has to be restarted, and nobody has to touch keys.

These figures are **estimates** until the app has measured your father's real use. The dashboard switches to the measured figure automatically after one hour of listening in a month (AI Usage → Voice → capacity, labelled *measured* or *assumed*).

## 1. How many characters does an hour of Live Media need?

- **Measured:** spoken Khmer runs at **9.8 characters per second**. This is the average over all 326 recordings of Google's FLEURS Khmer dev set. Azure bills per Unicode character, and every Khmer letter, vowel sign and subscript counts.
- **Assumed:** translated speech fills **50 %** of viewing time. A quiet film may be 30 %, news or a talk show 70 %.

| Speech fills | Characters per hour | 150 hours a month need | 180 hours a month need |
|---|---:|---:|---:|
| 30 % | 10 600 | 1.6 million | 1.9 million |
| **50 % (default assumption)** | **17 600** | **2.6 million** | **3.2 million** |
| 70 % | 24 700 | 3.7 million | 4.5 million |

## 2. What the free allowances give

| Source | Free allowance (provider's published figure) | Live Media at 50 % speech | Note |
|---|---|---|---|
| **Azure F0, one allowance** | 0.5 million characters a month (Microsoft pricing page). The app stops at 97 % of its own count. | **≈ 27 hours a month ≈ 0.9 hours a day** (range 0.65–1.5 h/day for 70 %–30 % speech) | 15–18 % of 150–180 h |
| Azure, second key of the same resource | **nothing extra**: KEY 1 and KEY 2 share one allowance | 0 | The server counts them as one (`quota_group`) |
| Azure, more resources | Only what Microsoft lets you hold. The free account is **one per customer** (azure.microsoft.com/free); new accounts to multiply the allowance are not allowed | — | Covering 150–180 h with Azure alone would need **5.5–6.6 full free allowances** |
| **Gemini TTS** (two models) | "Free of charge" on the free tier, but **Google does not publish the free limits**; your project's numbers are at aistudio.google.com/rate-limit | Unknown. See the table below | Live media only (privacy) |
| Phone's own voice | Unlimited, free | Unlimited | Less natural; one voice, so no male/female matching |

If Gemini allows *N* voice requests a day (one request ≈ one sentence ≈ 35 characters ≈ 3.6 s of speech), this is **arithmetic, not a measurement**:

| Gemini requests a day (hypothetical) | Hours of Live Media voiced (50 % speech) |
|---:|---:|
| 100 | 0.2 |
| 500 | 1.0 |
| 1 000 | 2.0 |

Two models with separate limits would add up.

## 3. What a day looks like with 4.2 (estimate)

At 50 % speech and one Azure allowance:

1. About **the first 0.9 hour** each day on average: Piseth / Sreymom. Spent at the start of the month, the allowance can run out in the first 5–6 days of 5–6 h use, after which Azure stays used up until the 1st.
2. Then Gemini, up to its unknown free limit.
3. Then the phone's voice for the rest of the day.
4. The next day Gemini comes back by itself after its daily reset; Azure comes back on the 1st of the month.

Every switch is shown once and counted in AI Usage.

## 4. Options that need the owner's decision (not built, not enabled)

- **Spread the Azure allowance evenly** (e.g. at most 1/30 of it per day). This gives about an hour of the natural voice every day, instead of five or six days of it all the time followed by none. A small change if you want it.
- **Paid Azure (S0).**
  - Microsoft's quotas page uses "$15 per million characters" in a cost example. The price table itself did not show prices when read; check it before deciding.
  - The extra 2.2–2.7 million characters a month for 150–180 h would be roughly **$33–$40 a month** at that price.
  - **Not proposed, not enabled.** The server supports an S0 resource only in `automatic`/`premium` spending mode, within the budget.
- **Subtitles only** for some programmes saves all voice characters (already in the app).

## 5. Measure the real figure

After a few days of normal use, open AI Usage → Voice:

- **characters per hour (measured)**;
- **Azure hours left this month**, and **per day left**;
- characters per provider, today and this month;
- the number of voice switches.

Those replace every assumption above.
